/* Room, positions and survey instruments (Cutie Pie ion chamber, GM pancake). No DOM access here.
   Everything has coordinates in meters on a floor plan, and readings follow from distance, shielding and
   the source activity on the lab clock. Constants are textbook-scale approximations for practice, not calibration data. */
(function (root) {
  'use strict';
  const A = root.DoseApp, E = A.E;
  const ROOM = { w: 6.4, h: 3.6 };
  const ZONES = [['receiving', 'Receiving', 0, 2.0], ['bench', 'Bench', 2.0, 4.4], ['prep', 'Dose prep', 4.4, 6.4]];
  const BG_MRH = 0.012;      // natural background, mR/h
  const GM_CPM_PER_MRH = 3300; // Cs-137 calibration, pancake probe
  const GM_BG_CPM = 42;
  const GM_TAU = 100e-6;     // paralyzable dead time, s
  const MULT = [1, 10, 100, 1000];
  const CP_TAU = [5, 2.2, 1, 0.6]; // needle response, s, for each range

  /* exposure rate constants, R cm^2 / mCi h (Tc-99m from the textbook value 0.63; others typical, Lu-177 and I-131 scaled
     from the F-18 value by the ratios in a published dose-constant list) */
  const GAMMA = { 'Tc-99m': 0.63, 'F-18': 6.0, 'Ga-68': 6.4, 'Ga-67': 0.8, 'In-111': 3.2, 'I-123': 1.6, 'I-125': 0.7, 'I-131': 2.4, 'Tl-201': 0.45,
    'Xe-133': 0.12, 'Lu-177': 0.24, 'Co-57': 0.9, 'Co-60': 13.2, 'Ba-133': 2.4, 'Cs-137': 3.3, 'Ra-226': 8.3 };
  const HVL = { 'Tc-99m': 0.27, 'F-18': 4.1, 'Ga-68': 4.1, 'Ga-67': 1.0, 'In-111': 1.3, 'I-123': 0.3, 'I-125': 0.03, 'I-131': 3.0, 'Tl-201': 0.3,
    'Xe-133': 0.3, 'Lu-177': 0.6, 'Co-57': 0.2, 'Co-60': 12, 'Ba-133': 2.8, 'Cs-137': 6.5, 'Ra-226': 13 }; // mm of lead
  const CP_E = { 'Tc-99m': 0.85, 'I-123': 0.8, 'I-125': 0.5, 'Tl-201': 0.65, 'Xe-133': 0.8, 'Co-57': 0.85, 'Lu-177': 0.9, 'Ga-67': 0.9, 'In-111': 0.95 };
  const GM_E = { 'Tc-99m': 0.8, 'I-123': 0.8, 'I-125': 0.3, 'Tl-201': 0.7, 'Xe-133': 0.7, 'Co-57': 0.85, 'Lu-177': 0.9, 'Ga-67': 0.9 };
  const BETAG = { 'F-18': 3000, 'Ga-68': 3400, 'Lu-177': 600, 'I-131': 300 }; // beta contribution, mR/h-equivalent at 1 cm per mCi (window open)
  const PIG = { 'Tc-99m': 3, 'F-18': 25, 'Ga-68': 25, 'Lu-177': 6, 'I-131': 12, 'I-123': 3, 'In-111': 6, 'Ga-67': 6, 'Tl-201': 3, 'Xe-133': 3, 'I-125': 1,
    'Co-57': 3, 'Co-60': 50, 'Ba-133': 25, 'Cs-137': 38, 'Ra-226': 50 };
  const CRC_PB = 6; // the dose calibrator's own lead shield, mm

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const gauss = () => { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  function poisson(l) {
    if (!(l > 0)) return 0;
    if (l > 30) return Math.max(0, Math.round(l + Math.sqrt(l) * gauss()));
    const L = Math.exp(-l); let k = 0, p = 1;
    do { k++; p *= Math.random(); } while (p > L);
    return k - 1;
  }

  const DEFAULT_POS = { cs: [2.3, 3.15], co57: [2.65, 3.15], ba: [3.0, 3.15], co60: [3.35, 3.15], ra: [3.7, 3.15], lu_ref: [4.1, 2.75],
    tc_v1: [5.9, 1.5], f18_v: [5.2, 2.2], lu_v: [5.2, 1.0] };
  function newPackage(kind) {
    const damaged = kind === true;
    return { id: 'pkg', label: 'Incoming Lu-177 shipment', nuc: 'Lu-177', A0: 200000, t0: A.LAB.t, x: 1.0, y: 1.9, pb: damaged ? 1.1 : 3.0, r0: 14, damaged, leak: kind === 'leak',
      declared: { cat: 'Yellow-II', ti: 0.3 }, result: null };
  }
  function ensure() {
    const lab = A.LAB;
    if (!lab.room) {
      lab.room = {
        pos: {}, bare: {}, sel: 'lu_v', crc: { x: 3.2, y: 1.3 }, log: [], pkg: newPackage(false),
        cp: { x: 1.9, y: 2.9, mode: 'off', range: 0, zero: 0, drift: 0.1, batt: 0.85, window: 'closed', needle: 0, cal: 1, sv: false },
        gm: { x: 2.2, y: 2.9, on: false, fast: true, window: 'closed', hv: 1, batt: 0.8, bgx: 1, cpm: 0, total: 0, secs: 0, lastCps: 0, para: false, audio: true, clicks: 0 }
      };
    }
    return lab.room;
  }
  function posOf(s) {
    const R = ensure(), lab = A.LAB;
    if (lab.chamber.srcId === s.id) return R.crc;
    if (R.pos[s.id]) return R.pos[s.id];
    const d = DEFAULT_POS[s.id], n = lab.sources.indexOf(s);
    return R.pos[s.id] = d ? { x: d[0], y: d[1] } : { x: clamp(4.7 + (n % 5) * 0.28, 4.5, 6.2), y: 2.9 + ((n >> 2) % 2) * 0.3 };
  }
  function bodyR(s) { return s.container === 'syringe' ? 1.5 : s.container === 'sealed' ? 1.5 : s.container === 'ampoule' ? 2 : 2.5; }
  /* every radiating thing in the room, with where it is and how much is shielding it */
  function emitters() {
    const R = ensure(), lab = A.LAB, out = [];
    lab.sources.forEach(s => {
      const p = posOf(s), inC = lab.chamber.srcId === s.id, bare = !!R.bare[s.id];
      const uCi = E.trueActivity(s, lab.t);
      const pb = inC ? CRC_PB : bare ? 0 : (PIG[s.nuc] || 6) * (s.container === 'syringe' ? 0.25 : 1);
      const betaOK = !inC && bare && s.kind === 'patient' && s.container !== 'ampoule';
      out.push({ id: s.id, label: s.label, nuc: s.nuc, uCi, x: p.x, y: p.y, r0: inC ? 12 : bare ? bodyR(s) : 6.5, pb, inC, bare, beta: betaOK ? (s.container === 'syringe' ? 1 : 0.3) : 0 });
    });
    const k = R.pkg;
    if (k) out.push({ id: 'pkg', label: k.label, nuc: k.nuc, uCi: E.activity(k, lab.t), x: k.x, y: k.y, r0: k.r0, pb: k.pb, inC: false, bare: false, beta: 0, pkg: true });
    return out;
  }
  /* field at a point: gamma (mR/h, before instrument response) and beta-equivalent, with the per-source breakdown */
  function field(x, y, eff) {
    let g = 0, b = 0; const parts = [];
    emitters().forEach(e => {
      const d = Math.max(Math.hypot(e.x - x, e.y - y) * 100, e.r0 + 2);
      const att = Math.pow(0.5, e.pb / (HVL[e.nuc] || 1));
      const mCi = e.uCi / 1000;
      const gm = (GAMMA[e.nuc] || 0) * mCi * att / (d * d) * 1000 * ((eff && eff[e.nuc]) || 1);
      const bt = (BETAG[e.nuc] || 0) * mCi * e.beta / (d * d) * Math.exp(-(d - 2) / 25);
      g += gm; b += bt; parts.push({ id: e.id, label: e.label, nuc: e.nuc, d, gamma: gm, beta: bt });
    });
    parts.sort((p, q) => (q.gamma + q.beta) - (p.gamma + p.beta));
    return { gamma: g, beta: b, parts };
  }

  /* ---------- Cutie Pie ---------- */
  function cpFS() { return 5 * MULT[ensure().cp.range]; }
  function cpTrue() {
    const R = ensure(), c = R.cp, f = field(c.x, c.y, CP_E);
    const batt = c.batt < 0.35 ? 0.85 : 1;
    return (f.gamma + (c.window === 'open' ? f.beta : 0) + BG_MRH) * c.cal * batt;
  }
  /* value the needle is driven toward, in mR/h, for the current switch position */
  function cpTarget() {
    const R = ensure(), c = R.cp;
    if (c.mode === 'off') return 0;
    if (c.mode === 'bat') return c.batt * 5 * MULT[c.range] * 0.9;
    return Math.max(0, cpTrue() + c.drift - c.zero);
  }
  function cpReading() { // what the scale says right now, mR/h
    const c = ensure().cp; return c.mode === 'off' || c.mode === 'bat' ? 0 : c.needle * cpFS();
  }
  function cpSet(o) {
    const c = ensure().cp;
    if (o.mode) c.mode = o.mode;
    if (o.range != null) c.range = clamp(o.range | 0, 0, 3);
    if (o.zero != null) c.zero = clamp(+o.zero || 0, 0, 0.8);
    if (o.window) c.window = o.window;
    if (o.sv != null) c.sv = !!o.sv;
  }

  /* ---------- GM pancake ---------- */
  function gmCps() { // observed counts per second
    const g = ensure().gm; if (!g.on) return { n: 0, obs: 0, para: false };
    const f = field(g.x, g.y, GM_E);
    const eff = g.hv;
    const beta = g.window === 'open' ? f.beta * 5 : 0;
    const n = (GM_BG_CPM * g.bgx / 60) + ((f.gamma + beta) * GM_CPM_PER_MRH / 60) * eff;
    const obs = n * Math.exp(-n * GM_TAU);
    return { n, obs, para: n * GM_TAU > 1 };
  }
  function gmSet(o) {
    const g = ensure().gm;
    ['on', 'fast', 'window', 'audio'].forEach(k => { if (o[k] != null) g[k] = o[k]; });
    if (o.on === false) { g.cpm = 0; g.para = false; }
  }
  function gmReset() { const g = ensure().gm; g.total = 0; g.secs = 0; }

  /* real time passes: needles and counters follow the field */
  function tick(dtMs) {
    const R = ensure(), dt = dtMs / 1000, c = R.cp, g = R.gm;
    const tgt = cpTarget() / cpFS();
    const tau = c.mode === 'meas' ? CP_TAU[c.range] : 0.5;
    c.needle += (clamp(tgt, 0, 1.15) - c.needle) * (1 - Math.exp(-dt / tau));
    if (c.mode === 'off') c.needle *= Math.exp(-dt / 0.4);
    let counts = 0;
    if (g.on) {
      const r = gmCps(); g.para = r.para; g.lastCps = r.obs;
      counts = poisson(r.obs * dt); g.total += counts; g.secs += dt;
      const target = counts / dt * 60, tauG = g.fast ? 1.5 : 6;
      g.cpm += (target - g.cpm) * (1 - Math.exp(-dt / tauG));
    }
    g.clicks = counts;
    return { counts };
  }

  /* ---------- placement ---------- */
  function moveMeter(which, x, y) { const m = ensure()[which]; m.x = +clamp(x, 0, ROOM.w).toFixed(2); m.y = +clamp(y, 0, ROOM.h).toFixed(2); }
  function moveSource(id, x, y) {
    const R = ensure();
    if (id === 'pkg') { R.pkg.x = +clamp(x, 0, ROOM.w).toFixed(2); R.pkg.y = +clamp(y, 0, ROOM.h).toFixed(2); return ''; }
    if (A.LAB.chamber.srcId === id) return 'That source is in the dose calibrator well. Remove it first.';
    const p = posOf(A.srcById(id)); p.x = +clamp(x, 0, ROOM.w).toFixed(2); p.y = +clamp(y, 0, ROOM.h).toFixed(2); return '';
  }
  /* put a meter at contact distance, or a set distance from the surface, on the near side of a source */
  function snap(which, id, cm) {
    const R = ensure(), m = R[which], e = emitters().find(q => q.id === id); if (!e) return;
    let dx = m.x - e.x, dy = m.y - e.y; const len = Math.hypot(dx, dy) || 1; dx /= len; dy /= len;
    if (e.x + dx * 1 > ROOM.w || e.x + dx < 0) dx = -dx;
    const d = (e.r0 + 2 + (cm || 0)) / 100;
    m.x = +clamp(e.x + dx * d, 0, ROOM.w).toFixed(3); m.y = +clamp(e.y + dy * d, 0, ROOM.h).toFixed(3);
  }
  function toggleBare(id) { const R = ensure(); if (A.LAB.chamber.srcId === id) return; R.bare[id] = !R.bare[id]; }
  function distTo(which, id) { const m = ensure()[which], e = emitters().find(q => q.id === id); return e ? Math.hypot(m.x - e.x, m.y - e.y) * 100 : null; }

  /* ---------- faults ---------- */
  const FAULTS = {
    cpweak: ['Cutie Pie: weak battery', () => { ensure().cp.batt = 0.25; }],
    cpdrift: ['Cutie Pie: zero drift +0.4 mR/h', () => { ensure().cp.drift = 0.4; }],
    cpcal: ['Cutie Pie: calibration overdue, reads 18% low', () => { ensure().cp.cal = 0.82; }],
    gmhv: ['GM: high voltage low, 50% efficiency', () => { ensure().gm.hv = 0.5; }],
    gmcontam: ['GM: contaminated probe, background x15', () => { ensure().gm.bgx = 15; }],
    gmweak: ['GM: weak battery', () => { ensure().gm.batt = 0.2; }]
  };
  function injectFault(k) { if (FAULTS[k]) FAULTS[k][1](); }
  function clearFaults() { const R = ensure(); R.cp.batt = 0.85; R.cp.drift = 0.1; R.cp.cal = 1; R.gm.hv = 1; R.gm.bgx = 1; R.gm.batt = 0.8; }

  /* ---------- log and receiving survey ---------- */
  function logReading(which, note) {
    const R = ensure(), m = R[which], lab = A.LAB;
    const e = which === 'cp' ? { v: cpReading(), u: R.cp.sv ? 'µSv/h' : 'mR/h' } : { v: R.gm.cpm, u: 'cpm' };
    if (which === 'cp' && R.cp.sv) e.v *= 10;
    R.log.push({ t: lab.t, meter: which === 'cp' ? 'Cutie Pie' : 'GM pancake', x: m.x, y: m.y, v: e.v, u: e.u, note: note || '' });
    return R.log[R.log.length - 1];
  }
  function labelFor(surface, ti) { // 49 CFR 172.403 style category from the highest surface rate (mR/h) and the transport index
    if (surface <= 0.5 && ti <= 0) return 'White-I';
    if (surface <= 50 && ti <= 1) return 'Yellow-II';
    return 'Yellow-III';
  }
  function pkgTruth() {
    const R = ensure(), k = R.pkg, lab = A.LAB, uCi = E.activity(k, lab.t), att = Math.pow(0.5, k.pb / HVL[k.nuc]);
    const at = cm => GAMMA[k.nuc] * (uCi / 1000) * att / Math.pow(cm, 2) * 1000 + BG_MRH;
    const surface = at(k.r0 + 2), oneM = at(k.r0 + 100);
    const ti = Math.ceil(oneM * 10 - 1e-9) / 10;
    return { surface, oneM, ti, cat: labelFor(surface, ti) };
  }
  /* grade a person's receiving survey: surface rate, 1 m rate, TI and label */
  function receive(inp) {
    const R = ensure(), k = R.pkg, t = pkgTruth(), out = [];
    const near = (v, truth, tol) => isFinite(v) && Math.abs(v - truth) <= Math.max(tol * truth, 0.03);
    const q = v => isFinite(v) ? v : '?';
    let o = near(inp.surface, t.surface, 0.3); out.push({ ok: o, text: o ? 'Surface rate ' + inp.surface + ' mR/h is right.' : 'Surface rate ' + q(inp.surface) + ' mR/h does not match the contact reading. Re-measure on the package surface, with the window closed, and let the needle settle.' });
    o = near(inp.oneM, t.oneM, 0.4); out.push({ ok: o, text: o ? 'Rate at 1 m ' + inp.oneM + ' mR/h is right.' : 'Rate at 1 m ' + q(inp.oneM) + ' mR/h does not match. Measure 1 m from the surface, not from the center, on the \u00d71 range after zeroing.' });
    o = isFinite(inp.ti) && Math.abs(inp.ti - t.ti) <= 0.1001; out.push({ ok: o, text: o ? 'Transport index ' + inp.ti + ' is right.' : 'Transport index ' + q(inp.ti) + ' is off. It is the 1 m rate in mrem/h, rounded up to the next tenth.' });
    o = inp.cat === t.cat; out.push({ ok: o, text: o ? 'Label ' + inp.cat + ' is right.' : 'Label ' + (inp.cat || '?') + ' does not fit the surface rate and TI. Check the three categories.' });
    const mismatch = t.ti > k.declared.ti * 1.25 + 0.1 || (t.cat !== k.declared.cat);
    out.push({ ok: !!inp.flagged === mismatch, text: !!inp.flagged === mismatch ? (mismatch ? 'Good catch: the package reads higher than its label says (label ' + k.declared.cat + ', TI ' + k.declared.ti + '). Notify the RSO and do not open it.' : 'Readings agree with the label, so there is nothing to report.') : (mismatch ? 'Compare your measured category and TI with what is printed on the package label.' : 'Your readings agree with the label, so there is no discrepancy to report.') });
    k.result = { rows: out, pass: out.every(r => r.ok), truth: t };
    return k.result;
  }
  function setPackage(kind) { ensure().pkg = newPackage(kind); }

  root.DoseApp.Survey = {
    ROOM, ZONES, MULT, GAMMA, HVL, ensure, emitters, field, cpFS, cpTrue, cpTarget, cpReading, cpSet, gmCps, gmSet, gmReset, tick,
    moveMeter, moveSource, snap, toggleBare, distTo, FAULTS, injectFault, clearFaults, logReading, pkgTruth, receive, setPackage, labelFor, posOf, GM_CPM_PER_MRH, GM_BG_CPM
  };
})(typeof window !== 'undefined' ? window : globalThis);
