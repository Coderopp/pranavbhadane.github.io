// v2.1: fingerprint-based automation detection, engagement events, ref
// attribution and the default "alert on engagement" policy.
//
// The cloud-scanner fixtures are taken from real sessions recorded on
// 2026-12-19 (all Google Cloud AS396982, Council Bluffs), which v2.0 labelled
// "human browser candidate" and emailed one by one.

import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';
import worker, { runScheduled } from '../src/index.js';
import { CATEGORY, CONFIDENCE, classifyRequest } from '../src/classifier/index.js';
import { expectedChromiumMajor } from '../src/classifier/index.js';
import { _resetVerifyCacheForTests } from '../src/classifier/verify.js';
import { validateEvent } from '../src/validate.js';
import { BROWSER_HEADERS, CF_INDIA, ORIGIN, UA, count, installFetchMock, makeCtx, makeEnv, makeRequest, newId, pageView, resendOk } from './helpers.js';

const NOW = Date.UTC(2026, 11, 19, 10, 0, 0);
const GCP = { country: 'US', region: 'Iowa', city: 'Council Bluffs', asn: 396982, asOrganization: 'Google LLC', colo: 'ORD' };
const NO_LANG_HEADERS = { 'sec-fetch-mode': 'cors', 'sec-fetch-site': 'cross-site', 'sec-fetch-dest': 'empty' };

const SCANNERS = [
  {
    name: '08:21 IST "iPhone Safari 26", UTC timezone',
    ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1',
    screen: '393x851', timezone: 'UTC', headers: BROWSER_HEADERS,
  },
  {
    name: '09:21 IST "Edge 125" with legacy Edge token, 800x600',
    ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.6422.60 Safari/537.36 Edge/12.246',
    screen: '800x600', timezone: 'Etc/Unknown', headers: NO_LANG_HEADERS,
  },
  {
    name: '15:17 IST "iOS 12 Chrome 73" with a 1600x1200 screen',
    ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 12_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/73.0.3683.68 Mobile/15E148 Safari/605.1',
    screen: '1600x1200', timezone: 'Etc/Unknown', headers: NO_LANG_HEADERS,
  },
  {
    name: '15:17 IST "Android 8 Chrome 80" with a 1600x1200 screen',
    ua: 'Mozilla/5.0 (Linux; Android 8.0.0;) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/80.0.3987.132 Mobile Safari/537.36',
    screen: '1600x1200', timezone: 'Etc/Unknown', headers: NO_LANG_HEADERS,
  },
  {
    name: '15:17 IST "Chrome 139 Windows"',
    ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36',
    screen: '1536x864', timezone: 'Etc/Unknown', headers: NO_LANG_HEADERS,
  },
  {
    name: '15:29 IST "Chrome 138 Windows", 800x600, 31 s foreground',
    ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36',
    screen: '800x600', timezone: 'Etc/Unknown', headers: BROWSER_HEADERS,
  },
];

let fetchMock;
beforeEach(() => {
  _resetVerifyCacheForTests();
  fetchMock = installFetchMock();
  fetchMock.on('https://api.resend.com/emails', resendOk());
  fetchMock.on('https://cloudflare-dns.com/', async () => Response.json({ Answer: [] }));
});
afterEach(() => fetchMock.restore());

const classifyView = ({ ua, headers = BROWSER_HEADERS, cf = CF_INDIA, screen = '1920x1080', timezone = 'Asia/Kolkata', touch_points, burst = 0 }) =>
  classifyRequest({
    userAgent: ua,
    headers: new Headers(headers),
    cf,
    ip: '35.226.168.225',
    jsExecuted: true,
    now: NOW,
    client: { automation: false, eventType: 'page_view', screen, timezone, touch_points },
    context: { recentSessionsSameAsn: burst },
  });

