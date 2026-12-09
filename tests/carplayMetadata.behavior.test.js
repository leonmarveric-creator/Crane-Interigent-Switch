const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('a temporary metadata failure retries the same lyric without repeated successful updates', () => {
  const source = fs.readFileSync('components/driver/DriverMusic.tsx', 'utf8');
  const match = source.match(/  const pushMeta = \(line: string\) => \{[\s\S]*?\n  };\n  useEffect/);
  assert.ok(match, 'metadata publisher exists');
  const script = match[0].replace('(line: string)', '(line)').replace(/\n  useEffect$/, '');
  let attempts = 0, writes = 0;
  const session = { set metadata(value) { attempts++; if (attempts === 1) throw Error('temporary failure'); writes++; this.value = value; }, setPositionState() {} };
  const context = { carRef: { current: { track: { id: 'a', title: 'Song', artist: 'Artist' } } }, loadedTrackId: { current: 'a' }, metaKey: { current: '' }, navigator: { mediaSession: session }, MediaMetadata: class { constructor(value) { Object.assign(this, value); } }, vSwap: { current: false }, el: () => ({ duration: 0, paused: false }) };
  vm.createContext(context);
  vm.runInContext(`${script}\nthis.publish = pushMeta;`, context);
  context.publish('First line');
  assert.equal(context.metaKey.current, '', 'failed writes must not be marked successful');
  context.publish('First line');
  assert.equal(session.value.title, '♪ First line');
  context.publish('First line');
  assert.equal(writes, 1, 'unchanged successful lyric is not repeatedly sent');
  context.publish('Second line');
  assert.equal(session.value.title, '♪ Second line');
});

test('iPad mode restores the true audio position when a lyric changes', () => {
  const source = fs.readFileSync('components/driver/DriverMusic.tsx','utf8');
  const match=source.match(/  const pushMeta = \(line: string\) => \{[\s\S]*?\n  };\n  useEffect/);
  const script=match[0].replace('(line: string)','(line)').replace(/\n  useEffect$/,'');
  const positions=[];
  const context={carRef:{current:{track:{id:'a',title:'Song'}}},loadedTrackId:{current:'a'},metaKey:{current:''}, navigator:{mediaSession:{setPositionState:s=>positions.push(s.position)}},MediaMetadata:class{},phoneOnly:()=>false,vSwap:{current:false},el:()=>({duration:240,currentTime:149,paused:false}),isFinite};
  vm.createContext(context);vm.runInContext(`${script}\nthis.publish = pushMeta;`,context);context.publish('line');
  assert.deepEqual(positions,[149]);
});

function readablePublisher() {
  const source = fs.readFileSync('components/driver/DriverMusic.tsx', 'utf8');
  const match = source.match(/  const pushMeta = \(line: string\) => \{[\s\S]*?\n  };\n  useEffect/);
  const script = match[0].replace('(line: string)', '(line)').replace(/\n  useEffect$/, '');
  let current, writes = 0, readable = true, readError = false;
  const session = { setPositionState() {} };
  Object.defineProperty(session, 'metadata', {
    get() { if (readError) throw Error('metadata temporarily unavailable'); return readable ? current : undefined; },
    set(value) { current = value; writes++; },
  });
  const context = {
    carRef: { current: { track: { id: 'song', title: 'Song', artist: 'Singer' } } }, loadedTrackId: { current: 'song' },
    metaKey: { current: '' }, navigator: { mediaSession: session },
    MediaMetadata: class { constructor(value) { Object.assign(this, value); } },
    vSwap: { current: false }, el: () => ({ duration: 0, paused: false }),
  };
  vm.runInNewContext(script + '\nthis.publish = pushMeta;', context);
  return {
    publish: context.publish, writes: () => writes, title: () => current.title,
    overwrite(title) { current = { title }; }, unavailable() { readable = false; }, failRead() { readError = true; },
  };
}

test('an externally replaced vehicle title is repaired once even within the same lyric', () => {
  const s = readablePublisher(); s.publish('Current lyric');
  assert.equal(s.title(), '♪ Current lyric'); assert.equal(s.writes(), 1);
  s.overwrite('Song'); s.publish('Current lyric');
  assert.equal(s.title(), '♪ Current lyric'); assert.equal(s.writes(), 2);
  s.publish('Current lyric'); s.publish('Current lyric');
  assert.equal(s.writes(), 2, 'stable recovered metadata is still deduplicated');
});

for (const mode of ['unavailable', 'failRead']) test(`an ${mode} metadata getter cannot trigger continual same-line republishing`, () => {
  const s = readablePublisher(); s.publish('Current lyric'); s[mode]();
  s.publish('Current lyric'); s.publish('Current lyric');
  assert.equal(s.writes(), 1);
  s.publish('Next lyric'); assert.equal(s.writes(), 2, 'new lyrics still publish without relying on the getter');
});
