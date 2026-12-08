const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const airport = fs.readFileSync('components/cabin/cabinAirport.ts', 'utf8');
const html = fs.readFileSync('public/cabin/air/depart.html', 'utf8');

function departQuery(safe) {
  const body = airport.slice(airport.indexOf('    if (off()) { skip(); return; }', airport.indexOf('  function depart(')), airport.indexOf('\n  /** 🛰', airport.indexOf('  function depart(')));
  const js = body.replaceAll(' as any', '').replace(' as string | undefined', '');
  const fr = {}, keys = [];
  const sandbox = { o: { s:'dep_t1' }, off:()=>false, frame:()=>fr, el:{classList:{add(){}}}, fx(){}, guard:k=>keys.push(k), window:{__CAB_HQ:'xs',setTimeout(){},setInterval(){}}, topAC:()=>null, c:{ac:()=>null,lang:()=> 'ja',duck(){}}, URLSearchParams, fxSafe:k=>safe && k==='dep_unit01', clearInterval(){}, clearTimeout(){}, duckT:0, maxT:0, closeT:0, close(){} };
  vm.runInNewContext(`(function(){${js})()`, sandbox);
  return { keys, q:new URL(fr.src, 'https://example.com').searchParams };
}

test('departure applies the same crash safety setting used by its guard', () => {
  const safe = departQuery(true), normal = departQuery(false);
  assert.deepEqual(safe.keys, ['dep_unit01']);
  assert.equal(safe.q.get('safe'), '1');
  assert.equal(normal.q.has('safe'), false);
  assert.equal(normal.q.get('xs'), '1');
});

test('normal phone and iPad retain bloom; safety mode avoids allocating it', () => {
  const line = html.split('\n').find(line => line.startsWith('let comp=null;if('));
  function created(xs, safe) {
    let count = 0;
    class Composer { constructor(){ count++; } addPass(){} }
    vm.runInNewContext(line, { window:{__XS:xs,__SAFE:safe}, THREE:{EffectComposer:Composer,RenderPass:class {},UnrealBloomPass:class {},Vector2:class {}}, R:{}, scene:{}, cam:{} });
    return count;
  }
  assert.equal(created(true, false), 1);
  assert.equal(created(false, true), 0);
  assert.equal(created(false, false), 1);
});

test('low FPS never increases phone or safety resolution and releases bloom targets', () => {
  const line = html.split('\n').find(line => line.startsWith('let fpsN=0,low=0,lite=false;'));
  function run(pr, hasComposer) {
    const released = [];
    const comp = hasComposer ? { renderTarget1:{dispose(){released.push('one')}}, renderTarget2:{dispose(){released.push('two')}}, passes:[{}, {dispose(){released.push('bloom')}}] } : null;
    let tick, ratio;
    vm.runInNewContext(line, { PR:pr, comp, R:{setPixelRatio:v=>ratio=v}, size(){}, run:1, $:()=>({}), setInterval:f=>tick=f });
    tick(); tick();
    return {ratio,released};
  }
  assert.equal(run(.7, false).ratio, .7);
  assert.equal(run(.65, false).ratio, .65);
  assert.deepEqual(run(1.5, true), {ratio:1,released:['one','two','bloom']});
});
