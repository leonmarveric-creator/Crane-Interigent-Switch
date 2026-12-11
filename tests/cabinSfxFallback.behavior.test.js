const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
function setup(result) {
  const source = ts.createSourceFile('cabinEngine.ts', fs.readFileSync('components/cabin/cabinEngine.ts', 'utf8'), ts.ScriptTarget.Latest, true);
  let declaration;
  function visit(node) { if (ts.isVariableDeclaration(node) && node.name.getText(source) === 'sfx') declaration = node.getText(source); ts.forEachChild(node, visit); }
  visit(source); assert.ok(declaration);
  let now = 1000; const effects = [];
  const context = { Date: { now: () => now }, trip: {id:'trip-1'}, disposed:false, remote:()=>true, hooks:{onSay:()=>result}, AUDIO:'/cabin/audio/', file:(k)=>k, SFX_MARK:'#sfx', src:(k)=>k, ac:()=>null, playFxUrl:(_,k)=>effects.push(k), Promise };
  vm.runInNewContext(ts.transpileModule('const '+declaration+'; this.sfx=sfx;', {compilerOptions:{target:ts.ScriptTarget.ES2020}}).outputText, context);
  return { context, effects, later(ms) { now += ms; } };
}
const flush = () => new Promise(resolve=>setImmediate(resolve));
test('only explicit rejection falls back while same trip is fresh',async()=>{
  let reject; const s=setup(new Promise(resolve=>{reject=resolve})); s.context.sfx('boost'); reject(false); await flush(); assert.deepEqual(s.effects,['boost']);
});
test('late rejection or changed trip cannot trigger stale effect',async()=>{
  let reject; const s=setup(new Promise(resolve=>{reject=resolve})); s.context.sfx('boost'); s.later(3000); reject(false); await flush(); assert.deepEqual(s.effects,[]);
  let reject2; const t=setup(new Promise(resolve=>{reject2=resolve})); t.context.sfx('boost'); t.context.trip={id:'trip-2'}; reject2(false); await flush(); assert.deepEqual(t.effects,[]);
});
test('unknown or delivered results must not play locally',async()=>{
  for (const response of [true, undefined]) { const s=setup(Promise.resolve(response)); s.context.sfx('boost'); await flush(); assert.deepEqual(s.effects,[]); }
  const s=setup(Promise.reject(Error('unknown'))); s.context.sfx('boost'); await flush(); assert.deepEqual(s.effects,[]);
});
