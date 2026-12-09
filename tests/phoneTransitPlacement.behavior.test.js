const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const postcss = require('postcss');

const source = fs.readFileSync('components/cabin/cabinTransit.ts', 'utf8');
const css = source.match(/s\.textContent = `([\s\S]*?)`;/)[1];
const tree = postcss.parse(css);

test('phone train button stays above the lyric hologram in both orientations', () => {
  const expected = { portrait: 20, landscape: 33 };
  for (const [orientation, viewportPercent] of Object.entries(expected)) {
    let rule;
    tree.walkAtRules('media', media => {
      if (media.params === `(orientation: ${orientation})`) {
        rule = media.nodes.find(node => node.selector === 'html.lite .trnBtn');
      }
    });
    assert.ok(rule, `phone ${orientation} needs its own placement`);
    const bottom = rule.nodes.find(node => node.prop === 'bottom')?.value;
    assert.equal(bottom, `calc(env(safe-area-inset-bottom,0px) + ${viewportPercent}vh + 16px)`);
    // The full-width hologram is at most 198 / 820 of the normal stage or
    // 198 / 640 of the wide stage; phones in portrait have a taller stage.
    assert.ok(viewportPercent / 100 > (orientation === 'portrait' ? 198 / 1180 : 198 / 640));
  }
});
