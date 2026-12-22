/* Lab state, console controller and QC workflows. No DOM access here. */
(function (root) {
  'use strict';
  const E = root.DoseEngine;
  const H = E.H;
  const TZ = 'America/Phoenix';
  const T0 = Date.parse('2026-12-21T07:00:00-07:00');
  const at = s => Date.parse(s);
  const STATE_V = 2; // bump when a saved lab can no longer be restored

  const PRESETS = { F18: 'F-18', Ga67: 'Ga-67', In111: 'In-111', Tc99m: 'Tc-99m', I123: 'I-123', I131: 'I-131', Xe133: 'Xe-133', Tl201: 'Tl-201' };
  const USER_KEYS = { U1: 'Ga-68', U2: 'Co-57', U3: 'Cs-137', U4: 'Ba-133', U5: 'Lu-177' };
  const NUC_ORDER = Object.keys(E.NUC);

  function newSources() {
    const q = (id, nuc, uCi, date, lot, hidden) => ({
      id, label: nuc + ' reference source', nuc, A0: uCi, t0: at(date), vol: 5, container: 'sealed',
      kind: 'qc', lot, hidden, cert: uCi + ' \u00b5Ci on ' + date.slice(0, 10)
    });
    return [
      q('cs', 'Cs-137', 200, '2022-06-01T12:00:00Z', 'CS-4471', 1.007),
      q('co57', 'Co-57', 300, '2026-03-15T12:00:00Z', 'CO-2208', 0.994),
      q('ba', 'Ba-133', 200, '2024-02-01T12:00:00Z', 'BA-1932', 1.004),
      q('co60', 'Co-60', 150, '2023-06-01T12:00:00Z', 'CO-0715', 0.991),
      q('ra', 'Ra-226', 100, '2019-01-01T12:00:00Z', 'RA-0066', 1.006),
      { id: 'lu_ref', label: 'Lu-177 reference ampoule', nuc: 'Lu-177', A0: 1081, t0: at('2026-12-20T12:00:00-07:00'), vol: 5,
        container: 'ampoule', kind: 'ref', lot: 'LU-REF-9', hidden: 0.995, cert: '40.0 MBq (1.081 mCi) on 2026-12-20 12:00' },
      { id: 'tc_v1', label: 'Tc-99m eluate, yesterday', nuc: 'Tc-99m', A0: 1150000, t0: at('2026-12-20T07:00:00-07:00'), vol: 10,
        container: 'vial', cap: 10, kind: 'patient', lot: 'GEN-0421', hidden: 1, mo0: 22, eluate: 'tc_v1', tag: 'Label: 1150 mCi in 10 mL at 07:00 yesterday' },
      { id: 'f18_v', label: 'F-18 FDG multi-dose vial', nuc: 'F-18', A0: 180000, t0: at('2026-12-21T06:30:00-07:00'), vol: 10,
        container: 'vial', cap: 15, kind: 'patient', lot: 'FDG-1221', hidden: 1, tag: 'Label: 180 mCi in 10 mL at 06:30' },
      { id: 'lu_v', label: 'Lu-177 therapy vial', nuc: 'Lu-177', A0: 205405, t0: at('2026-12-21T06:00:00-07:00'), vol: 20,
        container: 'vial', cap: 20, kind: 'patient', lot: 'LUT-5530', hidden: 1, tag: 'Label: 7.60 GBq in 20 mL at 06:00' }
    ];
  }
  function newOrders() {
    const mk = (id, nuc, mCi, hhmm, what, whole) => ({ id, nuc, uCi: mCi * 1000, admin: at('2026-12-21T' + hhmm + ':00-07:00'), what, whole: !!whole, status: 'open', math: { tries: 0, ok: false, shown: false } });
    return [
      mk('o1', 'Tc-99m', 25.0, '09:00', 'Tc-99m MDP bone scan'),
      mk('o2', 'F-18', 10.0, '09:20', 'F-18 FDG PET/CT'),
      mk('o3', 'Tc-99m', 4.0, '10:00', 'Tc-99m MAA lung perfusion'),
      mk('o4', 'Lu-177', 200.0, '11:00', 'Lu-177 therapy, whole vial', true)
    ];
  }
  function newDev(model, seed) {
    const d = E.newDevice(model, seed);
    d.ui = { screen: 'meas', sel: 'Tc-99m', cursor: 0, msg: '', flow: null, bq: false, prompt: null, calNuc: null, pick: null, linMethod: 'decay', top: 0 };
    d.pts = { lin: [], slv: [], geo: [] };
    d.evalRes = {};
    d.settleUntil = 0; d.settleFrom = 0; d.settleMs = 1; d.shown = 0;
    d.qcFrom = 0; d.tagged = false; // log entries before qcFrom no longer count (unit was repaired)
    return d;
  }
  function fresh() {
    return {
      t: T0, devKey: '25R',
      devs: { '25R': newDev('25R', 2501), '55tR': newDev('55tR', 5502) },
      sources: newSources(), chamber: { srcId: null, sleeve: 0, raise: 0, shield: false }, log: [], doses: [], orders: newOrders(),
      gen: { mo0: 1740000, last: at('2026-12-20T07:00:00-07:00'), left: 0, high: false }, eluates: { tc_v1: { t: at('2026-12-20T07:00:00-07:00'), moly: 'pass' } },
      v: STATE_V, seq: 1, nextId: 1, blind: false, instructor: false, fast: false, shift: null, tab: 'shift', note: ''
    };
  }
  let LAB = fresh();
  const dev = () => LAB.devs[LAB.devKey];
  const srcById = id => LAB.sources.find(s => s.id === id);
  const inChamber = () => LAB.chamber.srcId ? srcById(LAB.chamber.srcId) : null;
  const rd = (dv, n) => {
    let s = 0; n = n || 4;
    for (let i = 0; i < n; i++) s += E.read(dv, LAB.chamber, LAB.sources, LAB.t, dv.ui.sel);
    return s / n;
  };
  const certA = src => E.activity(src, LAB.t); // what the certificate says today
  const pad = (n, w) => String(n).padStart(w || 3, '0');
  const fmtDate = (t, long) => new Intl.DateTimeFormat('en-CA', Object.assign({ timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }, long ? {} : {})).format(t).replace(',', '');
  const fmtTime = t => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(t);
  const dayKey = t => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(t);

  function logQC(e) {
    e.id = LAB.nextId++; e.t = LAB.t; e.dev = LAB.devKey;
    if (LAB.chamber.raise > 0.4) e.note = ((e.note ? e.note + '. ' : '') + 'Dipper raised ' + LAB.chamber.raise + ' cm');
    LAB.log.push(e);
    return e;
  }
  /* How long the display takes to settle. The CRC-25R manual gives 4 s above 20 uCi and up to 25 s below;
     the CRC-55tR data sheet gives 2 s, or 4 to 16 s for very low activity. */
  function settleTime(dv, uCi, has) {
    if (LAB.fast) return 500;
    const fast = dv.model === '55tR' ? 1800 : 3500, slow = dv.model === '55tR' ? 15000 : 23500, a = Math.abs(uCi);
    return !has || a >= 20 ? fast : fast + (slow - fast) * (1 - a / 20);
  }
  function settle(ms) {
    Object.values(LAB.devs).forEach(d => {
      const target = E.read(d, LAB.chamber, LAB.sources, LAB.t, d.ui.sel, { noNoise: true });
      d.settleFrom = d.shown; d.settleMs = Math.min(ms || Infinity, settleTime(d, target, !!LAB.chamber.srcId)); d.settleUntil = Date.now() + d.settleMs;
    });
  }
  const settling = dv => Date.now() < dv.settleUntil;
  const WAIT = 'Still settling: wait for a steady reading';

  /* ---------- hardware actions ---------- */
  function setClock(dt) { LAB.t += dt; }
  function place(id) { LAB.chamber.srcId = id; LAB.chamber.raise = 0; LAB.chamber.shield = false; settle(); }
  function remove() { Object.assign(LAB.chamber, { srcId: null, sleeve: 0, raise: 0, shield: false }); settle(); }
  function setShield(on) { LAB.chamber.shield = !!on; settle(); }
  function setRaise(cm) { LAB.chamber.raise = Math.max(0, Math.min(E.WELL.maxRaise, Math.round(cm * 2) / 2)); settle(1200); }
  function setSleeve(i) { LAB.chamber.sleeve = i; settle(); }
  function addDiluent(id, ml) {
    const s = srcById(id);
    if (s && s.container !== 'sealed' && s.container !== 'ampoule') { s.vol = Math.min(s.cap || 10, +(s.vol + ml).toFixed(2)); settle(); }
  }
  function addGeoKit() {
    const n = seq++, mk = (suffix, label, container, vol, cap) => ({ id: 'geo' + n + suffix, label, nuc: 'Lu-177', A0: 1000, t0: LAB.t, vol, cap, container, kind: 'patient', lot: 'GEOKIT-' + n, hidden: 1, tag: 'Geometry kit: 1.000 mCi Lu-177 in each container' });
    LAB.sources.push(mk('a', 'Lu-177 glass ampoule, 5 mL', 'ampoule', 5, 5), mk('b', 'Lu-177 plastic syringe, 5 mL', 'syringe', 5, 10), mk('c', 'Lu-177 glass vial, 10 mL in 20 mL vial', 'vial', 10, 20));
  }
  const MAX_DRAW = 10; // largest syringe on the bench, mL
  function draw(vialId, ml) {
    const v = srcById(vialId); if (!v || !(ml > 0)) return null;
    if (ml > MAX_DRAW || ml > v.vol + 1e-6) return null;
    const n = LAB.seq++, s = E.drawDose(v, ml, LAB.t, 'syr' + n);
    s.label = v.nuc + ' syringe #' + n; s.tag = 'Drew ' + ml + ' mL at ' + fmtTime(LAB.t); s.eluate = v.eluate; LAB.sources.push(s); return s;
  }
  function drawProblem(vialId, ml) {
    const v = srcById(vialId);
    if (!v || !(ml > 0)) return 'Enter a volume above zero.';
    if (ml > v.vol + 1e-6) return 'Only ' + v.vol.toFixed(2) + ' mL is left in this vial.';
    if (ml > MAX_DRAW) return 'The largest syringe here holds ' + MAX_DRAW + ' mL.';
    return '';
  }
  /* Milk the generator: yield depends on the Mo-99 left and the hours since the last elution. */
  function elute() {
    const g = LAB.gen, y = E.genYield(g, LAB.t), out = y.tc * 0.92, n = LAB.seq++, id = 'tc_e' + n, mCi = out / 1000;
    if (y.hours < 1 / 60) return 'The column was just eluted. Give it time to build up Tc-99m.';
    const ratio = g.high ? 0.24 + Math.random() * 0.06 : 0.008 + Math.random() * 0.02;
    const amt = mCi >= 100 ? mCi.toFixed(0) : mCi.toFixed(1);
    LAB.gen = { mo0: y.mo, last: LAB.t, left: y.tc - out, high: g.high };
    LAB.sources.push({ id, label: 'Tc-99m eluate ' + fmtTime(LAB.t), nuc: 'Tc-99m', A0: out, t0: LAB.t, vol: 10, container: 'vial', cap: 10, kind: 'patient', lot: 'GEN-0421', hidden: 1, mo0: ratio * mCi, eluate: id, tag: 'Label: ' + amt + ' mCi in 10 mL at ' + fmtTime(LAB.t) });
    LAB.eluates[id] = { t: LAB.t, moly: null };
    logQC({ type: 'Elution', src: 'GEN-0421', nuc: 'Tc-99m', cal: '', exp: null, meas: out, pct: null, limit: null, result: '', note: y.hours.toFixed(1) + ' h since the last elution' });
    return 'Eluted ' + amt + ' mCi in 10 mL. Run the Mo-99 breakthrough test before using it.';
  }
  function discard(id) { if (LAB.chamber.srcId === id) remove(); LAB.sources = LAB.sources.filter(s => s.id !== id); }

  const FAULTS = {
    drift: ['Sensitivity drift, -7%', d => d.faults.drift = -0.07],
    sat: ['High-activity saturation', d => d.faults.sat = 0.3],
    offset: ['Electrometer offset, +0.6 \u00b5Ci', d => d.faults.offset = 0.6],
    hv: ['Chamber voltage low', d => d.faults.hvLow = true],
    contam: ['Contaminated well liner', d => { d.faults.contam = 3; d.faults.where = 'liner'; }],
    wellcontam: ['Contamination under the liner', d => { d.faults.contam = 3; d.faults.where = 'well'; }],
    badcal: ['Corrupted Tc-99m cal #', d => d.cal['Tc-99m'] = 100],
    moly: ['Mo-99 breakthrough in the next eluate', () => LAB.gen.high = true]
  };
  function injectFault(k) { FAULTS[k][1](dev()); }
  function clearFaults() {
    const d = dev(); d.faults = { drift: 0, sat: 0, offset: 0, hvLow: false, contam: 0 };
    d.cal['Tc-99m'] = d.baseCal['Tc-99m']; LAB.gen.high = false;
  }
  function activeFaults(d) {
    const f = d.faults, o = [];
    if (f.drift) o.push('Sensitivity drift ' + (f.drift * 100).toFixed(0) + '%');
    if (f.sat) o.push('High-activity saturation');
    if (f.offset) o.push('Electrometer offset');
    if (f.hvLow) o.push('Chamber voltage low');
    if (f.contam) o.push(f.where === 'well' ? 'Contamination under the liner' : 'Contaminated liner');
    if (d.cal['Tc-99m'] !== d.baseCal['Tc-99m']) o.push('Tc-99m cal # changed');
    if (LAB.gen.high) o.push('Mo-99 breakthrough in the next eluate');
    return o;
  }

  /* ---------- live readout ---------- */
  function live(dv) {
    dv = dv || dev();
    let v = E.read(dv, LAB.chamber, LAB.sources, LAB.t, dv.ui.sel);
    const wait = settling(dv);
    if (wait) v += (dv.settleFrom - v) * Math.exp(-6 * (1 - (dv.settleUntil - Date.now()) / dv.settleMs)); // climbs or falls toward the reading
    dv.shown = v;
    if (Math.abs(v) < 0.0005) v = 0;
    const f = E.fmt(v, dv.ui.bq);
    return wait ? { text: f[0], unit: f[1], raw: NaN, settling: true } : { text: f[0], unit: f[1], raw: v };
  }
  function emptyChamber(dv) { return !LAB.chamber.srcId; }

  /* ---------- screens ---------- */
  const item = (label, act, sub) => ({ label, act, sub });
  const go = (dv, s) => { dv.ui.screen = s; dv.ui.cursor = 0; dv.ui.msg = ''; };
  const L = (t, cls) => ({ t, cls });
  const calStr = (dv, n) => pad(dv.cal[n], 3);
  const verdict = r => r === 'pass' ? 'PASS' : r === 'fail' ? 'FAIL' : 'REPAIR';

  function nuclideItems(dv, onPick) {
    return NUC_ORDER.map(n => item(n, () => onPick(n), 'cal # ' + calStr(dv, n) + (dv.cal[n] !== E.NUC[n].ds ? ' *' : '')));
  }

  const SCR = {
    meas: {
      view(dv) {
        const src = inChamber(), lv = live(dv);
        const lines = [];
        if (!src) lines.push(L('Chamber empty', 'dim'));
        else if (LAB.chamber.shield) lines.push(L('In moly shield', 'dim'));
        const bk = dv.bkgTrue + dv.faults.contam - dv.bkgStored;
        if (Math.abs(bk) * 100 / dv.cal[dv.ui.sel] > 0.25) lines.push(L('Run BKG: reading drifted', 'warn'));
        return { title: dv.ui.sel + '   CAL# ' + calStr(dv, dv.ui.sel), lines, big: true, hint: 'ENTER records the reading' };
      },
      key(dv, k) {
        if (k === 'ENTER') {
          const src = inChamber(); if (!src) { dv.ui.msg = 'No source in chamber'; return; }
          const lv = live(dv); if (lv.settling) { dv.ui.msg = WAIT; return; }
          const v = rd(dv);
          LAB.doses.push({ id: LAB.nextId++, t: LAB.t, dev: LAB.devKey, nuc: dv.ui.sel, src: src.label, uCi: v, cal: dv.cal[dv.ui.sel] });
          dv.ui.msg = 'Printed: ' + E.fmtText(v, dv.ui.bq);
        }
        if (k === 'UP' || k === 'DOWN') {
          const i = NUC_ORDER.indexOf(dv.ui.sel), n = NUC_ORDER.length;
          dv.ui.sel = NUC_ORDER[(i + (k === 'UP' ? -1 : 1) + n) % n];
        }
      }
    },
    menu: {
      view(dv) {
        return { title: 'MAIN MENU', items: [
          item('Test menu', () => go(dv, 'test')),
          item('Calculations', () => startCalc(dv)),
          item('Setup', () => go(dv, 'setup')),
          item('Source data', () => go(dv, 'sources'))] };
      }
    },
    test: {
      view(dv) {
        return { title: 'TEST MENU', items: [
          item('Daily test', () => startDaily(dv), 'zero, bkg, volts, constancy'),
          item('Chamber volts', () => chamberVolts(dv)),
          item('Accuracy', () => go(dv, 'accuracy'), 'certified sources'),
          item('Linearity', () => go(dv, 'linearity'), dv.ui.linMethod === 'decay' ? 'decay method' : 'sleeve method'),
          item('Geometry', () => go(dv, 'geometry'), 'volume variation'),
          item('Moly assay', () => { dv.ui.flow = { step: 0, rows: [] }; go(dv, 'moly'); }, 'Mo-99 breakthrough')] };
      }
    },
    setup: {
      view(dv) {
        return { title: 'SETUP', items: [
          item('Calibration numbers', () => { dv.ui.pick = 'cal'; go(dv, 'nuclpick'); }, 'dial settings'),
          item('Daily sources', () => go(dv, 'dailysrc'), dv.dailySources.join(', ')),
          item('Test limits', () => go(dv, 'limits')),
          item('Units: ' + (dv.ui.bq ? 'Bq' : 'Ci'), () => { dv.ui.bq = !dv.ui.bq; })] };
      }
    },
    limits: {
      view(dv) {
        const t = dv.tol;
        return { title: 'TEST LIMITS', lines: [L('Constancy   +/-' + t.constancy + '%'), L('Accuracy    +/-' + t.accuracy + '%'),
          L('Linearity   +/-' + t.linearity + '%'), L('Geometry    +/-' + t.geometry + '%'), L('Repair above +/-' + t.repair + '%', 'warn')], hint: 'Facility defaults' };
      },
      key(dv, k) { if (k === 'ENTER') go(dv, 'setup'); }
    },
    dailysrc: {
      view(dv) {
        return { title: 'DAILY SOURCES', hint: 'Select to toggle', items: E.QC_NUCS.map(n => item((dv.dailySources.includes(n) ? '[x] ' : '[ ] ') + n, () => {
          const i = dv.dailySources.indexOf(n); if (i >= 0 && dv.dailySources.length === 1) { dv.ui.msg = 'Keep at least one daily source'; return; } if (i >= 0) dv.dailySources.splice(i, 1); else dv.dailySources.push(n);
        })) };
      }
    },
    sources: {
      view(dv) {
        return { title: 'SOURCE DATA', hint: 'Certificate, decay corrected', items: LAB.sources.filter(s => s.kind !== 'patient').map(s =>
          item(s.nuc + '  ' + s.lot, () => { dv.ui.msg = s.nuc + ' now ' + E.fmtText(certA(s), dv.ui.bq); }, E.fmtText(certA(s), dv.ui.bq))) };
      }
    },
    nuclpick: {
      view(dv) { return { title: dv.ui.pick === 'cal' ? 'CHOOSE NUCLIDE FOR CAL #' : 'SELECT NUCLIDE', items: nuclideItems(dv, n => pickNuclide(dv, n)) }; }
    },
    calnuc: {
      view(dv) {
        const n = dv.ui.calNuc, def = E.NUC[n].ds;
        return { title: n + ' CALIBRATION #', lines: [L('Stored   ' + calStr(dv, n) + (dv.cal[n] !== def ? '  (edited)' : ''), dv.cal[n] !== def ? 'warn' : ''), L('Default  ' + pad(def, 3), 'dim')],
          items: [item('Enter new number', () => openPrompt(dv, 'cal', 'New cal # for ' + n, '')), item('Restore default', () => { setCal(n, def); dv.ui.msg = 'Restored ' + pad(def, 3); })] };
      }
    },
    prompt: {
      view(dv) {
        const p = dv.ui.prompt;
        return { title: p.label, lines: [L('> ' + p.value + '_', 'big')], hint: 'Digits, . then ENTER. CE clears' };
      },
      key(dv, k) {
        const p = dv.ui.prompt;
        if (/^[0-9.]$/.test(k)) { if (p.value.length < 8) p.value += k; }
        else if (k === 'CE') p.value = p.value.slice(0, -1);
        else if (k === 'ENTER') promptDone(dv, p);
      }
    },
    daily: {
      view(dv) {
        const f = dv.ui.flow, lines = [];
        f.rows.forEach(r => lines.push(L(r.text, r.result)));
        if (f.i < f.steps.length) lines.push(L(stepPrompt(dv, f), 'prompt'));
        else lines.push(L(f.allPass ? 'DAILY TEST PASSED' : 'DAILY TEST FAILED: see log', f.allPass ? 'pass' : 'fail'));
        return { title: 'DAILY TEST', lines, tail: true, hint: f.i < f.steps.length ? 'ENTER runs the step' : 'ENTER to finish' };
      },
      key(dv, k) { if (k === 'ENTER') dailyStep(dv); }
    },
    moly: {
      view(dv) {
        const f = dv.ui.flow, lines = f.rows.slice();
        if (f.step === 0) lines.push(L('Eluate in moly shield, ENTER', 'prompt'));
        else if (f.step === 1) lines.push(L('Take vial out of shield, ENTER', 'prompt'));
        return { title: 'MOLY ASSAY', lines, tail: true, hint: '' };
      },
      key(dv, k) { if (k === 'ENTER') molyStep(dv); }
    },
    accuracy: {
      view(dv) {
        return { title: 'ACCURACY TEST', hint: 'Pick a certified source', items: LAB.sources.filter(s => s.kind !== 'patient').map(s => item(s.nuc + '  ' + s.lot, () => {
          dv.ui.flow = { src: s.id, rows: [] }; dv.ui.sel = s.nuc; go(dv, 'accrun'); }, E.fmtText(certA(s), dv.ui.bq))) };
      }
    },
    accrun: {
      view(dv) {
        const s = srcById(dv.ui.flow.src), lines = dv.ui.flow.rows.slice();
        if (!lines.length) lines.push(L('Place ' + s.nuc + ' ' + s.lot, 'prompt'), L('Cal # ' + calStr(dv, s.nuc), 'dim'));
        return { title: 'ACCURACY ' + s.nuc, lines, tail: true, hint: 'ENTER measures, CE back' };
      },
      key(dv, k) {
        if (k === 'CE') { go(dv, 'accuracy'); return; }
        if (k !== 'ENTER') return;
        const s = srcById(dv.ui.flow.src);
        if (LAB.chamber.srcId !== s.id) { dv.ui.msg = 'Place ' + s.nuc + ' ' + s.lot; return; }
        if (settling(dv)) { dv.ui.msg = WAIT; return; }
        dv.ui.sel = s.nuc;
        const m = rd(dv), e = certA(s), p = E.devPct(m, e), r = E.grade(dv, p, 'accuracy');
        logQC({ type: 'Accuracy', src: s.nuc + ' ' + s.lot, nuc: s.nuc, cal: dv.cal[s.nuc], exp: e, meas: m, pct: p, limit: dv.tol.accuracy, result: r,
          note: r === 'pass' ? '' : (dv.cal[s.nuc] !== E.NUC[s.nuc].ds ? 'Cal # edited from default' : '') });
        dv.ui.flow.rows = [L('Meas ' + E.fmtText(m, dv.ui.bq)), L('Exp  ' + E.fmtText(e, dv.ui.bq)), L((p >= 0 ? '+' : '') + p.toFixed(2) + '%  ' + verdict(r), r)];
      }
    },
    linearity: {
      view(dv) {
        const m = dv.ui.linMethod, pts = m === 'decay' ? dv.pts.lin : dv.pts.slv, res = dv.evalRes[m];
        const lines = [L(m === 'decay' ? 'Decay method, ' + pts.length + ' pts' : 'Sleeve method, ' + pts.length + ' pts', 'dim')];
        if (res && res.ok) lines.push(L('Max dev ' + res.max.toFixed(2) + '%  ' + (res.pass ? 'PASS' : 'FAIL'), res.pass ? 'pass' : 'fail'));
        return { title: 'LINEARITY', lines, items: [
          item('Record point', () => recordPoint(dv, 'lin'), m === 'decay' ? 'source in chamber' : 'current sleeve'),
          item('Evaluate', () => evaluate(dv, 'lin')),
          item('Method: ' + m, () => { dv.ui.linMethod = m === 'decay' ? 'sleeve' : 'decay'; }),
          item('Clear points', () => { (m === 'decay' ? dv.pts.lin : dv.pts.slv).length = 0; delete dv.evalRes[m]; })] };
      }
    },
    geometry: {
      view(dv) {
        const res = dv.evalRes.geo, lines = [L(dv.pts.geo.length + ' volumes recorded', 'dim')];
        if (res && res.ok) lines.push(L('Max dev ' + res.max.toFixed(2) + '%  ' + (res.pass ? 'PASS' : 'FAIL'), res.pass ? 'pass' : 'fail'));
        return { title: 'GEOMETRY', lines, items: [
          item('Record point', () => recordPoint(dv, 'geo'), 'current volume'),
          item('Evaluate', () => evaluate(dv, 'geo')),
          item('Clear points', () => { dv.pts.geo.length = 0; delete dv.evalRes.geo; })] };
      }
    },
    volts: {
      view(dv) {
        const f = dv.ui.flow;
        return { title: 'CHAMBER VOLTS', lines: [L(f.v.toFixed(1) + ' V   nominal ' + E.HV_NOMINAL, ''), L(verdict(f.r), f.r)], hint: 'ENTER returns' };
      },
      key(dv, k) { if (k === 'ENTER') go(dv, 'test'); }
    },
    time: {
      view(dv) { return { title: 'DATE AND TIME', lines: [L(fmtDate(LAB.t))], hint: 'Set with the lab clock buttons' }; },
      key(dv, k) { if (k === 'ENTER') go(dv, 'meas'); }
    },
    calc: {
      view(dv) {
        const f = dv.ui.flow;
        return { title: 'DECAY CALC ' + dv.ui.sel, lines: [L(f.a + ' mCi  after ' + f.h + ' h'), L('= ' + f.out, 'pass')], hint: 'ENTER returns' };
      },
      key(dv, k) { if (k === 'ENTER') go(dv, 'meas'); }
    }
  };

  function pickNuclide(dv, n) {
    if (dv.ui.pick === 'cal') { dv.ui.calNuc = n; dv.ui.pick = null; go(dv, 'calnuc'); }
    else { dv.ui.sel = n; go(dv, 'meas'); }
  }
  function openPrompt(dv, kind, label, value, extra) {
    dv.ui.prompt = { kind, label, value: value || '', extra: extra || null }; go(dv, 'prompt');
  }
  function promptDone(dv, p) {
    const v = parseFloat(p.value);
    if (!(v >= 0)) { dv.ui.msg = 'Enter a number'; return; }
    if (p.kind === 'cal') {
      if (v < 1 || v > 9999 || v !== Math.round(v)) { dv.ui.msg = 'Cal # is a whole number 1 to 9999'; return; }
      setCal(dv.ui.calNuc, v); go(dv, 'calnuc'); dv.ui.msg = 'Saved ' + pad(v, 3);
    } else if (p.kind === 'calcA') {
      openPrompt(dv, 'calcH', 'Elapsed hours', '', v);
    } else if (p.kind === 'calcH') {
      const n = dv.ui.sel, a = p.extra, out = a * Math.pow(0.5, v / E.NUC[n].t);
      dv.ui.flow = { a, h: v, out: out.toFixed(3) + ' mCi' }; go(dv, 'calc');
    }
  }
  function startCalc(dv) { openPrompt(dv, 'calcA', 'Activity (mCi) ' + dv.ui.sel, ''); }

  function chamberVolts(dv) {
    const v = E.hv(dv), p = Math.abs(v / E.HV_NOMINAL - 1) * 100, r = p <= 5 ? 'pass' : 'fail';
    dv.ui.flow = { v, r };
    logQC({ type: 'Chamber volts', src: '', nuc: '', cal: '', exp: E.HV_NOMINAL, meas: v, pct: (v / E.HV_NOMINAL - 1) * 100, limit: 5, result: r, unitless: 'V', note: '' });
    go(dv, 'volts');
  }

  /* Daily test */
  function startDaily(dv) {
    const steps = ['zero', 'bkg', 'volts', 'data'];
    const long = dv.dailySources.includes('Cs-137') ? 'Cs-137' : dv.dailySources[0];
    dv.dailySources.slice().sort((a, b) => (b === long) - (a === long)).forEach(n => {
      steps.push('src:' + n);
      if (n === long) E.ROUTINE.forEach(x => steps.push('on:' + n + ':' + x));
    });
    dv.ui.flow = { steps, i: 0, rows: [], allPass: true }; go(dv, 'daily');
  }
  function stepPrompt(dv, f) {
    const s = f.steps[f.i];
    if (s.startsWith('src:')) return 'Place ' + s.slice(4) + ', ENTER';
    if (s.startsWith('on:')) return s.split(':')[1] + ' on ' + s.split(':')[2] + ' setting, ENTER';
    return ({ zero: 'Empty chamber, ENTER', bkg: 'Background, ENTER', volts: 'Chamber volts, ENTER', data: 'Data check, ENTER' })[s];
  }
  function dailyStep(dv) {
    const f = dv.ui.flow;
    if (f.i >= f.steps.length) { go(dv, 'test'); return; }
    const s = f.steps[f.i];
    if (settling(dv)) { dv.ui.msg = WAIT; return; }
    const add = (text, result) => { f.rows.push({ text, result }); if (result !== 'pass') f.allPass = false; f.i++; };
    if (s === 'zero') {
      if (!emptyChamber(dv)) { dv.ui.msg = 'Remove source from chamber'; return; }
      const off = Math.abs(dv.faults.offset), r = off < 0.25 ? 'pass' : 'fail';
      logQC({ type: 'Auto zero', src: '', nuc: '', cal: '', exp: 0, meas: dv.faults.offset, pct: null, limit: 0.25, result: r, unitless: '\u00b5Ci', note: r === 'pass' ? '' : 'Zero offset ' + off.toFixed(2) + ' \u00b5Ci' });
      add('AUTO ZERO  ' + verdict(r), r);
    } else if (s === 'bkg') {
      if (!emptyChamber(dv)) { dv.ui.msg = 'Remove source from chamber'; return; }
      const b = E.measureBackground(dv), r = b <= dv.bkgLimit ? 'pass' : 'fail';
      if (r === 'pass') dv.bkgStored = b; // a high background is never subtracted
      logQC({ type: 'Background', src: '', nuc: '', cal: '', exp: dv.bkgLimit, meas: b, pct: null, limit: dv.bkgLimit, result: r, unitless: '\u00b5Ci eq', note: r === 'pass' ? '' : 'High: check liner, wipe well' });
      add('BKG ' + b.toFixed(2) + '  ' + verdict(r), r);
    } else if (s === 'volts') {
      const v = E.hv(dv), r = Math.abs(v / E.HV_NOMINAL - 1) <= 0.05 ? 'pass' : 'fail';
      logQC({ type: 'Chamber volts', src: '', nuc: '', cal: '', exp: E.HV_NOMINAL, meas: v, pct: (v / E.HV_NOMINAL - 1) * 100, limit: 5, result: r, unitless: 'V', note: '' });
      add('VOLTS ' + v.toFixed(0) + ' V  ' + verdict(r), r);
    } else if (s === 'data') {
      add('DATA CHECK  PASS', 'pass');
    } else {
      const on = s.startsWith('on:') ? s.split(':')[2] : '', nuc = s.split(':')[1], src = inChamber();
      if (!src || src.nuc !== nuc || src.kind !== 'qc') { dv.ui.msg = 'Place the ' + nuc + ' reference source'; return; }
      dv.ui.sel = on || nuc;
      const m = rd(dv), e = on ? E.reference(dv, src, LAB.t, on) : certA(src), p = E.devPct(m, e), r = E.grade(dv, p, 'constancy');
      logQC({ type: 'Constancy', src: nuc + (on ? ' on ' + on + ' setting' : ' ' + src.lot), nuc, on, cal: dv.cal[on || nuc], exp: e, meas: m, pct: p, limit: dv.tol.constancy, result: r,
        note: r === 'pass' ? '' : (r === 'repair' ? 'Exceeds repair limit' : '') });
      add((on ? on + ' set' : nuc) + ' ' + (p >= 0 ? '+' : '') + p.toFixed(1) + '%  ' + verdict(r), r);
    }
  }

  /* Mo-99 breakthrough: shielded reading first, then the bare vial, then the ratio */
  function molyStep(dv) {
    const f = dv.ui.flow, src = inChamber();
    if (f.step > 1) { go(dv, 'test'); return; }
    if (!src || !src.eluate || src.container !== 'vial') { dv.ui.msg = 'Place a Tc-99m eluate vial'; return; }
    if (settling(dv)) { dv.ui.msg = WAIT; return; }
    if (f.step === 0) {
      if (!LAB.chamber.shield) { dv.ui.msg = 'Put the vial in the moly shield first'; return; }
      dv.ui.sel = 'Tc-99m'; f.src = src.id; f.mo = Math.max(0, rd(dv)); f.rows.push(L('Mo-99  ' + E.fmtText(f.mo, false))); f.step = 1; return;
    }
    if (src.id !== f.src) { dv.ui.msg = 'Use the same vial for both readings'; return; }
    if (LAB.chamber.shield) { dv.ui.msg = 'Take the vial out of the shield'; return; }
    dv.ui.sel = 'Tc-99m';
    const tc = rd(dv), ratio = f.mo / (tc / 1000), r = ratio <= E.MO_LIMIT ? 'pass' : 'fail';
    f.rows.push(L('Tc-99m ' + E.fmtText(tc, false)), L('Mo/Tc ' + ratio.toFixed(3) + ' uCi/mCi  ' + verdict(r), r)); f.step = 2;
    LAB.eluates[src.eluate].moly = r; LAB.eluates[src.eluate].ratio = ratio;
    logQC({ type: 'Mo-99 breakthrough', src: src.label, nuc: 'Tc-99m', cal: dv.cal['Tc-99m'], exp: E.MO_LIMIT, meas: ratio, pct: null, limit: E.MO_LIMIT, result: r, unitless: '\u00b5Ci/mCi',
      note: r === 'pass' ? '' : 'Do not use this eluate. Tell the RSO: a result over the limit is reportable' });
  }

  /* ---------- service: what a tech can do about a failed test ---------- */
  function service(kind) {
    const d = dev(), f = d.faults, log = note => logQC({ type: 'Service', src: '', nuc: '', cal: '', exp: null, meas: null, pct: null, limit: null, result: '', note });
    if (['liner', 'clean'].includes(kind) && LAB.chamber.srcId) return 'Take the source out of the chamber first.';
    if (kind === 'liner') { if (f.where === 'liner') f.contam = 0; setClock(5 * 60e3); log('Replaced the well liner'); return 'New liner in. Repeat the background.'; }
    if (kind === 'clean') { if (f.where === 'well') f.contam = 0; setClock(15 * 60e3); log('Cleaned the well and dipper'); return 'Well and dipper cleaned. Repeat the background.'; }
    if (kind === 'tag') { d.tagged = true; log('Tagged out of service'); return 'Tagged out. Use the other console and call for service.'; }
    if (kind === 'repair') {
      Object.assign(f, { drift: 0, sat: 0, offset: 0, hvLow: false }); setClock(24 * H);
      log('Returned from repair'); d.qcFrom = LAB.nextId; d.tagged = false; d.pts = { lin: [], slv: [], geo: [] }; d.evalRes = {};
      return 'Back from repair a day later. Repeat accuracy, linearity, geometry and the daily test before using it.';
    }
    return '';
  }

  /* Linearity and geometry points */
  function recordPoint(dv, kind) {
    const src = inChamber();
    if (!src) { dv.ui.msg = 'No source in chamber'; return; }
    if (dv.ui.sel !== src.nuc) { dv.ui.msg = 'Select ' + src.nuc + ' first'; return; }
    if (settling(dv)) { dv.ui.msg = WAIT; return; }
    const m = rd(dv);
    if (kind === 'geo') {
      if (src.container === 'sealed' || src.container === 'ampoule') { dv.ui.msg = 'Use a vial or syringe'; return; }
      dv.pts.geo.push({ t: LAB.t, nuc: src.nuc, vol: src.vol, meas: m, srcId: src.id });
    } else if (dv.ui.linMethod === 'decay') {
      const last = dv.pts.lin[dv.pts.lin.length - 1];
      if (last && last.srcId !== src.id) { dv.ui.msg = 'Same source for every point'; return; }
      if (last && LAB.t === last.t) { dv.ui.msg = 'Advance the lab clock first'; return; }
      dv.pts.lin.push({ t: LAB.t, nuc: src.nuc, meas: m, srcId: src.id });
    } else {
      dv.pts.slv.push({ t: LAB.t, nuc: src.nuc, meas: m, sleeve: LAB.chamber.sleeve, srcId: src.id });
    }
    dv.ui.msg = 'Recorded ' + E.fmtText(m, dv.ui.bq);
  }
  function evaluate(dv, kind) {
    let res, type, note = '';
    if (kind === 'geo') {
      res = E.evalGeometry(dv.pts.geo, dv.tol.geometry); type = 'Geometry'; dv.evalRes.geo = res;
    } else if (dv.ui.linMethod === 'decay') {
      const nuc = (dv.pts.lin[0] || {}).nuc;
      res = nuc ? E.evalDecayLinearity(dv.pts.lin, nuc, dv.tol.linearity) : { ok: false, msg: 'No points yet.' };
      type = 'Linearity (decay)'; dv.evalRes.decay = res;
    } else {
      res = E.evalSleeve(dv.pts.slv, dv.tol.linearity); type = 'Linearity (sleeve)'; dv.evalRes.sleeve = res;
    }
    if (!res.ok) { dv.ui.msg = res.msg; return; }
    const r = res.pass ? 'pass' : (res.max > dv.tol.repair ? 'repair' : 'fail');
    const first = res.rows[0];
    logQC({ type, src: dv.pts[kind === 'geo' ? 'geo' : (dv.ui.linMethod === 'decay' ? 'lin' : 'slv')].length + ' points', nuc: (dv.pts[kind === 'geo' ? 'geo' : (dv.ui.linMethod === 'decay' ? 'lin' : 'slv')][0] || {}).nuc || '',
      cal: dv.cal[(dv.pts[kind === 'geo' ? 'geo' : (dv.ui.linMethod === 'decay' ? 'lin' : 'slv')][0] || {}).nuc || 'Tc-99m'], exp: null, meas: null, pct: res.max, limit: kind === 'geo' ? dv.tol.geometry : dv.tol.linearity, result: r, note: 'Max deviation across ' + res.rows.length + ' points' });
    dv.ui.msg = 'Max dev ' + res.max.toFixed(2) + '%  ' + verdict(r);
  }

  /* ---------- key dispatch ---------- */
  function press(k) {
    const dv = dev(), ui = dv.ui;
    ui.msg = '';
    const scr = SCR[ui.screen];
    const inFlow = ['daily', 'moly', 'accrun', 'prompt'].includes(ui.screen);
    if (PRESETS[k] || USER_KEYS[k]) {
      const n = PRESETS[k] || USER_KEYS[k];
      if (ui.screen === 'nuclpick' || ui.screen === 'meas' || ui.screen === 'calnuc' || ui.screen === 'menu' || ui.screen === 'setup') pickNuclide(dv, n);
      else ui.msg = 'Not during a test';
      return;
    }
    switch (k) {
      case 'HOME': ui.flow = null; ui.pick = null; go(dv, 'meas'); return;
      case 'MENU': ui.flow = null; go(dv, 'menu'); return;
      case 'TEST': ui.flow = null; go(dv, 'test'); return;
      case 'NUCL': ui.pick = null; go(dv, 'nuclpick'); return;
      case 'CAL#': ui.pick = 'cal'; go(dv, 'nuclpick'); return;
      case 'SOURCES': go(dv, 'sources'); return;
      case 'TIME': go(dv, 'time'); return;
      case 'Ci/Bq': ui.bq = !ui.bq; return;
      case 'BKG': if (ui.screen === 'meas') { backgroundKey(dv); return; } break;
      case 'ENTER': if (scr && scr.view(dv).items && !inFlow && !scr.key) { activateItem(dv); return; } break;
      case 'UP': case 'DOWN': {
        const v = scr && scr.view(dv);
        if (v && v.items) { const n = v.items.length; ui.cursor = (ui.cursor + (k === 'UP' ? -1 : 1) + n) % n; return; }
        break;
      }
      case 'CE': {
        if (!inFlow && ui.screen !== 'meas') { backOut(dv); return; }
        break;
      }
    }
    if (scr && scr.key) {
      // screens with both items and their own key handler: items win for ENTER
      const v = scr.view(dv);
      if (k === 'ENTER' && v.items && !inFlow) { activateItem(dv); return; }
      scr.key(dv, k);
    } else if (k === 'ENTER') activateItem(dv);
  }
  function backOut(dv) {
    const s = dv.ui.screen;
    const up = { test: 'meas', menu: 'meas', setup: 'menu', sources: 'meas', nuclpick: 'meas', calnuc: 'nuclpick', linearity: 'test', geometry: 'test', accuracy: 'test', moly: 'test', limits: 'setup', dailysrc: 'setup', volts: 'test', time: 'meas', calc: 'meas' };
    go(dv, up[s] || 'meas');
  }
  function backgroundKey(dv) {
    if (!emptyChamber(dv)) { dv.ui.msg = 'Remove source, then BKG'; return; }
    if (settling(dv)) { dv.ui.msg = WAIT; return; }
    const b = E.measureBackground(dv), hi = b > dv.bkgLimit;
    if (!hi) dv.bkgStored = b;
    dv.ui.msg = hi ? 'BKG HIGH ' + b.toFixed(2) + ': check liner' : 'BKG stored ' + b.toFixed(2);
    logQC({ type: 'Background', src: '', nuc: '', cal: '', exp: dv.bkgLimit, meas: b, pct: null, limit: dv.bkgLimit, result: hi ? 'fail' : 'pass', unitless: '\u00b5Ci eq', note: 'Manual BKG key' });
  }
  function activateItem(dv, idx) {
    const v = SCR[dv.ui.screen].view(dv);
    if (!v.items) return;
    const i = idx == null ? dv.ui.cursor : idx;
    dv.ui.cursor = i;
    const it = v.items[i]; if (it) it.act();
  }
  function view(dv) {
    dv = dv || dev();
    const v = SCR[dv.ui.screen].view(dv);
    v.cursor = dv.ui.cursor;
    return v;
  }

  /* ---------- compliance status ---------- */
  /* Every part of the daily test has to pass today, and the newest result of each part is the one that counts. */
  function dailyQC(d) {
    d = d || LAB.devKey;
    const dv = LAB.devs[d], today = LAB.log.filter(e => e.dev === d && e.id >= dv.qcFrom && dayKey(e.t) === dayKey(LAB.t));
    const long = dv.dailySources.includes('Cs-137') ? 'Cs-137' : dv.dailySources[0];
    const need = [['Auto zero', e => e.type === 'Auto zero'], ['Background', e => e.type === 'Background'], ['Chamber volts', e => e.type === 'Chamber volts']]
      .concat(dv.dailySources.map(n => [n, e => e.type === 'Constancy' && e.nuc === n && !e.on]))
      .concat(E.ROUTINE.map(x => [x + ' setting', e => e.type === 'Constancy' && e.nuc === long && e.on === x]));
    const last = need.map(n => [n[0], today.filter(n[1]).slice(-1)[0]]);
    const failed = last.filter(x => x[1] && x[1].result !== 'pass').map(x => x[0]), done = last.filter(x => x[1]).length;
    return { ok: done === need.length && !failed.length, failed, done, total: need.length };
  }
  function status() {
    const t = LAB.t, d = LAB.devKey, dv = dev(), rows = LAB.log.filter(e => e.dev === d && e.id >= dv.qcFrom);
    const last = type => rows.filter(e => e.type.indexOf(type) === 0).slice(-1)[0];
    const age = e => e ? (t - e.t) / (24 * H) : Infinity;
    const q = dailyQC(d);
    const acc = E.QC_NUCS.map(n => rows.filter(e => e.type === 'Accuracy' && e.nuc === n && age(e) <= 365).slice(-1)[0]).filter(Boolean);
    const accOk = acc.filter(e => e.result === 'pass').map(e => e.nuc), accBad = acc.filter(e => e.result !== 'pass').map(e => e.nuc);
    const lin = last('Linearity'), geo = last('Geometry');
    return [
      { name: 'Daily QC', state: dv.tagged || q.failed.length ? 'bad' : q.ok ? 'ok' : 'due', text: dv.tagged ? 'Out of service' : q.failed.length ? 'Failed: ' + q.failed.join(', ') : q.ok ? 'Passed today' : q.done ? q.done + ' of ' + q.total + ' parts done' : 'Not done today' },
      { name: 'Accuracy (annual)', state: accBad.length ? 'bad' : accOk.length >= 2 ? 'ok' : (accOk.length ? 'warn' : 'due'), text: accBad.length ? 'Failed: ' + accBad.join(', ') : accOk.length >= 2 ? 'Passed: ' + accOk.join(', ') : (accOk.length ? 'Need a second source (' + accOk[0] + ' done)' : 'No passing sources in 12 mo') },
      { name: 'Linearity (quarterly)', state: lin ? (lin.result === 'pass' ? (age(lin) <= 92 ? 'ok' : 'due') : 'bad') : 'due', text: lin ? (lin.result === 'pass' ? (age(lin) <= 92 ? 'Passed ' + Math.floor(age(lin)) + ' d ago' : 'Overdue: ' + Math.floor(age(lin)) + ' d') : 'Last result failed') : 'Not run in this lab' },
      { name: 'Geometry (baseline)', state: geo ? (geo.result === 'pass' ? 'ok' : 'bad') : 'due', text: geo ? (geo.result === 'pass' ? 'Baseline passed' : 'Last result failed') : 'Not recorded' }
    ];
  }

  /* ---------- orders ---------- */
  function neededNow(o) { return o.uCi * Math.pow(0.5, -(o.admin - LAB.t) / H / E.NUC[o.nuc].t); }
  const DOSE_TOL = 10;          // site limit, +/- % of the prescribed activity
  const LATE = 15 * 60e3;       // grace after the scheduled time before an order has to be rescheduled
  const DRAW_TOL = 5;           // how close the tech's own arithmetic has to be, %
  const decay = (uCi, nuc, dt) => uCi * Math.pow(0.5, dt / H / E.NUC[nuc].t);
  const order = id => LAB.orders.find(x => x.id === id);

  /* the tech's own decay arithmetic: activity needed now, and the volume that holds it */
  function checkMath(oid, vialId, amount, vol) {
    const o = order(oid), m = o && o.math, v = srcById(vialId); if (!o || m.ok) return '';
    const need = neededNow(o), a = parseFloat(amount) * (dev().ui.bq ? 1 / 0.037 : 1000), ml = parseFloat(vol);
    if (!(a > 0) || (!o.whole && !(ml > 0))) return o.whole ? 'Enter the activity needed now.' : 'Enter both the activity and the volume.';
    if (!o.whole && !v) return 'Pick the vial you will draw from.';
    m.tries++;
    const offA = Math.abs(E.devPct(a, need)) > DRAW_TOL, offV = !o.whole && Math.abs(E.devPct(ml, need / (certA(v) / v.vol))) > DRAW_TOL;
    if (!offA && !offV) { m.ok = true; return 'Right. ' + (o.whole ? 'Assay the vial.' : 'Draw it, then assay the syringe.'); }
    return (offA ? 'The activity is off: decay-correct from the scheduled time back to now, so it is higher than prescribed.' : 'The activity is right, but the volume is off: decay the vial to now, divide by its volume, then divide that into the activity you need.') + (m.tries >= 2 ? ' You can show the working below.' : '');
  }
  function showMath(oid) { const o = order(oid); if (o && o.math.tries >= 2) { o.math.shown = true; o.math.ok = true; } }
  function reschedule(oid) {
    const o = order(oid), q = 15 * 60e3; if (!o || o.status !== 'open') return '';
    o.admin = Math.ceil((LAB.t + 30 * 60e3) / q) * q; o.math = { tries: 0, ok: false, shown: false };
    return o.what + ' moved to ' + fmtTime(o.admin) + '. Work out the dose again for the new time.';
  }

  /* Reasons a dose cannot leave the lab. Each refused attempt during a shift is counted. */
  function releaseProblem(o, src) {
    const dv = dev(), q = dailyQC();
    if (dv.tagged) return 'This console is tagged out of service. Use the other one.';
    if (q.failed.length) return 'Daily QC failed on this console (' + q.failed.join(', ') + '). Fix it or tag it out before measuring doses.';
    if (!q.ok) return 'Daily QC is not finished on this console today. Run TEST \u203a Daily test first.';
    if (src.kind !== 'patient') return 'That is a reference source, not a patient dose.';
    if (src.order) return 'That dose is already labeled for another order.';
    if (src.eluate) {
      const e = LAB.eluates[src.eluate] || {};
      if ((LAB.t - e.t) / H > E.EXPIRY_H) return 'That eluate is past its ' + E.EXPIRY_H + ' hour limit. Elute the generator.';
      if (e.moly === 'fail') return 'That eluate failed the Mo-99 breakthrough test and cannot be used.';
      if (!e.moly) return 'That eluate has no Mo-99 breakthrough result. Run TEST \u203a Moly assay.';
    }
    if (LAB.t > o.admin + LATE) return 'The scheduled time has passed. Reschedule the order, then check the dose again.';
    if (LAB.chamber.raise > 0.4 || LAB.chamber.sleeve || LAB.chamber.shield) return 'Assay the dose at standard height with no sleeve or shield.';
    return '';
  }
  function dispense(oid) {
    const dv = dev(), o = order(oid), src = inChamber();
    if (!o || o.status !== 'open') return 'Order closed.';
    if (!src) return 'Put the dose in the chamber first.';
    if (src.nuc !== o.nuc) return 'This is ' + src.nuc + ', the order is ' + o.nuc + '.';
    if (!o.whole && src.container !== 'syringe') return 'Draw the dose into a syringe first.';
    if (dv.ui.sel !== o.nuc) return 'Select ' + o.nuc + ' on the console first.';
    if (settling(dv)) return WAIT + '.';
    const why = releaseProblem(o, src);
    if (why) { if (LAB.shift && !LAB.shift.done) LAB.shift.refused.push({ t: LAB.t, what: o.what, why }); return why; }
    const m = rd(dv), p = E.devPct(decay(m, o.nuc, o.admin - LAB.t), o.uCi), ok = Math.abs(p) <= DOSE_TOL;
    LAB.doses.push({ id: LAB.nextId++, t: LAB.t, dev: LAB.devKey, nuc: o.nuc, src: src.label, uCi: m, cal: dv.cal[o.nuc], order: o.what, pct: p, ok });
    const txt = (p >= 0 ? '+' : '') + p.toFixed(1) + '% from prescribed at ' + fmtTime(o.admin);
    if (!ok) { o.misses = (o.misses || 0) + 1; return 'Not released: ' + txt + ', and the limit is \u00b1' + DOSE_TOL + '%. Adjust the dose or draw a new one.'; }
    Object.assign(o, { status: 'ready', meas: m, pct: p, t: LAB.t, src: src.id, dev: LAB.devKey, vol: src.vol, lot: src.lot }); src.order = o.id;
    return 'Released and labeled: ' + txt + '.';
  }
  /* The dose goes to the patient; a little stays behind in the syringe or vial. */
  function give(oid) {
    const o = order(oid), src = o && srcById(o.src); if (!src || o.status !== 'ready') return '';
    if (LAB.t > o.admin + LATE) return 'The scheduled time has passed. Void this dose and prepare a new one.';
    LAB.t = Math.max(LAB.t, o.admin); o.given = LAB.t;
    if (LAB.chamber.srcId === src.id) remove();
    const left = (/MAA/.test(o.what) ? 0.04 + Math.random() * 0.05 : 0.01 + Math.random() * 0.03);
    src.A0 = E.activity(src, LAB.t) * left; src.mo0 = 0; src.t0 = LAB.t; src.vol = Math.max(0.05, src.vol * left); src.label = o.nuc + ' residual'; src.tag = 'Residual: ' + o.what;
    setClock(5 * 60e3); o.status = 'given';
    return 'Given at ' + fmtTime(o.given) + '. Put the used ' + src.container + ' back in the chamber to assay the residual.';
  }
  function residual(oid) {
    const dv = dev(), o = order(oid); if (!o || o.status !== 'given') return '';
    if (LAB.chamber.srcId !== o.src) return 'Put the used syringe or vial for this order in the chamber.';
    if (dv.ui.sel !== o.nuc) return 'Select ' + o.nuc + ' on the console first.';
    if (dv.tagged) return 'This console is tagged out of service. Use the other one.';
    if (settling(dv)) return WAIT + '.';
    o.resid = Math.max(0, rd(dv)); o.residT = LAB.t;
    o.net = decay(o.meas, o.nuc, o.given - o.t) - decay(o.resid, o.nuc, o.given - LAB.t); o.netPct = E.devPct(o.net, o.uCi); o.status = 'done';
    discard(o.src);
    return 'Net dose ' + E.fmtText(o.net, dv.ui.bq) + ' at ' + fmtTime(o.given) + '.';
  }
  function voidDose(oid) {
    const o = order(oid); if (!o || o.status !== 'ready') return '';
    discard(o.src); o.status = 'open'; o.math = { tries: 0, ok: false, shown: false };
    return 'Dose voided and sent to decay storage.' + (LAB.t > o.admin + LATE ? ' Reschedule the order.' : '');
  }

  /* ---------- guided morning shift ---------- */
  const SHIFT_FAULTS = ['drift', 'offset', 'hv', 'contam', 'wellcontam', 'badcal'];
  function startShift(mode, name) {
    const fast = LAB.fast; reset(); LAB.fast = fast;
    LAB.shift = { mode, name: name || '', start: LAB.t, refused: [], done: null, unit: null };
    if (mode === 'assess') { LAB.devKey = Math.random() < 0.5 ? '25R' : '55tR'; LAB.shift.unit = LAB.devKey; injectFault(SHIFT_FAULTS[Math.floor(Math.random() * SHIFT_FAULTS.length)]); LAB.blind = true; }
  }
  const eluted = () => Object.keys(LAB.eluates).filter(k => k !== 'tc_v1').map(k => LAB.eluates[k]);
  function shiftSteps() {
    const steps = [], add = (id, name, done, how) => steps.push({ id, name, done, how });
    const qc = Object.keys(LAB.devs).some(k => !LAB.devs[k].tagged && dailyQC(k).ok) || LAB.orders.some(o => o.status !== 'open'), el = eluted();
    add('qc', 'Pass daily QC on one console', qc, 'Press TEST, then ENTER on Daily test. Follow the prompts and wait for each reading to settle. If a part fails, fix it or tag the console out in the QC log tab.');
    add('elute', 'Elute the generator', el.length > 0, 'Press Elute on the generator card under the source rack.');
    add('moly', 'Test the eluate for Mo-99', el.some(e => e.moly === 'pass'), 'TEST, Moly assay. Put the new vial in the chamber, put it in the lead canister, press ENTER. Take it out and press ENTER again.');
    LAB.orders.forEach(o => {
      const how = { open: o.math.ok ? (o.whole ? 'Place the vial in the chamber' : 'Draw the volume from the vial card, place the syringe in the chamber') + ', select ' + o.nuc + ', then press Assay and release.' : 'Open Dose prep and work out the activity' + (o.whole ? '' : ' and volume') + ' needed now.', ready: 'Press Give the dose.', given: 'Put the used ' + (o.whole ? 'vial' : 'syringe') + ' back in the chamber and record the residual.' }[o.status] || '';
      add(o.id, o.what + ', ' + fmtTime(o.admin), o.status === 'done', how);
    });
    return steps;
  }
  function shiftScore() {
    const S = LAB.shift, rows = [], add = (name, got, of, why) => rows.push({ name, got, of, why: why || '' }), st = shiftSteps(), is = id => st.find(x => x.id === id).done;
    if (S.mode === 'assess') {
      const d = LAB.devs[S.unit], fixed = d.tagged || (!activeFaults(d).filter(x => !/breakthrough/.test(x)).length && Math.abs(d.cal['Tc-99m'] / E.NUC['Tc-99m'].ds - 1) < 0.03);
      add('Daily QC passed on a console', is('qc') ? 10 : 0, 10); add('Problem on the ' + S.unit + ' fixed or tagged out', fixed ? 10 : 0, 10, fixed ? '' : 'Still there: ' + activeFaults(d).join(', '));
    } else add('Daily QC passed on a console', is('qc') ? 20 : 0, 20);
    add('Mo-99 breakthrough test', is('moly') ? 10 : 0, 10);
    LAB.orders.forEach(o => {
      const out = ['ready', 'given', 'done'].includes(o.status), m = o.math, a = m.ok && !m.shown ? (m.tries === 1 ? 5 : 3) : 0, b = out ? (o.misses ? 3 : 5) : 0, c = o.status === 'done' ? 5 : 0;
      add(o.what, a + b + c, 15, [a < 5 ? (m.ok && !m.shown ? 'math took ' + m.tries + ' tries' : m.shown ? 'used the working' : 'math not solved') : '', o.misses ? o.misses + ' out-of-limit assay' + (o.misses > 1 ? 's' : '') : '', !out ? 'not released' : c ? '' : 'no residual'].filter(Boolean).join(', '));
    });
    const n = S.refused.length; add('Safe release', LAB.orders.some(o => o.status !== 'open') ? Math.max(0, 10 - 5 * n) : 0, 10, n ? n + ' release' + (n > 1 ? 's' : '') + ' stopped' : '');
    return { rows, total: rows.reduce((x, r) => x + r.got, 0) };
  }
  function finishShift() { if (LAB.shift && !LAB.shift.done) { LAB.shift.done = { t: LAB.t, score: shiftScore() }; LAB.blind = false; } }

  /* Example decay series used by the demo button. */
  function runDecaySeries() {
    const dv = dev(), src = inChamber();
    if (!src || src.nuc !== 'Tc-99m' || dv.ui.sel !== 'Tc-99m') return 'Elute the generator, place the new Tc-99m vial in the chamber and select Tc-99m.';
    dv.ui.linMethod = 'decay'; dv.pts.lin.length = 0;
    const steps = [0, 6, 6, 12, 6, 24, 24, 24];
    steps.forEach(h => { LAB.t += h * H; dv.settleUntil = 0; recordPoint(dv, 'lin'); });
    evaluate(dv, 'lin');
    return 'Recorded 8 points over 4 days and evaluated.';
  }

  function reset() { LAB = fresh(); }
  function snapshot() { return JSON.parse(JSON.stringify(LAB)); }
  function restore(s) {
    if (!s || !s.devs || s.v !== STATE_V) return false;
    LAB = s; Object.values(LAB.devs).forEach(d => { d.settleUntil = 0; }); return true;
  }


  /* ---------- label activity and dial lab ---------- */
  const TZ_OFF = { EST: '-05:00', CST: '-06:00', MST: '-07:00', PST: '-08:00', UTC: '+00:00' };
  const TZ_IANA = { EST: 'Etc/GMT+5', CST: 'Etc/GMT+6', MST: 'Etc/GMT+7', PST: 'Etc/GMT+8', UTC: 'UTC' };
  const UCI = { '\u00b5Ci': 1, mCi: 1e3, MBq: 1 / 0.037, GBq: 1e3 / 0.037 };
  function partsIn(t, tz) {
    const z = TZ_IANA[tz] || tz;
    const d = new Intl.DateTimeFormat('en-CA', { timeZone: z, year: 'numeric', month: '2-digit', day: '2-digit' }).format(t);
    const h = new Intl.DateTimeFormat('en-GB', { timeZone: z, hour: '2-digit', minute: '2-digit', hour12: false }).format(t);
    return { date: d, time: h };
  }
  /* Set what the label says (patient vials and syringes only; QC and reference sources keep their certificates). */
  function setLabel(id, o) {
    const s = srcById(id);
    if (!s) return 'No such source.';
    if (s.kind !== 'patient') return 'Reference and QC sources keep their certified value.';
    const amt = parseFloat(o.amount), f = UCI[o.unit];
    if (!(amt > 0) || !f) return 'Enter an activity above zero.';
    const t0 = Date.parse(o.date + 'T' + o.time + ':00' + (TZ_OFF[o.tz] || '-07:00'));
    if (isNaN(t0)) return 'Enter a valid date and time.';
    const cap = s.cap || 10, vol = o.vol === '' || o.vol == null ? s.vol : parseFloat(o.vol);
    if (!(vol >= 0.05) || vol > cap) return 'Volume must be 0.05 to ' + cap + ' mL for this container.';
    s.A0 = amt * f; s.t0 = t0; s.vol = vol;
    s.tag = 'Label: ' + amt + ' ' + o.unit + ' in ' + vol + ' mL at ' + o.time + ' ' + (o.tz || 'MST');
    return '';
  }
  /* Reading this console would show for a source at standard height with a trial cal number. */
  function previewReading(src, cal) {
    const dv = dev(), nuc = src.nuc;
    const d2 = Object.assign({}, dv, { cal: Object.assign({}, dv.cal, { [nuc]: cal }) });
    return E.read(d2, { srcId: src.id, sleeve: 0, raise: 0 }, LAB.sources, LAB.t, nuc, { noNoise: true });
  }
  function defaultCal(src) { return E.NUC[src.nuc].ds; }
  function assay(id, custom, tol) {
    const src = srcById(id); if (!src) return null;
    const dv = dev(), nuc = src.nuc, stored = dv.cal[nuc], expected = E.activity(src, LAB.t);
    const row = (cal, tag) => { const r = previewReading(src, cal), d = (r / expected - 1) * 100; return { cal, tag, reading: r, dev: d, ok: Math.abs(d) <= tol }; };
    const suggest = Math.max(1, Math.round(stored * previewReading(src, stored) / expected));
    const set = new Map();
    const put = (c, tag) => { c = Math.round(c); if (c < 1 || c > 9999) return; if (!set.has(c)) set.set(c, []); if (tag) set.get(c).push(tag); };
    [-0.2, -0.1, -0.05, -0.02, 0.02, 0.05, 0.1, 0.2].forEach(k => put(stored * (1 + k)));
    put(stored, 'stored'); put(defaultCal(src), 'default'); put(suggest, 'suggested');
    const rows = [...set.keys()].sort((a, b) => a - b).map(c => row(c, set.get(c).join(', ')));
    return { src, nuc, stored, def: defaultCal(src), expected, suggest, rows, current: row(stored, 'stored'), custom: custom > 0 ? row(Math.round(custom), 'custom') : null };
  }
  function setCal(nuc, v) {
    if (!E.NUC[nuc]) return 'Unknown nuclide.';
    if (!(v >= 1 && v <= 9999) || v !== Math.round(v)) return 'Cal # is a whole number 1 to 9999.';
    const d = dev(), was = d.cal[nuc];
    d.cal[nuc] = v; d.baseCal[nuc] = v; // a deliberate change also moves the daily constancy reference
    if (was !== v) logQC({ type: 'Cal # change', src: '', nuc, cal: v, exp: null, meas: null, pct: null, limit: null, result: '', note: nuc + ' ' + pad(was) + ' to ' + pad(v) });
    return '';
  }

  root.DoseApp = {
    E, get LAB() { return LAB; }, dev, srcById, inChamber, press, view, live, activateItem, status, setClock, place, remove, setSleeve,
    addDiluent, addGeoKit, setRaise, draw, elute, discard, injectFault, clearFaults, activeFaults, FAULTS, neededNow,  dispense, runDecaySeries,
    recordPoint, evaluate, fmtDate, fmtTime, certA, reset, snapshot, restore, PRESETS, USER_KEYS, NUC_ORDER, calStr, pad, rd, backgroundKey,
    setShield, drawProblem, service, dailyQC, checkMath, showMath, reschedule, give, residual, voidDose, startShift, shiftSteps, shiftScore, finishShift, settling, DOSE_TOL, dayKey,
    setLabel, assay, setCal, previewReading, partsIn, TZ_OFF, UCI
  };
  if (typeof module !== 'undefined') module.exports = root.DoseApp;
})(typeof window !== 'undefined' ? window : globalThis);
