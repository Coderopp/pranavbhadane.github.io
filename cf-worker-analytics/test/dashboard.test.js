import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';
import vm from 'node:vm';
import { dashboardPage } from '../src/dashboard/page.js';
import worker from '../src/index.js';
import dashboardWorker from '../src/dashboard-worker.js';
import { _resetVerifyCacheForTests } from '../src/classifier/verify.js';
import { ENDPOINT, ORIGIN, UA, installFetchMock, makeCtx, makeEnv, makeRequest, newId, pageView, resendOk } from './helpers.js';

const PASSWORD = 'correct horse battery staple';
const GCP = { country: 'US', region: 'Iowa', city: 'Council Bluffs', asn: 396982, asOrganization: 'Google LLC', colo: 'ORD' };

let fetchMock;
beforeEach(() => {
  _resetVerifyCacheForTests();
  fetchMock = installFetchMock();
  fetchMock.on('https://api.resend.com/emails', resendOk());
  fetchMock.on('https://cloudflare-dns.com/', async () => Response.json({ Answer: [] }));
});
afterEach(() => fetchMock.restore());

function dashRequest(path = '/dashboard', { password, ip = '49.36.10.20' } = {}) {
  const headers = new Headers({ 'cf-connecting-ip': ip });
  if (password !== undefined) headers.set('authorization', `Basic ${btoa(`pranav:${password}`)}`);
  return new Request(`${ENDPOINT}${path}`, { headers });
}

async function call(env, req) {
  const ctx = makeCtx();
  const res = await worker.fetch(req, env, ctx);
  await ctx.settle();
  return res;
}

async function track(env, body, opts = {}) {
  return call(env, makeRequest({ body, ...opts }));
}

const viewEvent = (o) => pageView({ referrer: '', ...o });
const engaged = (view, o = {}) => ({
  v: 2, event_id: newId(), event_type: 'engaged', timestamp: new Date().toISOString(),
  page_url: view.page_url.split('?')[0], page_path: view.page_path, session_id: view.session_id, view_id: view.event_id,
  active_ms: 14000, max_scroll_pct: 72, trigger: 'active_time', ...o,
});
const click = (view, kind, target) => ({
  v: 2, event_id: newId(), event_type: 'link_click', timestamp: new Date().toISOString(),
  page_url: view.page_url.split('?')[0], page_path: view.page_path, session_id: view.session_id, view_id: view.event_id,
  link_kind: kind, link_target: target,
});

describe('dashboard auth', () => {
  test('disabled (404) when DASHBOARD_PASSWORD is not set', async () => {
    const res = await call(makeEnv(), dashRequest('/dashboard', { password: 'x' }));
    assert.equal(res.status, 404);
  });

  test('401 with a Basic challenge without or with wrong credentials', async () => {
    const env = makeEnv({ DASHBOARD_PASSWORD: PASSWORD });
    for (const password of [undefined, 'wrong']) {
      const res = await call(env, dashRequest('/api/dashboard', { password }));
      assert.equal(res.status, 401);
      assert.match(res.headers.get('www-authenticate'), /^Basic realm="Portfolio dashboard"/);
    }
  });

  test('10 failed attempts lock out that IP, even with the right password', async () => {
    const env = makeEnv({ DASHBOARD_PASSWORD: PASSWORD });
    for (let i = 0; i < 10; i++) assert.equal((await call(env, dashRequest('/dashboard', { password: `guess${i}` }))).status, 401);
    assert.equal((await call(env, dashRequest('/dashboard', { password: PASSWORD }))).status, 429);
    assert.equal((await call(env, dashRequest('/dashboard', { password: PASSWORD, ip: '1.2.3.4' }))).status, 200, 'other IPs unaffected');
  });

  test('page is served with a nonce CSP matching its inline script and style', async () => {
    const env = makeEnv({ DASHBOARD_PASSWORD: PASSWORD });
    const res = await call(env, dashRequest('/dashboard', { password: PASSWORD }));
    assert.equal(res.status, 200);
    const csp = res.headers.get('content-security-policy');
    const nonce = csp.match(/script-src 'nonce-([^']+)'/)[1];
    const html = await res.text();
    assert.ok(html.includes(`<script nonce="${nonce}">`));
    assert.ok(html.includes(`<style nonce="${nonce}">`));
    assert.match(csp, /default-src 'none'/);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.ok(!/innerHTML/.test(html), 'data is never inserted as HTML');
  });
});

test('the inline dashboard script is valid JavaScript', () => {
  const script = dashboardPage('n').match(/<script nonce="n">([\s\S]*)<\/script>/)[1];
  assert.doesNotThrow(() => new vm.Script(script));
});

