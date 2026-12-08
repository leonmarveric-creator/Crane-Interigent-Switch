const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('lyrics follow actual audio position in both iPad and iPhone-only modes', () => {
  const code = fs.readFileSync('components/driver/DriverMusic.tsx', 'utf8');
  const block = code.slice(code.indexOf('  // 歌詞の見張り:'), code.indexOf('  // ハンドル・CarPlay'));
  assert.ok(block.includes('setInterval'), 'lyric watcher exists');
  for (const phone of [false, true]) {
    let tick; const sent=[];
    const context = { Date, phoneOnly: () => phone, el: () => ({paused:false,src:'song',currentTime:14}),
      carRef:{current:{lyrOnCar:true,lrc:[{s:'first'},{s:'second'}]}},
      vSwap:{current:false},boost:{current:null},prep:{current:null},lyricIndex:()=>1,pushMeta:line=>sent.push(line),
      fxLogStart(){},fxLogEnd(){}, setInterval:fn => { tick=fn; return 1; },clearInterval(){},useEffect:fn=>fn() };
    vm.runInNewContext(block,context); tick();
    assert.deepEqual(sent,['second'], phone ? 'iPhone only' : 'iPad and iPhone');
  }
});

test('a lyric settings change uses actual audio position even with an iPad', () => {
  const code=fs.readFileSync('components/driver/DriverMusic.tsx','utf8');
  const start=code.indexOf('  useEffect(() => {\n    if (!track) return;',code.indexOf('const pushMeta'));
  const end=code.indexOf('  // 歌詞の見張り:',start);
  const block=code.slice(start,end); assert.ok(block.includes('pushMeta'));
  const sent=[];
  const context={track:{id:'x'},phoneOnly:()=>false,el:()=>({src:'song',currentTime:14}),vSwap:{current:false},boost:{current:null},prep:{current:null},lrc:[{s:'old'},{s:'current'}],li:0,lyrOnCar:true,lyricIndex:()=>1,pushMeta:s=>sent.push(s),useEffect:fn=>fn()};
  vm.runInNewContext(block,context);
  assert.deepEqual(sent,['current']);
});
