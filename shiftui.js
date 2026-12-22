/* Morning shift tab: start screen, step list, score, and the printable day sheet. */
(function () {
  'use strict';
  const A = window.DoseApp, E = A.E;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const L = () => A.LAB;
  let armed = '';

  const keep = k => ' data-keep="' + k + '"';
  const started = () => L().log.length > 0 || L().doses.length > 0 || L().seq > 1 || !!L().shift;
  const startBtn = (mode, text, cls) => '<button class="btn ' + cls + '" data-shift="start" data-mode="' + mode + '">' + (armed === mode ? 'Click again to clear the lab and start' : text) + '</button>';
  function startCard() {
    return '<div class="startcard"><h3>' + (L().shift ? 'Start another shift' : 'Run the morning, start to finish') + '</h3>' +
      '<p class="note">Daily QC, generator elution, Mo-99 breakthrough, then four doses with residuals. You get a score out of 100 and a day sheet to print.</p>' +
      '<div class="row"><label class="field">Your name (for the day sheet)<input id="shiftName"' + keep('shift:name') + ' type="text" maxlength="40" autocomplete="off"></label></div>' +
      '<div class="row">' + startBtn('practice', 'Start practice shift', 'primary') + startBtn('assess', 'Start assessment', '') + '</div>' +
      '<p class="note">Practice tells you how to do each step. The assessment gives no hints and hides one equipment problem.</p></div>';
  }
  function steps() {
    const S = L().shift, st = A.shiftSteps(), next = st.find(s => !s.done);
    return '<ol class="steps">' + st.map(s => '<li class="' + (s.done ? 'done' : s === next ? 'now' : '') + '"><i>' + (s.done ? '\u2713' : '') + '</i><div><b>' + esc(s.name) + '</b>' +
      (s === next && S.mode === 'practice' && s.how ? '<small>' + esc(s.how) + '</small>' : '') + '</div>' + (/^o\d/.test(s.id) && s === next ? '<button class="btn" data-tab="dose">Open Dose prep</button>' : s.id === 'qc' && s === next ? '<button class="btn" data-tab="qc">Open QC log</button>' : '') + '</li>').join('') + '</ol>';
  }
  function scoreCard() {
    const r = L().shift.done.score;
    return '<div class="score"><div class="big">' + r.total + '<small>out of 100</small></div><table class="tbl"><tbody>' +
      r.rows.map(x => '<tr><td>' + esc(x.name) + (x.why ? '<br><small class="muted">' + esc(x.why) + '</small>' : '') + '</td><td class="num">' + x.got + ' / ' + x.of + '</td></tr>').join('') + '</tbody></table></div>';
  }

  const sgn = p => { const t = p.toFixed(1); return (+t > 0 ? '+' : '') + (+t === 0 ? '0.0' : t) + '%'; };
  function daySheet() {
    const lab = L(), S = lab.shift, day = A.dayKey(lab.t), today = e => A.dayKey(e.t) === day;
    const f = x => E.fmtText(x, A.dev().ui.bq), t = A.fmtTime;
    const table = (head, rows) => '<table class="tbl"><thead><tr>' + head.map(h => '<th>' + h + '</th>').join('') + '</tr></thead><tbody>' + rows.map(r => '<tr>' + r.map(c => '<td>' + esc(c) + '</td>').join('') + '</tr>').join('') + '</tbody></table>';
    const sec = (name, head, rows, none) => '<h4>' + name + '</h4>' + (rows.length ? table(head, rows) : '<p class="note">' + none + '</p>');
    const log = lab.log.filter(today), qc = log.filter(e => e.result), val = e => e.meas == null ? '' : e.unitless ? e.meas.toFixed(/mCi/.test(e.unitless) ? 3 : 2) + ' ' + e.unitless : f(e.meas);
    const other = log.filter(e => !e.result);
    const surv = ((lab.room || {}).log || []).filter(today).map(e => [t(e.t), e.meter, (+e.v).toPrecision(3) + ' ' + e.u]).concat(((lab.wc || {}).log || []).filter(today).map(e => [t(e.t), 'Well counter', e.text]));
    return '<section class="sheet" id="daysheet"><div class="sheet-h"><div><h3>Day sheet, ' + esc(day) + '</h3><small>Simulated training record. Not a clinical record.</small></div><div>' + (S && S.name ? 'Technologist: <b>' + esc(S.name) + '</b><br>' : '') + (S && S.done ? 'Score: <b>' + S.done.score.total + ' / 100</b> (' + (S.mode === 'assess' ? 'assessment' : 'practice') + ')' : '') + '</div></div>' +
      sec('Quality control', ['Time', 'Console', 'Test', 'Source', 'Result', 'Difference', 'Verdict'], qc.map(e => [t(e.t), e.dev, e.type, e.src, val(e), e.pct == null ? '' : sgn(e.pct), e.result === 'pass' ? 'PASS' : e.result === 'fail' ? 'FAIL' : 'REPAIR']), 'No QC recorded today.') +
      sec('Doses', ['Order', 'Prescribed', 'Assayed', 'Difference', 'Given', 'Residual', 'Net dose'], lab.orders.map(o => [o.what, f(o.uCi) + ' at ' + t(o.admin), o.meas ? f(o.meas) + ' at ' + t(o.t) : '', o.meas ? sgn(o.pct) : '', o.given ? t(o.given) : '', o.resid != null ? f(o.resid) : '', o.net ? f(o.net) : '']), '') +
      sec('Elutions, service and cal # changes', ['Time', 'Console', 'What', 'Detail'], other.map(e => [t(e.t), e.dev, e.type, (e.meas ? f(e.meas) + '. ' : '') + e.note]), 'None today.') +
      (surv.length ? sec('Surveys and well counter', ['Time', 'Instrument', 'Reading'], surv, '') : '') + '</section>';
  }

  function html() {
    const S = L().shift;
    let h = '';
    if (S && !S.done) h = '<div class="shiftgrid"><div><div class="sec">' + (S.mode === 'assess' ? 'Assessment' : 'Practice shift') + '</div>' + steps() + '<div class="row"><button class="btn primary" data-shift="finish">' + (armed === 'finish' ? 'Steps are left. Click again to finish' : 'Finish and score') + '</button></div></div><div>' + daySheet() + '</div></div>';
    else h = '<div class="shiftgrid"><div>' + (S ? scoreCard() : '') + startCard() + '</div><div>' + daySheet() + '</div></div>';
    return h + '<div class="row"><button class="btn" data-shift="print">Print the day sheet</button></div>';
  }
  const disarm = k => setTimeout(() => { if (armed === k) { armed = ''; const el = document.querySelector('[data-shift][data-mode="' + k + '"],[data-shift="' + k + '"]'); if (el) el.textContent = { practice: 'Start practice shift', assess: 'Start assessment', finish: 'Finish and score' }[k]; } }, 4000);
  function act(what, el) {
    if (what === 'start') {
      const m = el.dataset.mode, name = (document.getElementById('shiftName') || {}).value;
      if (started() && armed !== m) { armed = m; disarm(m); el.textContent = 'Click again to clear the lab and start'; return false; }
      armed = ''; A.startShift(m, name); return true;
    }
    if (what === 'finish') {
      if (A.shiftSteps().some(s => !s.done) && armed !== 'finish') { armed = 'finish'; disarm('finish'); el.textContent = 'Steps are left. Click again to finish'; return false; }
      armed = ''; A.finishShift(); return true;
    }
    if (what === 'print') { window.print(); return false; }
    return false;
  }
  /* the next step, kept on the bench where the work happens */
  function now() {
    const S = L().shift, go = (tab, text) => '<button class="btn" data-tab="' + tab + '" data-jump="at-desk">' + text + '</button>';
    if (!S) return '<b>Start here</b><p>Run a guided morning shift: QC, generator, Mo-99 test and four doses.</p>' + go('shift', 'Morning shift');
    if (S.done) return '<b>Shift finished</b><p>Score ' + S.done.score.total + ' out of 100.</p>' + go('shift', 'See the day sheet');
    const st = A.shiftSteps(), i = st.findIndex(s => !s.done);
    if (i < 0) return '<b>All steps done</b><p>Finish the shift to see your score.</p>' + go('shift', 'Finish and score');
    const s = st[i];
    return '<small>Step ' + (i + 1) + ' of ' + st.length + '</small><b>' + esc(s.name) + '</b>' + (S.mode === 'practice' ? '<p>' + esc(s.how) + '</p>' : '') + (/^o\d/.test(s.id) ? go('dose', 'Dose prep') : s.id === 'qc' ? go('qc', 'QC log') : go('shift', 'All steps'));
  }
  window.ShiftUI = { html, act, now };
})();
