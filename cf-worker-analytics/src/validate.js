// Strict validation of tracking payloads (schema v2, produced by analytics.js).
// Anything not described here is rejected, so malformed or legacy requests can
// never become events or notifications.

export const EVENT_TYPES = ['page_view', 'page_exit', 'engaged', 'link_click'];

// Kinds of link click analytics.js reports. Internal page-to-page navigation is
// not a click event (the next page_view covers it), except case studies.
export const LINK_KINDS = ['resume', 'pdf', 'email', 'linkedin', 'github', 'calendar', 'case_study', 'outbound'];
export const ENGAGE_TRIGGERS = ['active_time', 'scroll', 'click'];

const ID_RE = /^[A-Za-z0-9_-]{16,64}$/;
const TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const PATH_RE = /^\/[^\s\u0000-\u001f\u007f]{0,511}$/;
const SCREEN_RE = /^\d{2,5}x\d{2,5}$/;
const TZ_RE = /^[A-Za-z0-9_+\-/]{1,64}$/;
const LANG_RE = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{1,8}){0,3}$/;
const MAX_URL = 1024;
const MAX_SKEW_MS = 365 * 24 * 60 * 60 * 1000;
const MAX_VISIBLE_MS = 24 * 60 * 60 * 1000;
// Attribution tag from ?ref= (or utm_source): short, URL-safe, no personal data.
export const REF_RE = /^[A-Za-z0-9._~-]{1,64}$/;
const LINK_TARGET_RE = /^[^\s\u0000-\u001f\u007f]{1,200}$/;
const VIEW_EVENTS = ['page_exit', 'engaged', 'link_click'];

const ALLOWED_KEYS = new Set([
  'v', 'event_id', 'event_type', 'timestamp', 'page_url', 'page_path', 'referrer',
  'session_id', 'session_new', 'returning', 'screen', 'timezone', 'language',
  'visible_ms', 'view_id', 'automation',
  // v2.1 engagement fields (all optional for older cached clients)
  'ref', 'touch_points', 'active_ms', 'max_scroll_pct', 'interacted', 'trigger',
  'link_kind', 'link_target',
]);

const isInt = (min, max) => (v) => Number.isInteger(v) && v >= min && v <= max;

function httpUrl(value) {
  if (typeof value !== 'string' || value.length > MAX_URL) return null;
  try {
    const u = new URL(value);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u : null;
  } catch {
    return null;
  }
}

function optional(body, key, test, errors, message) {
  if (body[key] === undefined || body[key] === null) return;
  if (!test(body[key])) errors.push(message || `invalid ${key}`);
}

/**
 * @returns {{ ok: true, event: object } | { ok: false, errors: string[] }}
 */
