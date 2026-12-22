/* Well counter tab: sample tray, energy window, spectrum, wipe results, check-source QC. */
(function () {
  'use strict';
  const A = window.DoseApp, W = A.WC, E = A.E;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let host = null, msg = '';
  const st = () => W.ensure();
  const n0 = v => Math.round(v).toLocaleString('en-US');
  const n1 = v => (Math.round(v * 10) / 10).toLocaleString('en-US');

  function spectrum() {
    const w = st(), res = w.res, X = 40, Y = 14, Wd = 500, Ht = 170;
    let s = '<svg id="wcSpec" viewBox="0 0 560 220" role="img" aria-label="Gamma spectrum, counts per minute against energy" class="spec">';
    s += '<rect x="' + X + '" y="' + Y + '" width="' + Wd + '" height="' + Ht + '" fill="#0b1217" stroke="#2a3b47"/>';
    const px = kev => X + kev / 800 * Wd;
    s += '<rect x="' + px(w.win[0]) + '" y="' + Y + '" width="' + (px(w.win[1]) - px(w.win[0])) + '" height="' + Ht + '" fill="#4cc9e0" opacity=".12"/>';
    for (let k = 0; k <= 800; k += 100) s += '<line x1="' + px(k) + '" y1="' + Y + '" x2="' + px(k) + '" y2="' + (Y + Ht) + '" stroke="#1d2b35"/><text x="' + px(k) + '" y="' + (Y + Ht + 14) + '" class="ax" text-anchor="middle">' + k + '</text>';
    s += '<text x="' + (X + Wd / 2) + '" y="' + (Y + Ht + 30) + '" class="ax" text-anchor="middle">energy (keV)</text>';
    if (res) {
      const v = res.bins.map(b => b / res.mins), max = Math.max(10, ...v);
      let d = ''; v.forEach((b, i) => { const x = px((i + 0.5) * W.BW), y = Y + Ht - Math.min(1, b / max) * (Ht - 6); d += (i ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1); });
      s += '<path d="' + d + '" fill="none" stroke="#a3b5ff" stroke-width="1.4"/>';
      s += '<text x="' + (X + 6) + '" y="' + (Y + 12) + '" class="ax">peak scale ' + n0(max) + ' counts/min per 5 keV</text>';
      W.peaks(res).forEach((pk, i) => { s += '<text x="' + px(pk) + '" y="' + (Y + 26 + (i % 2) * 14) + '" class="pk" text-anchor="middle">\u25bc ' + pk + ' keV</text>'; });
    } else s += '<text x="' + (X + Wd / 2) + '" y="' + (Y + Ht / 2) + '" class="ax" text-anchor="middle">Count a sample to see its spectrum.</text>';
    return s + '</svg>';
  }
  function samples() {
    const w = st();
    const row = (id, label, sub) => '<label class="wcs"><input type="radio" name="wcs" value="' + id + '"' + (w.sel === id ? ' checked' : '') + '><span><b>' + esc(label) + '</b><small>' + esc(sub) + '</small></span></label>';
    let r = row('bkg', 'Background', 'empty tube') + row('chk', 'Check source', 'Cs-137, certified ' + (w.chkDpm / 60 / 1000).toFixed(1) + ' kBq');
    w.wipes.slice(-6).forEach(x => { r += row(x.id, 'Wipe ' + x.id.slice(1) + ': ' + x.where, x.area + ' cm\u00b2, taken ' + A.fmtTime(x.t0)); });
    return r;
  }
  function results() {
    const w = st(), res = w.res; if (!res) return '<small class="muted">No count yet. Count a background first, then your sample.</small>';
    const n = W.netOf(res), name = res.sel === 'bkg' ? 'Background' : res.sel === 'chk' ? 'Check source' : 'Wipe ' + res.sel.slice(1) + ' (' + esc(res.wipe.where) + ')';
    let h = '<div class="stat3"><div><small>' + name + '</small><b>' + n0(res.gross) + ' counts</b><small>' + res.mins + ' min, ' + res.lo + '\u2013' + res.hi + ' keV</small></div><div><small>Gross rate</small><b>' + n1(res.cpm) + ' cpm</b></div>';
    if (res.sel === 'bkg') return h + '<div><small>Background in this window</small><b>' + n1(n ? n.bgcpm : res.cpm) + ' cpm</b></div></div>';
    if (!n) return h + '</div><small class="muted">Count the background in the same window to get net counts.</small>';
    h += '<div><small>Net rate</small><b>' + n1(n.net) + ' \u00b1 ' + n1(n.sd) + ' cpm</b><small>background ' + n1(n.bgcpm) + ' cpm</small></div></div>';
    const c = W.convert(res, w.assume);
    h += '<div class="rowf"><label class="field">Assume this nuclide for efficiency<select id="wcAssume">' + Object.keys(W.LINES).map(k => '<option' + (k === w.assume ? ' selected' : '') + '>' + k + '</option>').join('') + '</select></label></div>';
    if (c && c.dpm != null) {
      h += '<table class="tbl"><tbody><tr><td>Efficiency in this window</td><td class="num">' + (c.eff * 100).toFixed(1) + ' %</td></tr><tr><td>Activity on the sample</td><td class="num">' + n0(c.dpm) + ' dpm</td></tr>';
      if (c.surface != null) h += '<tr><td>Removable on the surface (wipe picks up ' + W.REMOVAL * 100 + '%)</td><td class="num">' + n0(c.surface) + ' dpm over ' + res.wipe.area + ' cm\u00b2</td></tr><tr><td>Compared with the action level</td><td class="num">' + n0(c.compare) + ' ' + c.unit + ' vs ' + n0(c.limit) + '</td></tr>';
      h += '</tbody></table>';
      if (c.surface != null) h += '<div class="verdict ' + (c.ok ? 'pass' : 'fail') + '">' + (c.ok ? 'Below the action level for this area.' : 'Above the action level. ' + (res.wipe.key === 'pkg' ? 'Isolate the package and notify the RSO.' : 'Clean the area and wipe it again.')) + '</div>';
    } else h += '<small class="muted">The window does not cover this nuclide, so no efficiency is available.</small>';
    return h + mixBlock(res);
  }
  function mixBlock(res) {
    const w = st(), pk = W.peaks(res), nucs = Object.keys(W.LINES);
    const sel = i => '<select id="wcMix' + i + '" aria-label="Nuclide ' + (i + 1) + '"><option value="">none</option>' + nucs.map(k => '<option' + (w.mix[i] === k ? ' selected' : '') + '>' + k + '</option>').join('') + '</select>';
    let h = '<h4>Mixed samples</h4><small class="muted">Peaks found: ' + (pk.length ? pk.join(', ') + ' keV' : 'none above the noise') + '. One wipe can hold several nuclides, and weaker peaks need a longer count to show up. Pick the ones you see and the counter separates them using a window on each peak.</small>' +
      '<div class="rowf"><label class="field">Nuclide 1' + sel(0) + '</label><label class="field">Nuclide 2' + sel(1) + '</label><label class="field">Nuclide 3' + sel(2) + '</label><button class="btn" data-wc="resolve">Separate them</button></div>';
    if (res.mixOut) {
      const m = res.mixOut;
      if (m.err) h += '<div class="hint">' + esc(m.err) + '</div>';
      else {
        h += '<table class="tbl"><thead><tr><th>Nuclide</th><th>Window (keV)</th><th>On the wipe</th></tr></thead><tbody>' + m.rows.map(r => '<tr><td>' + r.nuc + '</td><td class="num">' + Math.round(r.win[0]) + '\u2013' + Math.round(r.win[1]) + '</td><td class="num">' + n0(r.dpm) + ' dpm</td></tr>').join('') + '</tbody></table>';
        if (m.surface != null) h += '<table class="tbl"><tbody><tr><td>Total removable on the surface</td><td class="num">' + n0(m.surface) + ' dpm over ' + res.wipe.area + ' cm\u00b2</td></tr><tr><td>Compared with the action level</td><td class="num">' + n0(m.compare) + ' ' + m.unit + ' vs ' + n0(m.limit) + '</td></tr></tbody></table><div class="verdict ' + (m.ok ? 'pass' : 'fail') + '">' + (m.ok ? 'Total is below the action level.' : 'Total is above the action level. Clean and wipe again.') + '</div>';
      }
    }
    return h;
  }
  function qcCard() {
    const q = st().qc;
    return '<div class="rbox"><h4>Check source QC</h4><div class="rowf"><button class="btn" data-wc="constancy">Constancy test, 10 \u00d7 1 min</button><button class="btn" data-wc="autogain">Peak the gain on the check source</button></div>' +
      (q ? '<table class="tbl"><tbody><tr><td>Mean</td><td class="num">' + n0(q.mean) + ' cpm in ' + q.win[0] + '\u2013' + q.win[1] + ' keV</td></tr><tr><td>Expected from the stored efficiency</td><td class="num">' + n0(q.exp) + ' cpm</td></tr><tr><td>Difference</td><td class="num">' + (q.dev >= 0 ? '+' : '') + q.dev.toFixed(1) + ' % <span class="pill ' + (q.devOk ? 'pass' : 'fail') + '">' + (q.devOk ? 'within 10%' : 'out') + '</span></td></tr><tr><td>Chi-square (9 degrees of freedom)</td><td class="num">' + q.chi.toFixed(1) + ' <span class="pill ' + (q.chiOk ? 'pass' : 'fail') + '">' + (q.chiOk ? 'in ' + W.CHI_LO + '\u2013' + W.CHI_HI : 'out') + '</span></td></tr></tbody></table>' : '<small class="muted">Set the window to Cs-137 first. A passing chi-square means the scatter is only counting statistics; the difference check tells you the efficiency has not moved.</small>') + '</div>';
  }
  function wipesCard() {
    const w = st(), keys = Object.keys(w.spots).concat('pkg');
    const rows = keys.map(k => { const sp = k === 'pkg' ? { where: 'Incoming package exterior' } : w.spots[k]; return '<tr><td>' + esc(sp.where) + '</td><td><button class="btn" data-wc="wipe" data-v="' + k + '">Take wipe</button> ' + (k === 'pkg' ? '' : '<button class="btn" data-wc="decon" data-v="' + k + '">Clean</button>') + '</td></tr>'; }).join('');
    return '<div class="rbox"><h4>Wipe tests</h4><table class="tbl"><tbody>' + rows + '</tbody></table><small class="muted">Action levels are set by your RSO. Here: ' + n0(w.limit) + ' dpm per 100 cm\u00b2 for work areas and ' + n0(w.pkgLimit) + ' dpm per 300 cm\u00b2 for package exteriors. Sample, background and window should match your site protocol.</small></div>';
  }
  function html() {
    const w = st();
    const pre = W.PRESETS.map(p => '<button class="btn" data-wc="win" data-lo="' + p[1] + '" data-hi="' + p[2] + '" aria-pressed="' + (w.win[0] === p[1] && w.win[1] === p[2]) + '">' + p[0] + '</button>').join('');
    const f = Object.keys(W.FAULTS).map(k => '<button class="btn" data-wc="fault" data-v="' + k + '">' + esc(W.FAULTS[k][0]) + '</button>').join('');
    return '<div class="wc"><div class="wcmain"><div class="minst"><div class="mh"><b>NaI(Tl) well counter</b><small>spectrum, energy window, wipe tests in dpm</small></div><div class="specwrap">' + spectrum() + '</div>' +
      '<div class="rowf"><div class="mctl"><span class="lab">Window (keV)</span>' + pre + '</div></div>' +
      '<div class="rowf"><label class="field">Lower<input id="wcLo" type="number" min="0" max="800" value="' + w.win[0] + '"></label><label class="field">Upper<input id="wcHi" type="number" min="0" max="800" value="' + w.win[1] + '"></label>' +
      '<label class="field">Gain<input id="wcGain" type="range" min="0.85" max="1.15" step="0.005" value="' + w.gainSet + '"></label><label class="field">Count time<select id="wcMins">' + [1, 2, 5, 10].map(m => '<option' + (m === w.mins ? ' selected' : '') + '>' + m + '</option>').join('') + '</select></label></div>' +
      '<div class="rowf"><button class="btn primary" data-wc="count">Count selected sample</button><small class="muted">Counting uses lab-clock time, so short-lived samples decay while you count.</small></div>' +
      (msg ? '<div class="hint" role="status">' + esc(msg) + '</div>' : '') + '<div id="wcRes">' + results() + '</div></div></div>' +
      '<div class="wcside"><div class="rbox"><h4>Samples</h4><div class="wctray">' + samples() + '</div></div>' + wipesCard() + qcCard() +
      '<details class="why"><summary>Counter faults to practice with</summary><div class="rowf">' + f + '<button class="btn" data-wc="clearfaults">Clear faults</button></div></details></div></div>';
  }
  function mount(el) { host = el; }
  function refresh() { if (host && host.isConnected) { const x = (host.querySelector('.specwrap') || {}).scrollLeft || 0; host.innerHTML = html(); host.querySelector('.specwrap').scrollLeft = x; } }

  document.addEventListener('click', ev => {
    const b = ev.target.closest('button[data-wc]'); if (!b) return;
    const d = b.dataset, w = st(); msg = '';
    switch (d.wc) {
      case 'win': msg = W.setWindow(d.lo, d.hi); break;
      case 'count': { const r = W.count(w.sel, w.mins); if (typeof r === 'string') msg = r; break; }
      case 'wipe': msg = W.takeWipe(d.v) || 'Wipe taken and added to the tray.'; break;
      case 'decon': msg = W.decon(d.v); break;
      case 'constancy': { const lo = w.win; if (!(lo[0] >= 500)) { msg = 'Set a Cs-137 window (the Cs-137 preset) before the constancy test.'; break; } W.constancy(); break; }
      case 'resolve': if (w.res && w.res.sel !== 'bkg') w.res.mixOut = W.resolve(w.res, w.mix); break;
      case 'autogain': msg = W.autoGain(); break;
      case 'fault': W.injectFault(d.v); break;
      case 'clearfaults': W.clearFaults(); break;
      default: return;
    }
    refresh();
  });
  document.addEventListener('change', ev => {
    const t = ev.target, w = st();
    if (t.name === 'wcs') w.sel = t.value;
    else if (t.id === 'wcMins') w.mins = +t.value;
    else if (/^wcMix\d$/.test(t.id)) { w.mix[+t.id.slice(5)] = t.value; }
    else if (t.id === 'wcAssume') { w.assume = t.value; refresh(); }
    else if (t.id === 'wcLo' || t.id === 'wcHi') { msg = W.setWindow(document.getElementById('wcLo').value, document.getElementById('wcHi').value); refresh(); }
  });
  document.addEventListener('input', ev => { if (ev.target.id === 'wcGain') W.setGain(ev.target.value); });

  window.WcUI = { html, mount };
})();
