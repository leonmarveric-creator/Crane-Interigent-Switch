const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const postcss = require('postcss');

test('phone HUD suppresses the original speech panel nested in its display-contents host', () => {
  const app = fs.readFileSync('components/cabin/CabinApp.tsx', 'utf8');
  const markup = fs.readFileSync('components/cabin/cabinMarkup.ts', 'utf8');
  assert.match(app, /<div ref=\{host\} style=\{\{ display: "contents" \}\}/);
  assert.match(markup, /class="aiP" id="aiP"/);
  const css = postcss.parse(fs.readFileSync('app/cabin/cabin.css', 'utf8'));
  let hidesNestedOriginal = false;
  css.walkRules(rule => {
    const selectors = rule.selector.split(',').map(s => s.trim());
    if (selectors.includes('.cab .stage.phone-hud .aiP')) {
      hidesNestedOriginal ||= rule.nodes.some(node => node.prop === 'display' && node.value === 'none' && node.important);
    }
  });
  assert.equal(hidesNestedOriginal, true, 'phone HUD must hide the nested original speech panel');
});
