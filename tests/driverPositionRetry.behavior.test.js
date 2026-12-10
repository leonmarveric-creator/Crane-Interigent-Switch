const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function setup(direct = false) {
  const source = fs.readFileSync('components/driver/DriverCabin.tsx', 'utf8');
  const tree = ts.createSourceFile('DriverCabin.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let callback;
  function visit(node) {
    if (ts.isCallExpression(node) && node.expression.getText(tree) === 'setInterval' && node.arguments[0] && /await cabinPos\(/.test(node.arguments[0].getText(tree))) callback = node.arguments[0].getText(tree);
    ts.forEachChild(node, visit);
  }
  visit(tree); assert.ok(callback, 'position polling callback exists');
  let now = 10000;
  const requests = [], timers = [], status = [];
  const ctx = {
    live: true, busyPos: false, posSeq: 0, posTimers: new Set(), sentAt: 0, npId: '', force: false, npPos: null,
    last: { ll: [1, 2], kmh: 20 }, trip: { id: 'trip', phase: 'guest' },
    mRef: { current: { nowPlaying: () => null, remote() {} } },
    directAlive: () => direct, rv: { direct: () => false }, Date: { now: () => now },
    cabinPos: (...args) => new Promise(resolve => requests.push({ args, resolve })),
    setTimeout: (fn, ms) => { const timer = { fn, ms, cleared: false }; timers.push(timer); return timer; },
    clearTimeout: timer => { if (timer) timer.cleared = true; },
    setSending: value => status.push(value), setTrip() {}, toast() {}, t: x => x,
    rtKick() {}, CABIN_CH: 'cab', firstPoll: true, warned: false, lastCmd: null, showPrep() {},
  };
  vm.createContext(ctx);
  vm.runInContext(ts.transpileModule(`this.tick = ${callback}`, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText, ctx);
  return { ctx, requests, timers, status, advance(ms) { now += ms; }, fireWatchdog() { for (const timer of timers.filter(t => t.ms === 8000 && !t.cleared)) { timer.cleared = true; timer.fn(); } } };
}

test('a stalled request permits a retry with the latest location after eight seconds', async () => {
  const s = setup();
  const first = s.ctx.tick(); assert.equal(s.requests.length, 1);
  await s.ctx.tick(); assert.equal(s.requests.length, 1);
  s.advance(8000); s.fireWatchdog();
  s.ctx.last = { ll: [3, 4], kmh: 30 };
  const second = s.ctx.tick(); assert.equal(s.requests.length, 2);
  assert.deepEqual(s.requests[1].args.slice(1, 4), [3, 4, 30]);
  assert.deepEqual(s.status, ['ng']);
  s.requests[0].resolve({ ok: true, active: true }); await first;
  await s.ctx.tick(); assert.equal(s.requests.length, 2, 'older completion must not unlock a newer request');
  assert.deepEqual(s.status, ['ng'], 'outdated response must not update the interface');
  s.requests[1].resolve({ ok: true, active: true }); await second;
  assert.deepEqual(s.status, ['ng', 'ok']);
});

test('a settled request clears its watchdog so it cannot unlock a later update', async () => {
  const s = setup(); const first = s.ctx.tick();
  s.requests[0].resolve({ ok: true, active: true }); await first;
  s.advance(3000); const second = s.ctx.tick();
  const oldTimer = s.timers[0]; assert.equal(oldTimer.cleared, true);
  oldTimer.fn(); await s.ctx.tick();
  assert.equal(s.requests.length, 2); assert.deepEqual(s.status, ['ok']);
  s.requests[1].resolve({ ok: true, active: true }); await second;
});

test('an iPad refresh request while busy is retained until the in-flight update completes', async () => {
  const s = setup(); const first = s.ctx.tick();
  s.ctx.force = true; await s.ctx.tick();
  assert.equal(s.ctx.force, true); assert.equal(s.requests.length, 1);
  s.requests[0].resolve({ ok: true, active: true }); await first;
  const second = s.ctx.tick(); assert.equal(s.requests.length, 2); assert.equal(s.ctx.force, false);
  s.requests[1].resolve({ ok: true, active: true }); await second;
});

test('a late response after the trip closes cannot update the current screen', async () => {
  const s = setup(); const first = s.ctx.tick(); s.ctx.live = false;
  s.requests[0].resolve({ ok: true, active: true }); await first;
  assert.deepEqual(s.status, []);
});

test('on direct connection a stalled update retries with the latest position at eight seconds', async () => {
  const s = setup(true); s.advance(5000);
  const first = s.ctx.tick(); s.advance(8000); s.fireWatchdog();
  s.ctx.last = { ll: [8, 9], kmh: 12 };
  const second = s.ctx.tick(); assert.equal(s.requests.length, 2);
  assert.deepEqual(s.requests[1].args.slice(1, 4), [8, 9, 12]);
  s.requests[1].resolve({ ok: true, active: true }); await second;
  s.requests[0].resolve({ ok: true, active: false }); await first;
});
