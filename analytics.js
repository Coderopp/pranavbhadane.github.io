/*
 * Portfolio analytics client (schema v2, engagement extension v2.1).
 *
 * Sends to the Cloudflare Worker:
 *   page_view   once per page load (with ?ref= attribution, if any)
 *   engaged     once per page, when the visitor gives real input (pointer,
 *               touch, keys) AND reads for 10 s, scrolls past half the page,
 *               or clicks a tracked link. Headless scanners almost never do.
 *   link_click  resume/PDF, email, LinkedIn, GitHub, calendar, case-study and
 *               other outbound links (target host+path only, no query)
 *   page_exit   when the page is hidden: foreground time, active time,
 *               deepest scroll
 * Collects no form data, no cookies, no text content and no fingerprinting
 * attributes. Tracking failures are swallowed so they can never affect the site.
 *
 * Attribution: share links as ...?ref=acme-recruiter. The tag is remembered
 * on this browser for 90 days so later visits are attributed too.
 *
 * Opt out: visit any page with ?analytics=off (re-enable with ?analytics=on).
 * Browsers sending Global Privacy Control or Do Not Track are not tracked.
 */
(function () {
  'use strict';

  var ENDPOINT = 'https://blog-analytics-worker.pranavbhadane279.workers.dev/track';
  var ALLOWED_HOSTS = ['coderopp.github.io'];
  var SESSION_TIMEOUT_MS = 30 * 60 * 1000;
  var REQUEST_TIMEOUT_MS = 5000;
  var MAX_EXIT_EVENTS = 5;
  var KEY_SESSION = 'pa_session';
  var KEY_SEEN = 'pa_seen';
  var KEY_OPTOUT = 'pa_optout';
  var KEY_REF = 'pa_ref';
  var REF_RE = /^[A-Za-z0-9._~-]{1,64}$/;
  var REF_TTL_MS = 90 * 24 * 60 * 60 * 1000;
  var ENGAGED_ACTIVE_MS = 10000;
  var ENGAGED_SCROLL_PCT = 50;
  var IDLE_MS = 30000; // input older than this no longer counts as active
  var TICK_MS = 1000;
  var MAX_CLICK_EVENTS = 20;

  // Guard against double initialisation (script included twice, re-executed).
  if (window.__portfolioAnalytics) return;
  window.__portfolioAnalytics = { version: 2 };

  try {
    main();
  } catch (e) {
    /* never break the page */
  }

  function storage(kind) {
    try {
      var s = window[kind];
      var probe = '__pa_probe';
      s.setItem(probe, '1');
      s.removeItem(probe);
      return s;
    } catch (e) {
      return null;
    }
  }

  function randomId() {
    var c = window.crypto;
    if (!c || !c.getRandomValues) return null;
    if (c.randomUUID) return c.randomUUID();
    var bytes = new Uint8Array(16);
    c.getRandomValues(bytes);
    var hex = '';
    for (var i = 0; i < bytes.length; i++) hex += (bytes[i] + 0x100).toString(16).slice(1);
    return hex;
  }

  function optedOut(local) {
    var param = null;
    try {
      param = new URLSearchParams(window.location.search).get('analytics');
    } catch (e) {}
    if (local && param === 'off') local.setItem(KEY_OPTOUT, '1');
    if (local && param === 'on') local.removeItem(KEY_OPTOUT);
    if (param === 'off') return true;
    if (local && local.getItem(KEY_OPTOUT) === '1') return true;
    if (navigator.globalPrivacyControl === true) return true;
    if (navigator.doNotTrack === '1' || window.doNotTrack === '1') return true;
    return false;
  }

  // Session = one tab, ending after SESSION_TIMEOUT_MS without activity.
  // Without sessionStorage, the session is scoped to this page load.
  function getSession(session, local, now) {
    var record = null;
    if (session) {
      try {
        record = JSON.parse(session.getItem(KEY_SESSION) || 'null');
      } catch (e) {
        record = null;
      }
    }
    var isNew = !record || typeof record.id !== 'string' || now - record.last > SESSION_TIMEOUT_MS;
    if (isNew) {
      var id = randomId();
      if (!id) return null;
      var returning = local ? local.getItem(KEY_SEEN) === '1' : null;
      record = { id: id, returning: returning };
      if (local) local.setItem(KEY_SEEN, '1');
    }
    record.last = now;
    if (session) session.setItem(KEY_SESSION, JSON.stringify(record));
    return { id: record.id, isNew: isNew, returning: record.returning === undefined ? null : record.returning };
  }

  function touchSession(session, now) {
    if (!session) return;
    try {
      var record = JSON.parse(session.getItem(KEY_SESSION) || 'null');
      if (record) {
        record.last = now;
        session.setItem(KEY_SESSION, JSON.stringify(record));
      }
    } catch (e) {}
  }

  // Keep only campaign parameters; drop anything else (and the hash).
  function cleanPageUrl() {
    var u = new URL(window.location.href);
    var kept = new URLSearchParams();
    u.searchParams.forEach(function (value, key) {
      if (/^utm_[a-z]+$/.test(key) || key === 'ref') kept.append(key, value.slice(0, 100));
    });
    var qs = kept.toString();
    return u.origin + u.pathname + (qs ? '?' + qs : '');
  }

  // Referrer origin + path only: query strings can carry personal data.
  function cleanReferrer() {
    if (!document.referrer) return '';
    try {
      var r = new URL(document.referrer);
      if (r.protocol !== 'http:' && r.protocol !== 'https:') return '';
      return (r.origin + r.pathname).slice(0, 1000);
    } catch (e) {
      return '';
    }
  }

  function language() {
    var l = navigator.language || '';
    return /^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8}){0,3}$/.test(l) ? l : undefined;
  }

  function timezone() {
    try {
      var tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      return /^[A-Za-z0-9_+\-/]{1,64}$/.test(tz) ? tz : undefined;
    } catch (e) {
      return undefined;
    }
  }

  // First-touch attribution: ?ref= (or utm_source) on this URL, else a tag
  // remembered from an earlier visit within REF_TTL_MS.
  function attributionRef(local, now) {
    var tag = null;
    try {
      var p = new URLSearchParams(window.location.search);
      tag = p.get('ref') || p.get('utm_source');
    } catch (e) {}
    if (tag && REF_RE.test(tag)) {
      if (local) local.setItem(KEY_REF, JSON.stringify({ ref: tag, at: now }));
      return tag;
    }
    if (!local) return undefined;
    try {
      var rec = JSON.parse(local.getItem(KEY_REF) || 'null');
      if (rec && typeof rec.ref === 'string' && REF_RE.test(rec.ref) && now - rec.at < REF_TTL_MS) return rec.ref;
    } catch (e) {}
    return undefined;
  }

  function touchPoints() {
    var n = navigator.maxTouchPoints;
    return typeof n === 'number' && n >= 0 ? Math.min(Math.floor(n), 64) : undefined;
  }

  function scrollPct() {
    var de = document.documentElement || {};
    var body = document.body || {};
    var full = Math.max(de.scrollHeight || 0, body.scrollHeight || 0);
    var vh = window.innerHeight || de.clientHeight || 0;
    var y = window.pageYOffset || de.scrollTop || 0;
    if (!full || !vh) return 0;
    if (full <= vh) return 100;
    return Math.max(0, Math.min(100, Math.round(((y + vh) / full) * 100)));
  }

  // Which outbound/intent links to report. Returns null for links we ignore
  // (ordinary internal navigation is covered by the next page_view).
  function classifyLink(href) {
    var u;
    try {
      u = new URL(href, window.location.href);
    } catch (e) {
      return null;
    }
    if (u.protocol === 'mailto:') return { kind: 'email', target: 'mailto' };
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    var internal = u.hostname === window.location.hostname;
    var host = u.hostname.replace(/^www\./, '');
    var target = (internal ? u.pathname : host + u.pathname).replace(/\s/g, '').slice(0, 200) || '/';
    if (/\.pdf$/i.test(u.pathname)) return { kind: /resume|cv/i.test(u.pathname) ? 'resume' : 'pdf', target: target };
    if (internal) return /\/case-studies\//.test(u.pathname) ? { kind: 'case_study', target: target } : null;
    if (/(^|\.)linkedin\.com$/.test(host)) return { kind: 'linkedin', target: target };
    if (/(^|\.)github\.com$/.test(host)) return { kind: 'github', target: target };
    if (/(^|\.)(calendly\.com|cal\.com)$/.test(host)) return { kind: 'calendar', target: target };
    return { kind: 'outbound', target: target };
  }

  function send(payload, useBeacon) {
    // text/plain is a CORS-safelisted type: no preflight, and it works with
    // sendBeacon. The Worker parses it as JSON and validates it strictly.
    var body = JSON.stringify(payload);
    if (useBeacon && navigator.sendBeacon) {
      try {
        if (navigator.sendBeacon(ENDPOINT, new Blob([body], { type: 'text/plain' }))) return;
      } catch (e) {}
    }
    if (!window.fetch) return;
    var controller = window.AbortController ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, REQUEST_TIMEOUT_MS) : null;
    try {
      fetch(ENDPOINT, {
        method: 'POST',
        body: body,
        headers: { 'Content-Type': 'text/plain' },
        keepalive: true,
        credentials: 'omit',
        mode: 'cors',
        signal: controller ? controller.signal : undefined
      })
        .catch(function () {})
        .then(function () { if (timer) clearTimeout(timer); });
    } catch (e) {}
  }

  function main() {
    if (ALLOWED_HOSTS.indexOf(window.location.hostname) === -1) return;
    var local = storage('localStorage');
    var session = storage('sessionStorage');
    if (optedOut(local)) return;

    var now = Date.now();
    var s = getSession(session, local, now);
    if (!s) return; // no secure random source: do not track

    var common = {
      v: 2,
      page_url: cleanPageUrl(),
      page_path: window.location.pathname,
      session_id: s.id
    };

    var viewId = randomId();
    var view = {
      v: common.v,
      event_id: viewId,
      event_type: 'page_view',
      timestamp: new Date(now).toISOString(),
      page_url: common.page_url,
      page_path: common.page_path,
      referrer: cleanReferrer(),
      session_id: s.id,
      session_new: s.isNew,
      returning: s.returning,
      screen: window.screen ? window.screen.width + 'x' + window.screen.height : undefined,
      timezone: timezone(),
      language: language(),
      automation: navigator.webdriver === true,
      ref: attributionRef(local, now),
      touch_points: touchPoints()
    };
    send(view, false);

    function base(type, t) {
      return {
        v: common.v,
        event_id: randomId(),
        event_type: type,
        timestamp: new Date(t).toISOString(),
        page_url: common.page_url,
        page_path: common.page_path,
        session_id: common.session_id,
        view_id: viewId
      };
    }

    // ---- engagement: real input, active time, scroll depth -----------------
    var interacted = false;
    var lastInput = 0;
    var activeMs = 0;
    var initialScroll = scrollPct();
    var maxScroll = initialScroll;
    var engagedSent = false;
    var clicksSent = 0;
    var ticker = null;
    var lastTick = 0;

    function maybeEngage(forced) {
      if (engagedSent || !interacted) return;
      var trigger = forced ||
        (activeMs >= ENGAGED_ACTIVE_MS ? 'active_time'
          : maxScroll >= ENGAGED_SCROLL_PCT && maxScroll > initialScroll ? 'scroll' : null);
      if (!trigger) return;
      engagedSent = true;
      var t = Date.now();
      touchSession(session, t);
      var evt = base('engaged', t);
      evt.active_ms = Math.min(Math.round(activeMs), 86400000);
      evt.max_scroll_pct = maxScroll;
      evt.trigger = trigger;
      send(evt, true);
    }

    function tick() {
      var t = Date.now();
      if (document.visibilityState === 'visible' && t - lastInput < IDLE_MS) activeMs += Math.min(t - lastTick, 2 * TICK_MS);
      lastTick = t;
      maybeEngage();
    }
    function startTicker() {
      if (ticker || !window.setInterval || document.visibilityState !== 'visible') return;
      lastTick = Date.now();
      ticker = window.setInterval(tick, TICK_MS);
    }
    function stopTicker() {
      if (!ticker) return;
      tick();
      window.clearInterval(ticker);
      ticker = null;
    }

    // Synthetic events dispatched by scripts have isTrusted === false.
    function onInput(e) {
      if (e && e.isTrusted === false) return;
      interacted = true;
      lastInput = Date.now();
      startTicker();
      maybeEngage();
    }
    function onScroll() {
      var pct = scrollPct();
      if (pct > maxScroll) maxScroll = pct;
      maybeEngage();
    }
    var passive = { passive: true, capture: true };
    ['pointerdown', 'pointermove', 'touchstart', 'keydown', 'wheel'].forEach(function (type) {
      window.addEventListener(type, onInput, passive);
    });
    window.addEventListener('scroll', onScroll, passive);

    document.addEventListener('click', function (e) {
      try {
        if (!e || e.isTrusted === false || clicksSent >= MAX_CLICK_EVENTS) return;
        var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
        if (!a) return;
        var info = classifyLink(a.getAttribute('href'));
        if (!info) return;
        onInput(e);
        maybeEngage('click');
        clicksSent++;
        var evt = base('link_click', Date.now());
        evt.link_kind = info.kind;
        evt.link_target = info.target;
        send(evt, true);
      } catch (err) {}
    }, true);

    // Foreground time on this page, reported when the page is hidden.
    var visibleMs = 0;
    var visibleSince = document.visibilityState === 'visible' ? now : null;
    var exitsSent = 0;
    var lastExitVisible = -1;

    function flushExit() {
      var t = Date.now();
      if (visibleSince !== null) {
        visibleMs += t - visibleSince;
        visibleSince = null;
      }
      if (exitsSent >= MAX_EXIT_EVENTS || visibleMs === lastExitVisible) return;
      exitsSent++;
      lastExitVisible = visibleMs;
      touchSession(session, t);
      var evt = base('page_exit', t);
      evt.visible_ms = Math.min(Math.round(visibleMs), 86400000);
      evt.active_ms = Math.min(Math.round(activeMs), 86400000);
      evt.max_scroll_pct = maxScroll;
      evt.interacted = interacted;
      send(evt, true);
    }

    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') {
        stopTicker();
        flushExit();
      } else {
        if (visibleSince === null) {
          visibleSince = Date.now();
          touchSession(session, visibleSince);
        }
        if (interacted) startTicker();
      }
    });
    window.addEventListener('pagehide', function () {
      stopTicker();
      flushExit();
    });
    window.addEventListener('pageshow', function (e) {
      if (e.persisted && document.visibilityState === 'visible') visibleSince = Date.now();
    });
  }
})();
