const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const css = fs.readFileSync('app/cabin/cabin.css', 'utf8');

test('phone route keeps its coloured lines while avoiding large SVG shadows', () => {
  assert.match(css, /html\.lite\s+\.cab\s+\.map\s+\.rt-glow\s*,\s*html\.lite\s+\.cab\s+\.map\s+\.rt-done\s*\{\s*filter\s*:\s*none\s*;?\s*\}/);
  assert.match(css, /\.cab\s+\.rt-glow\s*\{filter:drop-shadow/);
  assert.match(css, /\.cab\s+\.rt-done\s*\{filter:drop-shadow/);
});

test('phone route motion remains visible but redraws less often in normal and BOOST states', () => {
  assert.match(css, /html\.lite\s+\.cab\s+\.rt-flow\s*\{[^}]*animation-timing-function:\s*steps\(8\)[^}]*animation-duration:\s*2s/);
  assert.match(css, /html\.lite\s+\.cab\s+\.map\.boost\s+\.rt-flow\s*\{\s*animation-duration:\s*1s/);
  assert.match(css, /\.cab\s+\.rt-flow\s*\{stroke-dasharray:3 22;animation:cab-fw2 1s linear infinite\}/);
});
