const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { harness } = require('./helpers/cabinVisualHarness');

function song(h, view, pos = 0) {
  view.update({ id: 'song', pos, dur: 60, on: true, at: h.now() }, {
    id: 'song', title: 'Test song', artist: 'Singer', cover: null,
    lrc: '[00:00.00]First line\n[00:02.00]Second line\n[00:04.00]Third line',
  }, 0);
}

test('speech has its own phone panel and never copies or replaces the hologram lyrics', () => {
  const h = harness(); const view = h.np(); song(h, view); h.step();
  const lyric = h.get('#hLine'), parent = lyric.parentElement, before = lyric.innerHTML;
  const data = { kmh: 62, remKm: 9.4, eta: 25, sub: null, qr: null };
  Object.defineProperty(data, 'lyr', { get() { throw new Error('HUD must not render a second lyric layer'); } });
  Object.defineProperty(data, 'song', { get() { throw new Error('song is already in the hologram'); } });
  const drive = h.drive(data); drive.start();
  assert.equal(h.get('[data-drive="line"]').textContent, '');
  data.sub = { t: 'ASTRAEA speaks', s: 'Translation' }; h.stage.classList.add('ai-talk'); drive.tick(); h.step();
  assert.equal(h.get('[data-drive="line"]').textContent, 'ASTRAEA speaks');
  assert.equal(lyric.parentElement, parent); assert.equal(lyric.innerHTML, before);
  data.sub = null; h.stage.classList.remove('ai-talk'); drive.tick(); h.step();
  assert.equal(h.get('[data-drive="line"]').textContent, '');
  assert.equal(lyric.innerHTML, before);
});

test('phone HUD keeps the hologram visible and places speech above it', () => {
  const css = fs.readFileSync('app/cabin/cabin.css', 'utf8');
  const rules = require('postcss').parse(css);
  rules.walkRules(rule => {
    if (rule.selector.includes('phone-hud') && rule.selector.includes('.holo')) {
      assert.equal(rule.nodes.some(node => node.prop === 'display' && node.value === 'none'), false, 'the native lyric layer must remain visible');
    }
  });
  const speech = rules.nodes.find(rule => rule.selector === '.cab .phoneDriveWords');
  assert.ok(speech.nodes.some(node => node.prop === 'top'), 'speech belongs above the bottom hologram');
  assert.ok(speech.nodes.some(node => node.prop === 'bottom' && node.value === 'auto'));
});

for (const reason of ['document', 'parent', 'effect']) test(`hidden phone HUD does not read or copy live data: ${reason}`, () => {
  const h = harness();
  if (reason === 'document') h.document.hidden = true;
  else h.window[reason === 'parent' ? '__CAB_BGP' : '__CAB_FX'] = true;
  const drive = h.drive({ sub: null, lyr: null, song: null, qr: null }); drive.start(); drive.tick();
  assert.equal(h.dataReads(), 0); assert.equal(drive.on(), false);
});

for (const reason of ['document', 'background']) test(`hidden original lyrics do no DOM or layout work and resume at current position: ${reason}`, () => {
  const h = harness(); const view = h.np(); song(h, view); h.step(); h.resetMetrics();
  if (reason === 'document') h.document.hidden = true; else h.window.__CAB_BG = true;
  h.step(2200);
  assert.deepEqual([h.metrics.queries, h.metrics.writes, h.metrics.layouts], [0, 0, 0]);
  assert.equal(view.lyric().a, 'Second line', 'the clock and lyric state keep advancing without drawing');
  h.document.hidden = false; h.window.__CAB_BG = false; h.step();
  assert.match(h.get('#hLine').innerHTML, /Second|>S<.*>e<.*>c</);
});

