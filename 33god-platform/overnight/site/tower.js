/* G33Tower: the building companion. A small tower that is carried down the page beside the words, lights up with what the
   visitor has read, and hands over to the page's closing building at the end. Plain JS, no libraries, no colour of its own: the
   look is the .tw rules in front.css (tokens from accents.css), the module only draws geometry, keeps state and flies.

   The module never learns a section id. The page hands it a list of floors and the two places the tower flies between:

     var tw = G33Tower.create({
       floors: [{ id, target, label, accent, kind, units? }, ...],   id: any string; target: a section element or its id;
                                                                      label: the row in the floor list; accent: a colour token
                                                                      name ('--acc-gateway'); kind: one authored effect (below);
                                                                      units: for 'fill', the elements that each light one floor
       labels:  { nav, open, hint, tip, list, lit, notYet },   all the words; open (the button's name) and hint (the chip) take {lit} and
                                                                {of}; tip is the line shown once, the first time it lands
       key:     'front.tower',                      sessionStorage key for what has been lit ('' = no memory)
       after:   headerElement,                      the tower's <nav> is inserted right after it (DOM order = tab order)
       end:     footerElement,                      once this rises into the corner the tower hides (nothing of it sits on the footer)
       origin:  { el: svg, box: [x, y, w, h] },     where it lifts off from: that box, in the svg's own viewBox units
       dock:    { el: svg, box: [x, y, w, h] },     where it hands over to: the closing building's body
       header:  function () { return px },          height of any fixed header (the hero counts as gone behind it)
       onState: function (snapshot) {}              called whenever what is lit changes (the page draws it in its own building)
     });
     tw.measure({ free: px })   the room left of the content column, read by the page's own layout pass; the tower floats
                                only if it fits (112, 84 or 56px wide, the widest that fits, else not at all) and stands one
                                gutter's width from the column, never nearer the edge than 24, 16 or 10px
     tw.place()                 re-reads where origin and dock sit on the page (call it wherever the page re-measures)
     tw.rect()                  the viewport rect it covers right now, or null when it is not on screen (Crank avoids it)
     tw.snapshot()              { cells: { 'f,c': { f, c, t, a } }, reached, lit, of, landed, power, awning, you, acc }
     tw.lightYou()              the visitor's own window, on both buildings
     tw.stats()                 { state, size, fits, lit, of, flying, queued }

   Effects (kind): crane lowers the thirteenth floor onto the roof; power lights the basement with a breaker flicker; wave lights
   one floor left to right like a waveform; shop lights the ground-floor shopfront and unfurls its awning; spark lights one
   never-lit window with a single spark; dawn lights a window and warms the plate's sky while that section is on screen; fill
   lights one floor per unit, top down; lift lights the lift shaft bottom to top. The "you" window is never lit by a floor.

   Like sky.js: geometry is read when the page measures (never per frame), a frame of flight is arithmetic on scrollY, nothing
   animates in a hidden tab, and under prefers-reduced-motion every state is simply shown. Every storage call is in a try. */
