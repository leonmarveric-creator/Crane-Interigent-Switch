const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function loadFunction(name) {
  const text = fs.readFileSync('components/cabin/cabinEngine.ts', 'utf8');
  const source = ts.createSourceFile('cabinEngine.ts', text, ts.ScriptTarget.Latest, true);
  let node;
  function visit(n) { if (ts.isFunctionDeclaration(n) && n.name?.text === name) node = n; else ts.forEachChild(n, visit); }
  visit(source);
  assert.ok(node, `missing ${name}`);
  return ts.transpileModule(node.getText(source), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
}
function setup() {
  const requests = [], made = [];
  const c = { disposed: false, blobs: {}, audioLoads: new Map(), AUDIO: '/audio/',
    fetch(url) { return new Promise(resolve => requests.push({url, resolve})); },
    URL: { createObjectURL(blob) { const url = 'blob:' + blob; made.push(url); return url; } },
  };
  vm.createContext(c); vm.runInContext(loadFunction('preloadAudio'), c);
  return { c, requests, made };
}

test('simultaneous requests share one load and retain one URL', async () => {
  const { c, requests, made } = setup();
  const a = c.preloadAudio('voice'), b = c.preloadAudio('voice');
  assert.equal(requests.length, 1);
  requests[0].resolve({ ok: true, blob: async () => 'voice' });
  await Promise.all([a,b]);
  assert.deepEqual(made, ['blob:voice']); assert.equal(c.blobs.voice, 'blob:voice');
  await c.preloadAudio('voice'); assert.equal(requests.length, 1);
});

test('finishing a request after disposal does not create or retain a Blob URL', async () => {
  const { c, requests, made } = setup();
  const pending = c.preloadAudio('voice'); c.disposed = true;
  requests[0].resolve({ ok: true, blob: async () => 'voice' }); await pending;
  assert.deepEqual(made, []); assert.deepEqual(c.blobs, {}); assert.equal(c.audioLoads.size, 0);
  await c.preloadAudio('other'); assert.equal(requests.length, 1);
});

test('failed requests can be retried', async () => {
  const { c, requests } = setup();
  const first = c.preloadAudio('voice'); requests[0].resolve({ ok: false }); await first;
  const next = c.preloadAudio('voice'); assert.equal(requests.length, 2);
  requests[1].resolve({ ok: true, blob: async () => 'voice' }); await next;
  assert.equal(c.blobs.voice, 'blob:voice');
});

test('disposal while a response body is loading cannot create a Blob URL', async () => {
  const { c, requests, made } = setup(); let finish;
  const pending = c.preloadAudio('voice');
  requests[0].resolve({ ok: true, blob: () => new Promise(resolve => { finish = resolve; }) });
  await new Promise(resolve => setImmediate(resolve));
  c.disposed = true; finish('voice'); await pending;
  assert.deepEqual(made, []); assert.equal(c.audioLoads.size, 0);
});

test('both initial voice loading and boost sound selection share the same cache', () => {
  assert.match(loadFunction('unlock'), /preloadAudio\(file\(k0\)\)/);
  const source = fs.readFileSync('components/cabin/cabinEngine.ts', 'utf8');
  assert.match(source, /setBoostSfx:[\s\S]*?preloadAudio\(f\)/);
});
