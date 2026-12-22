/* Run with: node --test tests/lab.test.js   (no dependencies) */
const test = require('node:test'), assert = require('node:assert/strict');
global.DoseEngine = require('../engine.js');
const A = require('../app.js'), E = A.E;
const H = 36e5;

function fresh() { A.reset(); steady(); }
function steady() { Object.values(A.LAB.devs).forEach(d => { d.settleUntil = 0; }); }
function put(id) { A.place(id); steady(); }
function out() { A.remove(); steady(); }
function menu(i) { A.press('HOME'); A.press('TEST'); A.dev().ui.cursor = i; A.press('ENTER'); }
function daily() {
  out(); menu(0);
  for (let i = 0; i < 4; i++) A.press('ENTER');
  put('cs'); for (let i = 0; i < 5; i++) A.press('ENTER');
  put('co57'); A.press('ENTER'); A.press('ENTER'); out();
}
function eluteAndTest() {
  A.elute(); const v = A.LAB.sources.at(-1);
  put(v.id); A.setShield(true); steady(); menu(5); A.press('ENTER'); A.setShield(false); steady(); A.press('ENTER'); out();
  return v;
}
function prep(order, vial, scale = 1) {
  const o = A.LAB.orders.find(x => x.id === order), v = A.srcById(vial);
  const ml = +(A.neededNow(o) / (A.certA(v) / v.vol) * scale).toFixed(3), s = A.draw(vial, ml);
  A.press('HOME'); A.dev().ui.sel = o.nuc; put(s.id); return s;
}
const status = i => A.status()[i].state;

test('a clean daily test turns the light green', () => { fresh(); daily(); assert.deepEqual(A.dailyQC().failed, []); assert.equal(status(0), 'ok'); });
test('a partly finished daily test is not green', () => { fresh(); menu(0); A.press('ENTER'); assert.equal(status(0), 'due'); });

for (const k of ['drift', 'offset', 'hv', 'contam', 'wellcontam', 'badcal']) {
  test('daily QC goes red and blocks release with fault: ' + k, () => {
    fresh(); A.injectFault(k); daily(); assert.equal(status(0), 'bad');
    prep('o2', 'f18_v'); assert.match(A.dispense('o2'), /Daily QC failed/); assert.equal(A.LAB.orders[1].status, 'open');
  });
}
test('one source failing is not hidden by the next one passing', () => { fresh(); A.dev().cal['Cs-137'] = 300; daily(); assert.equal(status(0), 'bad'); });
test('a corrupted Tc-99m cal # fails only the Tc-99m setting', () => { fresh(); A.injectFault('badcal'); daily(); assert.deepEqual(A.dailyQC().failed, ['Tc-99m setting']); });
test('a deliberate cal # change moves the constancy reference', () => { fresh(); A.setCal('Lu-177', 459); daily(); assert.equal(status(0), 'ok'); });
test('a high background is not stored', () => { fresh(); A.injectFault('contam'); A.press('BKG'); assert.ok(A.dev().bkgStored < 0.5); });
test('liner and well cleaning fix only their own contamination', () => {
  fresh(); A.injectFault('wellcontam'); A.service('liner'); assert.equal(A.dev().faults.contam, 3); A.service('clean'); assert.equal(A.dev().faults.contam, 0); daily(); assert.equal(status(0), 'ok');
});
test('annual accuracy goes red when a retest fails', () => {
  fresh(); const run = (i, id) => { menu(2); A.dev().ui.cursor = i; A.press('ENTER'); put(id); A.press('ENTER'); };
  run(0, 'cs'); run(1, 'co57'); assert.equal(status(1), 'ok'); A.injectFault('drift'); run(0, 'cs'); assert.equal(status(1), 'bad');
});