describe('fingerprint-based automation detection', () => {
  for (const s of SCANNERS) {
    test(`real cloud scanner session is automated: ${s.name}`, async () => {
      const c = await classifyView({ ua: s.ua, headers: s.headers, cf: GCP, screen: s.screen, timezone: s.timezone });
      assert.equal(c.category, CATEGORY.AGENT, JSON.stringify(c.signals));
      assert.equal(c.bot_name, 'Likely automated browser (cloud-hosted)');
      assert.equal(c.operator, 'Google LLC');
      assert.equal(c.detection_method, 'heuristic_browser_fingerprint');
      assert.ok(c.signals.includes('hosting_provider_asn=AS396982'));
    });
  }

  test('the same fingerprints off a cloud network still flag the impossible ones', async () => {
    const phoneWithDesktopScreen = await classifyView({ ua: SCANNERS[2].ua, screen: '1600x1200', timezone: 'Etc/Unknown' });
    assert.equal(phoneWithDesktopScreen.category, CATEGORY.AGENT);
    assert.equal(phoneWithDesktopScreen.bot_name, 'Likely automated browser (inconsistent fingerprint)');
    assert.ok(phoneWithDesktopScreen.signals.includes('screen_device_mismatch'));
    assert.ok(phoneWithDesktopScreen.signals.includes('obsolete_browser_version'));
  });

  test('a real visitor on a home connection stays a human candidate', async () => {
    const c = await classifyView({ ua: UA.chromeWindows });
    assert.equal(c.category, CATEGORY.HUMAN);
    assert.equal(c.confidence, CONFIDENCE.MEDIUM);
  });

  test('a VPN/cloud-desktop user with a consistent fingerprint is not called a bot', async () => {
    const c = await classifyView({ ua: UA.chromeWindows, cf: { ...CF_INDIA, asn: 16509 } });
    assert.equal(c.category, CATEGORY.HUMAN);
    assert.equal(c.confidence, CONFIDENCE.LOW);
  });

  test('one soft anomaly (UTC timezone, e.g. Tor or resistFingerprinting) alone only lowers confidence', async () => {
    const c = await classifyView({ ua: UA.safariIphone, screen: '393x852', timezone: 'UTC', touch_points: 5 });
    assert.equal(c.category, CATEGORY.HUMAN);
    assert.equal(c.confidence, CONFIDENCE.LOW);
    assert.ok(c.signals.includes('timezone_unset_or_utc'));
  });

  test('a phone reporting zero touch points is inconsistent', async () => {
    const c = await classifyView({ ua: UA.chromeAndroid, screen: '412x915', touch_points: 0, cf: GCP });
    assert.equal(c.category, CATEGORY.AGENT);
    assert.ok(c.signals.includes('touch_device_mismatch'));
  });

  test('burst of fresh sessions from one network plus any anomaly is automated', async () => {
    const c = await classifyView({ ua: UA.chromeWindows, timezone: 'UTC', burst: 3 });
    assert.equal(c.category, CATEGORY.AGENT);
    assert.ok(c.signals.includes('session_burst_same_asn=4'));
  });

  test('fingerprint checks only run on page_view (other events carry no fingerprint)', async () => {
    const c = await classifyRequest({
      userAgent: UA.chromeWindows, headers: new Headers(BROWSER_HEADERS), cf: CF_INDIA, ip: '1.2.3.4', jsExecuted: true,
      client: { automation: false, eventType: 'engaged' },
    });
    assert.equal(c.category, CATEGORY.HUMAN);
    assert.equal(c.confidence, CONFIDENCE.MEDIUM);
  });

  test('expected Chromium major tracks the release calendar', () => {
    assert.equal(expectedChromiumMajor(Date.UTC(2023, 11, 6)), 120);
    const dec2026 = expectedChromiumMajor(NOW);
    assert.ok(dec2026 >= 155 && dec2026 <= 162, String(dec2026));
  });
});

// ------------------------------------------------------------------ payloads

const engagedEvent = (overrides = {}) => ({
  v: 2, event_id: newId(), event_type: 'engaged', timestamp: new Date().toISOString(),
  page_url: `${ORIGIN}/pranavbhadane.github.io/`, page_path: '/pranavbhadane.github.io/',
  session_id: 'session-aaaaaaaaaaaaaaaa', view_id: 'view-aaaaaaaaaaaaaaaa', active_ms: 12000, max_scroll_pct: 40, trigger: 'active_time',
  ...overrides,
});
const clickEvent = (overrides = {}) => ({
  v: 2, event_id: newId(), event_type: 'link_click', timestamp: new Date().toISOString(),
  page_url: `${ORIGIN}/pranavbhadane.github.io/`, page_path: '/pranavbhadane.github.io/',
  session_id: 'session-aaaaaaaaaaaaaaaa', view_id: 'view-aaaaaaaaaaaaaaaa', link_kind: 'resume', link_target: '/pranavbhadane.github.io/assets/pdfs/Resume-Pranav.pdf',
  ...overrides,
});

