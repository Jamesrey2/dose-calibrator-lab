/* Dose calibrator physics and QC logic. Pure functions, no DOM. */
(function (root) {
  'use strict';
  const H = 3600e3;

  /* t = half-life (h). ds = stored calibration number (dial setting) after the
     Capintec CRC-25R manual Rev L, Appendix II, and Mirion's 2018 update for
     F-18, Ga-68, Ba-133 and Cs-137. a = volume sensitivity per mL (simulation).
     dsTrue = hidden value that reads exactly right (Lu-177 practice exercise). */
  const NUC = {
    'Tc-99m': { t: 6.0067,   ds: 80,  a: 0.0020, kev: '140' },
    'F-18':   { t: 1.8295,   ds: 450, a: 0.0003, kev: '511' },
    'Ga-68':  { t: 1.1285,   ds: 442, a: 0.0004, kev: '511', dsSyringe: 447 },
    'Ga-67':  { t: 78.28,    ds: 100, a: 0.0015, kev: '93-300' },
    'In-111': { t: 67.31,    ds: 303, a: 0.0015, kev: '171, 245' },
    'I-123':  { t: 13.2235,  ds: 277, a: 0.0040, kev: '159' },
    'I-125':  { t: 1425.6,   ds: 319, a: 0.0100, kev: '35' },
    'I-131':  { t: 192.6,    ds: 151, a: 0.0006, kev: '364' },
    'Tl-201': { t: 72.912,   ds: 205, a: 0.0080, kev: '70-80 x-ray' },
    'Xe-133': { t: 125.94,   ds: 188, a: 0.0030, kev: '81' },
    'Lu-177': { t: 159.54,   ds: 490, a: 0.0006, kev: '113, 208', dsTrue: 462 },
    'Co-57':  { t: 6521.8,   ds: 112, a: 0.0025, kev: '122' },
    'Co-60':  { t: 46208,    ds: 990, a: 0.0002, kev: '1173, 1332' },
    'Ba-133': { t: 92491,    ds: 626, a: 0.0006, kev: '356' },
    'Cs-137': { t: 263681,   ds: 227, a: 0.0002, kev: '662' },
    'Ra-226': { t: 14025600, ds: 778, a: 0.0001, kev: '186-2200' }
  };
  const W = { 'Tc-99m': 7, 'F-18': 10, 'Ga-68': 10, 'Ga-67': 8, 'In-111': 8, 'I-123': 7, 'I-125': 5.5, 'I-131': 9, 'Tl-201': 6, 'Xe-133': 6.5, 'Lu-177': 7.5, 'Co-57': 7, 'Co-60': 11, 'Ba-133': 9, 'Cs-137': 10, 'Ra-226': 11 };
  const BETA = { 'Lu-177': 0.03, 'I-131': 0.01, 'F-18': 0.005, 'Ga-68': 0.005 };
  Object.keys(NUC).forEach(n => { NUC[n].w = W[n]; NUC[n].beta = BETA[n] || 0; });
  const QC_NUCS = ['Co-57', 'Ba-133', 'Cs-137', 'Co-60', 'Ra-226'];
  const SLEEVES = [1, 0.78, 0.5, 0.3, 0.18, 0.1, 0.05]; // generic set; index 0 = none
  const HV_NOMINAL = 150;
  const ROUTINE = ['Tc-99m', 'F-18', 'I-131', 'Lu-177']; // settings checked every day with the long-lived source
  const MO_T = 65.94, MO_BR = 0.876;                      // Mo-99 half-life (h) and branch to Tc-99m
  const MO_LIMIT = 0.15;                                  // uCi Mo-99 per mCi Tc-99m, 10 CFR 35.204
  const EXPIRY_H = 12;                                    // eluate use limit after elution, h
  const UCI_PER_MBQ = 1 / 0.037;

  /* Seeded RNG so each console keeps the same hidden unit-to-unit variation. */
  function mulberry(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  let rng = Math.random;
  function setRng(f) { rng = f; }
  function gauss() {
    let u = 0, v = 0;
    while (u === 0) u = rng();
    v = rng();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  function newDevice(model, seed) {
    const r = mulberry(seed);
    const variation = {};
    Object.keys(NUC).forEach(n => { variation[n] = (r() - 0.5) * 0.024; });
    const cal = {};
    Object.keys(NUC).forEach(n => { cal[n] = NUC[n].ds; });
    return {
      model, variation, cal,
      bkgTrue: 0.10, bkgStored: 0.10, bkgLimit: 0.5,
      faults: { drift: 0, sat: 0, offset: 0, hvLow: false, contam: 0 },
      baseCal: Object.assign({}, cal), dailySources: ['Cs-137', 'Co-57'],
      tol: { constancy: 5, accuracy: 5, linearity: 5, geometry: 5, repair: 10 }
    };
  }

  function activity(src, t) {
    return src.A0 * Math.pow(0.5, (t - src.t0) / H / NUC[src.nuc].t);
  }
  function trueActivity(src, t) { return activity(src, t) * (src.hidden || 1); }
  function nominalDS(nuc, container) {
    const n = NUC[nuc];
    return container === 'syringe' && n.dsSyringe ? n.dsSyringe : n.ds;
  }
  function trueDS(dev, src) {
    const n = NUC[src.nuc];
    if (n.dsTrue) return n.dsTrue * (1 + dev.variation[src.nuc] * 0.3);
    return nominalDS(src.nuc, src.container) * (1 + dev.variation[src.nuc]);
  }
  /* Chamber well geometry (cm, schematic). z measured up from the well floor. */
  const WELL = { id: 6.0, depth: 22, zStd: 4, zc: 8, maxRaise: 10 };
  function body(src) {
    const c = src.container, cap = src.cap || (c === 'syringe' ? 10 : c === 'vial' ? 10 : 5);
    let ID, wall = 'glass', H;
    if (c === 'syringe') { ID = 1.2; wall = 'plastic'; }
    else if (c === 'vial') { ID = cap <= 10 ? 2.0 : cap <= 15 ? 2.3 : 2.5; H = cap <= 10 ? 5.5 : cap <= 15 ? 6.3 : 7.0; }
    else if (c === 'ampoule') { ID = 1.7; H = 6; }
    else { ID = 2.0; H = 4.5; }
    const area = Math.PI * ID * ID / 4;
    let col = c === 'sealed' ? 0.8 : src.vol / area;
    if (c === 'syringe') H = Math.max(6.5, col + 3.5);
    col = Math.min(col, H - 0.4);
    return { c, ID, H, wall, area, col, cap };
  }
  function profile(nuc, z) {
    const w = NUC[nuc].w;
    return 1 / (1 + Math.pow((z - WELL.zc) / w, 6));
  }
  function meanS(nuc, z0, col) {
    const n = 24; let s = 0;
    for (let i = 0; i < n; i++) s += profile(nuc, z0 + col * (i + 0.5) / n);
    return s / n;
  }
  const REF_COL = 5 / (Math.PI * 0.85 * 0.85);
  function geomParts(src, raise) {
    raise = raise || 0;
    const b = body(src), nuc = src.nuc, a = NUC[nuc].a;
    const own = meanS(nuc, WELL.zStd + raise, b.col);
    const ref = b.c === 'sealed' ? meanS(nuc, WELL.zStd, b.col) : meanS(nuc, WELL.zStd, REF_COL);
    const pos = own / ref;
    let vol = 1, wall = 1;
    if (b.c !== 'sealed' && b.c !== 'ampoule') {
      vol = 1 / (1 + a * (Math.max(src.vol, 0.1) - 1));
      if (b.c === 'vial') vol *= 1 - 4 * a;
    }
    if (b.c === 'syringe') wall = 1 - NUC[nuc].beta;
    return { pos, vol, wall, total: pos * vol * wall, body: b };
  }
  function geometry(src, raise) { return geomParts(src, raise).total; }
  function hv(dev) { return dev.faults.hvLow ? 127.4 : HV_NOMINAL + 0.6; }

  /* Mo-99 carried into an eluate, uCi */
  function molyActivity(src, t) { return src.mo0 ? src.mo0 * Math.pow(0.5, (t - src.t0) / H / MO_T) : 0; }
  /* Inside the lead moly shield the 140 keV photons stop and the 740 keV Mo-99 photons get through.
     The console's Mo assay factor is folded in, so an eluate reads directly in uCi of Mo-99. */
  function shielded(src, t) { return src.nuc === 'Tc-99m' ? molyActivity(src, t) + trueActivity(src, t) * 1e-7 : trueActivity(src, t) * 0.05; }

  /* Tc-99m waiting on a generator column, uCi. gen: mo0 (uCi Mo-99 at the last elution), last (time), left (Tc-99m left behind). */
  function genYield(gen, t) {
    const h = Math.max(0, (t - gen.last) / H), lt = Math.LN2 / NUC['Tc-99m'].t, lm = Math.LN2 / MO_T;
    const mo = Math.exp(-lm * h), tc = Math.exp(-lt * h);
    return { mo: gen.mo0 * mo, tc: gen.mo0 * MO_BR * lt / (lt - lm) * (mo - tc) + gen.left * tc, hours: h };
  }

  /* What a healthy console with its accepted cal numbers would show for a source on another nuclide's setting. */
  function reference(dev, src, t, setting) {
    const ref = Object.assign({}, dev, { cal: dev.baseCal, faults: { drift: 0, sat: 0, offset: 0, hvLow: false, contam: 0 }, bkgStored: dev.bkgTrue });
    return read(ref, { srcId: src.id, sleeve: 0, raise: 0 }, [src], t, setting, { noNoise: true });
  }

  /* Displayed activity in uCi for the source currently in the chamber.
     settingNuc = nuclide selected on the console. */
  function read(dev, chamber, sources, t, settingNuc, opt) {
    opt = opt || {};
    const dsSet = dev.cal[settingNuc];
    const f = dev.faults;
    const bkgShift = (dev.bkgTrue + f.contam - dev.bkgStored) * (100 / dsSet);
    let sig = 0;
    const src = chamber.srcId && sources.find(s => s.id === chamber.srcId);
    if (src) {
      const sleeve = SLEEVES[chamber.sleeve || 0] * (chamber.sleeve ? 1 + 0.004 * (chamber.sleeve % 3 - 1) : 1);
      const A = (chamber.shield ? shielded(src, t) : trueActivity(src, t)) * sleeve;
      const satK = f.sat * (f.hvLow ? 2 : 1);
      const nl = Math.max(0.2, 1 - satK * Math.pow(A / 5e5, 1.5));
      const hvK = f.hvLow ? 0.985 : 1;
      sig = A * geometry(src, chamber.raise) * nl * hvK * trueDS(dev, src) / dsSet * (1 + f.drift) + f.offset;
    }
    const noise = opt.noNoise ? 0 : gauss() * (Math.abs(sig) * 0.0012 + 0.003);
    return sig + bkgShift + noise;
  }

  /* Reading of the background alone, in uCi at DS 100 (what BKG stores). */
  function measureBackground(dev) {
    return dev.bkgTrue + dev.faults.contam + gauss() * 0.01;
  }

  /* Display formatting. Returns [text, unit]. */
  function fmt(uCi, bq) {
    const a = Math.abs(uCi);
    if (!bq) {
      if (a >= 1e6) return [(uCi / 1e6).toFixed(3), 'Ci'];
      if (a >= 1e3) return [(uCi / 1e3).toFixed(a >= 1e5 ? 1 : a >= 1e4 ? 2 : 3), 'mCi'];
      return [uCi.toFixed(a >= 100 ? 1 : a >= 10 ? 2 : 3), '\u00b5Ci'];
    }
    const MBq = uCi * 0.037, m = Math.abs(MBq);
    if (m >= 1e3) return [(MBq / 1e3).toFixed(m >= 1e5 ? 1 : 3), 'GBq'];
    if (m >= 1) return [MBq.toFixed(m >= 100 ? 1 : m >= 10 ? 2 : 3), 'MBq'];
    return [(MBq * 1e3).toFixed(1), 'kBq'];
  }
  function fmtText(uCi, bq) { const f = fmt(uCi, bq); return f[0] + ' ' + f[1]; }

  /* QC math */
  function devPct(measured, expected) { return (measured / expected - 1) * 100; }
  function grade(dev, pct, kind) {
    const tol = dev.tol[kind];
    const a = Math.abs(pct);
    if (a <= tol) return 'pass';
    if (a <= dev.tol.repair) return 'fail';
    return 'repair';
  }

  /* Decay-method linearity: fix lambda, fit one scale factor in log space. */
  function evalDecayLinearity(points, nuc, tolPct) {
    if (points.length < 3) return { ok: false, msg: 'Need at least 3 points.' };
    const lam = Math.LN2 / (NUC[nuc].t * H);
    const t0 = points[0].t;
    let s = 0;
    points.forEach(p => { s += Math.log(p.meas) + lam * (p.t - t0); });
    const lnM = s / points.length;
    const rows = points.map(p => {
      const exp = Math.exp(lnM - lam * (p.t - t0));
      return { t: p.t, meas: p.meas, exp, dev: devPct(p.meas, exp) };
    });
    const max = Math.max.apply(null, rows.map(r => Math.abs(r.dev)));
    return { ok: true, rows, max, pass: max <= tolPct };
  }
  /* Sleeve method: expected = unsleeved reading x nominal transmission. */
  function evalSleeve(points, tolPct) {
    const base = points.find(p => p.sleeve === 0);
    if (!base || points.length < 4) return { ok: false, msg: 'Need the unsleeved point and at least 3 sleeves.' };
    const rows = points.map(p => {
      const exp = base.meas * SLEEVES[p.sleeve];
      return { sleeve: p.sleeve, meas: p.meas, exp, dev: devPct(p.meas, exp) };
    });
    const max = Math.max.apply(null, rows.filter(r => r.sleeve > 0).map(r => Math.abs(r.dev)));
    return { ok: true, rows, max, pass: max <= tolPct };
  }
  /* Geometry: ratio to first (smallest volume) reading. */
  function evalGeometry(points, tolPct) {
    if (points.length < 3) return { ok: false, msg: 'Need at least 3 volumes.' };
    const ref = points[0];
    const rows = points.map(p => {
      const exp = ref.meas * Math.pow(0.5, (p.t - ref.t) / H / NUC[p.nuc].t);
      return { vol: p.vol, meas: p.meas, exp, dev: devPct(p.meas, exp) };
    });
    const max = Math.max.apply(null, rows.map(r => Math.abs(r.dev)));
    return { ok: true, rows, max, pass: max <= tolPct };
  }

  /* Draw volume from a vial into a new syringe. Mutates both. */
  function drawDose(vial, vol, t, id) {
    const A = activity(vial, t), conc = A / vial.vol;
    const take = Math.min(vol, vial.vol);
    const syr = {
      id, label: vial.nuc + ' syringe', nuc: vial.nuc, A0: conc * take, t0: t,
      vol: take, cap: 10, container: 'syringe', kind: 'patient', lot: vial.lot, hidden: vial.hidden
    };
    const mo = molyActivity(vial, t); syr.mo0 = mo * take / vial.vol; vial.mo0 = mo - syr.mo0;
    vial.A0 = A - conc * take; vial.t0 = t; vial.vol = Math.max(vial.vol - take, 0.01);
    return syr;
  }

  root.DoseEngine = {
    NUC, QC_NUCS, ROUTINE, MO_LIMIT, EXPIRY_H, molyActivity, genYield, reference, SLEEVES, HV_NOMINAL, UCI_PER_MBQ, H,
    newDevice, activity, trueActivity, read, measureBackground, hv, fmt, fmtText,
    devPct, grade, evalDecayLinearity, evalSleeve, evalGeometry, drawDose,
    geometry, geomParts, body, profile, WELL, trueDS, nominalDS, setRng, gauss
  };
  if (typeof module !== 'undefined') module.exports = root.DoseEngine;
})(typeof window !== 'undefined' ? window : globalThis);
