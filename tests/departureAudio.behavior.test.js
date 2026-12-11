const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function setup({ cached = true, running = true, cacheFailure = null } = {}) {
  const voices = Object.fromEntries(['d1','d2','k1','k2','rk','hn','f1','f2','cl','clh','j1','hf1','hf2'].map(k => [k,{b: 'AA=='}]));
  const html = 'const VO=' + JSON.stringify(voices) + ',VB={},VS=[];';
  const saved = new Map(cached ? [['/cabin/air/depart.html', new Response(html)]] : []);
  saved.set('/cabin/air/satlink2.html',new Response(fs.readFileSync('public/cabin/air/satlink2.html','utf8')));
  for (const k of ['boot','go3','go1']) saved.set('/cabin/audio/dh/' + k + '.mp3',new Response(new Uint8Array([0])));
  let downloads = 0;
  const store = { match: async key => { if (cacheFailure === 'match') throw new Error('cache unavailable'); return saved.get(new URL(key, 'https://example.com').pathname)?.clone(); }, put: async (key, response) => { saved.set(new URL(key, 'https://example.com').pathname,response.clone()); } };
  const caches = { keys: async () => { if (cacheFailure === 'keys') throw new Error('cache unavailable'); return ['cabin-static-v10']; }, open: async () => { if (cacheFailure === 'open') throw new Error('cache unavailable'); return store; } };
  const sources = [];
  const param = () => ({setValueAtTime(){},linearRampToValueAtTime(){},exponentialRampToValueAtTime(){},value:0});
  const node = () => ({gain:param(),frequency:param(),Q:param(),threshold:param(),knee:param(),ratio:param(),detune:param(),pan:param(),connect(){},disconnect(){},start(){this.started=true},stop(){this.stopped=true; this.onended?.()}});
  const ac = { state: running ? 'running' : 'suspended', currentTime:0, sampleRate:100, destination:{}, createGain:node, createOscillator(){let n=node();sources.push(n);return n},createBufferSource(){let n=node();sources.push(n);return n},createDynamicsCompressor:node,createBiquadFilter:node,createConvolver:node,createStereoPanner:node, createBuffer(){return {getChannelData:()=>new Float32Array(220)}},async decodeAudioData(){return {duration:1}} };
  const context = { module:{exports:{}}, exports:{}, URL, Uint8Array, Float32Array, Promise, Map, Set, Math, Date, console, atob, setTimeout, clearTimeout, caches, location:{origin:'https://example.com'}, fetch: async (path) => { downloads++; return new Response(path.endsWith('.mp3') ? new Uint8Array([0]) : html); } };
  vm.runInNewContext(fs.readFileSync(require('node:path').join(__dirname, '../lib/departureAudio.js'), 'utf8'), context);
  return { create: context.module.exports.createDepartureAudioPlayer, ac, sources, downloads:()=>downloads };
}

test('uses saved page and voice data to prepare without a network download', async () => { const t=setup(); const p=t.create({audioContext:t.ac}); assert.equal(await p.prepare(),true); assert.equal(t.downloads(),0); p.stop(); });
test('downloads once and caches source when departure page is not saved', async () => { const t=setup({cached:false}); const p=t.create({audioContext:t.ac}); assert.equal(await p.prepare(),true); assert.equal(t.downloads(),1); p.stop(); assert.equal(await p.prepare(),true); assert.equal(t.downloads(),1); p.stop(); });
for (const cacheFailure of ['keys', 'open', 'match']) {
  test(`prepares via network if cache ${cacheFailure} fails`, async () => {
    const t = setup({cacheFailure}); const p = t.create({audioContext:t.ac});
    assert.equal(await p.prepare(), true);
    assert.equal(t.downloads(), 4);
    assert.equal(await p.voice('d1'), true);
    assert.equal(p.fx('impact', []), true);
    p.stop();
  });
}
test('does not claim readiness if iPhone audio context is suspended',async()=>{const t=setup({running:false});const p=t.create({audioContext:t.ac});assert.equal(await p.prepare(),false);});
test('plays permitted voice and effects and stops active audio',async()=>{const t=setup();let started=0,ended=0;const p=t.create({audioContext:t.ac,onVoiceStart(){started++},onVoiceEnd(){ended++}});assert.equal(await p.prepare(),true);assert.equal(await p.voice('d1'),true);assert.equal(started,1);assert.equal(p.fx('impact',[]),true);assert.equal(p.fx('constructor',[]),false);p.stop();assert.equal(ended,1);assert.ok(t.sources.every(n=>n.stopped));});
test('rejects out-of-range effect parameters and heavy effect bursts',async()=>{const t=setup();const p=t.create({audioContext:t.ac});assert.equal(await p.prepare(),true);assert.equal(p.fx('shimmer',[100,1]),false);assert.equal(p.fx('scanLoop',[50]),false);assert.equal(p.fx('ready',[]),true);assert.equal(p.fx('ready',[]),false);p.stop();});
test('stop cancels a voice that is still being decoded',async()=>{
 const t=setup();let finish;const original=t.ac.decodeAudioData;let calls=0;t.ac.decodeAudioData=async (...a)=>{if(++calls===1)return original(...a);return new Promise(resolve=>{finish=resolve})};
 const p=t.create({audioContext:t.ac});assert.equal(await p.prepare(),true);const playing=p.voice('d2');await Promise.resolve();p.stop();finish({duration:1});assert.equal(await playing,false);
});
test('voice decodes are processed in arrival order and stop releases pending voices',async()=>{
 const t=setup();let first;const original=t.ac.decodeAudioData;let calls=0;t.ac.decodeAudioData=async (...a)=>{calls++;if(calls===2)return new Promise(resolve=>{first=resolve});return original(...a)};
 const p=t.create({audioContext:t.ac});assert.equal(await p.prepare(),true);const v1=p.voice('d2'),v2=p.voice('k1');await Promise.resolve();assert.equal(calls,2);p.stop();first({duration:1});assert.equal(await v1,false);assert.equal(await v2,false);assert.equal(calls,2);
});
test('satellite scene uses its own cached voices and accepts its effect ranges',async()=>{
 const t=setup();const p=t.create({audioContext:t.ac});assert.equal(await p.prepare('satlink2'),true);assert.equal(await p.voice('v1'),true);assert.equal(await p.voice('d1'),false);assert.equal(p.fx('scanLoop',[3.2]),true);p.stop();
});