test('covered map lyrics skip measurement and resume when the building hologram closes', () => {
  const h = harness(); const view = h.np(); song(h, view); h.step();
  const before = h.get('#hLine').innerHTML;
  h.get('#map').classList.add('holo-on'); h.resetMetrics(); h.step(2200);
  assert.equal(h.metrics.layouts, 0); assert.equal(h.get('#hLine').innerHTML, before);
  h.get('#map').classList.remove('holo-on'); h.step();
  assert.notEqual(h.get('#hLine').innerHTML, before);
});

test('lyric clock avoids rewriting the same second at every phone frame', () => {
  const h = harness(); const view = h.np(); song(h, view); h.step(); h.resetMetrics();
  h.step(); h.step();
  assert.equal(h.metrics.writes, 0);
});

test('phone HUD draws the visible AI button but never its hidden speech orb', () => {
  const h = harness(); h.stage.classList.add('phone-hud', 'ai-talk'); h.ai(); h.step();
  assert.equal(h.metrics.draws['#aiDotC'], 1);
  assert.equal(h.metrics.draws['#aiOrb'] ?? 0, 0);
});

test('hidden document does not draw either AI canvas', () => {
  const h = harness(); h.document.hidden = true; h.stage.classList.add('ai-talk'); h.ai(); h.step();
  assert.deepEqual(h.metrics.draws, {});
});

test('tablet retains its original speech orb', () => {
  const h = harness({ lite: false }); h.stage.classList.add('ai-talk'); h.ai(); h.step();
  assert.equal(h.metrics.draws['#aiOrb'], 1);
});

test('fullscreen effects stop drawing while hidden and restart on return', () => {
  const h = harness(); const view = h.np(); song(h, view); h.step();
  h.get('#npFullBtn').onclick({ stopPropagation() {} }); h.step(); h.step(); h.step();
  h.window.__CAB_BG = true; h.resetMetrics(); h.step(); h.step();
  assert.deepEqual(h.metrics.draws, {});
  h.window.__CAB_BG = false; h.step();
  assert.ok(h.metrics.draws['#f2Fx'] > 0);
});

test('reset between opening fullscreen and its deferred layout does not move the map or throw', () => {
  const h = harness({ started: true }); const view = h.np(); song(h, view); h.step();
  const home = h.get('#map').parentNode;
  h.get('#npFullBtn').onclick({ stopPropagation() {} }); h.step();
  view.reset(); h.step();
  assert.equal(h.get('#map').parentNode, home);
  assert.doesNotThrow(() => h.step());
});

test('fullscreen background image deferred while hidden is rebuilt on return', () => {
  const h = harness(); const view = h.np(); song(h, view); h.step();
  h.get('#npFullBtn').onclick({ stopPropagation() {} }); h.step(); h.step();
  assert.equal(h.images.length, 1);
  h.window.__CAB_BG = true; h.images[0].onload(); h.step();
  h.window.__CAB_BG = false; h.step();
  assert.equal(h.images.length, 2);
});

test('a queued fullscreen relayout cannot build a scene after reset', () => {
  const h = harness(); const view = h.np(); song(h, view); h.step();
  h.get('#npFullBtn').onclick({ stopPropagation() {} }); h.step(); h.step(); h.step();
  view.relayout(); view.reset(); const count = h.images.length; h.step();
  assert.equal(h.images.length, count);
});

test('covered map AI button is not drawn behind a building hologram', () => {
  const h = harness(); h.get('#map').classList.add('holo-on'); h.ai(); h.step();
  assert.deepEqual(h.metrics.draws, {});
});

test('reopening fullscreen leaves one effect drawing per frame', () => {
  const h = harness(); const view = h.np(); song(h, view); h.step();
  for (let i = 0; i < 4; i++) {
    h.get('#npFullBtn').onclick({ stopPropagation() {} }); h.step(); h.step();
  }
  h.get('#npFullBtn').onclick({ stopPropagation() {} }); h.step(); h.step(); h.step();
  h.resetMetrics(); h.step();
  assert.equal(h.metrics.draws['#f2Fx'], 1);
});
