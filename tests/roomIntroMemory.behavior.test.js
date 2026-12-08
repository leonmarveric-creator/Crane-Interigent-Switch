const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('phone frees the driving frame before the room introduction starts loading', () => {
  const s = fs.readFileSync('components/cabin/cabinHolo.ts','utf8');
  const m = s.match(/  function start\(o: [^\n]+\) \{[\s\S]*?\n  }\n  return/);
  assert.ok(m);
  const code = m[0].slice(0, m[0].lastIndexOf('\n  return')).replace(/function start\(o: [^\n]+\) \{/, 'function start(o) {').replace(' as Window | null', '').replaceAll(' as any', '');
  const events=[];const host={appendChild(){events.push('append')}};
  const f={setAttribute(){},classList:{contains:()=>false}};
  const ctx={c:{host:()=>host,beforeStart:()=>events.push('free-drive')},fr:null,timers:[],opts:null,window:{__CAB_HQ:null,addEventListener(){}},fxSafeInit(){},fxRun(){},fxLogStart(){},fxSafe:()=>false,document:{createElement:()=>f},HOLO_PAGE:'holo',HOLO_LEN_MS:100,location:{origin:'test'},onMsg(){},lite(){},stop(){},setTimeout:()=>1};
  vm.createContext(ctx);vm.runInContext(code+'\nthis.start=start;',ctx);
  assert.equal(ctx.start({room:'haru'}),true);
  assert.deepEqual(events,['free-drive','append']);
});