describe('validation of v2.1 fields', () => {
  test('engaged and link_click payloads validate', () => {
    assert.ok(validateEvent(engagedEvent()).ok);
    assert.ok(validateEvent(clickEvent()).ok);
  });

  test('ref comes from the field, else from ?ref= / ?utm_source= on the page URL', () => {
    assert.equal(validateEvent(pageView({ ref: 'acme-recruiter' })).event.ref, 'acme-recruiter');
    const fromUrl = pageView();
    fromUrl.page_url += '?ref=meta-referral';
    assert.equal(validateEvent(fromUrl).event.ref, 'meta-referral');
    const utm = pageView();
    utm.page_url += '?utm_source=linkedin';
    assert.equal(validateEvent(utm).event.ref, 'linkedin');
  });

  test('bad or misplaced fields are rejected', () => {
    assert.ok(validateEvent(engagedEvent({ trigger: 'hover' })).errors.includes('invalid trigger'));
    assert.ok(validateEvent(engagedEvent({ max_scroll_pct: 140 })).errors.includes('invalid max_scroll_pct'));
    assert.ok(validateEvent(clickEvent({ link_kind: 'phone' })).errors.includes('invalid link_kind'));
    assert.ok(validateEvent(clickEvent({ link_target: 'has space' })).errors.includes('invalid link_target'));
    assert.ok(!validateEvent(pageView({ ref: 'bad ref!' })).ok);
    assert.ok(!validateEvent(pageView({ trigger: 'scroll' })).ok);
    assert.ok(!validateEvent(pageView({ view_id: 'view-aaaaaaaaaaaaaaaa' })).ok);
    const { view_id, ...noView } = engagedEvent();
    assert.ok(validateEvent(noView).errors.includes('invalid view_id'));
  });
});

// ------------------------------------------------------------------- worker

async function call(env, reqOpts) {
  const ctx = makeCtx();
  const res = await worker.fetch(makeRequest(reqOpts), env, ctx);
  await ctx.settle();
  return res;
}
const defaultEnv = () => makeEnv({ NOTIFY_HUMAN_TRIGGER: undefined });

