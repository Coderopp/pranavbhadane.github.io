// Runs the real ../../analytics.js in a stubbed browser environment and checks
// that what it sends passes the Worker's own validator.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, test } from 'node:test';
import vm from 'node:vm';
import { validateEvent } from '../src/validate.js';

const SOURCE = readFileSync(fileURLToPath(new URL('../../analytics.js', import.meta.url)), 'utf8');

function memoryStorage(initial = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => {
      data[k] = String(v);
    },
    removeItem: (k) => {
      delete data[k];
    },
  };
}

function browser({ href = 'https://coderopp.github.io/pranavbhadane.github.io/career.html?utm_source=linkedin&email=x@y.z#top', referrer = 'https://www.linkedin.com/feed/?trk=abc', session = memoryStorage(), local = memoryStorage(), navigatorExtra = {}, noSessionStorage = false, fetchImpl, pageHeight = 4000 } = {}) {
  const sent = [];
  const listeners = {};
  const url = new URL(href);
  // Fake clock + interval timers so active-time accounting is deterministic.
  const clock = { now: Date.UTC(2026, 11, 19, 10, 0, 0) };
  const intervals = new Map();
  let nextTimer = 1;
  class FakeDate extends Date {
    constructor(...args) {
      super(...(args.length ? args : [clock.now]));
    }
    static now() {
      return clock.now;
    }
  }
  const doc = {
    referrer,
    visibilityState: 'visible',
    documentElement: { scrollHeight: pageHeight, clientHeight: 800, scrollTop: 0 },
    body: { scrollHeight: pageHeight },
    addEventListener: (type, fn) => {
      (listeners[type] ||= []).push(fn);
    },
  };
  const win = {
    location: { href, hostname: url.hostname, pathname: url.pathname, search: url.search },
    screen: { width: 1440, height: 900 },
    innerHeight: 800,
    pageYOffset: 0,
    setInterval: (fn) => {
      const id = nextTimer++;
      intervals.set(id, fn);
      return id;
    },
    clearInterval: (id) => intervals.delete(id),
    crypto: globalThis.crypto,
    AbortController,
    addEventListener: (type, fn) => {
      (listeners[type] ||= []).push(fn);
    },
    fetch:
      fetchImpl ||
      ((endpoint, init) => {
        sent.push({ endpoint, init, body: JSON.parse(init.body), via: 'fetch' });
        return Promise.resolve(new Response('{}', { status: 202 }));
      }),
  };
  if (!noSessionStorage) win.sessionStorage = session;
  else Object.defineProperty(win, 'sessionStorage', { get() { throw new Error('SecurityError'); } });
  win.localStorage = local;
  const nav = {
    language: 'en-IN',
    webdriver: false,
    sendBeacon: (endpoint, blob) => {
      blob.text().then((t) => sent.push({ endpoint, body: JSON.parse(t), via: 'beacon', type: blob.type }));
      return true;
    },
    ...navigatorExtra,
  };
  const context = { window: win, document: doc, navigator: nav, fetch: win.fetch, AbortController, URL, URLSearchParams, Blob, Intl, JSON, Date: FakeDate, Math, setTimeout, clearTimeout, Uint8Array, Response };
  win.window = win;
  vm.createContext(context);
  return {
    sent,
    run: () => vm.runInContext(SOURCE, context),
    fire: (type, event = {}) => (listeners[type] || []).forEach((fn) => fn(event)),
    hide: () => {
      doc.visibilityState = 'hidden';
      (listeners.visibilitychange || []).forEach((fn) => fn());
    },
    session,
    local,
    /** Advance the fake clock, running interval timers once per second. */
    advance(ms) {
      for (let t = 0; t < ms; t += 1000) {
        clock.now += 1000;
        for (const fn of [...intervals.values()]) fn();
      }
    },
    input: (type = 'pointermove', isTrusted = true) => (listeners[type] || []).forEach((fn) => fn({ type, isTrusted })),
    scrollTo(y) {
      win.pageYOffset = y;
      (listeners.scroll || []).forEach((fn) => fn({ isTrusted: true }));
    },
    click(href, isTrusted = true) {
      const anchor = { getAttribute: (k) => (k === 'href' ? href : null) };
      (listeners.click || []).forEach((fn) => fn({ isTrusted, target: { closest: () => anchor } }));
    },
    timers: intervals,
  };
}

const flush = () => new Promise((r) => setTimeout(r, 10));

