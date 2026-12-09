const test = require('node:test');
const assert = require('node:assert/strict');
const { harness } = require('./helpers/cabinVisualHarness');

const flush = () => new Promise(setImmediate);
function setup(overrides = {}) {
  const h = harness(), sent = [];
  const state = { tripId: 'first', dir: 'in', placeKey: 'kix', started: 15 * 3600e3, lang: 'en', wa: false, weather: null };
  const ai = h.ai({
    state: () => state, quiet: () => false, humor: () => false, remote: () => true,
    send: async url => { sent.push(url); return true; }, ac: () => null,
    voiceBusy: () => false, hasCheckin: () => true, ...overrides,
  });
  return { h, ai, sent, state };
}

for (const dir of ['in', 'out']) {
  test(`reset cancels remaining ${dir} arrival lines during their pause`, async () => {
    const x = setup(); x.state.dir = dir;
    x.ai.event('arrive'); x.h.step(7000); x.h.runTimers(); await flush();
    assert.equal(x.sent.length, 1);
    x.h.audio[0].onended(); await flush();
    x.ai.reset(); await flush();
    assert.equal(x.sent.length, 1, 'the previous trip must not send another voice after reset');
    assert.equal(x.ai.busy(), false);
    assert.equal(x.h.stage.classList.contains('ai-talk'), false);
  });
}

for (const method of ['prep', 'forgot']) {
  test(`reset cancels a ${method} request waiting for another voice`, async () => {
    const x = setup();
    x.ai.command({ c: 'unknown', n: x.h.now() }); await flush();
    let result;
    void x.ai[method]().then(value => { result = value; });
    x.ai.reset(); await flush();
    assert.equal(x.sent.length, 1, 'cancelled requests must not restart speech after reset');
    assert.equal(result, false, 'the cancelled request must settle');
    assert.equal(x.ai.busy(), false);
  });
}

test('disposing a queued guest question cannot trigger room lights', async () => {
  let lit = 0;
  const x = setup({ roomLights: () => lit++ });
  x.state.arrived = true;
  x.ai.command({ c: 'unknown', n: x.h.now() }); await flush();
  const question = { dataset: { q: 'lights' } };
  x.h.get('#aiMenu').querySelectorAll = () => [question];
  x.h.get('#aiDot').onclick({ stopPropagation() {} });
  question.onclick({ stopPropagation() {} });
  x.ai.dispose(); await flush();
  assert.equal(lit, 0, 'a removed cabin must not invoke a delayed device command');
  assert.equal(x.sent.length, 1);
});

test('a completed voice timeout cannot clear the next voice completion handler', async () => {
  const x = setup();
  x.ai.command({ c: 'unknown', n: x.h.now() }); await flush();
  x.h.audio[0].onended(); await flush();
  x.h.step(1000);
  x.ai.command({ c: 'unknown', n: x.h.now() }); await flush();
  const endSecond = x.h.audio[0].onended;
  assert.equal(typeof endSecond, 'function');
  x.h.step(19000); x.h.runTimers(); await flush();
  assert.equal(x.h.audio[0].onended, endSecond, 'a finished speech must relinquish its timeout');
  endSecond(); await flush();
  assert.equal(x.ai.busy(), false);
});

test('reset during a midnight arrival voice cannot start the fallback arrival line', async () => {
  const x = setup({ humor: () => true }); x.h.step(15 * 3600e3);
  x.ai.event('arrive'); x.h.step(7000); x.h.runTimers(); await flush();
  assert.equal(x.sent.length, 1);
  assert.match(x.sent[0], /lightsLate/);
  x.ai.reset(); await flush();
  assert.equal(x.sent.length, 1, 'cancelling the first variant must not start a different arrival voice');
});
