// Dashboard data: read-only D1 queries plus aggregation into the shapes the
// dashboard page renders. Raw IPs are never returned; location is city-level
// Cloudflare geolocation and the network is the ASN organisation.

import { HOSTING_ASNS } from '../classifier/signatures.js';

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const MAX_SESSIONS = 1000;
const HIGH_INTENT = new Set(['resume', 'email', 'linkedin', 'calendar']);

export const RANGES = { '1': 1, '7': 7, '30': 30, '90': 90 };

export function istDay(iso) {
  return new Date(Date.parse(iso) + IST_OFFSET_MS).toISOString().slice(0, 10);
}

function parseJson(text, fallback) {
  try {
    const v = JSON.parse(text || '');
    return Array.isArray(fallback) ? (Array.isArray(v) ? v : fallback) : v ?? fallback;
  } catch {
    return fallback;
  }
}

function median(values) {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : Math.round((v[mid - 1] + v[mid]) / 2);
}

function networkKind(asn) {
  if (!Number.isFinite(asn)) return 'unknown';
  return HOSTING_ASNS.has(asn) ? 'cloud' : 'isp';
}

function locationKey(s) {
  return [s.city, s.region, s.country].filter(Boolean).join(', ') || 'Unknown';
}

/** Shape one session row for the client (no IP, no IP hash). */
function publicSession(s) {
  const clicks = parseJson(s.clicks_json, []);
  const pages = parseJson(s.pages_json, []);
  return {
    session_id: s.session_id,
    first_seen_at: s.first_seen_at,
    last_seen_at: s.last_seen_at,
    city: s.city,
    region: s.region,
    country: s.country,
    location: locationKey(s),
    network: s.as_org || null,
    network_kind: networkKind(s.asn),
    ref: s.ref || null,
    referrer_domain: s.referrer_domain || null,
    landing_page: s.landing_page,
    pages,
    page_views: s.page_views,
    engaged: Boolean(s.engaged),
    engaged_at: s.engaged_at,
    engage_trigger: s.engage_trigger,
    active_ms: s.total_active_ms || 0,
    visible_ms: s.total_visible_ms || 0,
    max_scroll_pct: s.max_scroll_pct || 0,
    clicks,
    high_intent: clicks.some((c) => HIGH_INTENT.has(c.kind)),
    is_returning: s.is_returning === null || s.is_returning === undefined ? null : Boolean(s.is_returning),
    browser: s.browser,
    os: s.os,
    device: s.device,
    confidence: s.confidence,
  };
}

function groupBy(items, keyFn) {
  const m = new Map();
  for (const it of items) {
    const k = keyFn(it);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(it);
  }
  return m;
}

function summarise(list) {
  const engaged = list.filter((s) => s.engaged);
  return {
    sessions: list.length,
    engaged: engaged.length,
    engaged_rate: list.length ? engaged.length / list.length : 0,
    median_active_ms: median(engaged.map((s) => s.active_ms)),
    high_intent: list.filter((s) => s.high_intent).length,
    last_seen_at: list.reduce((a, s) => (s.last_seen_at > a ? s.last_seen_at : a), ''),
  };
}

/**
 * @param {D1Database} db
 * @param {{ days: number, now: number }} opts
 */
