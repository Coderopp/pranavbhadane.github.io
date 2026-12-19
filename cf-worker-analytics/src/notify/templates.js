// Plain-text email templates. Plain text avoids any HTML injection from
// attacker-controlled fields (User-Agent, referrer, paths).
//
// Every section labels where its data comes from: browser-reported,
// server-observed (Cloudflare), verified, or inferred.

import { CATEGORY, CATEGORY_LABEL, VERIFICATION } from '../classifier/categories.js';
import { describeReported } from '../classifier/useragent.js';
import { formatBoth, formatDuration, formatIst, istDate } from '../util/time.js';

function oneLine(s, max = 120) {
  return String(s ?? '').replace(/[\r\n\t]+/g, ' ').slice(0, max);
}

function plural(n, word) {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

function location(server) {
  const parts = [server.city, server.region, server.country].filter(Boolean);
  return parts.length ? parts.join(', ') : 'Unknown';
}

function lines(rows) {
  const width = Math.max(...rows.filter(Boolean).map(([k]) => k.length));
  return rows
    .filter(Boolean)
    .map(([k, v]) => `  ${k.padEnd(width)}  ${v ?? 'n/a'}`)
    .join('\n');
}

function serverSection(server, cfBot) {
  return lines([
    ['Approximate location', `${location(server)} (IP geolocation; VPNs and proxies make this unreliable)`],
    ['IP address', server.ip || 'Unknown'],
    ['Network', server.asn ? `AS${server.asn} ${server.as_org || ''}`.trim() : 'Unknown'],
    ['Cloudflare data center', server.colo || 'Unknown'],
    ['Cloudflare bot score', cfBot.score ?? 'n/a (Bot Management not available on this plan)'],
  ]);
}

function classificationSection(c) {
  return lines([
    ['Category', CATEGORY_LABEL[c.category]],
    c.bot_name && ['Client', `${c.bot_name}${c.operator ? ` (${c.operator})` : ''}`],
    c.purpose && ['Documented purpose', c.purpose],
    ['Confidence', c.confidence],
    ['Identity verification', `${c.verification_status}${c.verification_method ? ` via ${c.verification_method}` : ''}`],
    c.verification_detail && ['Verification detail', oneLine(c.verification_detail, 200)],
    ['Detection method', c.detection_method],
    ['Signals', c.signals.length ? c.signals.join(', ') : 'none'],
    ['User-Agent (raw)', oneLine(c.raw_user_agent, 400) || '(empty)'],
  ]);
}

export function humanSessionEmail({ event, classification, ua, server, cfBot, receivedAt }) {
  const reported = describeReported(ua);
  const subject = `Portfolio Activity: New Browser Session — ${oneLine(location(server), 60)}`;
  const text = `New browser session on your portfolio.

This is a *human browser candidate*: the page script ran in a browser and no
bot signature was found. It is not verified as a human, and nothing here
identifies who the visitor is, where they work, or why they visited.

TIMING
${lines([
    ['Browser event time', `${formatBoth(event.timestamp)} (client clock)`],
    ['Worker received', formatBoth(receivedAt)],
    ['Clock difference', `${Math.round(event.clock_skew_ms / 1000)}s (receipt minus client time)`],
  ])}

PAGE
${lines([
    ['Page visited', event.page_path],
    ['Full URL', event.page_url],
    ['Referrer', event.referrer ? `${event.referrer_domain} (${oneLine(event.referrer, 200)})` : 'None (direct, bookmark, or referrer stripped)'],
    ['Session ID', event.session_id],
    ['Returning browser', event.returning === null ? 'Unknown' : event.returning ? 'Yes (browser-reported)' : 'No (browser-reported)'],
  ])}

BROWSER-REPORTED (unverified, can be spoofed)
${lines([
    ['Browser', reported.browser],
    ['Operating system', reported.os],
    ['Device category', reported.device],
    ['Exact model', 'Unknown'],
    ua.in_app && ['In-app browser', ua.in_app],
    ['Screen', event.screen || 'n/a'],
    ['Timezone', event.timezone || 'n/a'],
    ['Language', event.language || 'n/a'],
    ua.notes.length && ['Notes', ua.notes.join('; ')],
  ])}

SERVER-OBSERVED (Cloudflare)
${serverSection(server, cfBot)}

CLASSIFICATION (inferred)
${classificationSection(classification)}

The daily digest will include this session's full navigation path.
`;
  return { subject, text };
}

const TRIGGER_LABEL = {
  active_time: '10+ seconds of active reading (scrolling, pointer or keyboard)',
  scroll: 'scrolled past half of the page',
  click: 'clicked a tracked link (resume, contact, profile or case study)',
};

function parseJson(text, fallback) {
  try {
    return JSON.parse(text || '');
  } catch {
    return fallback;
  }
}

function clickSummary(clicksJson) {
  const clicks = parseJson(clicksJson, []);
  if (!Array.isArray(clicks) || !clicks.length) return 'none yet';
  return clicks.map((c) => `${oneLine(c.kind, 20)} (${oneLine(c.target, 80)})`).join(', ');
}

export function engagedSessionEmail({ event, session, classification, ua, server, cfBot, receivedAt }) {
  const reported = describeReported(ua);
  const ref = session?.ref ? oneLine(session.ref, 64) : null;
  const subject = `Portfolio: Engaged Visitor${ref ? ` [ref=${ref}]` : ''} — ${oneLine(location(server), 60)}`;
  const pages = parseJson(session?.pages_json, []);
  const text = `A browser session on your portfolio is interacting with the page.

It ran the page script, passed the automation checks, and then produced real
input: ${TRIGGER_LABEL[event.trigger] || event.trigger}.
It is still not verified as a human, and nothing here identifies who the
visitor is, where they work, or why they visited.

ATTRIBUTION
${lines([
    ['Ref tag', ref ? `${ref} (from the link you shared)` : 'none (untagged link, bookmark or search)'],
    ['Referrer', session?.referrer ? `${session.referrer_domain} (${oneLine(session.referrer, 200)})` : 'None (direct, bookmark, or referrer stripped)'],
    ['Landing page', session?.landing_page || event.page_path],
    ['Returning browser', session?.is_returning === null || session?.is_returning === undefined ? 'Unknown' : session.is_returning ? 'Yes (browser-reported)' : 'No (browser-reported)'],
  ])}

ENGAGEMENT SO FAR (browser-reported)
${lines([
    ['Engaged on', event.page_path],
    ['Trigger', event.trigger],
    ['Active time on this page', formatDuration(event.active_ms)],
    ['Scroll depth on this page', `${event.max_scroll_pct}%`],
    ['Pages viewed', `${session?.page_views ?? 1}: ${pages.map((p) => oneLine(p, 80)).join(' → ') || event.page_path}`],
    ['Tracked clicks', clickSummary(session?.clicks_json)],
    ['Time', `${formatBoth(receivedAt)} (Worker receipt)`],
  ])}

BROWSER-REPORTED (unverified, can be spoofed)
${lines([
    ['Browser', reported.browser],
    ['Operating system', reported.os],
    ['Device category', reported.device],
    ua.in_app && ['In-app browser', ua.in_app],
  ])}

SERVER-OBSERVED (Cloudflare)
${serverSection(server, cfBot)}

CLASSIFICATION (inferred)
${classificationSection(classification)}

Session ${event.session_id}. The daily digest will include its full path,
scroll depth and every tracked click.
`;
  return { subject, text };
}

export function crawlerAlertEmail({ event, classification, server, cfBot, receivedAt, kind }) {
  const page = event?.page_path || '(analytics endpoint)';
  let subject;
  if (classification.category === CATEGORY.SOCIAL && classification.operator === 'Meta') {
    subject = `Portfolio Crawler: Meta Social Preview — ${oneLine(page, 80)}`;
  } else if (classification.category === CATEGORY.AI || classification.category === CATEGORY.SEARCH) {
    subject = `Portfolio Crawler: AI/Search Indexer — ${oneLine(classification.bot_name || 'Unnamed', 60)}`;
  } else if (classification.category === CATEGORY.UNKNOWN) {
    subject = 'Portfolio Analytics: Unclassified Request';
  } else {
    subject = `Portfolio Crawler: ${CATEGORY_LABEL[classification.category]} — ${oneLine(classification.bot_name || 'Unnamed', 60)}`;
  }
  const text = `Automated or unclassified request (${kind === 'probe' ? 'direct request to the analytics endpoint, not a page view' : 'page event'}).

${lines([
    ['Received', formatBoth(receivedAt)],
    ['Page', page],
    event?.referrer && ['Referrer', oneLine(event.referrer, 200)],
  ])}

SERVER-OBSERVED (Cloudflare)
${serverSection(server, cfBot)}

CLASSIFICATION (inferred)
${classificationSection(classification)}

Further requests from this client are throttled into the daily digest.
`;
  return { subject, text };
}

// --------------------------------------------------------------------- digest

function sessionBlock(s) {
  let pages = [];
  try {
    pages = JSON.parse(s.pages_json || '[]');
  } catch {
    pages = [];
  }
  const span = s.first_client_ts && s.last_client_ts ? Date.parse(s.last_client_ts) - Date.parse(s.first_client_ts) : null;
  const engagement = s.engaged
    ? `ENGAGED (${s.engage_trigger || 'unknown trigger'}) · Active time: ${formatDuration(s.total_active_ms)} · Max scroll: ${s.max_scroll_pct ?? 0}%`
    : `Not engaged (no real input) · Max scroll: ${s.max_scroll_pct ?? 0}%`;
  return `- ${s.engaged ? '★ ' : ''}${formatIst(s.first_seen_at)} · ${[s.city, s.country].filter(Boolean).join(', ') || 'Unknown location'} · ${s.confidence}${s.ref ? ` · ref=${oneLine(s.ref, 64)}` : ''}
    Path: ${pages.map((p) => oneLine(p, 80)).join(' → ')}${s.page_views > pages.length ? ` (+${s.page_views - pages.length} more)` : ''}
    ${engagement}
    Clicks: ${clickSummary(s.clicks_json)}
    Page views: ${s.page_views} · Event span: ${formatDuration(span)} · Foreground time (browser-reported): ${formatDuration(s.total_visible_ms)}
    Referrer: ${s.referrer_domain || 'none'} · Returning: ${s.is_returning === null ? 'unknown' : s.is_returning ? 'yes' : 'no'}
    ${s.browser} / ${s.os} / ${s.device} · Session ${s.session_id}${s.notified ? '' : ' · (no immediate email sent)'}`;
}

export function digestEmail({ data, sinceIso, untilIso }) {
  const automatedCount = data.crawlers.reduce((a, r) => a + r.n, 0) + data.probes.reduce((a, r) => a + r.n, 0);
  const engagedCount = data.sessions.filter((x) => x.engaged).length;
  const subject = `Portfolio Analytics Digest — ${istDate(untilIso)} (${engagedCount} engaged · ${plural(data.sessions.length, 'browser session')} · ${plural(automatedCount, 'automated request')})`;

  const crawlerLines = data.crawlers.map(
    (r) =>
      `- [${CATEGORY_LABEL[r.category] || r.category}] ${r.bot_name}${r.operator ? ` (${r.operator})` : ''} · ${r.verification_status === VERIFICATION.VERIFIED ? 'verified' : r.verification_status} · ${r.confidence}\n` +
      `    ${r.n}× ${oneLine(r.page_path, 80)} · ${formatIst(r.first_at)} → ${formatIst(r.last_at)}${r.as_org ? ` · ${r.as_org}` : ''}`
  );
  const probeLines = data.probes.map(
    (r) => `- ${r.method} × ${r.n} · ${r.bot_name} [${CATEGORY_LABEL[r.category] || r.category}, ${r.verification_status}]${r.as_org ? ` · ${r.as_org}` : ''} · last ${formatIst(r.last_at)}`
  );
  const rejectedLines = data.rejected.map((r) => `- ${r.reason}: ${r.n}`);
  const failureLines = data.failures.map((f) => `- ${formatIst(f.created_at)} ${f.kind} "${oneLine(f.subject, 80)}": ${f.status} ${oneLine(f.error, 160)}`);

  const text = `Portfolio analytics digest
Window: ${formatBoth(sinceIso)}  →  ${formatBoth(untilIso)}

HUMAN BROWSER CANDIDATE SESSIONS (${data.sessions.length}, ${engagedCount} engaged)
Sessions where the page script ran and no bot signature was found. ★ marks
sessions with real input (pointer, touch, keys) plus 10 s of activity, half-page
scroll or a tracked click; those are listed first. Active time counts only
seconds with recent input. Foreground time is how long the tab was visible.
${data.sessions.length ? data.sessions.map(sessionBlock).join('\n') : '  none'}

CRAWLER / AUTOMATED PAGE EVENTS (${data.crawlers.length} groups)
Clients that executed the tracking script but were classified as automated.
${crawlerLines.length ? crawlerLines.join('\n') : '  none'}

DIRECT ANALYTICS-ENDPOINT REQUESTS (${data.probes.length} groups)
Requests to the Worker URL itself (not page views). Usually crawlers that
found the endpoint in analytics.js. These never create visits or alerts.
${probeLines.length ? probeLines.join('\n') : '  none'}

REJECTED REQUESTS
${rejectedLines.length ? rejectedLines.join('\n') : '  none'}

NOTIFICATION FAILURES
${failureLines.length ? failureLines.join('\n') : '  none'}
`;
  return { subject, text };
}
