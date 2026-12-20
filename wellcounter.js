/* NaI(Tl) well counter: gamma spectrum, energy windows, background, wipe tests in dpm, check source, chi-square. No DOM access here.
   Efficiencies, resolution and the contamination spots are simulation values for practice. */
(function (root) {
  'use strict';
  const A = root.DoseApp, E = A.E, H = E.H;
  const NB = 160, BW = 5; // 0 to 800 keV in 5 keV bins
  const LINES = {
    'Tc-99m': [[140.5, 1]], 'F-18': [[511, 1]], 'Ga-68': [[511, 1]], 'Lu-177': [[113, 0.4], [208, 0.6]], 'Co-57': [[122, 1]], 'Cs-137': [[662, 1]],
    'Ba-133': [[81, 0.35], [356, 0.65]], 'I-125': [[31, 1]], 'I-131': [[364, 1]], 'In-111': [[171, 0.5], [245, 0.5]], 'Ga-67': [[93, 0.4], [185, 0.3], [300, 0.3]],
    'Tl-201': [[72, 1]], 'Xe-133': [[81, 1]], 'I-123': [[159, 1]]
  };
  const ETA = { 'Tc-99m': 0.55, 'F-18': 0.5, 'Ga-68': 0.5, 'Lu-177': 0.10, 'Co-57': 0.6, 'Cs-137': 0.25, 'Ba-133': 0.45, 'I-125': 0.75, 'I-131': 0.3, 'In-111': 0.55, 'Ga-67': 0.4, 'Tl-201': 0.5, 'Xe-133': 0.4, 'I-123': 0.55 };
  const PRESETS = [['Wide 30\u2013800', 30, 800], ['Tc-99m', 100, 180], ['Lu-177', 90, 260], ['F-18', 420, 620], ['Cs-137', 600, 720], ['I-125', 15, 60]];
  const REMOVAL = 0.10; // fraction of removable contamination a wipe picks up
  const CHI_LO = 3.33, CHI_HI = 16.92; // df = 9, p between 0.05 and 0.95

  const gauss = () => { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  function poisson(l) {
    if (!(l > 0)) return 0;
    if (l > 30) return Math.max(0, Math.round(l + Math.sqrt(l) * gauss()));
    const L = Math.exp(-l); let k = 0, p = 1;
    do { k++; p *= Math.random(); } while (p > L);
    return k - 1;
  }
  const sigma = e => 0.08 * 662 * Math.sqrt(e / 662) / 2.355;

  function ensure() {
    const lab = A.LAB;
    if (!lab.wc) lab.wc = {
      drift: 1, gainSet: 1, win: [30, 800], sel: 'bkg', mins: 1, assume: 'Tc-99m', wipes: [], n: 1, bg: null, res: null, qc: null, log: [], bgBase: 55, bgx: 1,
      limit: 2000, pkgLimit: 6600, chkDpm: 120000,
      mix: ['Tc-99m', 'Lu-177', ''],
      spots: {
        prep: { where: 'Dose prep hood surface', comps: [{ nuc: 'Tc-99m', dpm: 9000 }, { nuc: 'Lu-177', dpm: 7000 }], area: 100 },
        sink: { where: 'Sink and drain rim', comps: [{ nuc: 'Lu-177', dpm: 5200 }], area: 100 },
        floor: { where: 'Floor by the dose calibrator', comps: [{ nuc: 'F-18', dpm: 1800 }, { nuc: 'Tc-99m', dpm: 400 }], area: 100 },
        bench: { where: 'Bench top by the console', comps: [], area: 100 }
      }
    };
    return lab.wc;
  }
  function rateBins(nuc, dpm, shift) { // counts per minute in each bin
    const out = new Float64Array(NB), L = LINES[nuc];
    if (!L || !(dpm > 0)) return out;
    L.forEach(l => {
      const e = l[0], rate = dpm * ETA[nuc] * l[1], low = e < 60, pk = low ? rate : rate * 0.75, sh = low ? 0 : rate * 0.25, mu = e * shift, s = sigma(mu);
      for (let i = 0; i < NB; i++) {
        const c = (i + 0.5) * BW;
        out[i] += pk * BW * Math.exp(-0.5 * Math.pow((c - mu) / s, 2)) / (s * 2.5066);
        if (!low && c < mu * 0.75) out[i] += sh * BW / (mu * 0.75);
      }
    });
    return out;
  }
  function bgBins(x) {
    const w = ensure(), out = new Float64Array(NB); let sum = 0;
    for (let i = 0; i < NB; i++) { out[i] = Math.exp(-((i + 0.5) * BW) / 250); sum += out[i]; }
    for (let i = 0; i < NB; i++) out[i] *= w.bgBase * x / sum;
    return out;
  }
  const inWin = (i, lo, hi) => { const c = (i + 0.5) * BW; return c >= lo && c < hi; };
  function winSum(bins, lo, hi) { let s = 0; for (let i = 0; i < NB; i++) if (inWin(i, lo, hi)) s += bins[i]; return s; }
  /* counts per decay the instrument assumes for a nuclide in a window: the efficiency stored at calibration, with the gain correct */
  function effNominal(nuc, lo, hi) { return winSum(rateBins(nuc, 1, 1), lo, hi); }

  function setWindow(lo, hi) {
    lo = +lo; hi = +hi; const w = ensure();
    if (!(lo >= 0 && hi > lo && hi <= 800)) return 'Window needs 0 \u2264 lower < upper \u2264 800 keV.';
    w.win = [lo, hi]; return '';
  }
  function sample(sel) {
    const w = ensure(), lab = A.LAB;
    if (sel === 'bkg') return { comps: [] };
    if (sel === 'chk') return { comps: [{ nuc: 'Cs-137', dpm: w.chkDpm * 1.01 }] };
    const s = w.wipes.find(x => x.id === sel); if (!s) return null;
    return { comps: s.comps.map(c => ({ nuc: c.nuc, dpm: c.dpm0 * Math.pow(0.5, (lab.t - s.t0) / H / E.NUC[c.nuc].t) })), wipe: s };
  }
  function count(sel, mins, quiet) {
    const w = ensure(), sm = sample(sel); if (!sm) return 'Pick a sample first.';
    mins = +mins || 1;
    const rb = new Float64Array(NB); sm.comps.forEach(c => { const r = rateBins(c.nuc, c.dpm, w.drift / w.gainSet); for (let i = 0; i < NB; i++) rb[i] += r[i]; });
    const bb = bgBins(w.bgx), bins = new Array(NB);
    for (let i = 0; i < NB; i++) bins[i] = poisson((rb[i] + bb[i]) * mins);
    A.setClock(mins * 60e3);
    const gross = winSum(bins, w.win[0], w.win[1]);
    const res = { sel, mins, lo: w.win[0], hi: w.win[1], gross, cpm: gross / mins, bins, t: A.LAB.t, wipe: sm.wipe || null };
    if (sel === 'bkg') w.bg = { mins, bins: bins.slice() };
    if (!quiet) w.res = res;
    return res;
  }
  function netOf(res) {
    const w = ensure(); if (!w.bg) return null;
    const bgc = winSum(w.bg.bins, res.lo, res.hi), bgcpm = bgc / w.bg.mins;
    return { bgcpm, net: res.cpm - bgcpm, sd: Math.sqrt(res.gross / (res.mins * res.mins) + bgc / (w.bg.mins * w.bg.mins)) };
  }
  function peakKeV(res) {
    let best = -1, bi = -1;
    for (let i = 3; i < NB - 1; i++) { const v = res.bins[i - 1] + res.bins[i] + res.bins[i + 1]; if (v > best) { best = v; bi = i; } }
    return bi < 0 || best < 30 ? null : Math.round((bi + 0.5) * BW);
  }
  /* turn a net count rate into dpm for the nuclide the person assumes */
  function convert(res, nuc) {
    const w = ensure(), n = netOf(res); if (!n) return null;
    const eff = effNominal(nuc, res.lo, res.hi);
    if (!(eff > 1e-4)) return { n, eff, dpm: null };
    const dpm = Math.max(0, n.net) / eff, out = { n, eff, dpm };
    if (res.wipe) {
      const wp = res.wipe, key = wp.key;
      out.surface = dpm / REMOVAL; out.per100 = out.surface / (wp.area / 100);
      out.limit = key === 'pkg' ? w.pkgLimit : w.limit; out.compare = key === 'pkg' ? out.surface : out.per100; out.unit = key === 'pkg' ? 'dpm per 300 cm\u00b2' : 'dpm per 100 cm\u00b2';
      out.ok = out.compare <= out.limit;
    }
    return out;
  }
  function takeWipe(key) {
    const w = ensure(), lab = A.LAB; let sp;
    if (key === 'pkg') { const k = root.DoseApp.Survey.ensure().pkg; sp = { where: 'Incoming package exterior', comps: k.leak ? [{ nuc: 'Lu-177', dpm: 30000 }] : [], area: 300 }; }
    else sp = w.spots[key];
    if (!sp) return 'Unknown location.';
    const wp = { id: 'w' + w.n++, key, where: sp.where, area: sp.area, comps: sp.comps.filter(c => c.dpm > 0).map(c => ({ nuc: c.nuc, dpm0: c.dpm * REMOVAL })), t0: lab.t };
    w.wipes.push(wp); w.sel = wp.id; return '';
  }
  function decon(key) {
    const w = ensure(), sp = w.spots[key];
    if (key === 'pkg') return 'Do not clean a package that leaks. Isolate it and call the RSO.';
    if (!sp) return 'Unknown location.';
    sp.comps.forEach(c => { c.dpm *= 0.03; }); return 'Cleaned ' + sp.where.toLowerCase() + '. Wipe it again to confirm.';
  }
  /* peaks the person could pick out of a counted spectrum, in keV */
  function peaks(res) {
    const sm = []; for (let i = 0; i < NB; i++) sm.push((res.bins[i - 1] || 0) + res.bins[i] + (res.bins[i + 1] || 0));
    const out = [];
    for (let i = 4; i < NB - 4; i++) {
      let top = true; for (let k = -3; k <= 3; k++) if (k && sm[i + k] > sm[i] + (k < 0 ? 0 : -1e-9) && sm[i + k] >= sm[i]) top = false;
      const sh = (sm[i - 8 >= 0 ? i - 8 : 0] + sm[i + 8 < NB ? i + 8 : NB - 1]) / 2;
      if (top && sm[i] > 40 && sm[i] > 1.8 * sh + 10) out.push(Math.round((i + 0.5) * BW));
    }
    return out.slice(0, 5);
  }
  const mainE = nuc => { const L = LINES[nuc]; return L.slice().sort((a, b) => b[1] - a[1])[0][0]; };
  /* strip a mixture: one window on each chosen nuclide's main peak, solve for how much of each is present */
  function resolve(res, nucs) {
    const w = ensure(); if (!w.bg) return { err: 'Count a background first.' };
    nucs = nucs.filter(Boolean).filter((n, i, a) => a.indexOf(n) === i); const n = nucs.length;
    if (n < 1) return { err: 'Pick at least one nuclide.' };
    const wins = nucs.map(k => { const e = mainE(k); return [Math.max(0, e * 0.8), Math.min(800, e * 1.25)]; });
    const b = wins.map(wn => (winSum(res.bins, wn[0], wn[1]) - winSum(w.bg.bins, wn[0], wn[1]) * res.mins / w.bg.mins) / res.mins);
    const M = wins.map(wn => nucs.map(k => effNominal(k, wn[0], wn[1])));
    const aug = M.map((r, i) => r.concat(b[i]));
    for (let c = 0; c < n; c++) {
      let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(aug[r][c]) > Math.abs(aug[p][c])) p = r;
      [aug[c], aug[p]] = [aug[p], aug[c]]; if (Math.abs(aug[c][c]) < 1e-9) return { err: 'Those windows overlap too much to separate the nuclides.' };
      for (let r = 0; r < n; r++) if (r !== c) { const f = aug[r][c] / aug[c][c]; for (let k = c; k <= n; k++) aug[r][k] -= f * aug[c][k]; }
    }
    const rows = nucs.map((k, i) => ({ nuc: k, win: wins[i], dpm: Math.max(0, aug[i][n] / aug[i][i]) }));
    const total = rows.reduce((a, r) => a + r.dpm, 0), out = { rows, total };
    if (res.wipe) { out.surface = total / REMOVAL; out.per100 = out.surface / (res.wipe.area / 100); out.limit = res.wipe.key === 'pkg' ? w.pkgLimit : w.limit; out.compare = res.wipe.key === 'pkg' ? out.surface : out.per100; out.unit = res.wipe.key === 'pkg' ? 'dpm per 300 cm\u00b2' : 'dpm per 100 cm\u00b2'; out.ok = out.compare <= out.limit; }
    return out;
  }
  /* 10 one-minute counts of the check source: chi-square, and rate against what the efficiency predicts */
  function constancy() {
    const w = ensure(), xs = [];
    for (let i = 0; i < 10; i++) xs.push(count('chk', 1, true).cpm);
    const mean = xs.reduce((a, b) => a + b, 0) / xs.length, chi = xs.reduce((a, x) => a + (x - mean) * (x - mean), 0) / mean;
    const exp = effNominal('Cs-137', w.win[0], w.win[1]) * w.chkDpm, dev = (mean / exp - 1) * 100;
    w.qc = { mean, chi, chiOk: chi >= CHI_LO && chi <= CHI_HI, exp, dev, devOk: Math.abs(dev) <= 10, win: w.win.slice(), t: A.LAB.t };
    w.log.push({ t: A.LAB.t, text: 'Constancy: ' + mean.toFixed(0) + ' cpm, chi-square ' + chi.toFixed(1) });
    return w.qc;
  }
  function autoGain() { const w = ensure(); w.gainSet = Math.max(0.85, Math.min(1.15, w.drift)); return 'Gain set to ' + w.gainSet.toFixed(3) + '. The Cs-137 peak now sits at 662 keV.'; }
  function setGain(v) { ensure().gainSet = Math.max(0.85, Math.min(1.15, +v || 1)); }
  const FAULTS = { gain: ['Gain drift: spectrum shifted up 12%', w => { w.drift = 1.12; }], bg: ['Contaminated well tube: background x8', w => { w.bgx = 8; }] };
  function injectFault(k) { if (FAULTS[k]) FAULTS[k][1](ensure()); }
  function clearFaults() { const w = ensure(); w.drift = 1; w.bgx = 1; w.gainSet = 1; }

  root.DoseApp.WC = { NB, BW, LINES, ETA, PRESETS, CHI_LO, CHI_HI, REMOVAL, FAULTS, ensure, setWindow, count, netOf, peakKeV, convert, peaks, resolve, takeWipe, decon, constancy, autoGain, setGain, injectFault, clearFaults, effNominal, sample, rateBins, winSum };
})(typeof window !== 'undefined' ? window : globalThis);