describe('analytics.js', () => {
  test('sends one valid page_view via POST text/plain, with sanitised URLs', () => {
    const b = browser();
    b.run();
    assert.equal(b.sent.length, 1);
    const { endpoint, init, body } = b.sent[0];
    assert.match(endpoint, /\/track$/);
    assert.equal(init.method, 'POST');
    assert.equal(init.headers['Content-Type'], 'text/plain');
    assert.equal(init.credentials, 'omit');
    assert.equal(body.event_type, 'page_view');
    assert.equal(body.page_url, 'https://coderopp.github.io/pranavbhadane.github.io/career.html?utm_source=linkedin');
    assert.equal(body.referrer, 'https://www.linkedin.com/feed/');
    assert.equal(body.session_new, true);
    assert.equal(body.returning, false);
    const v = validateEvent(body);
    assert.ok(v.ok, JSON.stringify(v.errors));
  });

  test('double initialisation sends only one page_view', () => {
    const b = browser();
    b.run();
    b.run();
    assert.equal(b.sent.length, 1);
  });

  test('page_exit via sendBeacon is valid and references the page_view', async () => {
    const b = browser();
    b.run();
    b.hide();
    await flush();
    const exit = b.sent.find((s) => s.body.event_type === 'page_exit');
    assert.ok(exit);
    assert.equal(exit.via, 'beacon');
    assert.equal(exit.type, 'text/plain');
    assert.equal(exit.body.view_id, b.sent[0].body.event_id);
    assert.ok(validateEvent(exit.body).ok, JSON.stringify(validateEvent(exit.body).errors));
    b.fire('pagehide');
    await flush();
    assert.equal(b.sent.filter((s) => s.body.event_type === 'page_exit').length, 1, 'no duplicate exit for unchanged time');
  });

  test('session is reused across page loads, then expires after 30 min idle', () => {
    const session = memoryStorage();
    const local = memoryStorage();
    const a = browser({ session, local });
    a.run();
    const b = browser({ session, local, href: 'https://coderopp.github.io/pranavbhadane.github.io/decks.html' });
    b.run();
    assert.equal(a.sent[0].body.session_id, b.sent[0].body.session_id);
    assert.equal(b.sent[0].body.session_new, false);

    const record = JSON.parse(session.getItem('pa_session'));
    record.last -= 31 * 60 * 1000;
    session.setItem('pa_session', JSON.stringify(record));
    const c = browser({ session, local });
    c.run();
    assert.notEqual(c.sent[0].body.session_id, a.sent[0].body.session_id);
    assert.equal(c.sent[0].body.session_new, true);
    assert.equal(c.sent[0].body.returning, true, 'returning browser after the first session');
  });

  test('works without sessionStorage (page-scoped session)', () => {
    const b = browser({ noSessionStorage: true });
    b.run();
    assert.equal(b.sent.length, 1);
    assert.ok(validateEvent(b.sent[0].body).ok);
  });

  test('does not track on other hosts (local dev, forks)', () => {
    const b = browser({ href: 'http://localhost:8000/index.html' });
    b.run();
    assert.equal(b.sent.length, 0);
  });

  test('opt-out: ?analytics=off persists, GPC and DNT are honoured', () => {
    const local = memoryStorage();
    const a = browser({ local, href: 'https://coderopp.github.io/pranavbhadane.github.io/?analytics=off' });
    a.run();
    assert.equal(a.sent.length, 0);
    const b = browser({ local });
    b.run();
    assert.equal(b.sent.length, 0, 'opt-out remembered');
    const c = browser({ navigatorExtra: { globalPrivacyControl: true } });
    c.run();
    assert.equal(c.sent.length, 0);
    const d = browser({ navigatorExtra: { doNotTrack: '1' } });
    d.run();
    assert.equal(d.sent.length, 0);
  });

  test('reports navigator.webdriver for automation detection', () => {
    const b = browser({ navigatorExtra: { webdriver: true } });
    b.run();
    assert.equal(b.sent[0].body.automation, true);
  });

  test('network failure or a throwing fetch never throws into the page', async () => {
    const rejecting = browser({ fetchImpl: () => Promise.reject(new TypeError('Failed to fetch')) });
    assert.doesNotThrow(() => rejecting.run());
    const throwing = browser({ fetchImpl: () => { throw new Error('boom'); } });
    assert.doesNotThrow(() => throwing.run());
    await flush();
  });
});

