/* DOM rendering and event wiring. */
(function () {
  'use strict';
  const A = window.DoseApp, E = A.E;
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const L = () => A.LAB;
  let flash = '';
  const SND = () => window.LabSound || { key(){}, tap(){}, drop(){}, remove(){}, settle(){}, pass(){}, fail(){}, hum(){}, setMuted(){}, muted:false };
  let lastLog = null, wasSettling = false;
  let rackMsg = '', labTz = 'EST', labMsg = {}, labOpen = {}, dialSrc = null, dialCustom = {}, dialTol = 1;

  const TABS = [['shift', 'Morning shift'], ['dose', 'Dose prep'], ['qc', 'QC log'], ['lin', 'Linearity'], ['geo', 'Geometry'], ['dial', 'Dial lab'], ['room', 'Room & survey'], ['wc', 'Well counter'], ['guide', 'Guide'], ['faults', 'Faults']];
  const locked = () => !!(L().shift && L().shift.mode === 'assess' && !L().shift.done); // no instructor tools during an assessment
  const showInstr = () => L().instructor && !locked();
  /* what someone has typed but not submitted, so a redraw does not throw it away */
  const drafts = {};
  const keep = k => ' data-keep="' + k + '"';
  function fillDrafts() { document.querySelectorAll('[data-keep]').forEach(e => { if (drafts[e.dataset.keep] != null) e.value = drafts[e.dataset.keep]; }); }
  const dropDrafts = p => Object.keys(drafts).forEach(k => { if (k.indexOf(p) === 0) delete drafts[k]; });
  const SKIPS = [['+15 min', 15 * 60e3], ['+1 h', 36e5], ['+6 h', 216e5], ['+1 day', 864e5], ['+1 week', 6048e5], ['+30 days', 2592e6]];

  const clockText = t => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Phoenix', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(t);
  const verdictPill = r => r ? '<span class="pill ' + r + '">' + (r === 'pass' ? 'PASS' : r === 'fail' ? 'FAIL' : 'REPAIR') + '</span>' : '';
  const pct = p => p == null ? '' : (p >= 0 ? '+' : '') + p.toFixed(2) + '%';

  /* ---------- header ---------- */
  function renderTop() {
    $('clock').textContent = clockText(L().t) + ' MST';
    $('m25').setAttribute('aria-pressed', L().devKey === '25R');
    $('m55').setAttribute('aria-pressed', L().devKey === '55tR');
    const sb = $('soundBtn'); if (sb) { sb.textContent = SND().muted ? 'Sound off' : 'Sound on'; sb.setAttribute('aria-pressed', !SND().muted); }
    const ib = $('instrBtn'); ib.setAttribute('aria-pressed', showInstr()); ib.disabled = locked();
    if (!$('skips').children.length) {
      $('skips').innerHTML = SKIPS.map((s, i) => '<button data-skip="' + i + '" title="Advance the lab clock; every source decays">' + s[0] + '</button>').join('');
    }
  }

  /* ---------- console ---------- */
  function liveBlock(dv, cls) {
    const lv = A.live(dv);
    return '<div class="' + cls + '"><span data-live="v">' + esc(lv.text) + '</span><span class="u" data-live="u">' + esc(lv.unit) + '</span></div>';
  }
  function lcdWindow(items, cursor, n) {
    let start = Math.max(0, Math.min(cursor - 1, items.length - n));
    return { start, slice: items.slice(start, start + n) };
  }
  function render25(dv, v) {
    let body = '';
    if (v.items) {
      const w = lcdWindow(v.items, v.cursor, 4);
      (v.lines || []).forEach(l => body += '<div class="lcd-row ' + (l.cls || '') + '">' + esc(l.t) + '</div>');
      w.slice.forEach((it, i) => {
        const sel = w.start + i === v.cursor;
        body += '<div class="lcd-row ' + (sel ? 'sel' : '') + '"><span>' + (sel ? '\u25b8 ' : '  ') + esc(it.label) + '</span><span>' + esc(it.sub || '') + '</span></div>';
      });
    } else {
      if (v.big) body += liveBlock(dv, 'lcd-big');
      const lines = v.tail ? (v.lines || []).slice(-6) : (v.lines || []);
      lines.forEach(l => body += '<div class="lcd-row ' + (l.cls || '') + '">' + esc(l.t) + '</div>');
    }
    const keyRows = [['F18', 'Ga67', 'In111', 'Tc99m'], ['I123', 'I131', 'Xe133', 'Tl201'], ['U1', 'U2', 'U3', 'U4'], ['U5', 'NUCL', 'CAL#', 'SOURCES'],
      ['TEST', 'BKG', 'TIME', 'Ci/Bq'], ['7', '8', '9', 'MENU'], ['4', '5', '6', 'HOME'], ['1', '2', '3', 'CE'], ['0', '.', 'UP', 'DOWN']];
    const label = k => A.USER_KEYS[k] ? k + '<small>' + A.USER_KEYS[k] + '</small>' : ({ UP: '\u25b2', DOWN: '\u25bc' }[k] || k);
    const cls = k => (A.PRESETS[k] || A.USER_KEYS[k]) ? 'nuc' : /^[0-9.]$/.test(k) ? '' : 'fn';
    const keys = keyRows.map(r => r.map(k => '<button class="key ' + cls(k) + '" data-key="' + k + '" title="' + esc(A.PRESETS[k] || A.USER_KEYS[k] || '') + '">' + label(k) + '</button>').join('')).join('') +
      '<button class="key enter" data-key="ENTER">ENTER / PRINT</button>';
    return '<div class="dev d25"><div class="brand"><span>CRC\u00ae-25R</span><small>dose calibrator, simulated</small></div>' +
      '<div class="lcd" role="status" aria-live="polite"><div class="lcd-title">' + esc(v.title) + '</div>' + body +
      '<div class="lcd-msg">' + esc(dv.ui.msg) + '</div></div><div class="keys">' + keys + '</div></div>';
  }
  function render55(dv, v) {
    const d = dv.ui;
    let main = '<div class="ts-title">' + esc(v.title) + '</div>';
    if (v.items) {
      (v.lines || []).forEach(l => main += '<div class="ts-line ' + (l.cls || '') + '">' + esc(l.t) + '</div>');
      main += '<div class="ts-list">' + v.items.map((it, i) => '<button class="ts-item ' + (i === v.cursor ? 'sel' : '') + '" data-item="' + i + '"><span>' + esc(it.label) + '</span><small>' + esc(it.sub || '') + '</small></button>').join('') + '</div>';
    } else {
      if (v.big) main += liveBlock(dv, 'ts-big');
      (v.lines || []).forEach(l => main += '<div class="ts-line ' + (l.cls || '') + '">' + esc(l.t) + '</div>');
    }
    const showTiles = d.screen === 'meas';
    const tiles = showTiles ? '<div class="ts-tiles">' + Object.keys(A.PRESETS).concat(Object.keys(A.USER_KEYS)).map(k => {
      const n = A.PRESETS[k] || A.USER_KEYS[k];
      return '<button class="tile ' + (A.USER_KEYS[k] ? 'user' : '') + '" data-key="' + k + '" aria-pressed="' + (d.sel === n) + '">' + esc(n) + '</button>';
    }).join('') + '<button class="tile user" data-key="NUCL">More\u2026</button></div>' : '';
    const pad = d.screen === 'prompt' ? '<div class="ts-pad">' + ['7', '8', '9', 'CE', '4', '5', '6', '.', '1', '2', '3', '0'].map(k => '<button class="nav" data-key="' + k + '">' + k + '</button>').join('') + '</div>' : '';
    const nav = [['HOME', 'Home'], ['MENU', 'Menu'], ['TEST', 'Tests'], ['BKG', 'BKG'], ['CAL#', 'Cal #'], ['Ci/Bq', 'Ci / Bq'], ['SOURCES', 'Sources'], ['ENTER', 'Enter']]
      .map(n => '<button class="nav ' + (n[0] === 'ENTER' ? 'enter' : '') + '" data-key="' + n[0] + '">' + n[1] + '</button>').join('');
    return '<div class="dev d55"><div class="ts"><div class="ts-bar"><span>CRC\u00ae-55tR  \u00b7  ' + esc(d.sel) + '  \u00b7  CAL# ' + A.calStr(dv, d.sel) + '</span><span>' + esc(A.fmtTime(L().t)) + '</span></div>' +
      '<div class="ts-main" role="status" aria-live="polite">' + main + '</div><div class="ts-msg">' + esc(d.msg) + '</div>' + tiles + pad + '<div class="ts-nav">' + nav + '</div></div></div>';
  }
  function renderConsole() {
    const dv = A.dev(), v = A.view(dv);
    $('console').innerHTML = L().devKey === '25R' ? render25(dv, v) : render55(dv, v);
  }

  /* ---------- chamber cross-section and shelf ---------- */
  const SC = 13, CX = 150, YF = 366, VBH = 400;
  const yz = z => YF - z * SC;
  function bodyShape(b, cx, cw, y0) {
    const top = y0 - b.H * SC, st = 'fill="var(--bg)" fill-opacity=".55" stroke="' + (b.wall === 'plastic' ? 'var(--ink)' : 'var(--muted)') + '" stroke-width="1.6"';
    if (b.c === 'syringe') {
      return '<rect x="' + cx + '" y="' + top + '" width="' + cw + '" height="' + b.H * SC + '" rx="2" ' + st + '/>' +
        '<rect x="' + (cx - 4) + '" y="' + (top - 3) + '" width="' + (cw + 8) + '" height="3" fill="var(--muted)"/><line x1="' + CX + '" x2="' + CX + '" y1="' + (top - 3) + '" y2="' + (top - 4 * SC) + '" stroke="var(--muted)" stroke-width="2.2"/><rect x="' + (CX - 7) + '" y="' + (top - 4 * SC - 3) + '" width="14" height="3" fill="var(--muted)"/>';
    }
    if (b.c === 'ampoule') {
      const neck = 1.6 * SC;
      return '<rect x="' + cx + '" y="' + (top + neck) + '" width="' + cw + '" height="' + (b.H * SC - neck) + '" rx="4" ' + st + '/><rect x="' + (CX - cw * 0.2) + '" y="' + (top + 4) + '" width="' + cw * 0.4 + '" height="' + (neck - 3) + '" ' + st + '/><path d="M' + (CX - cw * 0.2) + ' ' + (top + 4) + ' Q' + CX + ' ' + (top - 5) + ' ' + (CX + cw * 0.2) + ' ' + (top + 4) + '" ' + st + '/>';
    }
    return '<rect x="' + cx + '" y="' + top + '" width="' + cw + '" height="' + b.H * SC + '" rx="3" ' + st + '/>' + (b.c === 'vial' ? '<rect x="' + (cx + cw * 0.12) + '" y="' + (top - 6) + '" width="' + cw * 0.76 + '" height="6" rx="1.5" fill="var(--muted)"/>' : '');
  }
  function drawWell() {
    const host = $('wellHost'); if (!host) return;
    const lab = L(), src = A.inChamber(), W = E.WELL, nuc = src ? src.nuc : A.dev().ui.sel, raise = lab.chamber.raise || 0;
    const wx = CX - W.id / 2 * SC, ww = W.id * SC, top = yz(W.depth);
    let g = '<svg id="wellSvg" viewBox="0 0 300 ' + VBH + '" width="100%" role="img" aria-label="Cross section of the ion chamber well' + (src ? ' holding ' + esc(src.label) + ', raised ' + raise + ' cm' : ', empty') + '">' +
      '<defs><pattern id="gasdots" width="8" height="8" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1" fill="var(--muted)" opacity=".4"/><circle cx="6" cy="6" r="1" fill="var(--muted)" opacity=".4"/></pattern></defs>' +
      '<rect x="52" y="' + top + '" width="196" height="' + (380 - top) + '" rx="12" fill="var(--panel2)" stroke="var(--muted)" stroke-width="2"/><rect x="52" y="' + top + '" width="196" height="' + (380 - top) + '" rx="12" fill="url(#gasdots)"/>' +
      '<rect x="' + (wx - 5) + '" y="' + (top - 6) + '" width="' + (ww + 10) + '" height="' + (YF - top + 11) + '" rx="3" fill="var(--muted)" opacity=".6"/>' +
      '<rect x="' + wx + '" y="' + (top - 6) + '" width="' + ww + '" height="' + (YF - top + 6) + '" fill="var(--bg)"/>';
    for (let z = 0; z < W.depth; z++) g += '<rect x="' + wx + '" y="' + yz(z + 1) + '" width="' + ww + '" height="' + SC + '" fill="var(--data)" opacity="' + (0.04 + 0.2 * E.profile(nuc, z + 0.5)).toFixed(3) + '"/>';
    for (let z = 0; z <= W.depth; z += 2) {
      g += '<line x1="248" x2="' + (z % 4 ? 252 : 255) + '" y1="' + yz(z) + '" y2="' + yz(z) + '" stroke="var(--muted)"/>' + (z % 4 === 0 ? '<text x="258" y="' + (yz(z) + 5) + '" font-size="16" fill="var(--muted)">' + z + '</text>' : '');
    }
    g += '<text x="262" y="' + (YF + 24) + '" font-size="16" fill="var(--muted)">cm</text>';
    let d = '';
    for (let z = 0; z <= W.depth; z += 0.5) d += (z ? 'L' : 'M') + (46 - 36 * E.profile(nuc, z)).toFixed(1) + ' ' + yz(z).toFixed(1) + ' ';
    g += '<line x1="46" x2="46" y1="' + top + '" y2="' + YF + '" stroke="var(--line)"/><path d="' + d + '" fill="none" stroke="var(--data)" stroke-width="1.8"/>';
    if (src) {
      const b = E.body(src), cw = b.ID * SC, cx = CX - cw / 2, z0 = W.zStd + raise, y0 = yz(z0), rodX = cx + cw + 11;
      g += '<line x1="' + (cx - 8) + '" x2="' + (cx - 8) + '" y1="' + y0 + '" y2="' + YF + '" stroke="var(--muted)" stroke-dasharray="3 3"/><line x1="' + (cx + cw + 8) + '" x2="' + (cx + cw + 8) + '" y1="' + y0 + '" y2="' + YF + '" stroke="var(--muted)" stroke-dasharray="3 3"/>';
      g += '<g id="srcG" class="' + (fxDrop ? 'srcdrop' : '') + '" data-src-drag="1" style="cursor:ns-resize;touch-action:none"><rect x="' + (cx - 14) + '" y="' + (y0 - b.H * SC - 8) + '" width="' + (cw + 40) + '" height="' + (b.H * SC + 14) + '" fill="transparent"/>' +
        '<rect x="' + (cx - 12) + '" y="' + y0 + '" width="' + (cw + 24) + '" height="4" fill="var(--muted)"/><line x1="' + rodX + '" x2="' + rodX + '" y1="' + y0 + '" y2="26" stroke="var(--muted)" stroke-width="2.2"/><circle cx="' + rodX + '" cy="24" r="6" fill="var(--muted)"/>' +
        bodyShape(b, cx, cw, y0) +
        '<rect x="' + (cx + 1.5) + '" y="' + (y0 - b.col * SC) + '" width="' + (cw - 3) + '" height="' + (b.col * SC) + '" fill="' + (b.c === 'sealed' ? 'var(--data)' : 'var(--data)') + '" opacity=".9"/></g>' +
        '<line x1="4" x2="4" y1="' + yz(z0) + '" y2="' + yz(z0 + b.col) + '" stroke="var(--data)" stroke-width="4"/>';
      if (lab.chamber.shield) g += '<path d="M' + (cx - 9) + ' ' + (y0 - b.H * SC - 14) + ' H' + (cx + cw + 9) + ' V' + (y0 - 4) + ' H' + (cx - 9) + ' Z" fill="none" stroke="#8b97a1" stroke-width="10" stroke-linejoin="round" pointer-events="none"/>';
    } else {
      g += '<text x="' + CX + '" y="' + yz(10) + '" text-anchor="middle" font-size="16" fill="var(--muted)">Empty</text>';
    }
    host.innerHTML = g + '</svg>'; fxDrop = false;
    const bb = src && E.body(src);
    $('wellCap').innerHTML = (src ? '<b>' + (bb.c === 'sealed' ? 'Sealed source' : src.vol.toFixed(1).replace('.0', '') + ' mL in a ' + bb.wall + ' ' + bb.c + ', ' + bb.col.toFixed(1) + ' cm deep') + '</b>, base at ' + (W.zStd + raise).toFixed(1) + ' cm' + (lab.chamber.shield ? ', in the lead canister' : '') + '.' : 'Well bore ' + W.id.toFixed(1) + ' cm.') + ' <span><i></i>Response to ' + esc(nuc) + '</span>';
    const pv = $('planHost'); if (pv) pv.innerHTML = planSvg(src);
  }
  function planSvg(src) {
    const k = 17, c = 55;
    let g = '<svg viewBox="0 0 110 110" role="img" aria-label="Top view of the well"><circle cx="' + c + '" cy="' + c + '" r="' + (3.4 * k) + '" fill="var(--muted)" opacity=".6"/><circle cx="' + c + '" cy="' + c + '" r="' + (3 * k) + '" fill="var(--bg)"/>';
    if (src) { const b = E.body(src); g += '<circle cx="' + c + '" cy="' + c + '" r="' + (b.ID / 2 * k) + '" fill="' + (b.c === 'sealed' ? 'var(--data)' : 'var(--data)') + '" opacity=".9" stroke="var(--muted)"/>'; }
    return g + '</svg>';
  }
  function geoTable(src) {
    if (!src) return '';
    const gp = E.geomParts(src, L().chamber.raise || 0), p = x => ((x - 1) * 100 >= 0 ? '+' : '') + ((x - 1) * 100).toFixed(1) + '%';
    return '<table class="tbl" aria-label="Geometry factors"><thead><tr><th colspan="2">Response vs calibration geometry</th></tr></thead><tbody><tr><td>Height and column length</td><td class="num">' + p(gp.pos) + '</td></tr><tr><td>Volume (self-absorption)</td><td class="num">' + p(gp.vol) + '</td></tr><tr><td>Container wall (' + gp.body.wall + ')</td><td class="num">' + p(gp.wall) + '</td></tr><tr><td><b>Total</b></td><td class="num"><b>' + p(gp.total) + '</b></td></tr></tbody></table><small style="color:var(--muted)">Reference: 5 mL glass ampoule at standard height. The console assumes this geometry.</small>';
  }
  function labelForm(s) {
    if (s.kind !== 'patient') return '<small class="lock">Certified value, fixed for QC and reference sources.</small>';
    const unit = s.labUnit || (s.A0 >= 1e5 ? 'GBq' : 'mCi'), amt = +(s.A0 / A.UCI[unit]).toPrecision(4), pt = A.partsIn(s.t0, labTz);
    const k = f => keep('lf:' + s.id + ':' + f);
    const opt = (list, v) => list.map(x => '<option' + (x === v ? ' selected' : '') + '>' + x + '</option>').join('');
    return '<details class="more labform" data-for="' + s.id + '"' + (labOpen[s.id] ? ' open' : '') + '><summary>Set label activity</summary><div class="lf">' +
      '<label class="field">Activity<span class="two"><input id="lf-amt"' + k('amt') + ' type="number" min="0" step="any" value="' + amt + '"><select id="lf-unit"' + k('unit') + ' aria-label="Unit">' + opt(['GBq', 'MBq', 'mCi', '\u00b5Ci'], unit) + '</select></span></label>' +
      '<label class="field">Volume (mL)<input id="lf-vol"' + k('vol') + ' type="number" min="0.05" step="0.05" value="' + s.vol + '"></label>' +
      '<label class="field wide">Calibrated for (date)<input id="lf-date"' + k('date') + ' type="date" value="' + pt.date + '"></label>' +
      '<label class="field">Time<input id="lf-time"' + k('time') + ' type="time" value="' + pt.time + '"></label><label class="field">Zone<select id="lf-tz"' + k('tz') + '>' + opt(Object.keys(A.TZ_OFF), labTz) + '</select></label>' +
      '<div class="hint wide" id="lf-hint"></div>' +
      '<button class="btn primary" data-act="setlabel" data-id="' + s.id + '">Set label</button>' +
      (labMsg[s.id] ? '<small class="wide" role="status">' + esc(labMsg[s.id]) + '</small>' : '') + '</div></details>';
  }
  function labHint() {
    const h = $('lf-hint'); if (!h) return;
    const t = Date.parse($('lf-date').value + 'T' + $('lf-time').value + ':00' + (A.TZ_OFF[$('lf-tz').value] || '-07:00'));
    if (isNaN(t)) { h.textContent = ''; return; }
    const mst = A.partsIn(t, 'MST'), dh = (t - L().t) / 36e5;
    h.textContent = 'On the lab clock (MST): ' + mst.time + ' on ' + mst.date + ', ' + (Math.abs(dh) < 0.05 ? 'right now' : Math.abs(dh).toFixed(1) + ' h ' + (dh > 0 ? 'ahead of' : 'before') + ' the lab clock now') + '.';
  }
  function eluateNote(s) {
    const e = s.eluate && L().eluates[s.eluate]; if (!e) return '';
    const h = (L().t - e.t) / 36e5, old = h > E.EXPIRY_H;
    return '<small>' + (old ? '<span class="pill repair">EXPIRED</span> eluted ' + h.toFixed(0) + ' h ago, limit ' + E.EXPIRY_H + ' h' : e.moly === 'pass' ? '<span class="pill pass">Mo-99 PASS</span>' : e.moly === 'fail' ? '<span class="pill repair">Mo-99 FAIL</span> do not use' : '<span class="pill fail">Mo-99 NOT TESTED</span>') + '</small>';
  }
  function genCard() {
    const g = L().gen, h = (L().t - g.last) / 36e5;
    return '<div class="gen"><svg viewBox="0 0 40 44" width="34" height="38" aria-hidden="true"><rect x="5" y="12" width="30" height="29" rx="4" fill="#33434e" stroke="#93a4b2" stroke-width="1.5"/><rect x="9" y="22" width="22" height="10" rx="1.5" fill="#ffc531"/><path d="M14 12 V6 H26 V12" fill="none" stroke="#93a4b2" stroke-width="2"/></svg>' +
      '<div><b>Mo-99/Tc-99m generator</b><small>Last eluted ' + (h < 1 ? Math.round(h * 60) + ' min' : h.toFixed(1) + ' h') + ' ago</small></div><button class="btn" data-act="elute">Elute</button></div>';
  }
  const tileName = s => { const t = s.label.replace(s.nuc, '').replace(' source', '').trim(); return t || s.container; };
  function srcCard(s) {
    const inC = L().chamber.srcId === s.id, open = s.container === 'vial' || s.container === 'syringe';
    const meta = s.container + (open ? ', ' + s.vol.toFixed(2).replace(/\.?0+$/, '') + ' mL' : '') + ', lot ' + s.lot;
    const cert = s.cert ? '<small>Certificate: ' + esc(s.cert) + '</small>' : (s.tag ? '<small>' + esc(s.tag) + '</small>' : '');
    let act = '<button class="btn ' + (inC ? '' : 'primary') + '" data-act="' + (inC ? 'remove' : 'place') + '" data-id="' + s.id + '">' + (inC ? 'Remove' : 'Place in chamber') + '</button>';
    if (open && !s.order) act += ['1', '2', '5'].map(m => '<button class="btn" data-act="dil" data-id="' + s.id + '" data-ml="' + m + '" title="Add diluent">+' + m + ' mL</button>').join('');
    if (s.container === 'vial') act += '<input id="draw-' + s.id + '"' + keep('draw:' + s.id) + ' type="number" min="0.05" step="0.05" placeholder="mL" aria-label="mL to draw"><button class="btn" data-act="draw" data-id="' + s.id + '">Draw</button>';
    if (s.kind === 'patient' && (s.container !== 'vial' || s.eluate) && !s.order) act += '<button class="btn danger" data-act="discard" data-id="' + s.id + '">Discard</button>';
    return '<div class="src ' + (inC ? 'in' : '') + '"><div class="src-h"><b>' + esc(s.label) + '</b><small>' + esc(s.nuc) + '</small></div><small>' + esc(meta) + '</small>' + cert + eluateNote(s) + '<div class="src-act">' + act + '</div>' + (rackMsg ? '<small class="rackmsg" role="status">' + esc(rackMsg) + '</small>' : '') + (s.order ? '' : labelForm(s)) + '</div>';
  }
  function raiseLabel() { const r = L().chamber.raise || 0; return r ? 'Raised ' + r.toFixed(1) + ' cm' : 'Standard height'; }
  let selId = null, fxDrop = false;

  /* small container icons for the rack and the drag ghost */
  function icon(s) {
    const liq = 'var(--data)', st = 'fill="#0a0f13" stroke="#93a4b2" stroke-width="1.6"';
    let g;
    if (s.container === 'syringe') g = '<rect x="16" y="17" width="32" height="13" rx="2" ' + st + '/><rect x="18" y="19" width="20" height="9" fill="' + liq + '" opacity=".9"/><rect x="48" y="21" width="8" height="5" fill="#93a4b2"/><line x1="56" x2="62" y1="23.5" y2="23.5" stroke="#93a4b2" stroke-width="1.4"/><line x1="16" x2="5" y1="23.5" y2="23.5" stroke="#93a4b2" stroke-width="2.4"/><rect x="2" y="16" width="3" height="15" fill="#93a4b2"/><rect x="13" y="14" width="3" height="19" fill="#93a4b2"/>';
    else if (s.container === 'ampoule') g = '<rect x="23" y="20" width="18" height="24" rx="8" ' + st + '/><rect x="23" y="33" width="18" height="11" rx="5" fill="' + liq + '" opacity=".9"/><rect x="28" y="8" width="8" height="13" ' + st + '/><path d="M28 9 Q32 3 36 9" ' + st + '/>';
    else if (s.container === 'sealed') g = '<circle cx="32" cy="25" r="16" fill="#1a2140" stroke="#93a4b2" stroke-width="1.6"/><circle cx="32" cy="25" r="10" fill="none" stroke="' + liq + '" stroke-width="2"/><circle cx="32" cy="25" r="3.2" fill="' + liq + '"/>';
    else g = '<rect x="22" y="14" width="20" height="30" rx="3" ' + st + '/><rect x="22" y="26" width="20" height="18" rx="3" fill="' + liq + '" opacity=".9"/><rect x="24" y="9" width="16" height="6" rx="1.5" fill="#93a4b2"/>';
    return '<svg class="ico" viewBox="0 0 64 48" aria-hidden="true">' + g + '</svg>';
  }

  function renderRack() {
    const lab = L();
    if (!selId || !A.srcById(selId)) selId = lab.chamber.srcId || (lab.sources[0] && lab.sources[0].id);
    const groups = [['Reference and QC sources', s => s.kind === 'qc' || s.kind === 'ref'], ['Patient doses and vials', s => s.kind === 'patient']];
    const tile = s => {
      const inC = lab.chamber.srcId === s.id;
      return '<div class="stile' + (s.id === selId ? ' sel' : '') + (inC ? ' in' : '') + '" data-tile="' + s.id + '" role="button" tabindex="0" aria-pressed="' + (s.id === selId) + '" aria-label="' + esc(s.label) + ', ' + esc(s.nuc) + '. Press for details, or drag into the chamber.">' +
        icon(s) + '<b>' + esc(s.nuc) + '</b><small>' + esc(tileName(s)) + '</small>' + (inC ? '<i>in well</i>' : '') + '</div>';
    };
    const sel = A.srcById(selId);
    $('rack').innerHTML = '<div class="tray"><div class="tray-h">Source rack<span>drag into the chamber</span></div>' +
      groups.map(g => '<div class="group-h">' + g[0] + '</div><div class="tiles">' + lab.sources.filter(g[1]).map(tile).join('') + '</div>').join('') + genCard() + '</div>' +
      (sel ? '<div class="inspect">' + srcCard(sel) + '</div>' : '');
    fillDrafts(); labHint();
  }
  /* a shape for each state, so the lights do not rely on color */
  function stateIcon(st) {
    const p = st === 'ok' ? '<circle cx="9" cy="9" r="8" fill="currentColor"/><path d="M5 9.3 L8 12.2 L13 6.2" fill="none" stroke="#0a0f13" stroke-width="2.2"/>'
      : st === 'bad' ? '<path d="M5.5 1 H12.5 L17 5.5 V12.5 L12.5 17 H5.5 L1 12.5 V5.5 Z" fill="currentColor"/><path d="M6 6 L12 12 M12 6 L6 12" stroke="#0a0f13" stroke-width="2.2"/>'
      : '<circle cx="9" cy="9" r="7" fill="none" stroke="currentColor" stroke-width="2"/><path d="M9 5 V9.4 L12 11" fill="none" stroke="currentColor" stroke-width="2"/>';
    return '<svg class="st ' + st + '" viewBox="0 0 18 18" role="img" aria-label="' + (st === 'ok' ? 'passed' : st === 'bad' ? 'failed' : 'due') + '">' + p + '</svg>';
  }
  function renderBoard() {
    $('board').innerHTML = A.status().map(s => '<div class="bchip ' + s.state + '" title="' + esc(s.text) + '">' + stateIcon(s.state) + '<span><b>' + esc(s.name) + '</b>' + esc(s.text) + '</span></div>').join('');
  }

  /* isometric ion chamber on the bench; the dipper handle rises with the raise setting */
  function isoSvg(src, raise, settling) {
    const hy = 52 - raise * 4;
    let screws = '';
    for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2 + .2; screws += '<circle cx="' + (150 + 103 * Math.cos(a)).toFixed(1) + '" cy="' + (92 + 25 * Math.sin(a)).toFixed(1) + '" r="2.3" fill="#26303a" stroke="#8091a0" stroke-width=".8"/>'; }
    const cable = 'M270 154 C 292 154 288 192 316 192 L 366 192';
    let g = '<svg id="isoSvg" class="iso' + (src ? ' live' : '') + (settling ? ' settling' : '') + '" viewBox="0 0 300 215" width="300" height="215" role="img" aria-label="Ion chamber on the bench, ' + (src ? esc(src.label) + ' in the well, handle raised ' + raise.toFixed(1) + ' cm' : 'well empty') + '">' +
      '<defs><linearGradient id="isoSide" x1="0" x2="1"><stop offset="0" stop-color="#27313a"/><stop offset=".28" stop-color="#586873"/><stop offset=".5" stop-color="#7d8d99"/><stop offset=".82" stop-color="#404d58"/><stop offset="1" stop-color="#1e2730"/></linearGradient>' +
      '<linearGradient id="isoDark" x1="0" x2="1"><stop offset="0" stop-color="#000" stop-opacity=".5"/><stop offset=".45" stop-color="#fff" stop-opacity=".1"/><stop offset="1" stop-color="#000" stop-opacity=".6"/></linearGradient>' +
      '<pattern id="haz" width="16" height="16" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="8" height="16" fill="#ffc531"/><rect x="8" width="8" height="16" fill="#14181c"/></pattern>' +
      '<radialGradient id="isoGlow"><stop offset="0" stop-color="#a3b5ff" stop-opacity=".9"/><stop offset="1" stop-color="#a3b5ff" stop-opacity="0"/></radialGradient></defs>' +
      '<ellipse cx="150" cy="198" rx="132" ry="17" fill="#000" opacity=".5"/>' +
      '<path d="M38 92 V170 A112 28 0 0 0 262 170 V92 Z" fill="url(#isoSide)"/>' +
      '<path d="M38 128 A112 28 0 0 0 262 128 V146 A112 28 0 0 1 38 146 Z" fill="url(#haz)"/>' +
      '<path d="M38 92 V170 A112 28 0 0 0 262 170 V92 Z" fill="url(#isoDark)"/>' +
      '<rect x="100" y="128" width="100" height="20" rx="2" fill="#0d1318" stroke="#6c7c88"/><text x="150" y="142.5" text-anchor="middle" font-size="12" fill="#c7d3dc">Ion chamber</text>' +
      '<ellipse cx="150" cy="92" rx="112" ry="28" fill="#667682" stroke="#93a3af" stroke-width="1.2"/>' +
      '<ellipse cx="150" cy="92" rx="96" ry="23" fill="#3a4751" stroke="#2a343c"/>' + screws +
      '<ellipse cx="150" cy="92" rx="54" ry="14" fill="#04070a" stroke="#a9b8c3" stroke-width="1.6"/>' +
      '<ellipse cx="150" cy="95" rx="44" ry="9" fill="#000"/>' +
      (L().chamber.shield ? '<path d="M118 92 V70 A32 8 0 0 1 182 70 V92 A32 8 0 0 1 118 92 Z" fill="#5d6973" stroke="#a9b8c3"/><ellipse cx="150" cy="70" rx="32" ry="8" fill="#7c8993" stroke="#a9b8c3"/>' : '') +
      (src ? '<ellipse cx="150" cy="96" rx="38" ry="8" fill="url(#isoGlow)"/>' : '') +
      '<ellipse class="ring" cx="150" cy="92" rx="64" ry="18" fill="none" stroke="#4cc9e0" stroke-width="2.4" stroke-dasharray="6 4"/>';
    g += '<rect x="262" y="146" width="14" height="15" rx="2" fill="#2b353d" stroke="#6c7c88"/>' +
      '<path d="' + cable + '" fill="none" stroke="#06090b" stroke-width="6" stroke-linecap="round"/><path class="cable-fx" d="' + cable + '" fill="none" stroke="#a3b5ff" stroke-width="2" stroke-dasharray="3 9" stroke-linecap="round"/><rect class="iso-cable" x="362" y="186" width="12" height="12" rx="2" fill="#2b353d" stroke="#8a9aa6"/>';
    if (src) {
      g += '<g id="isoHandle" data-src-drag="1" style="cursor:ns-resize;touch-action:none"><rect x="132" y="' + (hy - 14) + '" width="40" height="' + (96 - hy + 14) + '" fill="transparent"/>' +
        '<line x1="150" x2="150" y1="' + (L().chamber.shield ? 70 : 94) + '" y2="' + hy + '" stroke="#b5c2cc" stroke-width="3.4"/><g class="knob"><circle cx="150" cy="' + hy + '" r="9" fill="#9aa9b4" stroke="#e1e9ef" stroke-width="1"/><circle cx="147" cy="' + (hy - 3) + '" r="3" fill="#fff" opacity=".55"/>' +
        '<text x="164" y="' + (hy + 4) + '" font-size="12" font-weight="600" fill="#e8eef3">' + esc(src.nuc) + '</text></g></g>';
    } else {
      g += '<text x="165" y="50" text-anchor="middle" font-size="12" fill="#93a4b2">Drag a source here</text>';
    }
    return g + '</svg>';
  }
  function drawIso() {
    const h = $('isoHost'); if (!h) return;
    const src = A.inChamber(), lv = A.live(A.dev());
    h.innerHTML = isoSvg(src, L().chamber.raise || 0, lv.settling);
  }

  function renderChamber() {
    const lab = L(), src = A.inChamber(), dv = A.dev(), lv = A.live(dv);
    const sleeveOpts = E.SLEEVES.map((t, i) => '<option value="' + i + '"' + (lab.chamber.sleeve === i ? ' selected' : '') + '>' + (i ? 'Sleeve ' + i + ' (nominal ' + t + ')' : 'No sleeve') + '</option>').join('');
    $('chamber').innerHTML = '<div class="isowrap"><div id="isoHost"></div><div class="dip" role="group" aria-label="Dipper height"><button data-raise="0.5" aria-label="Raise the dipper"' + (src ? '' : ' disabled') + '>\u25b2</button><button data-raise="-0.5" aria-label="Lower the dipper"' + (src ? '' : ' disabled') + '>\u25bc</button><span id="raiseVal" role="status">' + raiseLabel() + '</span></div></div><div class="ctl">' +
      '<div class="readout" role="status" aria-label="Reading on the console"><span class="r-n" data-nuc>' + esc(dv.ui.sel) + '</span><span class="r-v"><span data-live="v">' + esc(lv.text) + '</span> <span class="u" data-live="u">' + esc(lv.unit) + '</span></span></div>' +
      '<div class="tip">' + (src ? '<b>' + esc(src.label) + '</b> is in the well. Drag it sideways to take it out.' : '<b>Chamber empty.</b> Drag a source from the rack onto the chamber. Empty it before BKG and zero.') + '</div>' +
      (src && src.eluate && src.container === 'vial' ? '<button class="canister" data-act="shield"><svg viewBox="0 0 40 44" width="34" height="38" aria-hidden="true"><rect x="6" y="12" width="28" height="30" rx="4" fill="#5d6973" stroke="#a9b8c3" stroke-width="1.5"/><rect x="4" y="6" width="32" height="8" rx="3" fill="#7c8993" stroke="#a9b8c3" stroke-width="1.5"/></svg><span>' + (lab.chamber.shield ? 'Take the vial out of the lead canister' : 'Put the vial in the lead canister') + '<small>' + (lab.chamber.shield ? 'Then read the Tc-99m' : 'For the Mo-99 reading') + '</small></span></button>' : '') +
      '<label class="field">Attenuating sleeve (linearity)<select id="sleeveSel" ' + (src ? '' : 'disabled') + '>' + sleeveOpts + '</select></label>' +
      '<details class="more" id="moreBox"' + (lab.moreOpen || lab.showGeo ? ' open' : '') + '><summary>More options</summary>' +
      '<label class="row"><input type="checkbox" id="fastBox"' + (lab.fast ? ' checked' : '') + '> Fast settling (skip the real wait)</label>' +
      '<label class="row"><input type="checkbox" id="showGeo"' + (lab.showGeo ? ' checked' : '') + '> Show geometry factors</label>' + (lab.showGeo ? geoTable(src) : '') +
      '<div class="row"><button class="btn" data-act="geokit" title="Same 1 mCi of Lu-177 in three containers">Add Lu-177 geometry kit</button></div></details></div>';
    drawIso(); drawWell();
    const sel = $('sleeveSel'); if (sel) sel.onchange = () => { A.setSleeve(+sel.value); refresh(); };
    const fb = $('fastBox'); if (fb) fb.onchange = () => { L().fast = fb.checked; save(); };
    const sg = $('showGeo'); if (sg) sg.onchange = () => { L().showGeo = sg.checked; renderChamber(); };
    const mb = $('moreBox'); if (mb) mb.ontoggle = () => { L().moreOpen = mb.open; };
  }

  /* dipper buttons: one step per press, repeating while held */
  let hold = 0;
  function nudge(cm) { A.setRaise((L().chamber.raise || 0) + cm); $('raiseVal').textContent = raiseLabel(); drawWell(); drawIso(); tickLive(); }
  document.addEventListener('pointerdown', ev => {
    const b = ev.target.closest && ev.target.closest('[data-raise]'); if (!b || b.disabled || ev.button) return;
    const cm = +b.dataset.raise; nudge(cm); clearTimeout(hold);
    const again = () => { nudge(cm); hold = setTimeout(again, 110); }; hold = setTimeout(again, 400);
  });
  ['pointerup', 'pointercancel', 'blur'].forEach(t => window.addEventListener(t, () => clearTimeout(hold)));

  /* drag and drop: rack tile into the chamber, vertical drag on either handle */
  let drag = null;
  const overChamber = ev => ['wellDrop', 'wellHost'].some(id => { const r = $(id).getBoundingClientRect(); return ev.clientX >= r.left - 10 && ev.clientX <= r.right + 10 && ev.clientY >= r.top - 10 && ev.clientY <= r.bottom + 10; });
  const HOLD_MS = 230, HOLD_SLOP = 10;
  function startShelf(x, y) {
    if (!drag || drag.kind !== 'pending') return;
    const s = A.srcById(drag.id), ghost = document.createElement('div');
    ghost.className = 'ghost' + (drag.touch ? ' touch' : ''); ghost.innerHTML = icon(s) + '<span>' + esc(s.label) + '</span>'; document.body.appendChild(ghost);
    drag.kind = 'shelf'; drag.ghost = ghost; drag.lx = x; drag.ly = y; moveGhost({ clientX: x, clientY: y });
    if (drag.touch) { try { navigator.vibrate && navigator.vibrate(12); } catch (e) {} document.body.classList.add('dragging'); autoScroll(); }
  }
  /* while carrying a source near the top or bottom edge of the screen, scroll the page so a far-away chamber can be reached */
  function autoScroll() {
    const step = () => {
      if (!drag || drag.kind !== 'shelf') return;
      const h = window.innerHeight, edge = 90; let v = 0;
      if (drag.ly > h - edge) v = Math.min(20, (drag.ly - (h - edge)) / 3); else if (drag.ly < edge) v = -Math.min(20, (edge - drag.ly) / 3);
      if (v) { window.scrollBy(0, v); drag.ghost.classList.add('scrolling'); $('wellDrop').classList.toggle('hot', overChamber({ clientX: drag.lx, clientY: drag.ly })); }
      drag.raf = requestAnimationFrame(step);
    };
    drag.raf = requestAnimationFrame(step);
  }
  document.addEventListener('pointerdown', ev => {
    const tile = ev.target.closest && ev.target.closest('[data-tile]');
    if (tile && ev.button === 0) {
      const touch = ev.pointerType === 'touch' || ev.pointerType === 'pen';
      drag = { kind: 'pending', id: tile.dataset.tile, x: ev.clientX, y: ev.clientY, touch, lx: ev.clientX, ly: ev.clientY };
      if (touch) drag.timer = setTimeout(() => startShelf(drag.lx, drag.ly), HOLD_MS);
      return;
    }
    const sg = ev.target.closest && ev.target.closest('[data-src-drag]');
    if (sg) {
      ev.preventDefault();
      const svg = $('wellSvg').getBoundingClientRect(), iso = !!sg.closest('#isoSvg');
      drag = { kind: 'src', y0: ev.clientY, r0: L().chamber.raise || 0, pxcm: iso ? 4 : (svg.height / VBH) * SC, cx: iso ? ev.clientX : svg.left + svg.width / 2, top: iso ? -1e9 : svg.top, k: svg.height / VBH, w: svg.width, out: false };
    }
  });
  function moveGhost(ev) {
    const t = drag.touch;
    drag.ghost.style.left = (t ? ev.clientX - 44 : ev.clientX + 12) + 'px'; drag.ghost.style.top = (t ? ev.clientY - 78 : ev.clientY + 12) + 'px';
    $('wellDrop').classList.toggle('hot', overChamber(ev));
  }
  document.addEventListener('pointermove', ev => {
    if (!drag) return;
    drag.lx = ev.clientX; drag.ly = ev.clientY;
    if (drag.kind === 'pending') {
      const moved = Math.hypot(ev.clientX - drag.x, ev.clientY - drag.y);
      if (drag.touch) { if (moved > HOLD_SLOP) { clearTimeout(drag.timer); drag = null; } return; } // moved before the hold: it is a scroll
      if (moved < 6) return;
      startShelf(ev.clientX, ev.clientY); return;
    }
    if (drag.kind === 'shelf') { moveGhost(ev); return; }
    const dz = (drag.y0 - ev.clientY) / drag.pxcm;
    drag.out = Math.abs(ev.clientX - drag.cx) > drag.w * 0.45 || ev.clientY < drag.top + yz(E.WELL.depth) * drag.k - 50 * drag.k;
    if (!drag.out) { A.setRaise(drag.r0 + dz); $('raiseVal').textContent = raiseLabel(); }
    $('wellHost').style.opacity = $('isoHost').style.opacity = drag.out ? .45 : 1;
    drawWell(); drawIso(); tickLive();
  });
  function endDrag(ev) {
    if (!drag) return;
    const d = drag; drag = null; clearTimeout(d.timer); if (d.raf) cancelAnimationFrame(d.raf); document.body.classList.remove('dragging');
    if (d.kind === 'pending') return;
    if (d.kind === 'shelf') {
      const over = ev.type !== 'pointercancel' && overChamber(ev);
      d.ghost.remove(); $('wellDrop').classList.remove('hot');
      if (over) { A.place(d.id); selId = d.id; fxDrop = true; SND().drop(); }
    } else { $('wellHost').style.opacity = 1; $('isoHost').style.opacity = 1; if (d.out && ev.type !== 'pointercancel') { A.remove(); SND().remove(); } }
    refresh();
  }
  document.addEventListener('pointerup', endDrag);
  document.addEventListener('pointercancel', endDrag);
  /* once a source is picked up, the finger must move the source, not the page */
  document.addEventListener('touchmove', ev => { if (drag && (drag.kind === 'shelf' || drag.kind === 'src') && ev.cancelable) ev.preventDefault(); }, { passive: false });
  document.addEventListener('contextmenu', ev => { if (ev.target.closest && ev.target.closest('[data-tile],.ghost')) ev.preventDefault(); });
  document.addEventListener('click', ev => {
    const t = ev.target.closest && ev.target.closest('[data-tile]'); if (!t) return;
    selId = t.dataset.tile; rackMsg = ''; SND().tap(); renderRack();
  });
  document.addEventListener('keydown', ev => {
    const a = document.activeElement;
    if ((ev.key === 'Enter' || ev.key === ' ') && a && a.dataset && a.dataset.tile) {
      ev.preventDefault(); selId = a.dataset.tile; renderRack();
      const f = document.querySelector('[data-tile="' + selId + '"]'); if (f) f.focus();
    }
  });

  /* ---------- charts ---------- */
  function devChart(series, tolA, tolB, w, h, xLabel) {
    // series: [{name, pts:[{x,y}]}], x numeric (index or time)
    const pad = { l: 44, r: 10, t: 10, b: 24 };
    const all = series.flatMap(s => s.pts);
    if (!all.length) return '<div class="empty">No points yet.</div>';
    const ymax = Math.max(tolB * 1.15, ...all.map(p => Math.abs(p.y)) ) * 1.05;
    const xs = all.map(p => p.x), x0 = Math.min(...xs), x1 = Math.max(...xs) === x0 ? x0 + 1 : Math.max(...xs);
    const X = x => pad.l + (x - x0) / (x1 - x0) * (w - pad.l - pad.r), Y = y => pad.t + (1 - (y + ymax) / (2 * ymax)) * (h - pad.t - pad.b);
    const colors = ['#a3b5ff', '#f0b35a', '#5fd493', '#ff8e84', '#4cc9e0', '#93a4b2'];
    let g = '<svg viewBox="0 0 ' + w + ' ' + h + '" width="100%" style="max-width:' + w + 'px" role="img" aria-label="Deviation chart">';
    [[tolA, 'var(--pass)', 0.9], [-tolA, 'var(--pass)', 0.9], [tolB, 'var(--fail)', 0.7], [-tolB, 'var(--fail)', 0.7], [0, 'var(--line)', 1]].forEach(l => {
      g += '<line x1="' + pad.l + '" x2="' + (w - pad.r) + '" y1="' + Y(l[0]) + '" y2="' + Y(l[0]) + '" stroke="' + l[1] + '" stroke-width="1" ' + (l[0] ? 'stroke-dasharray="4 3"' : '') + '/>';
      if (l[0]) g += '<text x="' + (pad.l - 4) + '" y="' + (Y(l[0]) + 3) + '" text-anchor="end" font-size="12" fill="var(--muted)">' + (l[0] > 0 ? '+' : '') + l[0] + '%</text>';
    });
    g += '<text x="' + (pad.l - 4) + '" y="' + (Y(0) + 3) + '" text-anchor="end" font-size="12" fill="var(--muted)">0</text>';
    series.forEach((s, si) => {
      const c = colors[si % colors.length];
      const d = s.pts.map((p, i) => (i ? 'L' : 'M') + X(p.x).toFixed(1) + ' ' + Y(p.y).toFixed(1)).join(' ');
      if (s.pts.length > 1) g += '<path d="' + d + '" fill="none" stroke="' + c + '" stroke-width="1.5" opacity=".7"/>';
      s.pts.forEach(p => g += '<circle cx="' + X(p.x).toFixed(1) + '" cy="' + Y(p.y).toFixed(1) + '" r="3.2" fill="' + c + '"><title>' + esc(s.name) + ' ' + p.y.toFixed(2) + '%</title></circle>');
    });
    if (xLabel) g += '<text x="' + (w / 2) + '" y="' + (h - 4) + '" text-anchor="middle" font-size="12" fill="var(--muted)">' + esc(xLabel) + '</text>';
    g += '</svg>';
    const legend = series.length > 1 ? '<div class="row" style="font-size:12px;color:var(--muted)">' + series.map((s, i) => '<span><span style="color:' + colors[i % colors.length] + '">\u25cf</span> ' + esc(s.name) + '</span>').join('') + '</div>' : '';
    return g + legend;
  }

  /* ---------- tabs ---------- */
  function renderTabs() {
    $('tabs').innerHTML = TABS.filter(t => t[0] !== 'faults' || showInstr()).map(t => '<button class="tab" role="tab" data-tab="' + t[0] + '" aria-selected="' + (L().tab === t[0]) + '">' + t[1] + '</button>').join('');
  }
  function qcRows(filterDev) {
    return L().log.filter(e => !filterDev || e.dev === L().devKey);
  }
  function renderQC() {
    const dv = A.dev(), st = A.status();
    const chips = '<div class="chips">' + st.map(s => '<div class="chip ' + s.state + '">' + stateIcon(s.state) + '<div><b>' + s.name + '</b><span>' + esc(s.text) + '</span></div></div>').join('') + '</div>';
    const cons = L().log.filter(e => e.type === 'Constancy' && e.dev === L().devKey);
    const nucs = [...new Set(cons.map(e => e.on ? e.nuc + ' on ' + e.on : e.nuc))];
    const series = nucs.map(n => ({ name: n, pts: cons.filter(e => (e.on ? e.nuc + ' on ' + e.on : e.nuc) === n).map(e => ({ x: e.t, y: e.pct })) }));
    const chart = '<div class="sec">Constancy trend, ' + (L().devKey === '25R' ? 'CRC-25R' : 'CRC-55tR') + '</div>' + (series.length ? devChart(series, dv.tol.constancy, dv.tol.repair, 640, 170, 'lab time') : '<div class="empty">Run the daily test to start the trend.</div>');
    const rows = qcRows(false).slice().reverse();
    const t = rows.length ? '<div class="wrap-x"><table class="tbl"><thead><tr><th>Lab time</th><th>Console</th><th>Test</th><th>Source</th><th>Cal #</th><th>Expected</th><th>Measured</th><th>Dev</th><th>Limit</th><th>Result</th><th>Note</th></tr></thead><tbody>' +
      rows.map(e => {
        const u = e.unitless, f = x => x == null ? '' : (u ? (+x).toFixed(/mCi/.test(u) ? 3 : 2) + ' ' + u : E.fmtText(x, dv.ui.bq));
        return '<tr><td class="num">' + esc(A.fmtDate(e.t)) + '</td><td>' + e.dev + '</td><td>' + esc(e.type) + '</td><td>' + esc(e.src) + '</td><td class="num">' + esc(e.cal) + '</td><td class="num">' + f(e.exp) + '</td><td class="num">' + f(e.meas) + '</td><td class="num">' + pct(e.pct) + '</td><td class="num">' + (e.limit != null && !u ? '\u00b1' + e.limit + '%' : '') + '</td><td>' + verdictPill(e.result) + '</td><td>' + esc(e.note) + '</td></tr>';
      }).join('') + '</tbody></table></div>' : '<div class="empty">The log is empty. Run a daily test from TEST \u203a Daily test.</div>';
    const meas = L().doses.length;
    const svc = '<div class="sec">Fix a failed test on this console</div><div class="row"><button class="btn" data-act="service" data-k="liner">Replace the liner</button><button class="btn" data-act="service" data-k="clean">Clean the well</button><button class="btn" data-act="gocal">Check cal numbers</button>' +
      (dv.tagged ? '' : '<button class="btn danger" data-act="service" data-k="tag">Tag out of service</button>') + (L().shift && !L().shift.done ? '' : '<button class="btn" data-act="service" data-k="repair">Send for repair (+1 day)</button>') + '</div>' + (flash ? '<div class="flash" role="status">' + esc(flash) + '</div>' : '');
    return chips + svc + chart + '<div class="row" style="margin-top:16px"><div class="sec" style="margin:0">QC log</div><span class="spacer"></span><button class="btn" data-act="copycsv">Copy CSV</button><button class="btn danger" data-act="clearlog">Clear log</button></div>' + t +
      '<p class="note">Expected activity is the certificate value decay-corrected to the lab clock. Constancy, accuracy and the grade limits use the console\u2019s test limits (Setup \u203a Test limits). ' + meas + ' dose measurement' + (meas === 1 ? '' : 's') + ' printed so far (Dose prep tab).</p>';
  }

  function ptsTable(rows, cols) {
    return '<div class="wrap-x"><table class="tbl"><thead><tr>' + cols.map(c => '<th>' + c[0] + '</th>').join('') + '</tr></thead><tbody>' + rows.map(r => '<tr>' + cols.map(c => '<td class="' + (c[2] || '') + '">' + c[1](r) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>';
  }
  function renderLin() {
    const dv = A.dev(), m = dv.ui.linMethod, pts = m === 'decay' ? dv.pts.lin : dv.pts.slv, res = dv.evalRes[m === 'decay' ? 'decay' : 'sleeve'];
    const src = A.inChamber();
    const head = '<div class="row"><div class="seg"><button data-act="linm" data-m="decay" aria-pressed="' + (m === 'decay') + '">Decay method</button><button data-act="linm" data-m="sleeve" aria-pressed="' + (m === 'sleeve') + '">Sleeve method</button></div>' +
      '<button class="btn primary" data-act="rec" data-k="lin">Record point</button><button class="btn" data-act="eval" data-k="lin">Evaluate</button><button class="btn" data-act="clearpts" data-k="lin">Clear points</button>' +
      (m === 'decay' ? '<button class="btn" data-act="series" title="Records 8 points over 4 days">Run example series</button>' : '') + '</div>';
    const how = m === 'decay'
      ? '<p class="note">Put a high-activity Tc-99m vial in the chamber, select Tc-99m on the console, record a point, then advance the lab clock and repeat until the activity falls to a few \u00b5Ci. A source of 1 Ci or more starting near the top of your clinical range covers it in about 4 days. Points are fit to a pure decay curve with one free scale factor.</p>'
      : '<p class="note">Record the unsleeved reading first (Sleeve: No sleeve), then pick each sleeve in the chamber panel and record again. Expected reading is the unsleeved reading times the sleeve\u2019s nominal transmission. This set is generic; use your calibrator\u2019s own sleeve table on real equipment.</p>';
    const cols = m === 'decay'
      ? [['#', r => r._i + 1, 'num'], ['Lab time', r => esc(A.fmtDate(r.t)), 'num'], ['Measured', r => E.fmtText(r.meas, dv.ui.bq), 'num'], ['Expected', r => res && res.ok ? E.fmtText(res.rows[r._i].exp, dv.ui.bq) : '', 'num'], ['Dev', r => res && res.ok ? pct(res.rows[r._i].dev) : '', 'num']]
      : [['#', r => r._i + 1, 'num'], ['Sleeve', r => r.sleeve ? r.sleeve : 'none', 'num'], ['Measured', r => E.fmtText(r.meas, dv.ui.bq), 'num'], ['Expected', r => res && res.ok ? E.fmtText(res.rows[r._i].exp, dv.ui.bq) : '', 'num'], ['Dev', r => res && res.ok ? pct(res.rows[r._i].dev) : '', 'num']];
    const rows = pts.map((p, i) => Object.assign({ _i: i }, p));
    const verdict = res && res.ok ? '<div class="flash">' + verdictPill(res.pass ? 'pass' : (res.max > dv.tol.repair ? 'repair' : 'fail')) + ' Max deviation ' + res.max.toFixed(2) + '% against a \u00b1' + dv.tol.linearity + '% limit.</div>' : '';
    const chart = res && res.ok ? devChart([{ name: 'Deviation', pts: res.rows.map((r, i) => ({ x: i, y: r.dev })) }], dv.tol.linearity, dv.tol.repair, 560, 170, 'point number') : '';
    return head + how + (src ? '' : '<div class="flash">Chamber is empty.</div>') + (pts.length ? ptsTable(rows, cols) : '<div class="empty">No points recorded on this console.</div>') + verdict + chart + (flash ? '<div class="flash">' + esc(flash) + '</div>' : '');
  }
  function renderGeo() {
    const dv = A.dev(), pts = dv.pts.geo, res = dv.evalRes.geo, src = A.inChamber();
    const head = '<div class="row"><button class="btn primary" data-act="rec" data-k="geo">Record point</button><button class="btn" data-act="eval" data-k="geo">Evaluate</button><button class="btn" data-act="clearpts" data-k="geo">Clear points</button></div>';
    const how = '<p class="note">Use a syringe or vial with a small starting volume (1 mL), select its nuclide, record, then add 2 to 5 mL of diluent with the +mL buttons on its card and record again. Keep the same activity in the container: the clock should not move between points. Deviation is relative to the first reading.</p>';
    const rows = pts.map((p, i) => Object.assign({ _i: i }, p));
    const cols = [['#', r => r._i + 1, 'num'], ['Volume', r => r.vol.toFixed(2) + ' mL', 'num'], ['Measured', r => E.fmtText(r.meas, dv.ui.bq), 'num'], ['Dev', r => res && res.ok ? pct(res.rows[r._i].dev) : '', 'num']];
    const verdict = res && res.ok ? '<div class="flash">' + verdictPill(res.pass ? 'pass' : (res.max > dv.tol.repair ? 'repair' : 'fail')) + ' Max deviation ' + res.max.toFixed(2) + '% against a \u00b1' + dv.tol.geometry + '% limit.</div>' : '';
    const chart = res && res.ok ? devChart([{ name: 'Deviation', pts: res.rows.map(r => ({ x: r.vol, y: r.dev })) }], dv.tol.geometry, dv.tol.repair, 560, 170, 'volume (mL)') : '';
    return head + how + (src && src.container !== 'syringe' && src.container !== 'vial' ? '<div class="flash">The source in the chamber is sealed. Use a vial or syringe.</div>' : '') + (pts.length ? ptsTable(rows, cols) : '<div class="empty">No points recorded on this console.</div>') + verdict + chart;
  }

  function orderCard(o) {
    const lab = L(), dv = A.dev(), bq = dv.ui.bq, u = bq ? 'MBq' : 'mCi', id = o.id, k = f => keep('om:' + id + ':' + f), f = x => esc(E.fmtText(x, bq));
    const btn = (act, text, cls) => '<button class="btn ' + (cls || '') + '" data-act="' + act + '" data-id="' + id + '">' + text + '</button>';
    const late = o.admin + 15 * 60e3 < lab.t, m = o.math, vials = lab.sources.filter(s => s.container === 'vial' && s.nuc === o.nuc && !s.order).sort((x, y) => (y.eluate ? lab.eluates[y.eluate].t : 0) - (x.eluate ? lab.eluates[x.eluate].t : 0)); // newest eluate first
    let body = '', pill = '';
    if (o.status === 'open') {
      if (late) body = '<p class="note">The scheduled time has passed.</p><div class="row">' + btn('resched', 'Reschedule', 'primary') + '</div>';
      else {
        if (!m.ok) body = '<div class="mathrow">' + (o.whole ? '' : '<label class="field">Draw from<select' + k('vial') + ' id="om-vial-' + id + '">' + (vials.map(v => '<option value="' + v.id + '">' + esc(v.label) + '</option>').join('') || '<option value="">No vial yet</option>') + '</select></label>') +
          '<label class="field">Needed now (' + u + ')<input' + k('a') + ' id="om-a-' + id + '" type="number" min="0" step="any"></label>' + (o.whole ? '' : '<label class="field">Volume (mL)<input' + k('v') + ' id="om-v-' + id + '" type="number" min="0" step="any"></label>') +
          btn('math', 'Check my math', 'primary') + (m.tries >= 2 ? btn('showmath', 'Show the working') : '') + '</div>';
        else {
          const h = (o.admin - lab.t) / 36e5, sel = A.srcById(drafts['om:' + id + ':vial']) || vials.filter(v => !v.eluate || (lab.t - lab.eluates[v.eluate].t) / 36e5 <= E.EXPIRY_H).slice(0, 1)[0];
          body = '<p class="work">' + f(o.uCi) + ' \u00d7 2<sup>' + h.toFixed(2) + ' h \u00f7 ' + (+E.NUC[o.nuc].t.toFixed(2)) + ' h</sup> = <b>' + f(A.neededNow(o)) + '</b> now' + (!o.whole && sel ? '. ' + esc(sel.label) + ' holds ' + f(A.certA(sel) / sel.vol) + ' per mL, so draw <b>' + (A.neededNow(o) / (A.certA(sel) / sel.vol)).toFixed(2) + ' mL</b>' : '') + '.</p>';
        }
        body += '<div class="row">' + btn('dispense', 'Assay and release', m.ok ? 'primary' : '') + '</div>';
      }
    } else {
      body = '<div class="doselabel"><b>CAUTION, RADIOACTIVE MATERIAL</b><span>' + esc(o.what) + '</span><span>' + f(o.meas) + ' in ' + o.vol.toFixed(2) + ' mL at ' + esc(A.fmtTime(o.t)) + '</span><span>For ' + esc(A.fmtTime(o.admin)) + ', lot ' + esc(o.lot) + '</span></div>';
      if (o.status === 'ready') { pill = '<span class="pill pass">RELEASED</span>'; body += '<div class="row">' + btn('give', 'Give the dose', 'primary') + btn('void', 'Void this dose', 'danger') + '</div>'; }
      else if (o.status === 'given') { pill = '<span class="pill fail">RESIDUAL DUE</span>'; body += '<div class="row">' + btn('resid', 'Record the residual', 'primary') + '</div>'; }
      else { pill = '<span class="pill pass">DONE</span>'; body += '<p class="work">Given ' + esc(A.fmtTime(o.given)) + '. Residual ' + f(o.resid) + ', net dose <b>' + f(o.net) + '</b>, ' + pct(o.netPct) + ' from prescribed.</p>'; }
    }
    return '<div class="order ' + (o.status === 'done' ? 'done' : '') + '"><div class="order-h"><b>' + esc(o.what) + '</b><span>' + f(o.uCi) + ' at ' + esc(A.fmtTime(o.admin)) + ' ' + pill + '</span></div>' + body + (doseMsg.id === id ? '<div class="flash" role="status">' + esc(doseMsg.text) + '</div>' : '') + '</div>';
  }
  let doseMsg = {};
  function renderDose() {
    const doses = L().doses.slice(-12).reverse();
    const tbl = doses.length ? '<div class="wrap-x"><table class="tbl"><thead><tr><th>Lab time</th><th>Console</th><th>Source</th><th>Cal #</th><th>Reading</th><th>Order</th></tr></thead><tbody>' + doses.map(d => '<tr><td class="num">' + esc(A.fmtDate(d.t)) + '</td><td>' + d.dev + '</td><td>' + esc(d.src) + '</td><td class="num">' + d.cal + '</td><td class="num">' + E.fmtText(d.uCi, A.dev().ui.bq) + '</td><td>' + (d.order ? esc(d.order) + ' ' + (d.ok ? verdictPill('pass') : verdictPill('fail')) : 'manual print') + '</td></tr>').join('') + '</tbody></table></div>' : '<div class="empty">No readings printed. Press ENTER on the console with a source in the chamber.</div>';
    return '<p class="note">Work out each dose, draw it, assay it, give it, then assay what is left. The limit is \u00b1' + A.DOSE_TOL + '% of the prescribed activity at the scheduled time.</p><div class="orders">' + L().orders.map(orderCard).join('') + '</div><div class="sec">Printed readings</div>' + tbl;
  }
  function renderFaults() {
    const dv = A.dev(), act = A.activeFaults(dv);
    return '<p class="note">Instructor controls. Faults apply to the console that is selected now, so the CRC-25R and CRC-55tR can be given different problems. The trainee finds them through the QC tests.</p>' +
      '<div class="fault-grid">' + Object.keys(A.FAULTS).map(k => '<button class="btn" data-act="fault" data-k="' + k + '">' + esc(A.FAULTS[k][0]) + '</button>').join('') + '</div>' +
      '<div class="row" style="margin-top:12px"><button class="btn" data-act="clearfaults">Clear faults on this console</button><label class="row"><input type="checkbox" id="blind"' + (L().blind ? ' checked' : '') + '> Hide active fault list</label></div>' +
      '<div class="sec">Active on this console</div>' + (L().blind ? '<div class="empty">Hidden.</div>' : (act.length ? '<ul>' + act.map(a => '<li>' + esc(a) + '</li>').join('') + '</ul>' : '<div class="empty">None.</div>')) +
      '<p class="note">Things to try: saturation shows up in linearity only at high activity; a corrupted Tc-99m cal # passes Cs-137 on its own setting and fails Cs-137 on the Tc-99m setting; contamination fails BKG until the trainee replaces the liner or cleans the well in the QC log tab; the Lu-177 reference ampoule starts with a cal # that reads about 6% low, so the dial-in exercise is on the Guide tab.</p>';
  }
  function renderGuide() {
    return '<div class="guide">' +
      '<h3>Morning shift</h3><ol><li>Start a practice shift for step-by-step help, or an assessment for one hidden equipment problem and no hints.</li><li>Finish it to see a score out of 100 and a day sheet you can print or save as PDF.</li></ol>' +
      '<h3>Daily start-of-day check</h3><ol><li>Remove everything from the chamber.</li><li>TEST \u203a Daily test. Run auto zero, background, chamber volts and data check.</li><li>Place the Cs-137 source and wait for it to settle. It is read on its own setting, then on the Tc-99m, F-18, I-131 and Lu-177 settings. Then place Co-57.</li><li>If any part fails, use the buttons in the QC log tab: replace the liner, clean the well, check the cal numbers, or tag the console out and use the other one. Doses cannot be released from a console that has not passed today.</li></ol>' +
      '<h3>Generator and Mo-99 breakthrough</h3><ol><li>Press Elute on the generator card. Yield depends on the time since the last elution.</li><li>TEST \u203a Moly assay. Put the new vial in the chamber, press Put the vial in the lead canister, then ENTER. Take it out, let the reading settle, and press ENTER again.</li><li>The limit is 0.15 \u00b5Ci of Mo-99 per mCi of Tc-99m at the time the patient receives it. The ratio rises as Tc-99m decays. Eluates here expire after 12 hours.</li></ol>' +
      '<h3>Preparing a dose</h3><ol><li>In Dose prep, work out the activity needed now and the volume to draw. After two tries you can see the working.</li><li>Draw from the vial card, place the syringe, select the nuclide, wait for the reading, then press Assay and release. The limit is \u00b110% here.</li><li>Give the dose, then put the used syringe back in the chamber and record the residual. The lab works out the net dose.</li></ol>' +
      '<h3>Accuracy</h3><ol><li>TEST \u203a Accuracy, pick a certified source, place it, press ENTER.</li><li>Do it with at least two sources whose principal energies span the range you use (for example Co-57 at 122 keV and Cs-137 at 662 keV; Ba-133 and Co-60 are also on the shelf).</li></ol>' +
      '<h3>Linearity</h3><ol><li>Decay method: elute the generator, record the new Tc-99m vial, then advance the lab clock and record again until a few \u00b5Ci remain. Or use the example series button.</li><li>Sleeve method: record the unsleeved reading, then each sleeve.</li><li>Run it on both consoles with a fault injected to see how each tool catches it.</li></ol>' +
      '<h3>Geometry</h3><ol><li>Record a 1 mL Tc-99m syringe, add diluent in steps, record each volume, evaluate. Try Tl-201 or I-125 from your own source list on a real unit; here low-energy emitters change the most.</li></ol>' +
      '<h3>Geometry-sensitive measurement: Lu-177</h3><ol><li>Add the Lu-177 geometry kit (chamber panel, More options). It holds the same 1.000 mCi in a glass ampoule, a plastic syringe and a glass vial.</li><li>Dial in Lu-177 first (below), then measure each container at standard height. Differences are volume, wall and column-length effects. Tick Show geometry factors under More options to see the breakdown.</li><li>Raise the dipper with the buttons beside the chamber or by dragging the source up the well, and watch the reading fall as the liquid column leaves the flat part of the response curve.</li></ol>' +
      '<h3>Changing a dial setting (calibration number)</h3><ol><li>CAL# \u203a pick the nuclide \u203a Enter new number.</li><li>Dial-in practice: place the Lu-177 reference ampoule, run TEST \u203a Accuracy on it, change the Lu-177 cal # and repeat until the reading is within 1% of the certificate. The reading goes down when the cal # goes up. Record the number you settle on, then verify the therapy vial on the Dose prep tab.</li><li>The simulator\u2019s \u201ctrue\u201d Lu-177 value is arbitrary. Determine your real setting on your own unit with a traceable standard in your clinical geometry.</li></ol>' +
      '<h3>Dial lab, Room and survey, Well counter</h3><ul><li>Dial lab shows what any source would read at any cal number, against its label activity.</li><li>Room and survey has a Cutie Pie and a GM meter, distance and shielding, and a package receiving survey.</li><li>Well counter runs wipe tests, energy windows and check-source QC.</li></ul>' +
      '<h3>What is simulated, and what is not</h3><ul><li>Cal numbers: Tc-99m 080, Co-57 112, Co-60 990, Ga-67 100, In-111 303, I-123 277, I-125 319, I-131 151, Tl-201 205, Xe-133 188, Ra-226 778 from the CRC-25R manual; F-18 450, Ga-68 442 (447 syringe), Ba-133 626 and Cs-137 227 from the 2018 NIST-based update.</li><li>Test limits default to \u00b15% with an action level at \u00b110%. Your license and manufacturer instructions govern; confirm before copying these into a procedure.</li><li>Readings settle at the speeds in the CRC-25R manual and CRC-55tR data sheet. Turn on Fast settling under More options to skip the wait.</li><li>Your work is saved in this browser. Reset lab clears it.</li><li>Not simulated: the CAP-MAC factor (the shielded reading shows Mo-99 directly), the ticket printer, USB, and the 55tR well-counter mode.</li></ul></div>';
  }

  /* ---------- Dial lab: custom cal numbers against an expected activity ---------- */
  const sgn = x => (x >= 0 ? '+' : '') + x.toFixed(2) + '%';
  const pillFor = r => '<span class="pill ' + (r.ok ? 'pass' : 'fail') + '">' + (r.ok ? 'within ' : 'outside ') + '\u00b1' + dialTol + '%</span>';
  function dialOut(a) {
    const bq = A.dev().ui.bq;
    if (!a.custom) return '<p class="muted">Type a cal # to see the reading it would give.</p>';
    const c = a.custom;
    return '<div class="dialres"><span>Cal # <b>' + c.cal + '</b> would read</span><b class="big">' + esc(E.fmtText(c.reading, bq)) + '</b><span class="num">' + sgn(c.dev) + '</span>' + pillFor(c) + '</div>';
  }
  function renderDial() {
    const lab = L(), dv = A.dev(), bq = dv.ui.bq;
    const id = dialSrc && A.srcById(dialSrc) ? dialSrc : selId, src = A.srcById(id);
    if (!src) return '<p class="muted">No sources on the rack.</p>';
    const a = A.assay(id, +(dialCustom[src.nuc] || 0), dialTol);
    const opts = lab.sources.map(x => '<option value="' + x.id + '"' + (x.id === id ? ' selected' : '') + '>' + esc(x.label) + '</option>').join('');
    const rows = a.rows.map(r => '<tr' + (r.ok ? ' class="okrow"' : '') + '><td class="num"><b>' + r.cal + '</b></td><td class="num">' + esc(E.fmtText(r.reading, bq)) + '</td><td class="num">' + sgn(r.dev) + '</td><td>' + (r.ok ? '<span class="pill pass">in tolerance</span> ' : '') + esc(r.tag) + '</td><td><button class="btn" data-act="diause" data-v="' + r.cal + '">Try</button></td></tr>').join('');
    const ahead = src.t0 - lab.t;
    return '<div class="dial"><p class="muted">Console: <b>' + esc(lab.devKey === '25R' ? 'CRC-25R' : 'CRC-55tR') + '</b>. Shows the reading the chamber would give with the dial set to each number, source at standard height, no sleeve. Higher cal # means lower reading.</p>' +
      '<div class="row"><label class="field">Source<select id="dialSrc">' + opts + '</select></label><button class="btn" data-act="dialunits" title="Same switch as the console unit key">Units: ' + (bq ? 'Bq' : 'Ci') + '</button><label class="field">Tolerance (\u00b1%)<input id="dialTol" type="number" min="0.1" step="0.1" value="' + dialTol + '"></label></div>' +
      '<p class="muted">' + esc(src.tag || (src.cert ? 'Certificate: ' + src.cert : '')) + '</p>' +
      '<div class="stat3"><div><small>Expected now (decayed from the label)</small><b>' + esc(E.fmtText(a.expected, bq)) + '</b></div>' +
      '<div><small>Reading with stored cal # ' + a.stored + '</small><b>' + esc(E.fmtText(a.current.reading, bq)) + '</b><span class="num">' + sgn(a.current.dev) + '</span> ' + pillFor(a.current) + '</div>' +
      '<div><small>' + esc(src.nuc) + ' cal #, stored / default</small><b>' + a.stored + ' / ' + a.def + '</b>' + (a.stored !== a.def ? '<small>edited</small>' : '') + '</div></div>' +
      (ahead > 60000 ? '<p><button class="btn" data-act="dialskip" data-id="' + src.id + '">Skip the lab clock to the label time (+' + (ahead / 36e5).toFixed(1) + ' h)</button></p>' : '') +
      '<h4>Try a number</h4><div class="row"><input id="dialCustom" type="number" min="1" max="9999" step="1" value="' + esc(dialCustom[src.nuc] || '') + '" aria-label="Custom cal number" placeholder="cal #">' +
      '<button class="btn" data-act="dialsuggest">Suggest from the readings</button><button class="btn primary" data-act="dialapply">Apply to console</button><button class="btn" data-act="dialdefault">Restore default (' + a.def + ')</button></div>' +
      '<div id="dialOut" role="status">' + dialOut(a) + '</div>' +
      '<h4>How the reading moves with the cal #</h4><table class="tbl" aria-label="Reading against cal number"><thead><tr><th>Cal #</th><th>Reading</th><th>vs expected</th><th></th><th></th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<small class="muted">Suggested number = stored cal # \u00d7 reading \u00f7 expected, rounded. Real units also add noise and your source\u2019s own uncertainty, so confirm with a repeat measurement on the console.</small></div>';
  }

  function renderPanel() {
    if (L().tab === 'faults' && !showInstr()) L().tab = 'shift';
    renderTabs();
    const tab = L().tab, wide = '.rplan,.specwrap', x = ($('panel').querySelector(wide) || {}).scrollLeft || 0;
    $('panel').innerHTML = tab === 'shift' ? window.ShiftUI.html() : tab === 'qc' ? renderQC() : tab === 'dial' ? renderDial() : tab === 'lin' ? renderLin() : tab === 'geo' ? renderGeo() : tab === 'dose' ? renderDose() : tab === 'room' ? window.RoomUI.html() : tab === 'wc' ? window.WcUI.html() : tab === 'faults' ? renderFaults() : renderGuide();
    if (tab === 'room') window.RoomUI.mount($('panel'));
    if (tab === 'wc') window.WcUI.mount($('panel'));
    const b = $('blind'); if (b) b.onchange = () => { L().blind = b.checked; refresh(); };
    const sw = $('panel').querySelector(wide); if (sw && x) sw.scrollLeft = x;
    fillDrafts();
  }

  function logSound() {
    const n = L().log.length;
    if (lastLog === null) { lastLog = n; return; }
    if (n > lastLog) { const e = L().log[n - 1]; if (e.result === 'pass') SND().pass(); else if (e.result) SND().fail(); }
    lastLog = n;
  }
  function refresh() { logSound(); renderTop(); renderBoard(); renderRack(); renderConsole(); renderChamber(); renderPanel(); $('now').innerHTML = window.ShiftUI.now(); tickLive(); save(); }
  /* after a keyboard press the redraw would drop focus to the page, so find the same control again */
  function focusKey(el) {
    if (el.id) return '#' + CSS.escape(el.id);
    const d = el.dataset, a = Object.keys(d).map(k => '[data-' + k.replace(/[A-Z]/g, c => '-' + c.toLowerCase()) + '="' + CSS.escape(d[k]) + '"]').join('');
    return a ? 'button' + a : null;
  }

  /* autosave in this browser */
  const SAVE = 'doselab-state';
  let saveT = 0;
  function saveNow() { clearTimeout(saveT); saveT = 0; try { localStorage.setItem(SAVE, JSON.stringify(A.snapshot())); } catch (e) {} }
  function save() { if (!saveT) saveT = setTimeout(saveNow, 400); }
  function loadSaved() { try { return A.restore(JSON.parse(localStorage.getItem(SAVE))); } catch (e) { return false; } }
  window.addEventListener('pagehide', saveNow);
  setInterval(save, 5000); // the room and well counter tabs change the lab without a full redraw
  function csv() {
    const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const head = ['lab_time', 'console', 'test', 'source', 'cal_number', 'expected_uCi', 'measured_uCi', 'deviation_pct', 'limit_pct', 'result', 'note'];
    return [head.join(',')].concat(L().log.map(e => [A.fmtDate(e.t), e.dev, e.type, e.src, e.cal, e.exp, e.meas, e.pct == null ? '' : e.pct.toFixed(3), e.limit, e.result, e.note].map(q).join(','))).join('\n');
  }

  /* ---------- events ---------- */
  document.addEventListener('click', ev => {
    const el = ev.target.closest('button'); if (!el) return;
    if (el.dataset.jump) { if (el.dataset.tab) { L().tab = el.dataset.tab; renderPanel(); tickLive(); save(); } $(el.dataset.jump).scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth', block: 'start' }); return; }
    flash = ''; rackMsg = ''; doseMsg = {};
    if (ev.detail === 0) { const q = focusKey(el); setTimeout(() => { const f = q && document.querySelector(q); if (f && document.activeElement === document.body) f.focus({ preventScroll: true }); }); }
    const d = el.dataset;
    if (el.id === 'soundBtn') { SND().setMuted(!SND().muted); renderTop(); return; }
    if (d.key) SND().key(); else SND().tap();
    if (d.raise) { if (ev.detail === 0) nudge(+d.raise); refresh(); return; }
    if (d.key) { A.press(d.key); refresh(); return; }
    if (d.item != null) { A.activateItem(A.dev(), +d.item); refresh(); return; }
    if (d.skip != null) { A.setClock(SKIPS[+d.skip][1]); refresh(); return; }
    if (d.tab) { L().tab = d.tab; renderPanel(); tickLive(); save(); return; }
    if (el.id === 'instrBtn') { L().instructor = !L().instructor; if (L().instructor) L().tab = 'faults'; refresh(); return; }
    if (d.shift && window.ShiftUI.act(d.shift, el)) { if (d.shift === 'start') { dropDrafts(''); selId = null; lastLog = null; } refresh(); return; }
    if (el.id === 'm25') { L().devKey = '25R'; refresh(); return; }
    if (el.id === 'm55') { L().devKey = '55tR'; refresh(); return; }
    if (el.id === 'resetLab') { if (el.dataset.arm) { A.reset(); dropDrafts(''); selId = null; lastLog = null; refresh(); } else { el.dataset.arm = 1; el.textContent = 'Click again to reset'; setTimeout(() => { delete el.dataset.arm; el.textContent = 'Reset lab'; }, 3000); } return; }
    const dv = A.dev();
    switch (d.act) {
      case 'service': flash = A.service(d.k); break;
      case 'gocal': A.press('CAL#'); flash = 'Cal numbers are on the console. A * marks one that differs from the default.'; break;
      case 'place': A.place(d.id); selId = d.id; fxDrop = true; SND().drop(); break;
      case 'shield': A.setShield(!L().chamber.shield); SND().drop(); break;
      case 'remove': A.remove(); SND().remove(); break;
      case 'dil': A.addDiluent(d.id, +d.ml); break;
      case 'setlabel': {
        const v = k => { const e = $(k); return e ? e.value : ''; };
        const unit = v('lf-unit'); labTz = v('lf-tz') || labTz;
        const r = A.setLabel(d.id, { amount: v('lf-amt'), unit, vol: v('lf-vol'), date: v('lf-date'), time: v('lf-time'), tz: labTz });
        const s0 = A.srcById(d.id); if (!r && s0) { s0.labUnit = unit; dropDrafts('lf:' + d.id + ':'); }
        labMsg[d.id] = r || 'Label updated. Expected activity now follows this label.'; labOpen[d.id] = true; break;
      }
      case 'dialunits': { const u = A.dev().ui; u.bq = !u.bq; break; }
      case 'diause': { const sx = A.srcById(dialSrc || selId); if (sx) dialCustom[sx.nuc] = d.v; break; }
      case 'dialsuggest': { const ax = A.assay(dialSrc || selId, 0, dialTol); if (ax) dialCustom[ax.src.nuc] = ax.suggest; break; }
      case 'dialapply': { const sx = A.srcById(dialSrc || selId), c = sx && +dialCustom[sx.nuc]; if (sx) flash = A.setCal(sx.nuc, c) || ('Cal # for ' + sx.nuc + ' set to ' + c + ' on the ' + L().devKey + '.'); break; }
      case 'dialdefault': { const sx = A.srcById(dialSrc || selId); if (sx) { A.setCal(sx.nuc, E.NUC[sx.nuc].ds); delete dialCustom[sx.nuc]; } break; }
      case 'dialskip': { const sx = A.srcById(d.id); if (sx && sx.t0 > L().t) A.setClock(sx.t0 - L().t); break; }
      case 'draw': { const ml = parseFloat($('draw-' + d.id).value), why = A.drawProblem(d.id, ml), s = why ? null : A.draw(d.id, ml); if (s) { dropDrafts('draw:' + d.id); selId = s.id; } rackMsg = why || 'Drew ' + ml + ' mL into ' + s.label + '.'; break; }
      case 'discard': A.discard(d.id); break;
      case 'elute': { const n = L().sources.length; rackMsg = A.elute(); if (L().sources.length > n) selId = L().sources[n].id; break; }
      case 'geokit': A.addGeoKit(); break;
      case 'linm': dv.ui.linMethod = d.m; break;
      case 'rec': A.recordPoint(dv, d.k); flash = dv.ui.msg; break;
      case 'eval': A.evaluate(dv, d.k); flash = dv.ui.msg; break;
      case 'clearpts': if (d.k === 'geo') { dv.pts.geo.length = 0; delete dv.evalRes.geo; } else { dv.pts.lin.length = 0; dv.pts.slv.length = 0; delete dv.evalRes.decay; delete dv.evalRes.sleeve; } break;
      case 'series': flash = A.runDecaySeries(); break;
      case 'dispense': doseMsg = { id: d.id, text: A.dispense(d.id) }; break;
      case 'math': { const v = q => { const e = $('om-' + q + '-' + d.id); return e ? e.value : ''; }; if (v('vial')) drafts['om:' + d.id + ':vial'] = v('vial'); doseMsg = { id: d.id, text: A.checkMath(d.id, v('vial'), v('a'), v('v')) }; break; }
      case 'showmath': A.showMath(d.id); break;
      case 'resched': doseMsg = { id: d.id, text: A.reschedule(d.id) }; dropDrafts('om:' + d.id); break;
      case 'give': doseMsg = { id: d.id, text: A.give(d.id) }; break;
      case 'void': doseMsg = { id: d.id, text: A.voidDose(d.id) }; dropDrafts('om:' + d.id); break;
      case 'resid': doseMsg = { id: d.id, text: A.residual(d.id) }; break;
      case 'fault': A.injectFault(d.k); break;
      case 'clearfaults': A.clearFaults(); break;
      case 'clearlog': L().log.length = 0; break;
      case 'copycsv': { const t = csv(); try { navigator.clipboard.writeText(t).then(() => { flash = 'CSV copied.'; }, () => { flash = 'Copy was blocked by the browser.'; }); } catch (e) { flash = 'Copy was blocked by the browser.'; } break; }
    }
    refresh();
  });
  document.addEventListener('keydown', ev => {
    const a = document.activeElement;
    if (a && a !== document.body && (/^(INPUT|SELECT|TEXTAREA|SUMMARY)$/.test(a.tagName) || a.dataset.tile || ev.key === 'Enter' || !/^[0-9.]$/.test(ev.key))) return;
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const map = { Enter: 'ENTER', Backspace: 'CE', Escape: 'HOME', ArrowUp: 'UP', ArrowDown: 'DOWN' };
    const k = map[ev.key] || (/^[0-9.]$/.test(ev.key) ? ev.key : null);
    if (k) { ev.preventDefault(); A.press(k); refresh(); }
  });


  document.addEventListener('input', ev => {
    const t = ev.target;
    if (t.dataset.keep) drafts[t.dataset.keep] = t.value;
    if (t.id === 'dialCustom') { const sx = A.srcById(dialSrc || selId); if (sx) { dialCustom[sx.nuc] = t.value; const ax = A.assay(sx.id, +t.value, dialTol); $('dialOut').innerHTML = dialOut(ax); } }
    else if (t.closest && t.closest('.labform')) labHint();
  });
  document.addEventListener('change', ev => {
    const t = ev.target;
    if (t.dataset.keep) drafts[t.dataset.keep] = t.value;
    if (t.id === 'dialSrc') { dialSrc = t.value; renderPanel(); }
    else if (t.id === 'dialTol') { dialTol = Math.max(0.1, parseFloat(t.value) || 1); renderPanel(); }
    else if (t.closest && t.closest('.labform')) labHint();
  });
  document.addEventListener('toggle', ev => { const f = ev.target; if (f.classList && f.classList.contains('labform')) { labOpen[f.dataset.for] = f.open; if (f.open) labHint(); } }, true);

  /* live readout: console, chamber tray and cable all follow the same reading */
  function tickLive() {
    const dv = A.dev(), lv = A.live(dv);
    document.querySelectorAll('[data-live="v"]').forEach(e => e.textContent = lv.text);
    document.querySelectorAll('[data-live="u"]').forEach(e => e.textContent = lv.unit);
    document.querySelectorAll('[data-nuc]').forEach(e => e.textContent = dv.ui.sel);
    const iso = $('isoSvg'); if (iso) iso.classList.toggle('settling', !!lv.settling);
    const has = !!A.inChamber();
    SND().hum(has, has && !lv.settling ? Math.abs(lv.raw) || 0 : 0);
    if (wasSettling && !lv.settling && has) SND().settle();
    wasSettling = !!lv.settling;
  }
  setInterval(tickLive, 250);

  /* state survives republish */
  const hot = window.claude && window.claude.hot;
  if (hot && hot.snapshot) hot.snapshot(() => A.snapshot());
  if (hot && hot.ready) hot.ready(d => { if (d && d.devs) A.restore(d); refresh(); }); else { loadSaved(); refresh(); }
})();
