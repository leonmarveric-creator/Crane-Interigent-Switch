const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function harness() {
  const source = fs.readFileSync('components/driver/DriverMusic.tsx', 'utf8');
  const start = source.indexOf('export function useMusicFull(');
  const end = source.indexOf('\nexport function MusicFull(', start);
  assert.ok(start >= 0 && end > start);
  const code = ts.transpileModule(source.slice(start, end).replace('export function', 'function') + '\nthis.hook = useMusicFull;', { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  const states = []; let cursor = 0; let mediaChange;
  const media = { matches: false, addEventListener: (_event, f) => { mediaChange = f; }, removeEventListener() {} };
  const context = {
    window: { matchMedia: () => media }, navigator: {}, document: {},
    useState(initial) { const index = cursor++; if (!(index in states)) states[index] = initial; return [states[index], value => { states[index] = value; }]; },
    useEffect(f, deps) { if (deps.length === 0 && !context.subscribed) { context.subscribed = true; f(); } },
  };
  vm.runInNewContext(code, context);
  return {
    render(cabinVisible, playing = true) { cursor = 0; return context.hook({ playing }, cabinVisible); },
    rotate(landscape) { media.matches = landscape; mediaChange(); },
  };
}

test('rotation cannot mount the music screen behind a visible phone cabin', () => {
  const h = harness(); h.render(true); h.rotate(true);
  assert.equal(h.render(true).open, false);
  assert.equal(h.render(false).open, true, 'auto fullscreen returns when the cabin is hidden');
});

test('manual music fullscreen remains available when no phone cabin is visible', () => {
  const h = harness(); const full = h.render(false, false); full.show();
  assert.equal(h.render(false, false).open, true);
  assert.equal(h.render(true, false).open, false, 'an already open screen is suspended while the cabin is visible');
  assert.equal(h.render(false, false).open, true, 'manual selection returns after leaving the cabin');
});

test('closing automatic fullscreen lasts until the next orientation change', () => {
  const h = harness(); h.render(false); h.rotate(true);
  const full = h.render(false); assert.equal(full.open, true); full.hide();
  assert.equal(h.render(false).open, false);
  h.rotate(false); assert.equal(h.render(false).open, false);
  h.rotate(true); assert.equal(h.render(false).open, true);
});

test('driver uses actual phone cabin visibility, including the manually hidden state', () => {
  const source = fs.readFileSync('components/driver/DriverApp.tsx', 'utf8');
  assert.match(source, /useMusicFull\(music,\s*cab\.phoneEng\s*&&\s*!cab\.phoneHide\)/);
});
