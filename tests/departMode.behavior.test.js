const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function load(file, modules = {}) {
  const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const sandbox = { exports: {}, require: (id) => modules[id] || require(id) };
  sandbox.module = { exports: sandbox.exports };
  vm.runInNewContext(js, sandbox);
  return sandbox.exports;
}
const geo = load('lib/cabinGeo.ts');
const R = load('lib/departRules.ts', { '@/lib/cabinGeo': geo });
const H = 3600e3, T0 = Date.parse('2026-12-12T01:00:00Z');
const trip = (o = {}) => ({ id: 't', direction: 'out', status: 'active', place_key: 'rinku', started_at: new Date(T0).toISOString(), ...o });

test('depart mode: shown while the drop-off is running, not for pick-ups or deadhead', () => {
  assert.equal(R.departWindow(trip(), T0 + 5 * 60e3).phase, 'ride');
  assert.equal(R.departWindow(trip({ direction: 'in' }), T0 + 60e3), null);
  assert.equal(R.departWindow(trip({ phase: 'dead' }), T0 + 60e3), null);
  assert.equal(R.departWindow(null, T0), null);
});

test('depart mode: train guests 3 h after drop-off, KIX guests until the flight', () => {
  const ended = new Date(T0 + 15 * 60e3).toISOString();
  const tr = trip({ status: 'ended', ended_at: ended });
  assert.equal(R.departWindow(tr, T0 + 2 * H).phase, 'after');
  assert.equal(R.departWindow(tr, T0 + 15 * 60e3 + 3 * H + 1), null, '3 h after drop-off it ends');
  const kx = trip({ status: 'ended', ended_at: ended, place_key: 'kix' });
  const flightAt = new Date(T0 + 5 * H).toISOString();
  assert.equal(R.departWindow(kx, T0 + 4 * H, { flightAt }).phase, 'after', 'still before the flight');
  assert.equal(R.departWindow(kx, T0 + 5 * H + 1, { flightAt }), null, 'flight departed');
  assert.equal(R.departWindow(kx, T0 + 4 * H, {}), null, 'no flight known → 3 h');
});

test('depart mode: ends when the next guest checks in; forgotten trips end after 4 h', () => {
  const tr = trip({ status: 'ended', ended_at: new Date(T0 + 15 * 60e3).toISOString() });
  assert.equal(R.departWindow(tr, T0 + H, { nextCheckIn: T0 + 50 * 60e3 }), null);
  assert.ok(R.departWindow(tr, T0 + 40 * 60e3, { nextCheckIn: T0 + 50 * 60e3 }).until <= T0 + 50 * 60e3);
  assert.ok(R.departWindow(tr, T0 + H, { nextCheckIn: T0 - H }), 'earlier check-in does not matter');
  const w = R.departWindow(trip(), T0 + 5 * H);
  assert.equal(w.phase, 'after'); assert.equal(w.ended, T0 + 4 * H);
});

test('depart mode: ETA from the phone on the route, trains by destination', () => {
  const routes = JSON.parse(fs.readFileSync('public/cabin/routes.json', 'utf8'));
  const start = routes.rinku_out[0];
  const a = R.departEta('rinku', T0, T0 + 1000, { ll: [start[1], start[0]], kmh: 30, at: new Date(T0).toISOString() }, null, routes);
  assert.ok(a.min >= 8 && a.min <= 12, String(a.min)); assert.ok(a.remM > 3000);
  const end = routes.rinku_out[routes.rinku_out.length - 1];
  const b = R.departEta('rinku', T0, T0 + 1000, { ll: [end[1], end[0]], kmh: 5, at: new Date(T0).toISOString() }, null, routes);
  assert.ok(b.min <= 1);
  assert.deepEqual(JSON.parse(JSON.stringify(R.departTrain('rinku', 'nankai', false))), { st: 'rinku', dir: 'ct', op: 'nk' });
  assert.deepEqual(JSON.parse(JSON.stringify(R.departTrain('rinku', 'airport', true))), { st: 'rinku', dir: 'ap', op: null });
  assert.deepEqual(JSON.parse(JSON.stringify(R.departTrain('hineno', null, false))), { st: 'hineno', dir: 'ct', op: null });
  assert.equal(R.departTrain('kix', null, true), null);
});

test('depart mode: wired into the concierge, checkout and the iPad announcement', () => {
  const g = fs.readFileSync('app/g/[room]/route.ts', 'utf8');
  assert.match(g, /departState\(rid0\)/); assert.match(g, /\/depart\/index\.html/); assert.match(g, /classic/);
  const co = fs.readFileSync('app/checkout/[room]/route.ts', 'utf8');
  assert.match(co, /hasDropToday/); assert.match(fs.readFileSync('lib/checkoutPage.ts', 'utf8'), /depHint/);
  const eng = fs.readFileSync('components/cabin/cabinEngine.ts', 'utf8');
  assert.match(eng, /depAnnounce\(\)/); assert.match(eng, /!trip\.resId/);
  for (let i = 0; i < 3; i++) assert.ok(fs.existsSync(`public/cabin/audio/ai/depMode-${i}.mp3`));
  const page = fs.readFileSync('public/depart/index.html', 'utf8');
  assert.match(page, /audioSession/); assert.match(page, /\/api\/depart/); assert.match(page, /\/depart\/tl\.js/);
  assert.ok(fs.existsSync('public/depart/tl.js'));
});

test('depart mode 2: hologram analysis, guest voices, iPad QR, no overlap with BOOST', () => {
  const page = fs.readFileSync('public/depart/index.html', 'utf8');
  assert.match(page, /\/depart\/holo\.js/); assert.match(page, /\/depart\/three\/three\.min\.js/); assert.match(page, /id="muB"/); assert.match(page, /dep-hi-/);
  for (const f of ['open', 'openk', 'tr', 'way', 'fl']) assert.ok(fs.existsSync(`public/depart/vo/${f}.mp3`), f);
  for (const f of ['part', 'lock', 'stamp', 'fold', 'hum', 'tap', 'open', 'ok', 'tick']) assert.ok(fs.existsSync(`public/depart/sfx/${f}.mp3`), f);
  const holo = fs.readFileSync('public/depart/holo.js', 'utf8');
  assert.match(holo, /window\.DepHolo=/); assert.ok(!/CI 153|CHINA AIR|ZONE D/.test(holo), 'no sample flight data left');
  const ai = fs.readFileSync('components/cabin/cabinAi.ts', 'utf8');
  assert.match(ai, /c\.state\(\)\.boosting \|\| c\.state\(\)\.prep/); assert.match(ai, /left\(\) < 2/);
  const eng = fs.readFileSync('components/cabin/cabinEngine.ts', 'utf8');
  assert.match(eng, /depQrStart\(id\)/); assert.match(eng, /__CAB_LITE/);
  assert.match(fs.readFileSync('app/api/cabin/state/route.ts', 'utf8'), /gi\.dep = /);
});

test('depart mode: flight number → Google flight status (guest can type it when the booking has none)', () => {
  const page = fs.readFileSync('public/depart/index.html', 'utf8');
  assert.match(page, /www\.google\.com\/search/); assert.match(page, /flight status/); assert.match(page, /id="fnoIn"/); assert.match(page, /dep-fno-/);
});
