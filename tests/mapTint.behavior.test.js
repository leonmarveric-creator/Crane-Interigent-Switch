const assert = require("node:assert/strict");
const test = require("node:test");

const input = [0, 0, 0, 255, 255, 255, 255, 99, 34, 123, 231, 17, 200, 72, 17, 0, 128, 128, 128, 220];

test("map tint preserves the existing colors and alpha for every map style", async () => {
  const { cssFx, TINT } = await import("../lib/cabinTint.ts");
  const expected = {
    dark: [224, 224, 224, 255, 0, 0, 0, 99, 0, 82, 255, 17, 255, 65, 0, 0, 54, 54, 54, 220],
    photo: [0, 0, 0, 255, 216, 216, 216, 99, 10, 100, 210, 17, 181, 50, 0, 0, 103, 103, 103, 220],
    dh: [0, 0, 0, 255, 54, 90, 132, 99, 0, 0, 0, 17, 0, 0, 0, 0, 0, 0, 0, 220],
  };
  for (const [style, filter] of Object.entries(TINT)) {
    const pixels = new Uint8ClampedArray(input);
    cssFx(filter)(pixels);
    assert.deepEqual([...pixels], expected[style], style);
  }
});

test("hue rotation coefficients are calculated once per filter, not once per pixel", async () => {
  const { cssFx } = await import("../lib/cabinTint.ts");
  const originalCos = Math.cos;
  let calls = 0;
  Math.cos = (...args) => { calls++; return originalCos(...args); };
  try {
    const apply = cssFx("hue-rotate(190deg) saturate(2.2)");
    apply(new Uint8ClampedArray(4 * 100));
    apply(new Uint8ClampedArray(4 * 100));
    assert.equal(calls, 1);
  } finally {
    Math.cos = originalCos;
  }
});