describe('default policy: alert on engagement, not on page load', () => {
  test('page_view alone sends nothing; first engaged event sends one email with the ref', async () => {
    const env = defaultEnv();
    const view = pageView({ ref: 'acme-recruiter' });
    assert.equal((await call(env, { body: view })).status, 202);
    assert.equal(fetchMock.resendCalls().length, 0);
    assert.equal(env.DB.raw.prepare('SELECT ref FROM sessions').get().ref, 'acme-recruiter');

    await call(env, { body: clickEvent({ view_id: view.event_id }) });
    await call(env, { body: engagedEvent({ view_id: view.event_id, trigger: 'click', active_ms: 4000, max_scroll_pct: 62 }) });
    assert.equal(fetchMock.resendCalls().length, 1);
    const sent = JSON.parse(fetchMock.resendCalls()[0].init.body);
    assert.equal(sent.subject, 'Portfolio: Engaged Visitor [ref=acme-recruiter] — Pune, Maharashtra, IN');
    assert.match(sent.text, /Ref tag\s+acme-recruiter/);
    assert.match(sent.text, /Scroll depth on this page\s+62%/);
    assert.match(sent.text, /Tracked clicks\s+resume \(\/pranavbhadane\.github\.io\/assets\/pdfs\/Resume-Pranav\.pdf\)/);

    const s = env.DB.raw.prepare('SELECT * FROM sessions').get();
    assert.equal(s.engaged, 1);
    assert.equal(s.engage_trigger, 'click');
    assert.equal(s.notified, 1);
    assert.equal(s.max_scroll_pct, 62);
    assert.equal(JSON.parse(s.clicks_json).length, 1);
    const e = env.DB.raw.prepare("SELECT active_ms, max_scroll_pct, interacted FROM events WHERE event_type = 'page_view'").get();
    assert.deepEqual({ ...e }, { active_ms: 4000, max_scroll_pct: 62, interacted: 1 });
  });

  test('a second engaged event in the same session does not email again', async () => {
    const env = defaultEnv();
    const view = pageView();
    await call(env, { body: view });
    await call(env, { body: engagedEvent({ view_id: view.event_id }) });
    const view2 = pageView({ page_path: '/pranavbhadane.github.io/case-studies/flipkart-2025-strategy.html', session_new: false });
    await call(env, { body: view2 });
    await call(env, { body: engagedEvent({ view_id: view2.event_id, page_path: view2.page_path, page_url: view2.page_url }) });
    assert.equal(fetchMock.resendCalls().length, 1);
  });

  test('cloud scanner page view is logged as automated; its engaged event finds no session', async () => {
    const env = defaultEnv();
    const sc = SCANNERS[1];
    const view = pageView({ screen: sc.screen, timezone: sc.timezone, language: undefined });
    const res = await call(env, { body: view, ua: sc.ua, cf: GCP, headers: { 'accept-language': '' } });
    assert.equal(res.status, 202);
    assert.equal(count(env, 'sessions'), 0);
    assert.equal(count(env, 'crawler_log', "bot_name = 'Likely automated browser (cloud-hosted)'"), 1);
    await call(env, { body: engagedEvent({ view_id: view.event_id }), ua: sc.ua, cf: GCP });
    assert.equal(fetchMock.resendCalls().length, 0);
  });

  test('burst: the third fresh session from one ASN within 10 s is automated', async () => {
    const env = defaultEnv();
    const cf = { ...CF_INDIA, asn: 4242, asOrganization: 'Some ISP' };
    for (let i = 0; i < 2; i++) {
      await call(env, { body: pageView({ session_id: `session-burst-${String(i).padStart(10, '0')}`, timezone: 'UTC' }), cf, ip: `10.0.0.${i + 1}` });
    }
    assert.equal(count(env, 'sessions'), 2, 'first two look like people');
    await call(env, { body: pageView({ session_id: 'session-burst-0000000009', timezone: 'UTC' }), cf, ip: '10.0.0.9' });
    assert.equal(count(env, 'sessions'), 2);
    assert.match(env.DB.raw.prepare('SELECT signals FROM events ORDER BY received_at DESC, rowid DESC').get().signals, /session_burst_same_asn=3/);
  });

  test('page_exit rolls up active time and scroll into the session', async () => {
    const env = defaultEnv();
    const view = pageView();
    await call(env, { body: view });
    await call(env, {
      body: { v: 2, event_id: newId(), event_type: 'page_exit', timestamp: new Date().toISOString(), page_url: view.page_url, page_path: view.page_path, session_id: view.session_id, view_id: view.event_id, visible_ms: 45000, active_ms: 30000, max_scroll_pct: 88, interacted: true },
    });
    const s = env.DB.raw.prepare('SELECT total_visible_ms, total_active_ms, max_scroll_pct FROM sessions').get();
    assert.deepEqual({ ...s }, { total_visible_ms: 45000, total_active_ms: 30000, max_scroll_pct: 88 });
  });

  test('legacy trigger still emails on the first page_view', async () => {
    const env = makeEnv({ NOTIFY_HUMAN_TRIGGER: 'page_view' });
    await call(env, { body: pageView() });
    assert.equal(fetchMock.resendCalls().length, 1);
  });

  test('digest lists engaged sessions first with ref, scroll and clicks', async () => {
    const env = defaultEnv();
    const quiet = pageView({ session_id: 'session-quiet-0000000001' });
    await call(env, { body: quiet, ip: '49.36.10.21' });
    const view = pageView({ ref: 'acme-recruiter' });
    await call(env, { body: view });
    await call(env, { body: clickEvent({ view_id: view.event_id }) });
    await call(env, { body: engagedEvent({ view_id: view.event_id, max_scroll_pct: 70 }) });
    fetchMock.calls.length = 0;
    await runScheduled(env, Date.now() + 1000);
    const digest = JSON.parse(fetchMock.resendCalls()[0].init.body);
    assert.match(digest.subject, /\(1 engaged · 2 browser sessions/);
    const starAt = digest.text.indexOf('★');
    assert.ok(starAt > 0 && starAt < digest.text.indexOf('Not engaged'), 'engaged session listed first');
    assert.match(digest.text, /ref=acme-recruiter/);
    assert.match(digest.text, /ENGAGED \(active_time\).*Max scroll: 70%/);
    assert.match(digest.text, /Clicks: resume/);
  });
});
