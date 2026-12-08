const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function contextFor(name, remoteNow) {
  const text = fs.readFileSync('components/cabin/cabinEngine.ts', 'utf8');
  const source = ts.createSourceFile('cabinEngine.ts', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let argument;
  function visit(n) {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === name) argument = n.arguments[0].getText(source);
    ts.forEachChild(n, visit);
  }
  visit(source);
  assert.ok(argument, `${name} is initialized`);
  const calls = [], remote = () => remoteNow, viaPhone = async (url, text) => { calls.push({ url, text }); return true; };
  const context = { root: {}, stage: {}, lang: 'en', room: null, ac() {}, ai: { busy() {} }, roomGuideOf() {}, qrLinks() {}, hooks: { onCmd() {} }, trip: null, remote, viaPhone, guideAudio: { remote, send: viaPhone, duck() {} } };
  const js = ts.transpileModule(`const options = (${argument});`, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  vm.runInNewContext(js + '\nresult = options;', context);
  return { options: context.result, calls };
}

for (const name of ['createGuide', 'createToilet', 'createLock']) {
  test(`${name} routes its voice to the phone when available`, async () => {
    const { options, calls } = contextFor(name, true);
    assert.equal(options.remote(), true);
    assert.equal(await options.send('/cabin/audio/ai/guide-intro.mp3', 'Welcome'), true);
    assert.equal(calls[0].url, '/cabin/audio/ai/guide-intro.mp3');
    assert.equal(calls[0].text, 'Welcome');
  });
  test(`${name} retains local playback when phone relay is unavailable`, () => {
    const { options } = contextFor(name, false);
    assert.equal(options.remote(), false);
  });
}

test('phone relay is not marked successful without an acknowledgement hook', async () => {
  const text = fs.readFileSync('components/cabin/cabinEngine.ts', 'utf8');
  const match = text.match(/const viaPhone = async \(url: string, text: string, signal\?: AbortSignal\) => \{[\s\S]*?\n  \};/);
  assert.ok(match);
  const js = ts.transpileModule(match[0], { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  const context = { trip: { id: 'trip' }, remote: () => true, hooks: {}, Promise };
  vm.runInNewContext(js + '\nresult = viaPhone;', context);
  assert.equal(await context.result('/cabin/audio/ai/guide-intro.mp3', ''), false);
  context.hooks.onSay = async () => true;
  assert.equal(await context.result('/cabin/audio/ai/guide-intro.mp3', ''), true);
  context.hooks.onSay = async () => false;
  assert.equal(await context.result('/cabin/audio/ai/guide-intro.mp3', ''), false);
});