export async function dashboardData(db, { days, now }) {
  const sinceIso = new Date(now - days * 86400000).toISOString();
  const untilIso = new Date(now).toISOString();

  const [sessionsRes, pageLoadsRes, automatedDailyRes, automatedTopRes, pagesRes, probesRes] = await Promise.all([
    db
      .prepare(
        `SELECT s.*,
                (SELECT e.as_org FROM events e WHERE e.session_id = s.session_id AND e.event_type = 'page_view'
                 ORDER BY e.received_at LIMIT 1) AS as_org
         FROM sessions s WHERE s.last_seen_at >= ? ORDER BY s.first_seen_at DESC LIMIT ${MAX_SESSIONS}`
      )
      .bind(sinceIso)
      .all(),
    db
      .prepare(
        `SELECT COUNT(*) AS loads, COUNT(DISTINCT session_id) AS sessions,
                SUM(CASE WHEN category = 'human_browser_candidate' THEN 0 ELSE 1 END) AS automated_loads
         FROM events WHERE event_type = 'page_view' AND received_at >= ?`
      )
      .bind(sinceIso)
      .first(),
    db
      .prepare(
        `SELECT date(received_at, '+5 hours', '+30 minutes') AS day, COUNT(DISTINCT session_id) AS n
         FROM events WHERE event_type = 'page_view' AND category != 'human_browser_candidate' AND received_at >= ?
         GROUP BY day`
      )
      .bind(sinceIso)
      .all(),
    db
      .prepare(
        `SELECT category, COALESCE(bot_name, '(unnamed)') AS bot_name, COALESCE(as_org, 'Unknown network') AS as_org,
                COALESCE(country, '') AS country, COUNT(DISTINCT session_id) AS sessions, MAX(received_at) AS last_at
         FROM events WHERE event_type = 'page_view' AND category != 'human_browser_candidate' AND received_at >= ?
         GROUP BY category, bot_name, as_org, country ORDER BY sessions DESC LIMIT 12`
      )
      .bind(sinceIso)
      .all(),
    db
      .prepare(
        `SELECT page_path, COUNT(*) AS views, SUM(COALESCE(interacted, 0)) AS interacted,
                AVG(COALESCE(active_ms, 0)) AS avg_active_ms, AVG(COALESCE(max_scroll_pct, 0)) AS avg_scroll_pct,
                MAX(COALESCE(max_scroll_pct, 0)) AS max_scroll_pct
         FROM events WHERE event_type = 'page_view' AND category = 'human_browser_candidate' AND received_at >= ?
         GROUP BY page_path ORDER BY views DESC LIMIT 30`
      )
      .bind(sinceIso)
      .all(),
    db
      .prepare("SELECT COUNT(*) AS n FROM crawler_log WHERE kind = 'probe' AND received_at >= ?")
      .bind(sinceIso)
      .first(),
  ]);

  const sessions = (sessionsRes.results || []).map(publicSession);
  const engaged = sessions.filter((s) => s.engaged);
  const loads = pageLoadsRes || { loads: 0, sessions: 0, automated_loads: 0 };
  const automatedSessions = (automatedDailyRes.results || []).reduce((a, r) => a + r.n, 0);

  // Funnel: every browser session that ran the page script -> passed the
  // automation checks -> gave real input -> engaged -> clicked a contact/resume link.
  const interacted = sessions.filter((s) => s.engaged || s.active_ms > 0 || s.clicks.length);
  const funnel = [
    { stage: 'Sessions that loaded a page', n: sessions.length + automatedSessions, note: 'every browser that ran the page script' },
    { stage: 'Passed automation checks', n: sessions.length, note: 'human browser candidates' },
    { stage: 'Gave real input', n: interacted.length, note: 'pointer, touch or keyboard' },
    { stage: 'Engaged', n: engaged.length, note: '10 s active, half-page scroll or a tracked click' },
    { stage: 'Resume / contact click', n: sessions.filter((s) => s.high_intent).length, note: 'resume, email, LinkedIn or calendar' },
  ];

  // Daily trend in IST.
  const dayList = [];
  for (let i = days - 1; i >= 0; i--) dayList.push(istDay(new Date(now - i * 86400000).toISOString()));
  const automatedByDay = new Map((automatedDailyRes.results || []).map((r) => [r.day, r.n]));
  const daily = dayList.map((day) => {
    const own = sessions.filter((s) => istDay(s.first_seen_at) === day);
    const e = own.filter((s) => s.engaged).length;
    return { day, engaged: e, not_engaged: own.length - e, automated: automatedByDay.get(day) || 0 };
  });

  // Locations: human candidates only, split by network kind so a city that is
  // really a cloud region (Ashburn, Council Bluffs) is visible as such.
  const locations = [...groupBy(sessions, (s) => `${s.location}|${s.network_kind}`).entries()]
    .map(([key, list]) => {
      const [location, network_kind] = key.split('|');
      const refs = [...new Set(list.map((s) => s.ref).filter(Boolean))];
      const networks = [...new Set(list.map((s) => s.network).filter(Boolean))].slice(0, 3);
      return { location, country: list[0].country || null, network_kind, networks, refs, ...summarise(list) };
    })
    .sort((a, b) => b.engaged - a.engaged || b.sessions - a.sessions);

  const countries = [...groupBy(sessions, (s) => s.country || '??').entries()]
    .map(([country, list]) => ({ country, ...summarise(list) }))
    .sort((a, b) => b.engaged - a.engaged || b.sessions - a.sessions);

  const refs = [...groupBy(sessions.filter((s) => s.ref), (s) => s.ref).entries()]
    .map(([ref, list]) => ({
      ref,
      locations: [...new Set(list.map((s) => s.location))].slice(0, 3),
      clicks: list.reduce((a, s) => a + s.clicks.length, 0),
      ...summarise(list),
    }))
    .sort((a, b) => b.engaged - a.engaged || b.sessions - a.sessions);

  const pages = (pagesRes.results || []).map((p) => ({
    page_path: p.page_path,
    views: p.views,
    interacted: p.interacted || 0,
    avg_active_ms: Math.round(p.avg_active_ms || 0),
    avg_scroll_pct: Math.round(p.avg_scroll_pct || 0),
    max_scroll_pct: p.max_scroll_pct || 0,
  }));

  const clickKinds = {};
  for (const s of sessions) for (const c of s.clicks) clickKinds[c.kind] = (clickKinds[c.kind] || 0) + 1;

  return {
    generated_at: untilIso,
    since: sinceIso,
    days,
    truncated: sessions.length >= MAX_SESSIONS,
    kpis: {
      human_sessions: sessions.length,
      engaged_sessions: engaged.length,
      engaged_rate: sessions.length ? engaged.length / sessions.length : 0,
      high_intent_sessions: funnel[4].n,
      median_engaged_active_ms: median(engaged.map((s) => s.active_ms)),
      tagged_sessions: sessions.filter((s) => s.ref).length,
      automated_sessions: automatedSessions,
      automated_share: automatedSessions + sessions.length ? automatedSessions / (automatedSessions + sessions.length) : 0,
      page_loads: loads.loads || 0,
      endpoint_probes: probesRes?.n || 0,
    },
    funnel,
    daily,
    engaged: engaged.slice(0, 50),
    recent: sessions.filter((s) => !s.engaged).slice(0, 25),
    locations: locations.slice(0, 25),
    countries: countries.slice(0, 15),
    refs: refs.slice(0, 30),
    pages,
    click_kinds: clickKinds,
    automated: (automatedTopRes.results || []).map((r) => ({ ...r })),
  };
}