export function validateEvent(body, { now = Date.now() } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, errors: ['payload must be a JSON object'] };
  }
  const errors = [];

  for (const key of Object.keys(body)) {
    if (!ALLOWED_KEYS.has(key)) errors.push(`unexpected field ${key}`);
  }
  if (body.v !== 2) errors.push('unsupported schema version (expected v=2)');
  if (typeof body.event_id !== 'string' || !ID_RE.test(body.event_id)) errors.push('invalid event_id');
  if (!EVENT_TYPES.includes(body.event_type)) errors.push('invalid event_type');
  if (typeof body.session_id !== 'string' || !ID_RE.test(body.session_id)) errors.push('invalid session_id');

  let clientMs = null;
  if (typeof body.timestamp !== 'string' || !TS_RE.test(body.timestamp)) {
    errors.push('invalid timestamp (expected ISO-8601 UTC)');
  } else {
    clientMs = Date.parse(body.timestamp);
    if (Number.isNaN(clientMs)) errors.push('invalid timestamp (expected ISO-8601 UTC)');
    else if (Math.abs(now - clientMs) > MAX_SKEW_MS) errors.push('timestamp out of range');
  }

  if (typeof body.page_path !== 'string' || !PATH_RE.test(body.page_path)) errors.push('invalid page_path');
  const pageUrl = httpUrl(body.page_url);
  if (!pageUrl) errors.push('invalid page_url');
  else if (typeof body.page_path === 'string' && pageUrl.pathname !== body.page_path) errors.push('page_url does not match page_path');

  if (body.referrer !== undefined && body.referrer !== '' && body.referrer !== null && !httpUrl(body.referrer)) {
    errors.push('invalid referrer');
  }

  optional(body, 'session_new', (v) => typeof v === 'boolean', errors);
  optional(body, 'returning', (v) => typeof v === 'boolean', errors);
  optional(body, 'automation', (v) => typeof v === 'boolean', errors);
  optional(body, 'screen', (v) => typeof v === 'string' && SCREEN_RE.test(v), errors);
  optional(body, 'timezone', (v) => typeof v === 'string' && TZ_RE.test(v), errors);
  optional(body, 'language', (v) => typeof v === 'string' && LANG_RE.test(v), errors);

  const type = body.event_type;
  if (VIEW_EVENTS.includes(type)) {
    if (typeof body.view_id !== 'string' || !ID_RE.test(body.view_id)) errors.push('invalid view_id');
  } else if (body.view_id !== undefined) {
    errors.push(`view_id not allowed on ${type}`);
  }
  if (type === 'page_exit') {
    if (!isInt(0, MAX_VISIBLE_MS)(body.visible_ms)) errors.push('invalid visible_ms');
  } else if (body.visible_ms !== undefined) {
    errors.push('visible_ms only allowed on page_exit');
  }

  // Fields that belong to one event type only.
  const only = { ref: ['page_view'], touch_points: ['page_view'], trigger: ['engaged'], link_kind: ['link_click'], link_target: ['link_click'], interacted: ['page_exit'] };
  for (const [key, types] of Object.entries(only)) {
    if (body[key] !== undefined && body[key] !== null && !types.includes(type)) errors.push(`${key} only allowed on ${types.join('/')}`);
  }
  for (const key of ['active_ms', 'max_scroll_pct']) {
    if (body[key] !== undefined && body[key] !== null && !['page_exit', 'engaged'].includes(type)) errors.push(`${key} only allowed on page_exit/engaged`);
  }

  optional(body, 'ref', (v) => typeof v === 'string' && REF_RE.test(v), errors);
  optional(body, 'touch_points', isInt(0, 64), errors);
  optional(body, 'interacted', (v) => typeof v === 'boolean', errors);
  optional(body, 'active_ms', isInt(0, MAX_VISIBLE_MS), errors);
  optional(body, 'max_scroll_pct', isInt(0, 100), errors);
  if (type === 'engaged') {
    if (!isInt(0, MAX_VISIBLE_MS)(body.active_ms)) errors.push('invalid active_ms');
    if (!isInt(0, 100)(body.max_scroll_pct)) errors.push('invalid max_scroll_pct');
    if (!ENGAGE_TRIGGERS.includes(body.trigger)) errors.push('invalid trigger');
  }
  if (type === 'link_click') {
    if (!LINK_KINDS.includes(body.link_kind)) errors.push('invalid link_kind');
    if (typeof body.link_target !== 'string' || !LINK_TARGET_RE.test(body.link_target)) errors.push('invalid link_target');
  }

  if (errors.length) return { ok: false, errors };

  let referrerDomain = null;
  if (body.referrer) referrerDomain = new URL(body.referrer).hostname;

  // Attribution: explicit ref (analytics.js also sends a remembered first-touch
  // ref), else ?ref= / ?utm_source= on the page URL itself.
  let ref = null;
  if (type === 'page_view') {
    const fromUrl = pageUrl.searchParams.get('ref') || pageUrl.searchParams.get('utm_source');
    ref = body.ref || (fromUrl && REF_RE.test(fromUrl) ? fromUrl : null);
  }

  return {
    ok: true,
    event: {
      event_id: body.event_id,
      event_type: body.event_type,
      timestamp: new Date(clientMs).toISOString(),
      clock_skew_ms: now - clientMs,
      page_url: pageUrl.toString(),
      page_origin: pageUrl.origin,
      page_path: body.page_path,
      referrer: body.referrer || '',
      referrer_domain: referrerDomain,
      session_id: body.session_id,
      session_new: body.session_new === true,
      returning: typeof body.returning === 'boolean' ? body.returning : null,
      screen: body.screen || null,
      timezone: body.timezone || null,
      language: body.language || null,
      visible_ms: type === 'page_exit' ? body.visible_ms : null,
      view_id: VIEW_EVENTS.includes(type) ? body.view_id : null,
      automation: body.automation === true,
      ref,
      touch_points: Number.isInteger(body.touch_points) ? body.touch_points : null,
      active_ms: Number.isInteger(body.active_ms) ? body.active_ms : null,
      max_scroll_pct: Number.isInteger(body.max_scroll_pct) ? body.max_scroll_pct : null,
      interacted: typeof body.interacted === 'boolean' ? body.interacted : null,
      trigger: type === 'engaged' ? body.trigger : null,
      link_kind: type === 'link_click' ? body.link_kind : null,
      link_target: type === 'link_click' ? body.link_target : null,
    },
  };
}

/**
 * Read a request body up to `limit` bytes without buffering anything larger.
 * @returns {Promise<{ ok: true, text: string } | { ok: false, reason: 'too_large' }>}
 */
export async function readBodyLimited(request, limit) {
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > limit) return { ok: false, reason: 'too_large' };
  if (!request.body) return { ok: true, text: '' };
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel().catch(() => {});
      return { ok: false, reason: 'too_large' };
    }
    chunks.push(value);
  }
  const buf = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    buf.set(c, offset);
    offset += c.byteLength;
  }
  return { ok: true, text: new TextDecoder().decode(buf) };
}

export function isAcceptedContentType(value) {
  const type = (value || '').split(';')[0].trim().toLowerCase();
  return type === 'application/json' || type === 'text/plain';
}
