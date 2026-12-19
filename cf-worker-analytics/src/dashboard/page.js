// The dashboard page. One self-contained HTML document: inline CSS and JS
// (allowed by a per-request CSP nonce), no third-party requests. It fetches
// /api/dashboard on the same origin; the browser re-sends Basic credentials.
//
// All data is attacker-influenced (User-Agent, ref, paths), so the script only
// ever inserts it with textContent / setAttribute, never innerHTML.

export function dashboardPage(nonce) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<meta name="color-scheme" content="dark light">
<title>Portfolio engagement</title>
<style nonce="${nonce}">${CSS}</style>
</head>
<body>
<div class="viz-root">
  <header class="top">
    <div>
      <h1>Portfolio engagement</h1>
      <p class="sub" id="updated">Loading…</p>
    </div>
    <div class="controls" role="group" aria-label="Time range">
      <button data-days="1">24h</button><button data-days="7" aria-pressed="true">7d</button><button data-days="30">30d</button><button data-days="90">90d</button>
    </div>
  </header>
  <main id="app" aria-live="polite"></main>
  <div id="tip" class="tip" role="tooltip" hidden></div>
</div>
<script nonce="${nonce}">${JS}</script>
</body>
</html>`;
}

const CSS = String.raw`
.viz-root {
  color-scheme: dark;
  --page: #0f1012; --surface-1: #191919; --surface-2: #222326; --border: #2e3034;
  --text-primary: #efefef; --text-secondary: #9c9c9c; --text-tertiary: #767676;
  --series-1: #338ced; --series-2: #e76624; --series-3: #00a888;
  --good: #0aac23; --warn: #d28e05; --focus: #6aabf1;
}
@media (prefers-color-scheme: light) {
  .viz-root {
    color-scheme: light;
    --page: #f5f5f4; --surface-1: #ffffff; --surface-2: #f1f1f0; --border: #e2e2e0;
    --text-primary: #191919; --text-secondary: #666666; --text-tertiary: #8a8a8a;
    --series-1: #257de0; --series-2: #f47230; --series-3: #00b894;
    --good: #008a17; --warn: #b07800; --focus: #257de0;
  }
}
* { box-sizing: border-box; }
html, body { margin: 0; background: var(--page); }
body { font: 15px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; -webkit-text-size-adjust: 100%; }
.viz-root { color: var(--text-primary); background: var(--page); min-height: 100vh; padding: max(16px, env(safe-area-inset-top)) 14px 48px; max-width: 1100px; margin: 0 auto; }
h1 { font-size: 20px; margin: 0; letter-spacing: -0.01em; }
h2 { font-size: 15px; margin: 0 0 2px; }
.sub, .hint { color: var(--text-secondary); font-size: 13px; margin: 2px 0 0; }
.hint { margin-bottom: 12px; }
.top { display: flex; flex-wrap: wrap; gap: 12px; align-items: flex-end; justify-content: space-between; margin-bottom: 14px; }
.controls { display: inline-flex; background: var(--surface-1); border: 1px solid var(--border); border-radius: 10px; padding: 3px; }
.controls button { appearance: none; border: 0; background: none; color: var(--text-secondary); font: inherit; font-size: 14px; padding: 7px 12px; border-radius: 7px; min-width: 44px; min-height: 36px; cursor: pointer; }
.controls button[aria-pressed="true"] { background: var(--surface-2); color: var(--text-primary); font-weight: 600; }
button:focus-visible, summary:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.card { background: var(--surface-1); border: 1px solid var(--border); border-radius: 14px; padding: 14px; margin-bottom: 12px; }
.kpis { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; margin-bottom: 12px; }
@media (min-width: 760px) { .kpis { grid-template-columns: repeat(4, minmax(0, 1fr)); } .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; } .grid2 > .card { margin-bottom: 0; } .grid2 { margin-bottom: 12px; } }
.kpi { background: var(--surface-1); border: 1px solid var(--border); border-radius: 14px; padding: 12px 14px; }
.kpi .label { color: var(--text-secondary); font-size: 12.5px; }
.kpi .value { font-size: 28px; font-weight: 650; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; margin-top: 2px; }
.kpi .foot { color: var(--text-tertiary); font-size: 12px; }
.kpi.hero .value { color: var(--text-primary); }
.kpi.hero { border-color: color-mix(in oklab, var(--series-1) 55%, var(--border)); }
.banner { font-size: 13px; color: var(--text-secondary); margin: -2px 0 12px; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.swatch { display: inline-block; width: 10px; height: 10px; border-radius: 3px; vertical-align: -1px; margin-right: 5px; }
.legend { display: flex; gap: 14px; flex-wrap: wrap; font-size: 12.5px; color: var(--text-secondary); margin: 6px 0 4px; }
svg text { fill: var(--text-secondary); font-size: 11.5px; font-family: inherit; }
svg .val { fill: var(--text-primary); font-weight: 600; font-variant-numeric: tabular-nums; }
svg .grid { stroke: var(--border); stroke-width: 1; }
svg .hit { fill: transparent; cursor: default; }
.funnel-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px 10px; align-items: baseline; margin: 10px 0 0; }
.funnel-row .name { font-size: 13.5px; }
.funnel-row .num { font-variant-numeric: tabular-nums; font-weight: 600; font-size: 14px; text-align: right; }
.funnel-row .num small { color: var(--text-secondary); font-weight: 400; margin-left: 6px; }
.funnel-row .bar { grid-column: 1 / -1; height: 10px; background: var(--surface-2); border-radius: 4px; overflow: hidden; }
.funnel-row .bar span { display: block; height: 100%; background: var(--series-1); border-radius: 4px; min-width: 2px; }
.funnel-row .note { grid-column: 1 / -1; color: var(--text-tertiary); font-size: 12px; }
.visitor { border-top: 1px solid var(--border); padding: 12px 0; }
.visitor:first-of-type { border-top: 0; padding-top: 4px; }
.vhead { display: flex; justify-content: space-between; gap: 10px; align-items: baseline; }
.vloc { font-weight: 600; font-size: 15px; }
.vtime { color: var(--text-secondary); font-size: 12.5px; white-space: nowrap; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 7px; }
.chip { font-size: 12px; padding: 2px 8px; border-radius: 999px; background: var(--surface-2); color: var(--text-secondary); border: 1px solid var(--border); white-space: nowrap; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
.chip.ref { color: var(--text-primary); border-color: color-mix(in oklab, var(--series-1) 60%, var(--border)); }
.chip.intent { color: var(--text-primary); border-color: color-mix(in oklab, var(--good) 65%, var(--border)); }
.chip.cloud { color: var(--text-primary); border-color: color-mix(in oklab, var(--warn) 65%, var(--border)); }
.metrics { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin-top: 9px; }
.metric .k { color: var(--text-tertiary); font-size: 11.5px; }
.metric .v { font-variant-numeric: tabular-nums; font-weight: 600; }
.depth { height: 6px; background: var(--surface-2); border-radius: 4px; margin-top: 4px; overflow: hidden; }
.depth span { display: block; height: 100%; background: var(--series-1); border-radius: 4px; }
.path { color: var(--text-secondary); font-size: 12.5px; margin-top: 7px; overflow-wrap: anywhere; }
.empty { color: var(--text-secondary); font-size: 14px; padding: 8px 0; }
.empty b { color: var(--text-primary); }
.tablewrap { overflow-x: auto; margin: 4px -14px -6px; padding: 0 14px; }
table { border-collapse: collapse; width: 100%; font-size: 13px; }
th { text-align: left; color: var(--text-secondary); font-weight: 500; font-size: 12px; padding: 6px 8px 6px 0; border-bottom: 1px solid var(--border); white-space: nowrap; }
td { padding: 8px 8px 8px 0; border-bottom: 1px solid var(--border); vertical-align: top; }
td.n, th.n { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
tr:last-child td { border-bottom: 0; }
.muted { color: var(--text-tertiary); }
.rate { display: inline-block; min-width: 34px; }
details { margin-top: 4px; }
summary { cursor: pointer; color: var(--text-secondary); font-size: 13.5px; padding: 6px 0; }
.tip { position: fixed; z-index: 10; pointer-events: none; background: var(--surface-2); color: var(--text-primary); border: 1px solid var(--border); border-radius: 8px; padding: 7px 9px; font-size: 12.5px; box-shadow: 0 6px 20px rgba(0,0,0,.25); max-width: 260px; white-space: pre-line; }
.cbar { display: grid; grid-template-columns: 64px minmax(0, 1fr) 54px; gap: 10px; align-items: center; padding: 6px 0; }
.cname { font-size: 13.5px; white-space: nowrap; }
.ctrack { display: flex; gap: 2px; height: 12px; }
.ctrack .seg { display: block; height: 100%; border-radius: 4px; min-width: 3px; }
.cnum { text-align: right; font-size: 13px; color: var(--text-secondary); font-variant-numeric: tabular-nums; }
.cnum b { color: var(--text-primary); }
.loc { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; gap: 14px; align-items: center; padding: 10px 0; border-top: 1px solid var(--border); }
.loc:first-child { border-top: 0; }
.lname { font-weight: 600; font-size: 14px; display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
.lmeta { color: var(--text-secondary); font-size: 12px; margin-top: 2px; overflow-wrap: anywhere; }
.lstat { text-align: right; min-width: 58px; }
.lstat .v { font-weight: 600; font-variant-numeric: tabular-nums; }
.lstat .k { color: var(--text-tertiary); font-size: 11px; }
.err { color: var(--text-primary); background: var(--surface-1); border: 1px solid var(--border); border-radius: 14px; padding: 14px; }
`;

const JS = String.raw`
(function () {
  'use strict';
  var app = document.getElementById('app');
  var tip = document.getElementById('tip');
  var updated = document.getElementById('updated');
  var days = 7;
  try { var saved = localStorage.getItem('dash_days'); if (saved && ['1','7','30','90'].indexOf(saved) !== -1) days = Number(saved); } catch (e) {}
  var NS = 'http://www.w3.org/2000/svg';
  var IST = 330 * 60000;

  function h(tag, attrs) {
    var el = document.createElement(tag);
    if (attrs) for (var k in attrs) {
      if (attrs[k] === null || attrs[k] === undefined || attrs[k] === false) continue;
      if (k === 'text') el.textContent = attrs[k]; else if (k === 'class') el.className = attrs[k]; else if (k === 'style') el.style.cssText = attrs[k]; else el.setAttribute(k, attrs[k]);
    }
    for (var i = 2; i < arguments.length; i++) add(el, arguments[i]);
    return el;
  }
  function add(el, c) {
    if (c === null || c === undefined || c === false) return;
    if (Array.isArray(c)) { c.forEach(function (x) { add(el, x); }); return; }
    el.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
  }
  function s(tag, attrs) {
    var el = document.createElementNS(NS, tag);
    for (var k in attrs || {}) if (attrs[k] !== null && attrs[k] !== undefined) el.setAttribute(k, attrs[k]);
    return el;
  }

  // ---------------------------------------------------------------- formatting
  function dur(ms) {
    if (ms === null || ms === undefined) return '–';
    var sec = Math.round(ms / 1000);
    if (sec < 60) return sec + 's';
    var m = Math.floor(sec / 60);
    return m < 60 ? m + 'm ' + (sec % 60) + 's' : Math.floor(m / 60) + 'h ' + (m % 60) + 'm';
  }
  function pct(x) { return Math.round(x * 100) + '%'; }
  function ist(iso) {
    var d = new Date(Date.parse(iso) + IST);
    var mon = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getUTCMonth()];
    return d.getUTCDate() + ' ' + mon + ', ' + String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0') + ' IST';
  }
  function ago(iso) {
    var m = Math.round((Date.now() - Date.parse(iso)) / 60000);
    if (m < 1) return 'just now';
    if (m < 60) return m + ' min ago';
    var hr = Math.round(m / 60);
    if (hr < 48) return hr + ' h ago';
    return Math.round(hr / 24) + ' d ago';
  }
  function flag(cc) {
    if (!cc || !/^[A-Z]{2}$/.test(cc)) return '';
    return String.fromCodePoint(0x1F1E6 + cc.charCodeAt(0) - 65, 0x1F1E6 + cc.charCodeAt(1) - 65) + ' ';
  }
  function shortPath(p) {
    if (!p) return '';
    var x = String(p).replace(/^\/pranavbhadane\.github\.io/, '') || '/';
    x = x.replace(/^\/case-studies\//, 'case: ').replace(/\.html$/, '');
    return x === '/' ? 'home' : x;
  }
  var TRIGGER = { active_time: '10 s+ active reading', scroll: 'scrolled past half', click: 'clicked a link' };
  var KIND = { resume: 'Resume', pdf: 'PDF', email: 'Email', linkedin: 'LinkedIn', github: 'GitHub', calendar: 'Calendar', case_study: 'Case study', outbound: 'Outbound' };

  // ------------------------------------------------------------------- tooltip
  function bindTip(el, text) {
    function show(e) {
      tip.textContent = text;
      tip.hidden = false;
      var p = e.touches ? e.touches[0] : e;
      var x = Math.min(p.clientX + 12, window.innerWidth - tip.offsetWidth - 8);
      var y = p.clientY - tip.offsetHeight - 12;
      tip.style.left = Math.max(8, x) + 'px';
      tip.style.top = (y < 8 ? p.clientY + 16 : y) + 'px';
    }
    el.addEventListener('pointerenter', show);
    el.addEventListener('pointermove', show);
    el.addEventListener('pointerleave', function () { tip.hidden = true; });
    el.addEventListener('touchstart', show, { passive: true });
  }
  document.addEventListener('scroll', function () { tip.hidden = true; }, { passive: true });

  // -------------------------------------------------------------------- pieces
  function card(title, hint) {
    var c = h('section', { class: 'card' }, h('h2', { text: title }), hint ? h('p', { class: 'hint', text: hint }) : null);
    for (var i = 2; i < arguments.length; i++) add(c, arguments[i]);
    return c;
  }
  function kpi(label, value, foot, hero) {
    return h('div', { class: 'kpi' + (hero ? ' hero' : '') }, h('div', { class: 'label', text: label }), h('div', { class: 'value', text: value }), foot ? h('div', { class: 'foot', text: foot }) : null);
  }
  function table(cols, rows) {
    var thead = h('tr', null, cols.map(function (c) { return h('th', { class: c.n ? 'n' : null, scope: 'col', text: c.label }); }));
    var body = rows.map(function (r) {
      return h('tr', null, cols.map(function (c) { var v = c.get(r); return h('td', { class: c.n ? 'n' : null }, v); }));
    });
    return h('div', { class: 'tablewrap' }, h('table', null, h('thead', null, thead), h('tbody', null, body)));
  }
  function networkChip(kind, name) {
    if (kind === 'cloud') return h('span', { class: 'chip cloud', title: 'Cloud / hosting network: likely a VPN, proxy or scanner', text: 'Cloud network' + (name ? ' · ' + name : '') });
    return name ? h('span', { class: 'chip', text: name }) : null;
  }

  // ------------------------------------------------------------------- funnel
  function funnel(stages) {
    var top = Math.max(1, stages[0].n);
    return stages.map(function (st, i) {
      var prev = i ? stages[i - 1].n : null;
      var conv = prev ? ' ' + pct(st.n / prev) + ' of previous' : '';
      var row = h('div', { class: 'funnel-row' },
        h('div', { class: 'name', text: st.stage }),
        h('div', { class: 'num' }, String(st.n), i ? h('small', { text: prev ? pct(st.n / prev) : '–' }) : null),
        h('div', { class: 'bar' }, h('span', { style: 'width:' + Math.max(0.5, (st.n / top) * 100) + '%' })),
        h('div', { class: 'note', text: st.note }));
      bindTip(row, st.stage + ': ' + st.n + conv);
      return row;
    });
  }

  // ------------------------------------------------- stacked daily bar chart
  var SERIES = [
    { key: 'engaged', label: 'Engaged', color: 'var(--series-1)' },
    { key: 'not_engaged', label: 'Browsed, not engaged', color: 'var(--series-2)' },
    { key: 'automated', label: 'Automated (filtered)', color: 'var(--series-3)' }
  ];
  function legend(series) {
    return h('div', { class: 'legend' }, series.map(function (x) {
      return h('span', null, h('span', { class: 'swatch', style: 'background:' + x.color }), x.label);
    }));
  }
  function niceMax(v) {
    if (v <= 4) return 4;
    var p = Math.pow(10, Math.floor(Math.log10(v)));
    var m = [1, 2, 2.5, 5, 10].find(function (k) { return k * p >= v; });
    return m * p;
  }
  function topRoundedRect(x, y, w, hgt, r) {
    r = Math.min(r, w / 2, hgt);
    return 'M' + x + ',' + (y + hgt) + 'V' + (y + r) + 'Q' + x + ',' + y + ' ' + (x + r) + ',' + y + 'H' + (x + w - r) + 'Q' + (x + w) + ',' + y + ' ' + (x + w) + ',' + (y + r) + 'V' + (y + hgt) + 'Z';
  }
  function dailyChart(daily) {
    var W = Math.max(280, Math.round(app.clientWidth - 30)), H = 190, padL = 28, padB = 22, padT = 8;
    var plotW = W - padL - 4, plotH = H - padB - padT;
    var max = niceMax(Math.max.apply(null, daily.map(function (d) { return d.engaged + d.not_engaged + d.automated; }).concat([1])));
    var svg = s('svg', { viewBox: '0 0 ' + W + ' ' + H, width: '100%', height: H, role: 'img', 'aria-label': 'Sessions per day by type' });
    [0, 0.5, 1].forEach(function (f) {
      var y = padT + plotH - f * plotH;
      svg.appendChild(s('line', { class: 'grid', x1: padL, x2: W - 4, y1: y, y2: y }));
      var t = s('text', { x: padL - 6, y: y + 4, 'text-anchor': 'end' }); t.textContent = String(Math.round(max * f)); svg.appendChild(t);
    });
    var slot = plotW / daily.length;
    var bw = Math.max(3, Math.min(28, slot * 0.62));
    var labelEvery = Math.ceil(daily.length / Math.max(3, Math.floor(plotW / 48)));
    daily.forEach(function (d, i) {
      var x = padL + i * slot + (slot - bw) / 2;
      var y = padT + plotH;
      var segs = SERIES.filter(function (sr) { return d[sr.key] > 0; });
      segs.forEach(function (sr, j) {
        var hgt = (d[sr.key] / max) * plotH;
        var gap = j < segs.length - 1 ? 2 : 0;
        y -= hgt;
        var el = j === segs.length - 1
          ? s('path', { d: topRoundedRect(x, y, bw, Math.max(hgt - gap, 1), 4), fill: sr.color })
          : s('rect', { x: x, y: y + gap, width: bw, height: Math.max(hgt - gap, 1), fill: sr.color });
        svg.appendChild(el);
      });
      if (i % labelEvery === 0 || i === daily.length - 1) {
        var t = s('text', { x: x + bw / 2, y: H - 6, 'text-anchor': 'middle' });
        t.textContent = d.day.slice(8) + '/' + d.day.slice(5, 7);
        svg.appendChild(t);
      }
      var hit = s('rect', { class: 'hit', x: padL + i * slot, y: padT, width: slot, height: plotH });
      bindTip(hit, d.day + '\nEngaged: ' + d.engaged + '\nBrowsed, not engaged: ' + d.not_engaged + '\nAutomated (filtered): ' + d.automated);
      svg.appendChild(hit);
    });
    return h('div', null, legend(SERIES), svg);
  }

  // ------------------------------------------------ country engagement bars
  function countryBars(countries) {
    if (!countries.length) return h('p', { class: 'empty', text: 'No human-candidate sessions in this range.' });
    var max = Math.max.apply(null, countries.map(function (c) { return c.sessions; }));
    return h('div', null, legend(SERIES.slice(0, 2)), countries.map(function (c) {
      var name = c.country === '??' ? 'Unknown' : c.country;
      var other = c.sessions - c.engaged;
      var row = h('div', { class: 'cbar' },
        h('div', { class: 'cname', text: flag(c.country) + name }),
        h('div', { class: 'ctrack' },
          c.engaged ? h('span', { class: 'seg', style: 'width:' + (c.engaged / max) * 100 + '%;background:var(--series-1)' }) : null,
          other ? h('span', { class: 'seg', style: 'width:' + (other / max) * 100 + '%;background:var(--series-2)' }) : null),
        h('div', { class: 'cnum' }, h('b', { text: String(c.engaged) }), ' / ' + c.sessions));
      bindTip(row, name + '\nEngaged: ' + c.engaged + ' of ' + c.sessions + ' (' + pct(c.engaged_rate) + ')\nResume/contact clicks: ' + c.high_intent + (c.median_active_ms !== null ? '\nMedian active time (engaged): ' + dur(c.median_active_ms) : ''));
      return row;
    }), h('p', { class: 'sub', text: 'Engaged / all human-candidate sessions.' }));
  }

  // --------------------------------------------------------- visitor card
  function visitor(v) {
    var chips = [];
    if (v.ref) chips.push(h('span', { class: 'chip ref', text: 'ref: ' + v.ref }));
    else if (v.referrer_domain) chips.push(h('span', { class: 'chip', text: 'via ' + v.referrer_domain }));
    else chips.push(h('span', { class: 'chip', text: 'untagged link' }));
    chips.push(networkChip(v.network_kind, v.network));
    if (v.is_returning) chips.push(h('span', { class: 'chip', text: 'returning browser' }));
    var seen = {};
    v.clicks.forEach(function (c) {
      var key = c.kind + c.target; if (seen[key]) return; seen[key] = 1;
      var hi = ['resume', 'email', 'linkedin', 'calendar'].indexOf(c.kind) !== -1;
      chips.push(h('span', { class: 'chip' + (hi ? ' intent' : ''), title: c.target, text: (KIND[c.kind] || c.kind) + (c.kind === 'case_study' ? ': ' + shortPath(c.target).replace('case: ', '') : '') }));
    });
    return h('article', { class: 'visitor' },
      h('div', { class: 'vhead' },
        h('div', { class: 'vloc', text: flag(v.country) + v.location }),
        h('div', { class: 'vtime', title: ist(v.first_seen_at), text: ago(v.engaged_at || v.first_seen_at) })),
      h('div', { class: 'chips' }, chips),
      h('div', { class: 'metrics' },
        h('div', { class: 'metric' }, h('div', { class: 'k', text: 'Active time' }), h('div', { class: 'v', text: dur(v.active_ms) })),
        h('div', { class: 'metric' }, h('div', { class: 'k', text: 'Deepest scroll' }), h('div', { class: 'v', text: v.max_scroll_pct + '%' }), h('div', { class: 'depth' }, h('span', { style: 'width:' + v.max_scroll_pct + '%' }))),
        h('div', { class: 'metric' }, h('div', { class: 'k', text: 'Pages' }), h('div', { class: 'v', text: String(v.page_views) }))),
      h('div', { class: 'path', text: v.pages.map(shortPath).join(' → ') + (v.engage_trigger ? '  ·  engaged: ' + (TRIGGER[v.engage_trigger] || v.engage_trigger) : '') }),
      h('div', { class: 'path', text: ist(v.first_seen_at) + ' · ' + [v.browser, v.os, v.device].filter(Boolean).join(' / ') }));
  }

  // -------------------------------------------------------------- render
  function render(d) {
    var k = d.kpis;
    app.textContent = '';
    updated.textContent = 'Last ' + (d.days === 1 ? '24 hours' : d.days + ' days') + ' · updated ' + ist(d.generated_at) + (d.truncated ? ' · showing the latest 1000 sessions' : '');

    add(app, h('div', { class: 'kpis' },
      kpi('Engaged visitors', String(k.engaged_sessions), k.engaged_sessions ? pct(k.engaged_rate) + ' of human sessions' : 'real input + reading', true),
      kpi('Resume / contact clicks', String(k.high_intent_sessions), 'sessions'),
      kpi('Median active time', dur(k.median_engaged_active_ms), 'engaged sessions'),
      kpi('Human-candidate sessions', String(k.human_sessions), k.tagged_sessions + ' with a ref tag')));
    add(app, h('p', { class: 'banner' },
      h('span', null, h('span', { class: 'swatch', style: 'background:var(--series-3)' }), k.automated_sessions + ' automated sessions filtered out (' + pct(k.automated_share) + ' of browser traffic)'),
      k.endpoint_probes ? h('span', { class: 'muted', text: '· ' + k.endpoint_probes + ' direct endpoint probes' }) : null));

    var engagedCard = card('Engaged visitors', 'Sessions with real input plus 10 s of active reading, a half-page scroll or a tracked click. Newest first.');
    if (d.engaged.length) add(engagedCard, d.engaged.map(visitor));
    else add(engagedCard, h('p', { class: 'empty' }, h('b', { text: 'No engaged visitors yet in this range. ' }), 'Share tagged links like ?ref=company-name so the first one tells you whose link it was.'));
    add(app, engagedCard);

    add(app, h('div', { class: 'grid2' },
      card('Funnel', 'From any browser that ran the page script to a resume or contact click.', funnel(d.funnel)),
      card('Engagement by country', 'Human-candidate sessions only. Cloud-network sessions are flagged in the next card.', countryBars(d.countries))));

    add(app, card('Where engagement comes from', 'Cloudflare IP geolocation, city-level. Rows on a cloud network are usually VPNs, proxies or scanners, not people in that city.',
      d.locations.length ? h('div', { class: 'locs' }, d.locations.map(function (r) {
        var place = [r.location.split(', ')[0], r.country].filter(Boolean).join(', ');
        var meta = [r.network_kind === 'cloud' ? null : r.networks.join(', '), r.refs.length ? 'ref: ' + r.refs.join(', ') : null, r.high_intent ? r.high_intent + ' resume/contact' : null].filter(Boolean).join(' · ');
        return h('div', { class: 'loc' },
          h('div', { class: 'lmain' },
            h('div', { class: 'lname' }, flag(r.country) + place, r.network_kind === 'cloud' ? h('span', { class: 'chip cloud', text: 'Cloud' }) : null),
            meta ? h('div', { class: 'lmeta', text: meta }) : null),
          h('div', { class: 'lstat' }, h('div', { class: 'v', text: r.engaged + '/' + r.sessions }), h('div', { class: 'k', text: 'engaged' })),
          h('div', { class: 'lstat' }, h('div', { class: 'v', text: dur(r.median_active_ms) }), h('div', { class: 'k', text: 'median active' })));
      })) : h('p', { class: 'empty', text: 'No human-candidate sessions in this range.' })));

    add(app, card('Sessions per day (IST)', 'Automated sessions are counted so you can see spikes, but never alert you.', dailyChart(d.daily),
      h('details', null, h('summary', { text: 'Show as table' }), table([
        { label: 'Day', get: function (r) { return r.day; } },
        { label: 'Engaged', n: true, get: function (r) { return String(r.engaged); } },
        { label: 'Browsed', n: true, get: function (r) { return String(r.not_engaged); } },
        { label: 'Automated', n: true, get: function (r) { return String(r.automated); } }
      ], d.daily.slice().reverse()))));

    add(app, h('div', { class: 'grid2' },
      card('Ref tags', 'Which shared link produced which visits.', d.refs.length ? table([
        { label: 'Ref', get: function (r) { return h('span', { class: 'chip ref', text: r.ref }); } },
        { label: 'Sessions', n: true, get: function (r) { return String(r.sessions); } },
        { label: 'Engaged', n: true, get: function (r) { return String(r.engaged); } },
        { label: 'Clicks', n: true, get: function (r) { return String(r.clicks); } },
        { label: 'Last seen', get: function (r) { return h('span', { class: 'muted', text: ago(r.last_seen_at) }); } }
      ], d.refs) : h('p', { class: 'empty', text: 'No tagged visits yet. Append ?ref=<name> to every link you share.' })),
      card('Pages', 'Human-candidate page views. Scroll and active time come from page_exit / engaged events.', d.pages.length ? table([
        { label: 'Page', get: function (r) { return shortPath(r.page_path); } },
        { label: 'Views', n: true, get: function (r) { return String(r.views); } },
        { label: 'With input', n: true, get: function (r) { return String(r.interacted); } },
        { label: 'Avg active', n: true, get: function (r) { return dur(r.avg_active_ms); } },
        { label: 'Avg scroll', n: true, get: function (r) { return r.avg_scroll_pct + '%'; } }
      ], d.pages) : h('p', { class: 'empty', text: 'No page views in this range.' }))));

    add(app, card('Other sessions', null,
      h('details', null, h('summary', { text: 'Browsed without engaging (' + d.recent.length + ' latest)' }),
        d.recent.length ? table([
          { label: 'When', get: function (r) { return h('span', { title: ist(r.first_seen_at), text: ago(r.first_seen_at) }); } },
          { label: 'Location', get: function (r) { return flag(r.country) + r.location; } },
          { label: 'Network', get: function (r) { return r.network_kind === 'cloud' ? h('span', { class: 'chip cloud', text: 'Cloud' + (r.network ? ' · ' + r.network : '') }) : (r.network || '–'); } },
          { label: 'Ref', get: function (r) { return r.ref || '–'; } },
          { label: 'Pages', get: function (r) { return r.pages.map(shortPath).join(' → '); } },
          { label: 'Device', get: function (r) { return [r.browser, r.os].filter(Boolean).join(' / '); } }
        ], d.recent) : h('p', { class: 'empty', text: 'None.' })),
      h('details', null, h('summary', { text: 'Automated traffic, grouped (' + d.automated.length + ' groups)' }),
        d.automated.length ? table([
          { label: 'Client', get: function (r) { return r.bot_name; } },
          { label: 'Network', get: function (r) { return flag(r.country) + r.as_org; } },
          { label: 'Sessions', n: true, get: function (r) { return String(r.sessions); } },
          { label: 'Last', get: function (r) { return h('span', { class: 'muted', text: ago(r.last_at) }); } }
        ], d.automated) : h('p', { class: 'empty', text: 'None.' }))));
  }

  function load() {
    document.querySelectorAll('.controls button').forEach(function (b) { b.setAttribute('aria-pressed', String(Number(b.dataset.days) === days)); });
    updated.textContent = 'Loading…';
    fetch('/api/dashboard?days=' + days, { credentials: 'same-origin', headers: { Accept: 'application/json' } })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(render)
      .catch(function (e) {
        app.textContent = '';
        add(app, h('div', { class: 'err', text: 'Could not load data (' + e.message + '). Reload the page to sign in again.' }));
        updated.textContent = '';
      });
  }
  document.querySelectorAll('.controls button').forEach(function (b) {
    b.addEventListener('click', function () {
      days = Number(b.dataset.days);
      try { localStorage.setItem('dash_days', String(days)); } catch (e) {}
      load();
    });
  });
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') load(); });
  load();
})();
`;
