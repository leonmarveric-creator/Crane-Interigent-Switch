const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function setup() {
  const source = fs.readFileSync('components/cabin/cabinEngine.ts', 'utf8');
  const start = source.indexOf('  const say = (k: string) => {');
  const end = source.indexOf('\n  // ブーストの効果音', start);
  assert.ok(start >= 0 && end > start);
  const js = ts.transpileModule(source.slice(start, end), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  const timers = [], voices = [];
  const ctx = { trip: { id:'one' }, disposed:false, voiceN:0, Q:Promise.resolve(), cancelCurrentVoice:null, AUDIO:'/audio/', voice:{},
    ai:{busy:()=>false}, air:{active:true,on(){return this.active}},
    viaPhone: async u => { voices.push(u); return false; }, src:k=>k, ac:()=>null,
    playSafe: v => { v.onended(); }, setTimeout: (f, ms) => { f.delay=ms; timers.push(f); return f; }, clearTimeout: id => { const i=timers.indexOf(id); if(i>=0) timers.splice(i,1); }, AbortController, Promise };
  vm.createContext(ctx); vm.runInContext(js + '\nthis.say=say;', ctx);
  return { ctx, timers, voices };
}
const tick = () => new Promise(resolve => setImmediate(resolve));
test('normal speech waits until the arrival scene finishes', async () => {
  const h = setup(); const p=h.ctx.say('en-rinku'); await tick();
  assert.deepEqual(h.voices, []); assert.equal(h.ctx.voiceN, 1); assert.equal(h.timers.length, 1);
  h.ctx.air.active=false; h.timers.shift()(); await p;
  assert.deepEqual(h.voices, ['/audio/en-rinku.mp3']); assert.equal(h.ctx.voiceN, 0);
});
test('a queued line from an old trip does not play after the trip changes', async () => {
  const h = setup(); const p=h.ctx.say('en-rinku'); await tick();
  h.ctx.trip={id:'two'}; h.ctx.air.active=false; h.timers.shift()(); await p;
  assert.deepEqual(h.voices, []); assert.equal(h.ctx.voiceN, 0);
});
test('a queued line is cancelled if a trip session restarts with the same identifier', async () => {
  const h = setup(); const p=h.ctx.say('en-rinku'); await tick();
  h.ctx.trip={id:'one'}; h.ctx.air.active=false; h.timers.shift()(); await p;
  assert.deepEqual(h.voices, []);
});
test('normal speech waits for a long AI voice instead of interrupting after fifteen seconds', async () => {
  const h=setup(); h.ctx.air.active=false; h.ctx.ai.busy=()=>true;
  const p=h.ctx.say('en-rinku'); await tick();
  for(let i=0;i<80;i++) { assert.equal(h.timers.length,1); h.timers.shift()(); await tick(); }
  assert.deepEqual(h.voices, []);
  h.ctx.ai.busy=()=>false; h.timers.shift()(); await p;
  assert.deepEqual(h.voices, ['/audio/en-rinku.mp3']);
});

test('long recorded line finishes before queued speech; its safety timer is based on its duration', async () => {
  const h=setup(); h.ctx.air.active=false; h.ctx.voice={duration:30, pause(){}}; h.ctx.playSafe=()=>{};
  const first=h.ctx.say('first'), second=h.ctx.say('second'); await tick();
  assert.deepEqual(h.voices, ['/audio/first.mp3']);
  h.ctx.voice.onloadedmetadata();
  assert.ok(h.timers.length===1 && h.timers[0].delay > 30000);
  assert.deepEqual(h.voices, ['/audio/first.mp3']);
  h.ctx.voice.onended(); await tick();
  assert.deepEqual(h.voices, ['/audio/first.mp3', '/audio/second.mp3']);
  h.ctx.voice.onended(); await Promise.all([first,second]);
});
test('a broken voice is paused and remote playback is cancelled before releasing the queue', async () => {
  const h=setup(); h.ctx.air.active=false; let paused=false, signal;
  h.ctx.voice={duration:NaN, pause(){paused=true}}; h.ctx.playSafe=()=>{};
  h.ctx.viaPhone=async (u,t,s)=>{signal=s;return true};
  const p=h.ctx.say('first'); await tick(); assert.equal(h.timers.length,1);
  h.timers.shift()(); await p; assert.equal(paused,true); assert.equal(signal.aborted,true);
});

test('stopping a trip cancels its active voice and promptly releases the next trip', async () => {
  const h=setup();h.ctx.air.active=false;let signal,paused=false;
  h.ctx.voice={duration:NaN,pause(){paused=true}};h.ctx.playSafe=()=>{};
  h.ctx.viaPhone=async (u,t,s)=>{signal=s;h.voices.push(u);return true};
  const old=h.ctx.say('first');await tick();assert.equal(typeof h.ctx.cancelCurrentVoice, 'function');
  const oldSignal=signal;h.ctx.cancelCurrentVoice();h.ctx.trip={id:'two'};const next=h.ctx.say('second');await tick();
  assert.equal(paused,true);assert.equal(oldSignal.aborted,true);assert.deepEqual(h.voices,['/audio/first.mp3','/audio/second.mp3']);
  h.ctx.voice.onended();await Promise.all([old,next]);
});
test('stopping while remote acknowledgement is pending releases the next trip', async () => {
  const h=setup();h.ctx.air.active=false;h.ctx.viaPhone=()=>new Promise(()=>{});
  const old=h.ctx.say('first');await tick();assert.equal(typeof h.ctx.cancelCurrentVoice,'function');
  h.ctx.cancelCurrentVoice();h.ctx.trip={id:'two'};h.ctx.viaPhone=async()=>false;const next=h.ctx.say('second');
  await Promise.all([old,next]);assert.equal(h.ctx.voiceN,0);
});
test('trip stop invokes the active voice cancellation', () => {
 const s=fs.readFileSync('components/cabin/cabinEngine.ts','utf8');
 const start=s.indexOf('  function stop()'),end=s.indexOf('  function dispose()',start);
 assert.match(s.slice(start,end),/cancelCurrentVoice\?\.\(\)/);
});
test('a stalled remote acknowledgement times out and releases the voice queue', async () => {
  const h=setup();h.ctx.air.active=false;let aborted=false;h.ctx.viaPhone=(u,t,signal)=>{signal.addEventListener('abort',()=>{aborted=true});return new Promise(()=>{})};
  const p=h.ctx.say('first');await tick();assert.equal(h.timers.length,1);assert.ok(h.timers[0].delay >= 5000 && h.timers[0].delay <= 15000);
  h.timers.shift()();await p;assert.equal(aborted,true);assert.equal(h.ctx.voiceN,0);
});
