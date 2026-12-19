// Dashboard request handling, shared by the analytics Worker (/dashboard)
// and the standalone dashboard Worker (src/dashboard-worker.js).

import { json, text } from '../http.js';
import * as storage from '../storage.js';
import { hashIp } from '../util/ip.js';
import { basicPassword, passwordMatches } from './auth.js';
import { dashboardData, RANGES } from './data.js';
import { dashboardPage } from './page.js';

const log = (level, msg, fields = {}) => console[level](JSON.stringify({ msg, ...fields }));


const DASH_FAIL_LIMIT = 10; // failed sign-ins per IP per 15 min
const DASH_FAIL_WINDOW_S = 15 * 60;

export async function handleDashboard(request, env, cfg, kind, url) {
  if (!cfg.dashboardPassword || !env.DB) return json(404, { error: 'not_found' });
  const now = Date.now();
  const ipHash = (await hashIp(request.headers.get('cf-connecting-ip'), cfg.ipHashSalt)) || 'no-ip';
  if ((await storage.rateLimitCount(env.DB, 'dash_fail', ipHash, DASH_FAIL_WINDOW_S, now)) >= DASH_FAIL_LIMIT) {
    return json(429, { error: 'too_many_attempts' }, { 'Retry-After': String(DASH_FAIL_WINDOW_S) });
  }
  const given = basicPassword(request);
  if (!(await passwordMatches(given, cfg.dashboardPassword))) {
    if (given !== null) {
      await storage.rateLimitHit(env.DB, 'dash_fail', ipHash, DASH_FAIL_LIMIT, DASH_FAIL_WINDOW_S, now);
      log('warn', 'dashboard_auth_failed', { ip_hash: ipHash });
    }
    return text(401, 'Sign in required.\n', { 'WWW-Authenticate': 'Basic realm="Portfolio dashboard", charset="UTF-8"' });
  }

  if (kind === 'api') {
    const days = RANGES[url.searchParams.get('days')] || 7;
    return json(200, await dashboardData(env.DB, { days, now }), { 'Referrer-Policy': 'no-referrer' });
  }
  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
  return new Response(request.method === 'HEAD' ? null : dashboardPage(nonce), {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    },
  });
}

