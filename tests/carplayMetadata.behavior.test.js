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
  const context = { carRef: { current: { track: { id: 'a', title: 'Song', artist: 'Artist' } } }, metaKey: { current: '' }, navigator: { mediaSession: session }, MediaMetadata: class { constructor(value) { Object.assign(this, value); } }, phoneOnly: () => false };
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