test('no release without QC, or from a tagged-out console', () => {
  fresh(); prep('o2', 'f18_v'); assert.match(A.dispense('o2'), /not finished/); daily(); A.service('tag'); prep('o2', 'f18_v'); assert.match(A.dispense('o2'), /tagged out/);
});
test('generator yield follows the time since the last elution', () => {
  fresh(); A.elute(); const first = A.LAB.sources.at(-1).A0; assert.ok(first > 1.0e6 && first < 1.2e6, first);
  assert.match(A.elute(), /just eluted/); A.setClock(6 * H); A.elute(); const six = A.LAB.sources.at(-1).A0; assert.ok(six > 0.4 * first && six < 0.65 * first, six / first);
});
test('eluates need a passing Mo-99 test and expire', () => {
  fresh(); daily(); prep('o1', 'tc_v1'); assert.match(A.dispense('o1'), /past its 12 hour/);
  A.elute(); prep('o1', A.LAB.sources.filter(s => s.eluate && s.container === 'vial').at(-1).id); assert.match(A.dispense('o1'), /no Mo-99/);
});
test('Mo-99 breakthrough fails above 0.15 and quarantines the eluate', () => {
  fresh(); daily(); A.injectFault('moly'); const v = eluteAndTest(), e = A.LAB.log.at(-1); assert.equal(e.type, 'Mo-99 breakthrough'); assert.equal(e.result, 'fail'); prep('o1', v.id); assert.match(A.dispense('o1'), /failed the Mo-99/);
  fresh(); eluteAndTest(); assert.equal(A.LAB.log.at(-1).result, 'pass'); assert.ok(A.LAB.log.at(-1).meas < 0.05);
});
test('the dose limit is 10 percent, and one syringe serves one order', () => {
  fresh(); daily(); prep('o2', 'f18_v', 1.14); assert.match(A.dispense('o2'), /Not released/); assert.equal(A.LAB.orders[1].status, 'open');
  const s = prep('o2', 'f18_v'); assert.match(A.dispense('o2'), /Released/);
  A.LAB.orders.push(Object.assign({}, A.LAB.orders[1], { id: 'x', status: 'open' })); put(s.id); assert.match(A.dispense('x'), /already labeled/);
});
test('a late dose is refused until the order is rescheduled', () => {
  fresh(); A.setClock(5 * H); daily(); prep('o2', 'f18_v'); assert.match(A.dispense('o2'), /time has passed/); A.reschedule('o2'); prep('o2', 'f18_v'); assert.match(A.dispense('o2'), /Released/);
});
test('syringes hold 10 mL', () => { fresh(); assert.equal(A.draw('lu_v', 12), null); assert.match(A.drawProblem('lu_v', 12), /10 mL/); });
test('net dose is the assay minus the residual at the time given', () => {
  fresh(); daily(); const s = prep('o2', 'f18_v'); A.dispense('o2'); A.give('o2'); const o = A.LAB.orders[1]; assert.equal(A.fmtTime(o.given), '09:20');
  put(s.id); assert.match(A.residual('o2'), /Net dose/); assert.ok(o.net < o.uCi * 1.1 && o.net > o.uCi * 0.86); assert.equal(A.srcById(s.id), undefined);
});
test('the math check wants both numbers and shows the working after two tries', () => {
  fresh(); const o = A.LAB.orders[1], v = A.srcById('f18_v'), a = A.neededNow(o) / 1000, ml = A.neededNow(o) / (A.certA(v) / v.vol);
  assert.match(A.checkMath('o2', 'f18_v', 10, ml), /activity is off/); A.showMath('o2'); assert.equal(o.math.ok, false);
  assert.match(A.checkMath('o2', 'f18_v', a, ml * 2), /volume is off/); assert.match(A.checkMath('o2', 'f18_v', a, ml), /Right/);
});
test('readings settle at the published speeds and QC waits for them', () => {
  fresh(); A.place('cs'); assert.equal(A.dev().settleMs, 3500); assert.equal(A.live().settling, true);
  menu(0); assert.match((A.press('ENTER'), A.dev().ui.msg), /settling|Remove/); A.LAB.fast = true; A.place('cs'); assert.equal(A.dev().settleMs, 500);
});
test('save and restore keep the lab; older saves are ignored', () => {
  fresh(); daily(); A.draw('f18_v', 1); const s = JSON.parse(JSON.stringify(A.snapshot())); A.reset(); assert.equal(A.restore(s), true); assert.equal(status(0), 'ok');
  const id = A.LAB.sources.at(-1).id; assert.notEqual(A.draw('f18_v', 1).id, id); assert.equal(A.restore({ devs: {} }), false);
});
test('a perfect practice shift scores 100', () => {
  A.startShift('practice', 'T'); daily(); const v = eluteAndTest();
  for (const id of ['o1', 'o2', 'o3', 'o4']) {
    const o = A.LAB.orders.find(x => x.id === id), vial = o.nuc === 'Tc-99m' ? v.id : 'f18_v', src = A.srcById(vial);
    assert.match(A.checkMath(id, vial, A.neededNow(o) / 1000, A.neededNow(o) / (A.certA(src) / src.vol)), /Right/);
    if (o.whole) { A.press('HOME'); A.dev().ui.sel = o.nuc; put('lu_v'); } else prep(id, vial);
    assert.match(A.dispense(id), /Released/); A.give(id); put(o.src); assert.match(A.residual(id), /Net/);
  }
  assert.ok(A.shiftSteps().every(s => s.done)); A.finishShift(); assert.equal(A.LAB.shift.done.score.total, 100);
});
test('an assessment hides one problem and can be passed by tagging out', () => {
  for (let i = 0; i < 20; i++) {
    A.startShift('assess', ''); steady(); assert.equal(A.activeFaults(A.dev()).length, 1); daily(); assert.equal(status(0), 'bad');
    A.service('tag'); assert.equal(A.shiftScore().rows[1].got, 10); A.LAB.devKey = A.LAB.devKey === '25R' ? '55tR' : '25R'; daily(); assert.equal(status(0), 'ok');
  }
});