describe('dashboard data', () => {
  test('engagement, location, refs, funnel and automated traffic; no IPs leak', async () => {
    const env = makeEnv({ DASHBOARD_PASSWORD: PASSWORD, NOTIFY_HUMAN_TRIGGER: undefined });

    // Engaged visitor from Pune with a ref, who clicks the resume.
    const v1 = viewEvent({ session_id: 'session-engaged-00000001', ref: 'acme-recruiter' });
    await track(env, v1);
    await track(env, click(v1, 'resume', '/pranavbhadane.github.io/assets/pdfs/Resume-Pranav.pdf'));
    await track(env, engaged(v1, { trigger: 'click' }));

    // Browsed without engaging, Bengaluru.
    const v2 = viewEvent({ session_id: 'session-browsed-00000001' });
    await track(env, v2, { cf: { country: 'IN', region: 'Karnataka', city: 'Bengaluru', asn: 24560, asOrganization: 'Bharti Airtel', colo: 'BLR' }, ip: '49.36.10.99' });

    // Cloud scanner (classified automated).
    const v3 = viewEvent({ session_id: 'session-scanner-0000001', screen: '800x600', timezone: 'Etc/Unknown' });
    await track(env, v3, { cf: GCP, ip: '35.226.168.225', ua: UA.chromeWindows });

    const res = await call(env, dashRequest('/api/dashboard?days=7', { password: PASSWORD }));
    assert.equal(res.status, 200);
    const raw = await res.text();
    assert.ok(!raw.includes('49.36.10.20') && !raw.includes('35.226.168.225'), 'raw IPs are not exposed');
    assert.ok(!/"ip(_hash)?"/.test(raw));
    const d = JSON.parse(raw);

    assert.equal(d.days, 7);
    assert.equal(d.kpis.human_sessions, 2);
    assert.equal(d.kpis.engaged_sessions, 1);
    assert.equal(d.kpis.high_intent_sessions, 1);
    assert.equal(d.kpis.automated_sessions, 1);
    assert.equal(d.kpis.tagged_sessions, 1);
    assert.deepEqual(d.funnel.map((f) => f.n), [3, 2, 1, 1, 1]);

    assert.equal(d.engaged.length, 1);
    const e = d.engaged[0];
    assert.equal(e.location, 'Pune, Maharashtra, IN');
    assert.equal(e.network, 'Bharti Airtel');
    assert.equal(e.network_kind, 'isp');
    assert.equal(e.ref, 'acme-recruiter');
    assert.equal(e.max_scroll_pct, 72);
    assert.equal(e.clicks[0].kind, 'resume');
    assert.equal(e.high_intent, true);

    assert.deepEqual(d.locations.map((l) => [l.location, l.engaged, l.sessions]), [
      ['Pune, Maharashtra, IN', 1, 1],
      ['Bengaluru, Karnataka, IN', 0, 1],
    ]);
    assert.deepEqual(d.countries.map((c) => [c.country, c.engaged, c.sessions]), [['IN', 1, 2]]);
    assert.deepEqual(d.refs.map((r) => [r.ref, r.sessions, r.engaged, r.clicks]), [['acme-recruiter', 1, 1, 1]]);
    assert.equal(d.daily.length, 7);
    assert.equal(d.daily.at(-1).engaged + d.daily.at(-1).not_engaged, 2);
    assert.equal(d.daily.at(-1).automated, 1);
    assert.equal(d.automated[0].bot_name, 'Likely automated browser (cloud-hosted)');
    assert.equal(d.automated[0].as_org, 'Google LLC');
    assert.equal(d.pages[0].page_path, '/pranavbhadane.github.io/');
  });

  test('unknown ranges fall back to 7 days', async () => {
    const env = makeEnv({ DASHBOARD_PASSWORD: PASSWORD });
    const d = await (await call(env, dashRequest('/api/dashboard?days=365', { password: PASSWORD }))).json();
    assert.equal(d.days, 7);
    assert.equal(d.kpis.human_sessions, 0);
  });
});

describe('standalone dashboard Worker (portfolio-visitor-dashboard)', () => {
  const req = (path, password, method = 'GET') => {
    const r = dashRequest(path, { password });
    return new Request(r.url, { method, headers: r.headers });
  };

  test('serves the dashboard at / and /dashboard, and the API, behind the same auth', async () => {
    const env = makeEnv({ DASHBOARD_PASSWORD: PASSWORD });
    assert.equal((await dashboardWorker.fetch(req('/'), env)).status, 401);
    const page = await dashboardWorker.fetch(req('/', PASSWORD), env);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /<title>Portfolio engagement<\/title>/);
    assert.equal((await dashboardWorker.fetch(req('/dashboard', PASSWORD), env)).status, 200);
    const api = await dashboardWorker.fetch(req('/api/dashboard?days=30', PASSWORD), env);
    assert.equal((await api.json()).days, 30);
  });

  test('does not accept tracking events or other routes', async () => {
    const env = makeEnv({ DASHBOARD_PASSWORD: PASSWORD });
    assert.equal((await dashboardWorker.fetch(req('/track', PASSWORD, 'POST'), env)).status, 405);
    assert.equal((await dashboardWorker.fetch(req('/track', PASSWORD), env)).status, 404);
    const health = await dashboardWorker.fetch(req('/health'), env);
    assert.equal((await health.json()).service, 'portfolio-visitor-dashboard');
  });
});