(function () {
  'use strict';
  if (window.G33Tower) return;

  var NS = 'http://www.w3.org/2000/svg';
  var flat = false, mq = null;
  try { mq = matchMedia('(prefers-reduced-motion: reduce)'); flat = mq.matches; } catch (e) { flat = false; }
  if (mq && mq.addEventListener) mq.addEventListener('change', function (e) { flat = e.matches; });

  /* the drawing, in its own units: a 56 x 144 plate, a 34 x 96 body of 12 floors x 4 windows, a crane beside it */
  var W = 56, H = 144, BX = 6, BY = 26, BW = 34, BH = 96, ROWS = 12, COLS = 4;
  var SIZES = [112, 84, 56];     /* widest first: whole multiples of the units keep every edge on a pixel */
  var MINL = { 112: 24, 84: 16, 56: 10 };   /* the least room at its left; the bottom margin is always MARGIN */
  var MARGIN = 16, FLIGHT = 600, GAP = 1100, STEP = 110, TIP = 3200;
  var LOBBY = [[11, 2], [10, 1], [10, 2], [9, 0], [8, 2], [6, 0]];
  var WAVE_ROW = 4, SPARK = [7, 2], DAWN = [9, 2], SHOP = [[11, 0], [11, 1]], SHAFT = 3, WAVE_A = [0.62, 1, 0.78, 0.92];
  /* where each effect rings once when it plays: x, y, w, h in drawing units, and how far the ring grows across and down */
  var PING = { crane: [6, 18, 34, 8, 1.6, 1.6], power: [10, 133, 20, 4, 1.6, 1.6], wave: [7, 59, 32, 6, 1.5, 1.6], shop: [6, 113, 34, 10, 1.5, 1.4],
    spark: [23, 83, 8, 6, 1.6, 1.6], dawn: [23, 99, 8, 6, 1.6, 1.6], lift: [31, 27, 8, 94, 2.2, 1.06], fill: [6, 26, 34, 96, 1.3, 1.08] };
  var STARS = [[3, 4, 1], [12, 2, 2], [30, 3, 1], [37, 11, 1], [2, 17, 2], [43, 18, 1], [53, 34, 2], [49, 52, 1], [3, 72, 1], [51, 78, 2], [52, 100, 1], [2, 106, 2], [42, 64, 1]];
  var uidN = 0;

  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function smooth(a, b, t) { var x = clamp((t - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); }
  var EN = 1 - Math.pow(2, -5.5);
  function ease(t) { return t >= 1 ? 1 : (1 - Math.pow(2, -5.5 * t)) / EN; }   /* exponential ease-out, scaled so it lands exactly on 1 */
  function inOut(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
  function rng(seed) { return function () { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }; }
  function fillIn(s, o) { return String(s).replace(/\{(\w+)\}/g, function (m, k) { return o[k] != null ? o[k] : m; }); }
  function mk(name, attrs, parent) {
    var e = document.createElementNS(NS, name);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function h(tag, cls, parent) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (parent) parent.appendChild(e);
    return e;
  }
  function wx(c) { return 8 + 8 * c; }
  function wy(f) { return 28 + 8 * f; }
  function key(f, c) { return f * COLS + c; }

  /* The cells a floor lights, and how: token t, alpha a, delay d (ms), and for a fill the step (the unit that lights it). Every
     window belongs to one kind or to the lobby, so a snapshot is a plain union and no effect can undo another's. */
  var OWNED = (function () {
    var o = {}, f, c;
    for (c = 0; c < COLS; c++) o[key(WAVE_ROW, c)] = 1;
    for (f = 0; f < ROWS; f++) o[key(f, SHAFT)] = 1;
    SHOP.forEach(function (p) { o[key(p[0], p[1])] = 1; });
    o[key(SPARK[0], SPARK[1])] = 1; o[key(DAWN[0], DAWN[1])] = 1;
    LOBBY.forEach(function (p) { o[key(p[0], p[1])] = 1; });
    return o;
  })();

  function cellsOf(kind, acc, steps) {
    var out = [], f, c, i = 0;
    if (kind === 'wave') for (c = 0; c < COLS; c++) out.push({ f: WAVE_ROW, c: c, t: acc, a: WAVE_A[c], d: c * 90 });
    else if (kind === 'shop') SHOP.forEach(function (p, j) { out.push({ f: p[0], c: p[1], t: acc, a: 0.95, d: j * 140 }); });
    else if (kind === 'spark') out.push({ f: SPARK[0], c: SPARK[1], t: acc, a: 1, d: 0 });
    else if (kind === 'dawn') out.push({ f: DAWN[0], c: DAWN[1], t: acc, a: 1, d: 0 });
    else if (kind === 'lift') for (f = ROWS - 1; f >= 0; f--) { if (f !== WAVE_ROW) out.push({ f: f, c: SHAFT, t: acc, a: 0.92, d: i++ * 55 }); }
    else if (kind === 'fill') {
      var r = rng(5);
      for (f = 0; f < ROWS; f++) for (c = 0; c < COLS; c++) {
        var a = 0.62 + r() * 0.3;
        if (OWNED[key(f, c)]) continue;
        out.push({ f: f, c: c, t: acc, a: a, d: c * 40, step: Math.min(steps - 1, Math.floor(f * steps / ROWS)) });
      }
    }
    return out;
  }

  /* ---------- the drawing ---------- */
  function draw(uid, kindOf) {
    var s = mk('svg', { 'class': 'tw-svg', viewBox: '0 0 ' + W + ' ' + H, 'aria-hidden': 'true', focusable: 'false' });
    var defs = mk('defs', {}, s), i, f, c;
    mk('rect', { width: W, height: H, rx: 6, 'shape-rendering': 'geometricPrecision' }, mk('clipPath', { id: uid + '-plate' }, defs));
    mk('rect', { y: 8, width: W, height: H }, mk('clipPath', { id: uid + '-jib' }, defs));
    mk('rect', { width: W, height: 122 }, mk('clipPath', { id: uid + '-sky' }, defs));
    var gr = mk('linearGradient', { id: uid + '-dawn', x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
    [[0, '--dawn-1'], [0.62, '--dawn-2'], [1, '--dawn-3']].forEach(function (q) { mk('stop', { offset: q[0], style: 'stop-color:var(' + q[1] + ')' }, gr); });

    /* the plate: sky, a few static stars, the dawn that comes and goes, the street, the earth and the power room under it */
    var aux = mk('g', { 'class': 'tw-aux' }, s), pl = mk('g', { 'clip-path': 'url(#' + uid + '-plate)', 'shape-rendering': 'geometricPrecision' }, aux);
    mk('rect', { width: W, height: H, fill: 'var(--tower-sky)' }, pl);
    mk('rect', { 'class': 'tw-dawn', width: W, height: 122, fill: 'url(#' + uid + '-dawn)' }, pl);
    var st = mk('g', { 'class': 'tw-stars', fill: 'var(--tower-star)' }, pl);
    STARS.forEach(function (q) { mk('rect', { x: q[0], y: q[1], width: q[2], height: q[2], opacity: q[2] > 1 ? 0.9 : 0.6 }, st); });
    mk('circle', { 'class': 'tw-sun', cx: 49, cy: 119, r: 5, fill: 'var(--dawn-sun)' }, mk('g', { 'clip-path': 'url(#' + uid + '-sky)' }, pl));
    mk('rect', { x: 0, y: 122, width: W, height: 22, fill: 'var(--tower-earth)' }, pl);
    mk('rect', { x: 0, y: 122, width: W, height: 6, fill: 'var(--tower-road)' }, pl);
    mk('rect', { x: 0, y: 122, width: W, height: 1, fill: 'var(--facade-edge)' }, pl);
    mk('rect', { x: 2, y: 130, width: 52, height: 10, fill: 'var(--facade)', stroke: 'var(--facade-edge)', 'vector-effect': 'non-scaling-stroke' }, pl);
    mk('rect', { 'data-kind': 'power', x: 10, y: 133, width: 20, height: 4, fill: 'var(--window-dark)' }, pl);
    [36, 40, 44].forEach(function (x) { mk('rect', { x: x, y: 133, width: 2, height: 4, fill: 'var(--facade-edge)' }, pl); });
    mk('rect', { 'class': 'tw-pl', 'data-kind': 'power', x: 10, y: 133, width: 20, height: 4 }, pl);
    /* a pair of headlights and the beam in front of them, at street level: all a car needs to be one at this size */
    var car = mk('g', { 'class': 'tw-car' }, pl);
    mk('rect', { x: 7, y: 124, width: 10, height: 2, fill: 'var(--dawn-sun)', opacity: 0.35 }, car);
    mk('rect', { x: 0, y: 124, width: 2, height: 2, fill: 'var(--window-lit)' }, car);
    mk('rect', { x: 4, y: 124, width: 2, height: 2, fill: 'var(--window-lit)' }, car);

    /* the crane, and on its hook the thirteenth floor with the one window that is yours */
    var cr = mk('g', { stroke: 'var(--g33-line-strong)', fill: 'none', 'vector-effect': 'non-scaling-stroke' }, aux);
    mk('path', { d: 'M46 122V8M50 122V8', 'vector-effect': 'non-scaling-stroke' }, cr);
    mk('path', { d: 'M46 114l4-8-4-8 4-8-4-8 4-8-4-8 4-8-4-8 4-8-4-8', 'vector-effect': 'non-scaling-stroke', opacity: 0.6 }, cr);
    mk('path', { d: 'M12 6H52M12 8H46M46 6l2-4 2 4', 'vector-effect': 'non-scaling-stroke' }, cr);
    mk('rect', { x: 51, y: 5, width: 3, height: 4, fill: 'var(--g33-line-strong)', stroke: 'none' }, aux);
    var hang = mk('g', { 'class': 'tw-hang' }, mk('g', { 'clip-path': 'url(#' + uid + '-jib)' }, aux));
    mk('path', { d: 'M22 -40V10', stroke: 'var(--g33-line-strong)', 'vector-effect': 'non-scaling-stroke', fill: 'none' }, hang);
    mk('path', { d: 'M22 10L8 13M22 10L38 13', stroke: 'var(--window-you)', 'vector-effect': 'non-scaling-stroke', fill: 'none' }, hang);
    mk('rect', { x: 21, y: 9, width: 2, height: 2, fill: 'var(--window-you)' }, hang);
    var deck = mk('g', { 'class': 'tw-deck' }, hang);
    mk('rect', { 'data-kind': 'crane', x: BX, y: 12, width: BW, height: 8, fill: 'var(--facade)', stroke: 'var(--window-you)', 'vector-effect': 'non-scaling-stroke' }, deck);
    [8, 16].forEach(function (x) { mk('rect', { x: x, y: 14, width: 6, height: 4, fill: 'var(--window-lit)', opacity: 0.85 }, deck); });
    mk('rect', { 'class': 'tw-halo', x: 22, y: 13, width: 16, height: 6, fill: 'var(--window-you)' }, deck);
    mk('rect', { 'class': 'tw-you', x: 24, y: 14, width: 12, height: 4, fill: 'var(--window-dark)', stroke: 'var(--window-you)', 'vector-effect': 'non-scaling-stroke' }, deck);

    /* the body: twelve floors of four windows. A window is a dark pane with a lit one over it, so lighting is opacity only. */
    var body = mk('g', { 'class': 'tw-body' }, s), els = [];
    mk('rect', { x: BX, y: BY, width: BW, height: BH, fill: 'var(--facade)', stroke: 'var(--facade-edge)', 'vector-effect': 'non-scaling-stroke' }, body);
    for (f = 0; f < ROWS; f++) for (c = 0; c < COLS; c++) {
      var kd = kindOf[key(f, c)], b0 = mk('rect', { x: wx(c), y: wy(f), width: 6, height: 4, fill: 'var(--window-dark)' }, body);
      els[key(f, c)] = mk('rect', { 'class': 'tw-l', x: wx(c), y: wy(f), width: 6, height: 4 }, body);
      if (kd) { b0.setAttribute('data-kind', kd); els[key(f, c)].setAttribute('data-kind', kd); }
    }
    mk('rect', { 'class': 'tw-seam', x: BX, y: BY - 1, width: BW, height: 2 }, body);
    var awn = mk('g', { 'class': 'tw-awn' }, body);
    for (i = 0; i < 5; i++) mk('rect', { x: BX + i * 4, y: 113, width: 4, height: 2, fill: i % 2 ? 'var(--window-lit)' : 'var(--awn)' }, awn);
    var sp = mk('g', { 'class': 'tw-spark' }, body);
    mk('path', { 'class': 'tw-glint', d: 'M27 80v12M21 86h12', stroke: 'var(--spk)', 'vector-effect': 'non-scaling-stroke', fill: 'none' }, sp);
    [[-9, -9], [10, -8], [-11, 3], [12, 4], [-3, -13], [4, -12]].forEach(function (q, j) {
      mk('rect', { 'class': 'tw-sp', x: 26, y: 85, width: 2, height: 2, fill: 'var(--spk)', style: '--dx:' + q[0] + 'px;--dy:' + q[1] + 'px;--n:' + j }, sp);
    });
    mk('rect', { x: 0.5, y: 0.5, width: W - 1, height: H - 1, rx: 5.5, fill: 'none', stroke: 'var(--tower-ring)', 'vector-effect': 'non-scaling-stroke', 'shape-rendering': 'geometricPrecision' }, aux);
    /* one ring a kind, over the part it lights: it grows and fades once when that effect plays (transform and opacity only) */
    var pg = mk('g', { 'class': 'tw-pings' }, s), pings = {};
    Object.keys(PING).forEach(function (k) {
      var q = PING[k];
      pings[k] = mk('rect', { 'class': 'tw-ping', x: q[0], y: q[1], width: q[2], height: q[3], rx: 1, 'vector-effect': 'non-scaling-stroke', style: '--px:' + q[4] + ';--py:' + q[5] }, pg);
    });
    return { svg: s, els: els, aux: aux, pings: pings };
  }

  function create(o) {
    o = o || {};
    var uid = 'tw' + (++uidN), L = o.labels || {};
    var floors = (o.floors || []).map(function (f) {
      var units = f.kind === 'fill' && f.units && f.units.length ? f.units : null;
      return { id: f.id, label: f.label, accent: f.accent, kind: f.kind, target: f.target, units: units, steps: units ? units.length : 1, seen: [] };
    });
    var plan = {};
    floors.forEach(function (f) { plan[f.id] = { kind: f.kind, cells: cellsOf(f.kind, f.accent, f.steps) }; });

    /* ---- what has been lit: the whole state, and the one place it is saved ---- */
    var st = { r: {}, u: {}, you: false }, applied = {}, queued = {}, present = {};
    var pk = o.key || '';
    function save() {
      if (!pk) return;
      var r = [], u = {};
      floors.forEach(function (f) { if (count(f) > 0) { r.push(f.id); if (f.steps > 1) u[f.id] = st.u[f.id]; } });
      try { sessionStorage.setItem(pk, JSON.stringify({ r: r, u: u })); } catch (e) { /* private window: it lasts until the page does */ }
    }
    function load() {
      if (!pk) return;
      var raw = null, d = null;
      try { raw = sessionStorage.getItem(pk); } catch (e) { raw = null; }
      try { d = raw ? JSON.parse(raw) : null; } catch (e) { d = null; }
      if (!d || !Array.isArray(d.r)) return;
      floors.forEach(function (f) {
        if (d.r.indexOf(f.id) < 0) return;
        if (f.steps > 1) {
          var n = clamp(Math.floor(+(d.u && d.u[f.id]) || 0), 0, f.steps);
          st.u[f.id] = n;
          for (var i = 0; i < n; i++) f.seen[i] = true;
        } else st.r[f.id] = true;
      });
    }
    function count(f) { return f.steps > 1 ? (st.u[f.id] || 0) : (st.r[f.id] ? 1 : 0); }
    function nlit() { return floors.filter(function (f) { return count(f) > 0; }).length; }

    /* ---- the snapshot: a pure function of the state, drawn identically by the tower and by the page's own building ---- */
    function snapshot() {
      var cells = {}, s = { cells: cells, reached: [], lit: 0, of: floors.length, landed: false, power: false, awning: false, you: st.you, acc: {} };
      LOBBY.forEach(function (p) { cells[p[0] + ',' + p[1]] = { f: p[0], c: p[1], t: '--window-lit', a: 0.82 }; });
      floors.forEach(function (f) {
        var k = count(f), p = plan[f.id];
        if (p.kind === 'crane') s.acc.crane = f.accent;
        if (p.kind === 'power') s.acc.power = f.accent;
        if (p.kind === 'shop') s.acc.shop = f.accent;
        if (!k) return;
        s.reached.push(f.id); s.lit++;
        p.cells.forEach(function (q) { if ((q.step || 0) < k) cells[q.f + ',' + q.c] = { f: q.f, c: q.c, t: q.t, a: q.a }; });
        if (p.kind === 'crane') s.landed = true;
        if (p.kind === 'power') s.power = true;
        if (p.kind === 'shop') s.awning = true;
      });
      return s;
    }
    function emit() { if (typeof o.onState === 'function') { try { o.onState(snapshot()); } catch (e) { /* the page's drawing is its own */ } } }

    /* ---- the markup: one nav, one button (the whole tower), and a floor list that opens above it ---- */
    var kindOf = {};
    floors.forEach(function (f) { plan[f.id].cells.forEach(function (q) { kindOf[key(q.f, q.c)] = f.kind; }); });
    var root = h('nav', 'tw'), draw0 = draw(uid, kindOf), els = draw0.els;
    root.id = o.id || 'tower';
    root.setAttribute('aria-label', L.nav || '');
    root.setAttribute('data-state', 'off'); root.setAttribute('data-size', String(SIZES[SIZES.length - 1]));
    var btn = h('button', 'tw-btn', root);
    btn.type = 'button'; btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-controls', uid + '-list');
    btn.appendChild(draw0.svg);
    var hint = h('span', 'tw-hint', root); hint.setAttribute('aria-hidden', 'true');
    var pop = h('ul', 'tw-list', root);
    pop.id = uid + '-list'; pop.hidden = true; pop.setAttribute('aria-label', L.list || '');
    var rows = floors.map(function (f) {
      var li = h('li', '', pop), a = h('a', 'tw-row', li);
      a.setAttribute('href', '#' + (typeof f.target === 'string' ? f.target : (f.target && f.target.id) || f.id));
      a.setAttribute('data-floor', f.id);
      a.style.setProperty('--c', 'var(' + f.accent + ')');
      h('i', 'tw-dot', a).setAttribute('aria-hidden', 'true');
      var nm = h('span', 'tw-name', a); nm.textContent = f.label;
      var sx = h('span', 'tw-st', a);
      return { a: a, st: sx };
    });
    var props = {};                                        /* the colours the effects use and where it stands: kept when a flight rewrites the inline style */
    function prop(k, v) { props[k] = v; root.style.setProperty(k, v); }
    function rebase() { root.style.cssText = ''; for (var k in props) root.style.setProperty(k, props[k]); }
    cellsFor('crane', function (f) { prop('--seam', 'var(' + f.accent + ')'); });
    cellsFor('shop', function (f) { prop('--awn', 'var(' + f.accent + ')'); });
    cellsFor('spark', function (f) { prop('--spk', 'var(' + f.accent + ')'); });
    cellsFor('power', function (f) { draw0.svg.querySelector('.tw-pl').style.setProperty('--lit', 'var(' + f.accent + ')'); });
    function cellsFor(kind, fn) { floors.forEach(function (f) { if (f.kind === kind) fn(f); }); }
    if (!props['--spk']) prop('--spk', 'var(--window-lit)');
    if (!props['--awn']) prop('--awn', 'var(--window-lit)');
    var pings = draw0.pings;
    floors.forEach(function (f) { if (pings[f.kind]) pings[f.kind].style.setProperty('--c', 'var(' + f.accent + ')'); });
    (o.after && o.after.parentNode ? o.after.parentNode.insertBefore(root, o.after.nextSibling) : document.body.appendChild(root));

    var hintText = '';
    function counts() {
      var n = { lit: nlit(), of: floors.length };
      hintText = fillIn(L.hint || L.open || '', n);
      btn.setAttribute('aria-label', fillIn(L.open || '', n));
      if (!root.classList.contains('is-tip')) hint.textContent = hintText;
      floors.forEach(function (f, i) {
        var on = count(f) > 0;
        rows[i].a.setAttribute('data-lit', on ? '1' : '0');
        rows[i].st.textContent = on ? (L.lit || '') : (L.notYet || '');
      });
    }

    /* ---- painting what is lit ---- */
    var timers = [];
    function later(fn, ms) { var id = setTimeout(function () { var i = timers.indexOf(id); if (i >= 0) timers.splice(i, 1); fn(); }, ms); timers.push(id); }
    function tag(e, cls, ms) { e.classList.add(cls); later(function () { e.classList.remove(cls); }, ms); }
    function paint(q, animate, extra) {
      var e = els[key(q.f, q.c)], d = (animate ? q.d + (extra || 0) : 0);
      e.style.setProperty('--lit', 'var(' + q.t + ')'); e.style.setProperty('--a', q.a); e.style.setProperty('--d', d + 'ms');
      e.classList.add('is-on');
      if (animate) { tag(e, q.f === WAVE_ROW ? 'tw-wv' : 'tw-in', d + 900); }
    }
    LOBBY.forEach(function (p) { paint({ f: p[0], c: p[1], t: '--window-lit', a: 0.82, d: 0 }, false); });

    /* a ring over what an effect lights, once, as it lights */
    function ping(kind, ms) {
      var e = pings[kind]; if (!e) return;
      if (ms) later(function () { tag(e, 'is-go', 700); }, ms); else tag(e, 'is-go', 700);
    }
    var fillAt = {};                                       /* when a fill floor's last queued step lands: the steps keep one beat apart across bursts */
    function apply(f, k, animate) {
      var from = applied[f.id] || 0, p = plan[f.id], lead = 0;
      if (k <= from) return;
      applied[f.id] = k;
      if (animate && f.steps > 1) {
        var now = performance.now();
        lead = Math.max(0, (fillAt[f.id] || 0) - now);
        fillAt[f.id] = now + lead + (k - from) * STEP;
      }
      p.cells.forEach(function (q) { var s = q.step || 0; if (s >= from && s < k) paint(q, animate, f.steps > 1 ? lead + (s - from) * STEP : 0); });
      if (p.kind === 'crane') {
        root.classList.add('is-landed');
        if (animate) { later(function () { tag(root, 'is-jud', 400); }, 820); ping('crane', 820); }
      } else if (p.kind === 'power') {
        root.classList.add('is-power');
        if (animate) { tag(draw0.svg.querySelector('.tw-pl'), 'tw-flick', 700); ping('power'); }
      } else if (p.kind === 'shop') {
        root.classList.add('is-awn');
        if (animate) ping('shop', 160);
      } else if (p.kind === 'spark' && animate) {
        later(function () { tag(draw0.svg.querySelector('.tw-spark'), 'tw-go', 900); }, 120); ping('spark', 120);
      } else if (animate && (p.kind === 'wave' || p.kind === 'dawn' || p.kind === 'lift' || (p.kind === 'fill' && !from))) ping(p.kind);
    }
    function changed() {
      var out = [];
      floors.forEach(function (f) { var k = count(f); if (k > (queued[f.id] || 0)) out.push({ f: f, k: k }); });
      return out;
    }
    /* A floor read while the tower is off screen is just drawn. One read while it is on screen is played; if several are waiting
       (a jump down the page) the older ones are drawn quietly and the last two are played, one after the other. */
    function sync() {
      var ch = changed();
      if (!ch.length) return;
      var live = state === 'corner' && !document.hidden && !flat;
      if (!live && (state === 'hero' || state === 'fly')) return;           /* it plays when the tower arrives */
      var quiet = live && ch.length > 2 ? ch.splice(0, ch.length - 2) : (live ? [] : ch.splice(0, ch.length));
      quiet.forEach(function (c) { queued[c.f.id] = c.k; apply(c.f, c.k, false); });
      ch.forEach(function (c, i) { queued[c.f.id] = c.k; later(function () { apply(c.f, c.k, true); }, i * GAP); });
    }
    function reach(f) {
      if (st.r[f.id]) return;
      st.r[f.id] = true; save(); counts(); emit(); sync();
    }
    function units(hits) {                                 /* every unit that came into view in this batch counts at once: sync() then lights them one beat apart */
      var any = false;
      hits.forEach(function (h) { if (!h.f.seen[h.i]) { h.f.seen[h.i] = true; any = true; st.u[h.f.id] = h.f.seen.filter(Boolean).length; } });
      if (any) { save(); counts(); emit(); sync(); }
    }
    function dawn() {
      var on = !flat && !document.hidden && state === 'corner' && floors.some(function (f) { return f.kind === 'dawn' && present[f.id] && count(f) > 0; });
      var was = root.classList.contains('is-dawn');
      if (on === was) return;
      root.classList.toggle('is-dawn', on);
      if (was && !on) { root.classList.add('is-dusk'); later(function () { root.classList.remove('is-dusk'); }, 1500); } else if (on) root.classList.remove('is-dusk');
    }

    /* ---- restore, then draw what was lit with no show ---- */
    load();
    root.classList.add('is-still');
    floors.forEach(function (f) { var k = count(f); queued[f.id] = k; if (k) apply(f, k, false); });
    counts();
    requestAnimationFrame(function () { requestAnimationFrame(function () { root.classList.remove('is-still'); }); });

    /* ---- the floor list ---- */
    function setOpen(on, focus) {
      if (on && state !== 'corner') return;
      pop.hidden = !on; btn.setAttribute('aria-expanded', on ? 'true' : 'false'); root.classList.toggle('is-open', on);
      if (on && focus) (focus === 'last' ? rows[rows.length - 1] : rows[0]).a.focus();
      if (!on && focus === 'btn') btn.focus();
    }
    btn.addEventListener('click', function () { setOpen(pop.hidden, pop.hidden ? 'first' : ''); });
    btn.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); setOpen(true, e.key === 'ArrowUp' ? 'last' : 'first'); }
    });
    pop.addEventListener('keydown', function (e) {
      var i = rows.map(function (r) { return r.a; }).indexOf(document.activeElement), n = rows.length, to = -1;
      if (e.key === 'Escape') { e.preventDefault(); setOpen(false, 'btn'); return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') to = (i + 1) % n;
      else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') to = (i - 1 + n) % n;
      else if (e.key === 'Home') to = 0;
      else if (e.key === 'End') to = n - 1;
      if (to >= 0) { e.preventDefault(); rows[to].a.focus(); }
    });
    pop.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('a')) setOpen(false, 'btn'); });
    /* the row you are on points at its own part of the building: its windows get a ring while it is hovered or focused */
    var hot = '';
    function point(kind) {
      if (kind === hot) return;
      if (hot) [].forEach.call(root.querySelectorAll('[data-kind="' + hot + '"]'), function (e) { e.classList.remove('is-hot'); });
      hot = kind || '';
      if (hot) [].forEach.call(root.querySelectorAll('[data-kind="' + hot + '"]'), function (e) { e.classList.add('is-hot'); });
    }
    function rowKind(t) { var a = t.closest && t.closest('a'); if (!a) return ''; var id = a.getAttribute('data-floor'); return plan[id] ? plan[id].kind : ''; }
    pop.addEventListener('focusin', function (e) { point(rowKind(e.target)); });
    pop.addEventListener('pointerover', function (e) { point(rowKind(e.target)); });
    pop.addEventListener('pointerleave', function () { point(''); });
    root.addEventListener('focusout', function (e) { if (!e.relatedTarget || !root.contains(e.relatedTarget)) { setOpen(false); point(''); } });
    document.addEventListener('pointerdown', function (e) { if (!pop.hidden && !root.contains(e.target)) setOpen(false); });
    addEventListener('scroll', function () { if (!pop.hidden) setOpen(false); }, { passive: true });   /* a menu does not follow you down the page */

    /* ---- where it is, and what it is doing ---- */
    var state = 'off', fits = false, size = SIZES[SIZES.length - 1], heroVis = true, docked = false, ended = false;
    var corner = { left: MINL[size], top: 0, width: size, height: size * H / W };
    var offL = MINL[size], offB = MARGIN, stn = { hero: null, dock: null }, flight = null, last = null;
    var auxEl = draw0.aux, auxOp = '';

    function want() { return !fits ? 'off' : heroVis ? 'hero' : (docked || ended) ? 'dock' : 'corner'; }
    function bodyPx() { var k = size / W; return { x: BX * k, y: BY * k, w: BW * k, h: BH * k }; }
    function station(S, fade) { return S ? { x: S.x - scrollX, y: S.y - scrollY, w: S.w, h: S.h, all: fade ? 0 : 1, aux: fade ? 0 : 1 } : null; }
    function cornerPose() { var b = bodyPx(); return { x: corner.left + b.x, y: corner.top + b.y, w: b.w, h: b.h, all: 1, aux: 1 }; }
    function pose(name) { return name === 'corner' ? cornerPose() : station(stn[name], true); }
    /* How a flight moves. To and from the corner it is one ease on both axes. To and from the hero it is two: the sideways move is the quick
       one and the vertical a slow in-out, so a lift-off crosses the band under the header first and then comes down the empty gutter,
       and the way back goes up the gutter first and then across. (Docking keeps the one ease.) */
    function blend(a, b, t, hero, back) {
      var e = ease(t), ex = e, ey = e;
      if (hero) { if (back) { ex = inOut(t); } else { ey = inOut(t); } }
      var inn = b.all >= a.all;
      var wAll = inn ? smooth(0, 0.25, t) : smooth(0.78, 0.98, t), wAux = inn ? smooth(0.15, 0.7, t) : smooth(0.2, 0.7, t);
      return { x: lerp(a.x, b.x, ex), y: lerp(a.y, b.y, ey), w: lerp(a.w, b.w, e), h: lerp(a.h, b.h, e), all: lerp(a.all, b.all, wAll), aux: lerp(a.aux, b.aux, wAux) };
    }
    /* The box never leaves its corner: the flight is one transform on it, so landing changes nothing (no jump, no layout shift). */
    function write(p) {
      var b = bodyPx(), sx = p.w / b.w, sy = p.h / b.h, ao = p.aux.toFixed(2);
      root.style.transform = 'translate(' + (p.x - corner.left - sx * b.x).toFixed(2) + 'px,' + (p.y - corner.top - sy * b.y).toFixed(2) + 'px) scale(' + sx.toFixed(4) + ',' + sy.toFixed(4) + ')';
      root.style.opacity = p.all.toFixed(3);
      if (ao !== auxOp) { auxEl.style.opacity = ao; auxOp = ao; }      /* its own element, so no custom property is rewritten down the tree every frame */
      last = p;
    }
    function settle(s) {
      if (flight) { cancelAnimationFrame(flight.raf); flight = null; }
      state = s; root.setAttribute('data-state', s); rebase(); root.classList.remove('is-lift');
      if (auxOp !== '') { auxEl.style.opacity = ''; auxOp = ''; }
      if (s !== 'corner') {
        setOpen(false);
        if (root.contains(document.activeElement) && document.activeElement.blur) document.activeElement.blur();
      }
      if (s === 'corner') { sync(); tip(); }
      dawn();
    }
    /* the first time it lands in a visit it says what it is, for a few seconds (the chip is also there on hover and focus, always) */
    var tipped = false;
    function tip() {
      if (tipped || flat || !L.tip) return;
      tipped = true;
      try { if (pk && sessionStorage.getItem(pk + '.tip')) return; } catch (e) { /* no storage: once a page load */ }
      try { if (pk) sessionStorage.setItem(pk + '.tip', '1'); } catch (e) { /* private window */ }
      hint.textContent = L.tip; root.classList.add('is-tip');
      setTimeout(function () { root.classList.remove('is-tip'); hint.textContent = hintText; }, TIP);
    }
    function onScreen(S) { if (!S) return false; var y = S.y - scrollY; return y < innerHeight + 120 && y + S.h > -120; }
    function tick(now) {
      var f = flight; if (!f) return;
      var t = clamp((now - f.t0) / FLIGHT, 0, 1);
      write(blend(f.from, f.to(), t, f.hero, f.back));
      if (f.lift && t >= 0.4) { f.lift = false; root.classList.remove('is-lift'); }
      if (t < 1) f.raf = requestAnimationFrame(tick); else settle(f.goal);
    }
    function go(next) {
      var flying = !!flight, prev = flying ? 'fly' : state, from = null, need = null, goalWas = flying ? flight.goal : '';
      if (flying) { from = last; cancelAnimationFrame(flight.raf); flight = null; need = next === 'corner' ? null : stn[next]; if (next === 'off' || (next !== 'corner' && !need)) from = null; }
      else if (!flat && !document.hidden) {
        if (prev === 'corner' && (next === 'hero' || next === 'dock')) { need = stn[next]; from = need ? cornerPose() : null; }
        else if (next === 'corner' && (prev === 'hero' || prev === 'dock')) { need = stn[prev]; from = need ? station(need, true) : null; }
      }
      if (!from || (need && !onScreen(need))) { settle(next); return; }
      setOpen(false);
      var hero = next === 'hero' || (next === 'corner' && prev === 'hero') || (flying && (next === 'hero' || goalWas === 'hero'));
      var lift = next === 'corner' && (prev === 'hero' || (flying && goalWas === 'hero'));
      state = 'fly'; root.setAttribute('data-state', 'fly');
      if (lift) root.classList.add('is-lift');             /* the hero's lit building dims into the one that is found: windows are half lit until it is clear of the hero */
      flight = { goal: next, from: from, to: function () { return pose(next); }, t0: performance.now(), raf: 0, hero: hero, back: next === 'hero', lift: lift };
      write(from);
      flight.raf = requestAnimationFrame(tick);
    }
    function retarget() {
      var next = want(), goal = flight ? flight.goal : state;
      if (next !== goal) go(next);
    }
    document.addEventListener('visibilitychange', function () {
      if (document.hidden && flight) settle(flight.goal);
      if (!document.hidden) { sync(); dawn(); }
    });

    /* ---- the page's own layout pass hands us the room; we cache where things sit, and nothing here reads layout per frame ---- */
    function stationRect(s) {
      if (!s || !s.el) return null;
      var b = s.box, e = s.el, r = e.getBoundingClientRect(), m = null, x, y, w, hh;
      if (r.width < 2 || r.height < 2) return null;
      try { m = e.getScreenCTM && e.getScreenCTM(); } catch (er) { m = null; }
      if (m && m.a > 0) { x = m.a * b[0] + m.e; y = m.d * b[1] + m.f; w = m.a * b[2]; hh = m.d * b[3]; }
      else { var k = Math.min(r.width / s.view[0], r.height / s.view[1]); x = r.left + (r.width - k * s.view[0]) / 2 + k * b[0]; y = r.top + (r.height - k * s.view[1]) / 2 + k * b[1]; w = k * b[2]; hh = k * b[3]; }
      return { x: x + scrollX, y: y + scrollY, w: w, h: hh };
    }
    function measure(m) {
      var free = m && typeof m.free === 'number' ? m.free : 0, hdr = typeof o.header === 'function' ? o.header() : 0, s = 0, i;
      for (i = 0; i < SIZES.length; i++) if (free >= MINL[SIZES[i]] + SIZES[i] && innerHeight >= SIZES[i] * H / W + hdr + 48) { s = SIZES[i]; break; }
      fits = !!s && 'IntersectionObserver' in window;
      if (s) {
        size = s; root.setAttribute('data-size', String(s));
        /* it stands a gutter from the column, not at the far edge of a wide screen: 12px of the room is the gap the page keeps, 12 more is the tower's own */
        offL = Math.max(MINL[s], Math.round(free - s - 12));
        prop('--tw-left', offL + 'px');
        /* the chip that names it (hover, focus, and the tip) stays in the gutter too: from 8px to where the room ends, as wide as the words want up to 184 */
        var cw = Math.max(40, Math.min(184, Math.round(free - 8)));
        prop('--tw-chip-w', cw + 'px'); prop('--tw-chip-x', Math.min(0, Math.round(free - cw - offL)) + 'px');
      }
      offB = parseFloat(getComputedStyle(root).bottom) || MARGIN;
      corner = { left: offL, top: innerHeight - offB - size * H / W, width: size, height: size * H / W };
      corner.right = corner.left + corner.width; corner.bottom = corner.top + corner.height;
      if (flight && !fits) settle('off');
      place();
      retarget();
    }
    function place() {
      stn.hero = o.origin ? stationRect(o.origin) : null;
      stn.dock = o.dock ? stationRect(o.dock) : null;
    }

    /* ---- what the visitor has seen: the page's sections come into view, the tower lights ---- */
    var hasIO = 'IntersectionObserver' in window;
    if (hasIO) {
      var hdr = typeof o.header === 'function' ? o.header() : 0;
      /* It lifts off while the hero's building is still mostly there (under 55% in view), and comes back to it once 70% is: the gap keeps it from flapping */
      var heroSeen = false;
      if (o.origin && o.origin.el) new IntersectionObserver(function (es) {
        var e = es[es.length - 1];
        heroVis = !heroSeen ? e.intersectionRatio >= 0.55 : heroVis ? e.intersectionRatio >= 0.55 : e.intersectionRatio >= 0.7;
        heroSeen = true; retarget();
      }, { rootMargin: '-' + hdr + 'px 0px 0px 0px', threshold: [0, 0.55, 0.7] }).observe(o.origin.el);
      if (o.end) new IntersectionObserver(function (es) {
        ended = es[es.length - 1].isIntersecting; retarget();
      }, { rootMargin: '0px 0px -' + (MARGIN + 8) + 'px 0px' }).observe(o.end);
      if (o.dock && o.dock.el) new IntersectionObserver(function (es) {
        var e = es[es.length - 1], below = e.rootBounds ? e.boundingClientRect.top > e.rootBounds.height * 0.5 : true;
        if (e.intersectionRatio >= 0.45) docked = true; else if (e.intersectionRatio < 0.2 && below) docked = false;
        retarget();
      }, { threshold: [0, 0.2, 0.45] }).observe(o.dock.el);
      var by = new IntersectionObserver(function (es) {
        es.forEach(function (e) {
          floors.forEach(function (f) {
            if (f.el !== e.target) return;
            present[f.id] = e.isIntersecting && e.intersectionRect.height >= Math.min(120, e.boundingClientRect.height * 0.5);   /* more than a sliver */
            if (e.isIntersecting && f.steps === 1) reach(f);
          });
        });
        dawn();
      }, { rootMargin: '-' + hdr + 'px 0px -42% 0px', threshold: [0, 0.025, 0.05, 0.075, 0.1, 0.15, 0.2, 0.3, 0.5, 0.75, 1] });   /* below the header, above the lower 42%: the part being read */
      var uio = new IntersectionObserver(function (es) {
        var hits = [];
        es.forEach(function (e) {
          if (!e.isIntersecting) return;
          floors.forEach(function (f) { if (f.units) { var i = f.units.indexOf(e.target); if (i >= 0) hits.push({ f: f, i: i }); } });
        });
        if (hits.length) units(hits);
      }, { rootMargin: '0px 0px -12% 0px' });
      floors.forEach(function (f) {
        f.el = typeof f.target === 'string' ? document.getElementById(f.target) : f.target;
        if (f.el) by.observe(f.el);
        if (f.units) f.units.forEach(function (u) { uio.observe(u); });
      });
    } else {
      /* no way to tell what was read: the whole building is lit, which is the page as it was before the tower */
      floors.forEach(function (f) { if (f.steps > 1) st.u[f.id] = f.steps; else st.r[f.id] = true; });
      floors.forEach(function (f) { var k = count(f); queued[f.id] = k; apply(f, k, false); });
      counts();
    }

    var api = {
      el: root,
      measure: measure,
      place: place,
      snapshot: snapshot,
      rect: function () {
        if (state === 'corner') return { left: corner.left, top: corner.top, right: corner.right, bottom: corner.bottom, width: corner.width, height: corner.height };
        if (state === 'fly') { var r = root.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; }
        return null;
      },
      lightYou: function () {
        if (st.you) return;
        st.you = true; root.classList.add('is-you'); emit();
      },
      stats: function () { return { state: state, size: size, fits: fits, lit: nlit(), of: floors.length, flying: !!flight, queued: timers.length, hero: stn.hero, dock: stn.dock }; }
    };
    window.G33Tower.list.push(api);
    emit();
    return api;
  }

  window.G33Tower = { create: create, list: [] };
})();