describe('analytics.js engagement (v2.1)', () => {
  const ofType = (b, type) => b.sent.filter((x) => x.body.event_type === type).map((x) => x.body);
  const valid = (body) => {
    const v = validateEvent(body);
    assert.ok(v.ok, JSON.stringify(v.errors));
    return v.event;
  };

  test('?ref= is sent, remembered for later visits, and touch points are reported', () => {
    const local = memoryStorage();
    const a = browser({ local, href: 'https://coderopp.github.io/pranavbhadane.github.io/?ref=acme-recruiter', navigatorExtra: { maxTouchPoints: 5 } });
    a.run();
    assert.equal(a.sent[0].body.ref, 'acme-recruiter');
    assert.equal(a.sent[0].body.touch_points, 5);
    valid(a.sent[0].body);
    const b = browser({ local, href: 'https://coderopp.github.io/pranavbhadane.github.io/decks.html' });
    b.run();
    assert.equal(b.sent[0].body.ref, 'acme-recruiter', 'first-touch ref remembered');
    const c = browser({ href: 'https://coderopp.github.io/pranavbhadane.github.io/?ref=bad%20tag!' });
    c.run();
    assert.equal(c.sent[0].body.ref, undefined, 'invalid tag dropped');
  });

  test('a page left open with no input never sends engaged and starts no timer', async () => {
    const b = browser();
    b.run();
    b.advance(60000);
    b.scrollTo(3500); // programmatic scroll without input
    b.input('pointermove', false); // synthetic event from a script
    await flush();
    assert.equal(ofType(b, 'engaged').length, 0);
    assert.equal(b.timers.size, 0);
    b.hide();
    await flush();
    const exit = ofType(b, 'page_exit')[0];
    assert.equal(exit.interacted, false);
    assert.equal(exit.active_ms, 0);
    valid(exit);
  });

  test('real input plus 10 s of activity sends exactly one engaged (active_time)', async () => {
    const b = browser();
    b.run();
    for (let i = 0; i < 12; i++) {
      b.input('pointermove');
      b.advance(1000);
    }
    await flush();
    const engaged = ofType(b, 'engaged');
    assert.equal(engaged.length, 1);
    assert.equal(engaged[0].trigger, 'active_time');
    assert.ok(engaged[0].active_ms >= 10000);
    assert.equal(engaged[0].view_id, b.sent[0].body.event_id);
    valid(engaged[0]);
  });

  test('idle time does not count as active', async () => {
    const b = browser();
    b.run();
    b.input('keydown');
    b.advance(60000); // only the first 30 s after input count
    b.hide();
    await flush();
    const exit = ofType(b, 'page_exit')[0];
    assert.ok(exit.active_ms <= 31000 && exit.active_ms >= 29000, String(exit.active_ms));
  });

  test('input plus scrolling past half the page sends engaged (scroll)', async () => {
    const b = browser();
    b.run();
    b.input('wheel');
    b.scrollTo(1600); // (1600 + 800) / 4000 = 60%
    await flush();
    const engaged = ofType(b, 'engaged');
    assert.equal(engaged.length, 1);
    assert.equal(engaged[0].trigger, 'scroll');
    assert.equal(engaged[0].max_scroll_pct, 60);
  });

  test('tracked link clicks send link_click (and engaged); ordinary internal links do not', async () => {
    const b = browser({ href: 'https://coderopp.github.io/pranavbhadane.github.io/' });
    b.run();
    b.click('assets/pdfs/Resume-Pranav.pdf');
    b.click('mailto:someone@example.com');
    b.click('https://www.linkedin.com/in/pranav-bhadane-iitkgp/?trk=x');
    b.click('https://github.com/Coderopp');
    b.click('case-studies/flipkart-2025-strategy.html');
    b.click('decks.html');
    b.click('assets/pdfs/Resume-Pranav.pdf', false); // synthetic click
    await flush();
    const clicks = ofType(b, 'link_click');
    assert.deepEqual(clicks.map((c) => [c.link_kind, c.link_target]), [
      ['resume', '/pranavbhadane.github.io/assets/pdfs/Resume-Pranav.pdf'],
      ['email', 'mailto'],
      ['linkedin', 'linkedin.com/in/pranav-bhadane-iitkgp/'],
      ['github', 'github.com/Coderopp'],
      ['case_study', '/pranavbhadane.github.io/case-studies/flipkart-2025-strategy.html'],
    ]);
    clicks.forEach(valid);
    const engaged = ofType(b, 'engaged');
    assert.equal(engaged.length, 1);
    assert.equal(engaged[0].trigger, 'click');
  });

  test('page_exit carries scroll depth and active time', async () => {
    const b = browser();
    b.run();
    b.input('touchstart');
    b.scrollTo(3200);
    b.advance(5000);
    b.hide();
    await flush();
    const exit = ofType(b, 'page_exit')[0];
    assert.equal(exit.interacted, true);
    assert.equal(exit.max_scroll_pct, 100);
    assert.ok(exit.active_ms >= 5000);
    assert.equal(b.timers.size, 0, 'timer stops when hidden');
    valid(exit);
  });
});
