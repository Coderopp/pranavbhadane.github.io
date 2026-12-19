// Standalone dashboard Worker, deployed as `portfolio-visitor-dashboard`
// (wrangler.dashboard.toml). It serves only the dashboard, bound to the same
// D1 database as the analytics Worker; it never receives tracking events and
// runs no cron.
//
//   GET /, /dashboard   Dashboard page (HTTP Basic, DASHBOARD_PASSWORD secret)
//   GET /api/dashboard  Dashboard JSON (?days=1|7|30|90)
//   GET /health         Liveness check

import { loadConfig, VERSION } from './config.js';
import { handleDashboard } from './dashboard/handler.js';
import { json } from './http.js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const method = request.method.toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') return json(405, { error: 'method_not_allowed' }, { Allow: 'GET, HEAD' });
    try {
      if (url.pathname === '/health') return json(200, { ok: true, service: 'portfolio-visitor-dashboard', version: VERSION });
      const cfg = loadConfig(env);
      if (url.pathname === '/' || url.pathname === '/dashboard') return await handleDashboard(request, env, cfg, 'page', url);
      if (url.pathname === '/api/dashboard') return await handleDashboard(request, env, cfg, 'api', url);
      return json(404, { error: 'not_found' });
    } catch (err) {
      console.error(JSON.stringify({ msg: 'unhandled_error', error: String(err?.stack || err), path: url.pathname }));
      return json(500, { error: 'internal_error' });
    }
  },
};
