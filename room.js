/* Room and survey tab: floor plan with draggable sources and meters, Cutie Pie and GM faces, receiving survey, reading log. */
(function () {
  'use strict';
  const A = window.DoseApp, S = A.Survey, E = A.E;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const SND = () => window.LabSound || { click() {} };
  const K = 100, OX = 20, OY = 26;
  let selMeter = 'cp', view = 'all', mode3 = false, host = null, drag = null, msg = '', last = Date.now();
  const R = () => S.ensure();
  const fmt = v => !isFinite(v) ? '--' : v < 0.1 ? v.toFixed(3) : v < 10 ? v.toFixed(2) : v < 100 ? v.toFixed(1) : v.toFixed(0);
  const px = x => OX + x * K, py = y => OY + y * K;

  /* ---------- floor plan ---------- */
  function planInner() {
    const r = R(), em = S.emitters(), lab = A.LAB;
    let g = '';
    S.ZONES.forEach((z, i) => {
      g += '<rect x="' + px(z[2]) + '" y="' + py(0) + '" width="' + (z[3] - z[2]) * K + '" height="' + S.ROOM.h * K + '" fill="' + ['#16212a', '#131c24', '#18222b'][i] + '" stroke="#2a3b47"/>';
      g += '<text x="' + (px(z[2]) + 8) + '" y="' + (py(0) - 8) + '" class="zl">' + z[1].toUpperCase() + '</text>';
    });
    for (let m = 1; m < 7; m++) g += '<line x1="' + px(m) + '" y1="' + py(0) + '" x2="' + px(m) + '" y2="' + py(3.6) + '" class="gl"/>';
    for (let m = 1; m < 4; m++) g += '<line x1="' + px(0) + '" y1="' + py(m) + '" x2="' + px(6.4) + '" y2="' + py(m) + '" class="gl"/>';
    for (let m = 0; m <= 6; m++) g += '<text x="' + px(m) + '" y="' + (py(3.6) + 14) + '" class="ax" text-anchor="middle">' + m + ' m</text>';
    // furniture
    g += '<rect x="' + px(0.25) + '" y="' + py(0.2) + '" width="150" height="46" rx="4" class="fur"/><text x="' + px(0.25) + '" y="' + (py(0.2) + 62) + '" class="ax">receiving table</text>';
    g += '<rect x="' + px(2.3) + '" y="' + py(0.2) + '" width="190" height="46" rx="4" class="fur"/><text x="' + px(2.3) + '" y="' + (py(0.2) + 62) + '" class="ax">bench</text>';
    g += '<rect x="' + px(4.65) + '" y="' + py(0.2) + '" width="150" height="46" rx="4" class="fur"/><text x="' + px(4.65) + '" y="' + (py(0.2) + 62) + '" class="ax">dose prep hood</text>';
    // dose calibrator
    g += '<g><rect x="' + (px(r.crc.x) - 15) + '" y="' + (py(r.crc.y) - 15) + '" width="30" height="30" rx="5" fill="#27323d" stroke="#6c8190"/><circle cx="' + px(r.crc.x) + '" cy="' + py(r.crc.y) + '" r="8" fill="#0d1218" stroke="#4cc9e0"/><text x="' + px(r.crc.x) + '" y="' + (py(r.crc.y) + 28) + '" class="ax" text-anchor="middle">dose calibrator</text></g>';
    // distance line
    const sel = em.find(e => e.id === r.sel), m = r[selMeter];
    if (sel) {
      const d = Math.hypot(sel.x - m.x, sel.y - m.y) * 100;
      g += '<line x1="' + px(m.x) + '" y1="' + py(m.y) + '" x2="' + px(sel.x) + '" y2="' + py(sel.y) + '" class="dl"/><text x="' + ((px(m.x) + px(sel.x)) / 2 + 6) + '" y="' + ((py(m.y) + py(sel.y)) / 2 - 5) + '" class="dt">' + (d >= 100 ? (d / 100).toFixed(2) + ' m' : d.toFixed(0) + ' cm') + '</text>';
    }
    // sources
    em.forEach(e => {
      const x = px(e.x), y = py(e.y), isSel = e.id === r.sel;
      const col = e.pkg ? '#ffc531' : e.nuc === 'Lu-177' ? '#c58cff' : e.nuc === 'F-18' ? '#ff8a6b' : e.nuc === 'Tc-99m' ? '#5fe0a0' : '#8fb2c4';
      g += '<g class="src" data-drag="src:' + e.id + '" tabindex="-1">';
      if (isSel) g += '<circle cx="' + x + '" cy="' + y + '" r="17" fill="none" stroke="#4cc9e0" stroke-width="2"/>';
      if (e.pkg) g += '<rect x="' + (x - 14) + '" y="' + (y - 14) + '" width="28" height="28" rx="3" fill="#2b2410" stroke="#ffc531" stroke-width="2"/>';
      g += '<circle cx="' + x + '" cy="' + y + '" r="' + (e.pkg ? 5 : 7) + '" fill="' + col + '" stroke="#0a0f13"/>';
      if (!e.pkg && !e.inC) g += e.bare ? '<circle cx="' + x + '" cy="' + y + '" r="11" fill="none" stroke="#ff6b5e" stroke-width="1.5" stroke-dasharray="2 2"/>' : '<circle cx="' + x + '" cy="' + y + '" r="11" fill="none" stroke="#9aa8b3" stroke-width="3" opacity=".7"/>';
      g += '<text x="' + x + '" y="' + (y + 28) + '" class="sl" text-anchor="middle">' + esc(short(e)) + '</text></g>';
    });
    // meters
    g += '<g class="mk" data-drag="cp"><circle cx="' + px(r.cp.x) + '" cy="' + py(r.cp.y) + '" r="13" fill="#e8892c" stroke="' + (selMeter === 'cp' ? '#fff' : '#0a0f13') + '" stroke-width="2"/><text x="' + px(r.cp.x) + '" y="' + (py(r.cp.y) + 4) + '" class="mt" text-anchor="middle">CP</text></g>';
    g += '<g class="mk" data-drag="gm"><rect x="' + (px(r.gm.x) - 13) + '" y="' + (py(r.gm.y) - 13) + '" width="26" height="26" rx="6" fill="#2fb37a" stroke="' + (selMeter === 'gm' ? '#fff' : '#0a0f13') + '" stroke-width="2"/><text x="' + px(r.gm.x) + '" y="' + (py(r.gm.y) + 4) + '" class="mt" text-anchor="middle">GM</text></g>';
    return g;
  }
  const SHORT = { cs: 'Cs-137', co57: 'Co-57', ba: 'Ba-133', co60: 'Co-60', ra: 'Ra-226', lu_ref: 'Lu ref', tc_v1: 'Tc vial', f18_v: 'F-18 vial', lu_v: 'Lu vial', pkg: 'Package' };
  const short = e => SHORT[e.id] || e.nuc + (/^syr/.test(e.id) ? ' syringe' : /^geo/.test(e.id) ? ' kit' : '');

  /* ---------- meter faces ---------- */
  function cpFace() {
    const c = R().cp, fs = S.cpFS(), cx = 120, cy = 138, rad = 104;
    const ang = f => (-58 + f * 116) * Math.PI / 180;
    const pt = (f, r) => (cx + Math.sin(ang(f)) * r).toFixed(1) + ' ' + (cy - Math.cos(ang(f)) * r).toFixed(1);
    let s = '<svg viewBox="0 0 240 150" class="cpface" role="img" aria-label="Cutie Pie meter face">';
    s += '<path d="M ' + pt(0, rad) + ' A ' + rad + ' ' + rad + ' 0 0 1 ' + pt(1, rad) + '" fill="none" stroke="#9aa8b3" stroke-width="2"/>';
    s += '<path d="M ' + pt(0.4, rad - 9) + ' A ' + (rad - 9) + ' ' + (rad - 9) + ' 0 0 1 ' + pt(1, rad - 9) + '" fill="none" stroke="#2fb37a" stroke-width="5" opacity=".7"/><text x="' + pt(0.7, rad - 24).split(' ')[0] + '" y="' + pt(0.7, rad - 24).split(' ')[1] + '" class="ax" text-anchor="middle" fill="#2fb37a">BAT OK</text>';
    for (let i = 0; i <= 5; i++) {
      const f = i / 5;
      s += '<line x1="' + pt(f, rad).replace(' ', '" y1="') + '" x2="' + pt(f, rad - 9).replace(' ', '" y2="') + '" stroke="#e9eef2" stroke-width="2"/>';
      s += '<text x="' + pt(f, rad + 11).split(' ')[0] + '" y="' + pt(f, rad + 11).split(' ')[1] + '" class="scl" text-anchor="middle">' + i + '</text>';
    }
    for (let i = 0; i < 25; i++) if (i % 5) s += '<line x1="' + pt(i / 25, rad).replace(' ', '" y1="') + '" x2="' + pt(i / 25, rad - 4).replace(' ', '" y2="') + '" stroke="#9aa8b3"/>';
    s += '<text x="120" y="78" text-anchor="middle" class="scl2">' + (c.sv ? '\u00b5Sv/h' : 'mR/h') + ' \u00d7 ' + S.MULT[c.range] + '</text>';
    s += '<g id="cpNeedle" transform="rotate(' + ((-58 + Math.min(c.needle, 1.15) * 116)).toFixed(1) + ' ' + cx + ' ' + cy + ')"><line x1="' + cx + '" y1="' + cy + '" x2="' + cx + '" y2="' + (cy - rad + 4) + '" stroke="#ff6b5e" stroke-width="2.2"/></g>';
    s += '<circle cx="' + cx + '" cy="' + cy + '" r="6" fill="#222c34" stroke="#6c8190"/></svg>';
    return s;
  }
  const seg = (items, cur, act) => '<div class="seg">' + items.map(i => '<button class="btn" data-room="' + act + '" data-v="' + i[0] + '" aria-pressed="' + (String(cur) === String(i[0])) + '">' + i[1] + '</button>').join('') + '</div>';
  function cpCard() {
    const c = R().cp, cur = c.mode === 'meas' ? 'r' + c.range : c.mode;
    return '<div class="minst"><div class="mh"><b>Cutie Pie ion chamber survey meter</b><small>exposure rate, gamma; beta shield on the window</small></div>' + cpFace() +
      '<div class="rd"><span id="cpVal">0.000</span> <small id="cpUnit">' + (c.sv ? '\u00b5Sv/h' : 'mR/h') + '</small></div>' +
      '<div class="mctl"><span class="lab">Range</span>' + seg([['off', 'Off'], ['bat', 'Bat'], ['r0', '\u00d71'], ['r1', '\u00d710'], ['r2', '\u00d7100'], ['r3', '\u00d71000']], cur, 'cprange') + '</div>' +
      '<div class="mctl"><span class="lab">Beta window</span>' + seg([['closed', 'Closed (gamma)'], ['open', 'Open (beta + gamma)']], c.window, 'cpwin') +
      '<span class="lab">Units</span>' + seg([['0', 'mR/h'], ['1', '\u00b5Sv/h']], c.sv ? 1 : 0, 'cpsv') + '</div>' +
      '<div class="mctl"><label class="lab" for="cpZero">Zero knob</label><input id="cpZero" type="range" min="0" max="0.8" step="0.01" value="' + c.zero + '" aria-label="Zero adjust"><span id="cpZeroV" class="num">' + c.zero.toFixed(2) + '</span></div>' +
      '<div class="mctl"><button class="btn" data-room="log" data-v="cp">Log this reading</button><small class="muted">Zero on the \u00d71 range with the meter away from sources.</small></div></div>';
  }
  function gmCard() {
    const g = R().gm;
    return '<div class="minst gmi"><div class="mh"><b>GM pancake survey meter</b><small>counts per minute, beta and gamma, calibrated on Cs-137</small></div>' +
      '<div class="gmlcd"><div class="big"><span id="gmCpm">' + (g.on ? '0' : 'OFF') + '</span><small>cpm</small></div><div class="sub"><span id="gmMr">0.00</span> mR/h equivalent<br><span id="gmTot">0</span> counts in <span id="gmSecs">0</span> s</div><div id="gmWarn" class="gmwarn" role="alert"></div></div>' +
      '<div class="mctl"><span class="lab">Power</span>' + seg([['0', 'Off'], ['1', 'On']], g.on ? 1 : 0, 'gmon') + '<span class="lab">Response</span>' + seg([['1', 'Fast'], ['0', 'Slow']], g.fast ? 1 : 0, 'gmfast') + '</div>' +
      '<div class="mctl"><span class="lab">Probe shield</span>' + seg([['closed', 'Closed (gamma)'], ['open', 'Open (beta + gamma)']], g.window, 'gmwin') +
      '<span class="lab">Clicks</span>' + seg([['1', 'On'], ['0', 'Off']], g.audio ? 1 : 0, 'gmaud') + '</div>' +
      '<div class="mctl"><button class="btn" data-room="gmreset">Reset count</button><button class="btn" data-room="log" data-v="gm">Log this reading</button></div></div>';
  }

  /* ---------- tables and forms ---------- */
  function placement() {
    const r = R(), em = S.emitters(), sel = em.find(e => e.id === r.sel) || em[0], m = r[selMeter];
    const opts = em.map(e => '<option value="' + e.id + '"' + (e.id === sel.id ? ' selected' : '') + '>' + esc(e.label) + '</option>').join('');
    const part = S.field(m.x, m.y).parts.slice(0, 3).map(p => esc(p.label) + ' (' + p.d.toFixed(0) + ' cm)').join(', ');
    return '<div class="rbox"><h4>Move things</h4><div class="rowf"><label class="field">Source<select id="rmSrc">' + opts + '</select></label>' +
      '<label class="field">Meter<select id="rmMeter"><option value="cp"' + (selMeter === 'cp' ? ' selected' : '') + '>Cutie Pie</option><option value="gm"' + (selMeter === 'gm' ? ' selected' : '') + '>GM pancake</option></select></label>' +
      '<label class="field">x (m)<input id="rmX" type="number" step="0.01" min="0" max="6.4" value="' + m.x + '"></label><label class="field">y (m)<input id="rmY" type="number" step="0.01" min="0" max="3.6" value="' + m.y + '"></label></div>' +
      '<div class="rowf"><span class="muted">Put the meter</span><button class="btn" data-room="snap" data-v="0">on the surface</button><button class="btn" data-room="snap" data-v="30">30 cm off</button><button class="btn" data-room="snap" data-v="100">1 m from surface</button>' +
      (sel.pkg || sel.inC ? '' : '<button class="btn" data-room="bare" data-id="' + sel.id + '">' + (sel.bare ? 'Put back in its shield' : 'Take out of its shield') + '</button>') + '</div>' +
      '<small class="muted">' + (sel.inC ? 'This source is in the dose calibrator well (' + 6 + ' mm lead around the chamber).' : sel.pkg ? 'Shipping container: lead and foam, about ' + R().pkg.pb + ' mm lead equivalent.' : sel.bare ? 'Bare: no shield around it.' : 'In a lead pig, about ' + Math.round(sel.pb) + ' mm lead equivalent.') + ' Drag the markers on the plan, or type coordinates. ' + '</small>' +
      '<details class="why"><summary>What is the meter seeing?</summary><small class="muted">Largest contributors at this position: ' + part + '. Rate follows exposure constant \u00d7 activity \u00f7 distance squared, then shielding.</small></details></div>';
  }
  function recvCard() {
    const k = R().pkg, res = k.result;
    const rows = res ? '<ul class="chk">' + res.rows.map(x => '<li class="' + (x.ok ? 'ok' : 'no') + '">' + (x.ok ? '\u2713 ' : '\u2717 ') + esc(x.text) + '</li>').join('') + '</ul><b>' + (res.pass ? 'Survey complete and correct.' : 'Some items need another look.') + '</b>' : '';
    return '<div class="rbox"><h4>Receiving survey</h4><div class="pkglabel"><b>RADIOACTIVE ' + k.declared.cat.toUpperCase() + '</b> \u00b7 Lu-177 \u00b7 7.4 GBq \u00b7 TI ' + k.declared.ti + '</div>' +
      '<small class="muted">Walk the Cutie Pie to the package at receiving. Read the highest rate on the surface and at 1 m from the surface, then fill in the paperwork. Finish with a wipe of the package exterior, counted in the Well counter tab.</small>' +
      '<div class="rowf"><label class="field">Surface (mR/h)<input id="rv-s" type="number" step="any" min="0"></label><label class="field">At 1 m (mR/h)<input id="rv-m" type="number" step="any" min="0"></label>' +
      '<label class="field">Transport index<input id="rv-ti" type="number" step="0.1" min="0"></label><label class="field">Label<select id="rv-cat"><option>White-I</option><option>Yellow-II</option><option>Yellow-III</option></select></label></div>' +
      '<label class="chkl"><input id="rv-flag" type="checkbox"> Reads higher than its label, notify the RSO</label>' +
      '<div class="rowf"><button class="btn primary" data-room="recv">Check my survey</button><button class="btn" data-room="pkg" data-v="0">New package</button><button class="btn" data-room="pkg" data-v="1">New package, shielding damaged</button><button class="btn" data-room="pkg" data-v="2">New package, leaking</button></div>' + rows + '</div>';
  }
  function logCard() {
    const lg = R().log;
    const rows = lg.slice(-12).reverse().map(e => '<tr><td>' + esc(A.fmtDate(e.t)) + '</td><td>' + esc(e.meter) + '</td><td class="num">' + e.x.toFixed(2) + ', ' + e.y.toFixed(2) + '</td><td class="num">' + fmt(e.v) + ' ' + esc(e.u) + '</td></tr>').join('');
    const f = Object.keys(S.FAULTS).map(k => '<button class="btn" data-room="fault" data-v="' + k + '">' + esc(S.FAULTS[k][0]) + '</button>').join('');
    return '<div class="rbox"><h4>Reading log</h4>' + (lg.length ? '<table class="tbl"><thead><tr><th>Lab time</th><th>Meter</th><th>Position (m)</th><th>Reading</th></tr></thead><tbody>' + rows + '</tbody></table><div class="rowf"><button class="btn" data-room="clearlog">Clear log</button></div>' : '<small class="muted">Nothing logged yet. Press \u201cLog this reading\u201d on a meter.</small>') +
      '<details class="why"><summary>Meter faults to practice with</summary><div class="rowf">' + f + '<button class="btn" data-room="clearfaults">Clear meter faults</button></div></details></div>';
  }
  function viewBox() {
    const z = S.ZONES.find(q => q[0] === view); if (!z) return '0 0 680 420';
    return (px(z[2]) - 24) + ' 0 ' + ((z[3] - z[2]) * K + 48) + ' 420';
  }
  function html() {
    const vb = [['all', 'Whole room']].concat(S.ZONES.map(z => [z[0], z[1]]));
    return '<div class="room"><div class="rplan"><div class="seg viewseg" role="group" aria-label="Zoom the plan to a station">' + vb.map(v => '<button class="btn" data-room="view" data-v="' + v[0] + '" aria-pressed="' + (view === v[0]) + '">' + v[1] + '</button>').join('') + '<button class="btn" data-room="mode3" aria-pressed="' + mode3 + '"' + (window.Room3D && window.Room3D.ok() ? '' : ' disabled title="3D needs WebGL"') + '>3D view</button></div>' + (mode3 ? '<div id="room3d" class="r3d" role="group" aria-label="3D view of the lab. Drag meters and sources, drag empty space to look around, pinch or scroll to zoom."></div>' : '<svg id="planSvg" viewBox="' + viewBox() + '" role="group" aria-label="Floor plan of the lab. Drag the meters and sources." style="touch-action:none"><g id="planG">' + planInner() + '</g></svg>') +
      '<div class="legend"><span><i style="background:#e8892c"></i>Cutie Pie</span><span><i style="background:#2fb37a"></i>GM pancake</span><span><i class="ring"></i>in lead pig</span><span><i class="ringr"></i>bare</span><span class="muted">100 px = 1 m</span></div></div>' +
      '<div class="rmeters">' + cpCard() + gmCard() + '</div><div class="rbottom">' + placement() + recvCard() + logCard() + '</div></div>';
  }

  /* ---------- live updates ---------- */
  function live() {
    if (!host || !host.isConnected) return;
    const now = Date.now(), dt = Math.min(500, now - last); last = now;
    const t = S.tick(dt), r = R(), c = r.cp, g = r.gm;
    if (t.counts && g.audio) SND().click(t.counts);
    const set = (id, v) => { const e = document.getElementById(id); if (e && e.textContent !== v) e.textContent = v; };
    const nd = document.getElementById('cpNeedle'); if (nd) nd.setAttribute('transform', 'rotate(' + (-58 + Math.min(c.needle, 1.15) * 116).toFixed(1) + ' 120 138)');
    const v = S.cpReading() * (c.sv ? 10 : 1);
    set('cpVal', c.mode === 'off' ? 'off' : c.mode === 'bat' ? (c.batt < 0.35 ? 'battery low' : 'battery ok') : fmt(v));
    set('gmCpm', g.on ? Math.round(g.cpm).toLocaleString('en-US') : 'OFF'); set('gmMr', (g.cpm / S.GM_CPM_PER_MRH).toFixed(2));
    set('gmTot', String(g.total)); set('gmSecs', g.secs.toFixed(0));
    const w = document.getElementById('gmWarn'); if (w) w.textContent = g.on && g.para ? 'Counts are paralyzing. The field is far too high for this probe. Back away.' : g.on && g.batt < 0.35 ? 'Battery low' : '';
    const dl = document.querySelector('#planG .dt'); void dl;
  }
  setInterval(live, 100);
  function replan() { const gx = document.getElementById('planG'); if (gx) gx.innerHTML = planInner(); }

  /* ---------- events ---------- */
  function svgPoint(ev) {
    const svg = document.getElementById('planSvg'), p = svg.createSVGPoint(); p.x = ev.clientX; p.y = ev.clientY;
    const q = p.matrixTransform(svg.getScreenCTM().inverse()); return { x: (q.x - OX) / K, y: (q.y - OY) / K };
  }
  function mount(el) {
    host = el; last = Date.now();
    const r3 = document.getElementById('room3d');
    if (r3 && window.Room3D) {
      window.Room3D.mount(r3, {
        select(k) { if (k === 'cp' || k === 'gm') selMeter = k; else R().sel = k.slice(4); fillPlacement(); },
        move(k, x, y) { if (k === 'cp' || k === 'gm') S.moveMeter(k, x, y); else S.moveSource(k.slice(4), x, y); },
        meter() { return selMeter; },
        end() { refreshAll(); }
      }, view);
      return;
    }
    const svg = document.getElementById('planSvg'); if (!svg) return;
    svg.addEventListener('touchstart', ev => { if (ev.target.closest('[data-drag]')) ev.preventDefault(); }, { passive: false });
    svg.addEventListener('pointerdown', ev => {
      const t = ev.target.closest('[data-drag]'); if (!t) return;
      const k = t.dataset.drag; drag = k; svg.setPointerCapture(ev.pointerId); ev.preventDefault();
      if (k === 'cp' || k === 'gm') selMeter = k; else R().sel = k.slice(4);
      replan(); fillPlacement();
    });
    svg.addEventListener('pointermove', ev => {
      if (!drag) return; const p = svgPoint(ev);
      if (drag === 'cp' || drag === 'gm') S.moveMeter(drag, p.x, p.y); else S.moveSource(drag.slice(4), p.x, p.y);
      replan();
    });
    const end = () => { if (drag) { drag = null; refreshAll(); } };
    svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);
  }
  function fillPlacement() { const m = R()[selMeter], x = document.getElementById('rmX'), y = document.getElementById('rmY'); if (x) { x.value = m.x; y.value = m.y; } }
  function refreshAll() { if (host && host.isConnected) { const x = (host.querySelector('.rplan') || {}).scrollLeft || 0; host.innerHTML = html(); mount(host); const pl = host.querySelector('.rplan'); if (pl) pl.scrollLeft = x; } }

  document.addEventListener('click', ev => {
    const b = ev.target.closest('button[data-room]'); if (!b) return;
    const d = b.dataset, r = R(); msg = '';
    switch (d.room) {
      case 'cprange': if (d.v === 'off' || d.v === 'bat') S.cpSet({ mode: d.v }); else S.cpSet({ mode: 'meas', range: +d.v.slice(1) }); break;
      case 'view': view = d.v; if (mode3 && window.Room3D) window.Room3D.look(d.v); break;
      case 'mode3': mode3 = !mode3; break;
      case 'cpwin': S.cpSet({ window: d.v }); break;
      case 'cpsv': S.cpSet({ sv: d.v === '1' }); break;
      case 'gmon': S.gmSet({ on: d.v === '1' }); break;
      case 'gmfast': S.gmSet({ fast: d.v === '1' }); break;
      case 'gmwin': S.gmSet({ window: d.v }); break;
      case 'gmaud': S.gmSet({ audio: d.v === '1' }); break;
      case 'gmreset': S.gmReset(); break;
      case 'log': S.logReading(d.v, ''); break;
      case 'clearlog': r.log.length = 0; break;
      case 'snap': S.snap(selMeter, r.sel, +d.v); break;
      case 'bare': S.toggleBare(d.id); break;
      case 'pkg': S.setPackage(d.v === '1' ? true : d.v === '2' ? 'leak' : false); break;
      case 'fault': S.injectFault(d.v); break;
      case 'clearfaults': S.clearFaults(); break;
      case 'recv': {
        const n = id => parseFloat((document.getElementById(id) || {}).value);
        S.receive({ surface: n('rv-s'), oneM: n('rv-m'), ti: n('rv-ti'), cat: (document.getElementById('rv-cat') || {}).value, flagged: !!(document.getElementById('rv-flag') || {}).checked });
        break;
      }
      default: return;
    }
    refreshAll();
  });
  document.addEventListener('input', ev => {
    const t = ev.target;
    if (t.id === 'cpZero') { S.cpSet({ zero: +t.value }); const e = document.getElementById('cpZeroV'); if (e) e.textContent = (+t.value).toFixed(2); }
  });
  document.addEventListener('change', ev => {
    const t = ev.target, r = R();
    if (t.id === 'rmSrc') { r.sel = t.value; replan(); }
    else if (t.id === 'rmMeter') { selMeter = t.value; refreshAll(); }
    else if (t.id === 'rmX' || t.id === 'rmY') { const x = +document.getElementById('rmX').value, y = +document.getElementById('rmY').value; S.moveMeter(selMeter, x, y); replan(); }
  });

  window.RoomUI = { html, mount, tick: live };
})();
