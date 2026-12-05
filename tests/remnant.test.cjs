const test = require("node:test");
const assert = require("node:assert/strict");
const { optimize, findRemnant } = require("../engine.js");

const rect = (x, y, width, height) => ({ x, y, width, height });
const outline = pairs => ({ polygon: pairs.map(([x, y]) => ({ x, y })) });
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, a + " vs " + b);

function clearOf(a, b, gap) {
  return a.x + a.width + gap <= b.x + 1e-8 || b.x + b.width + gap <= a.x + 1e-8 ||
    a.y + a.height + gap <= b.y + 1e-8 || b.y + b.height + gap <= a.y + 1e-8;
}

test("keeps the sheet edges available, applies exactly one kerf to fitted pieces", () => {
  const sheet = { width: 120, height: 80 };
  assert.deepEqual(findRemnant(sheet, [], 6), { ...rect(0, 0, 120, 80), area: 9600 });
  const plan = optimize(sheet, [{ id: 1, width: 50, height: 80, quantity: 1 }], { kerf: 3.5, allowRotation: false });
  assert.deepEqual(findRemnant(sheet, plan.placements, 3.5), { ...rect(53.5, 0, 66.5, 80), area: 5320 });
  assert.equal(findRemnant(sheet, [rect(0, 0, 120, 80)], 0), null);
  assert.equal(findRemnant(sheet, [rect(2, 2, 116, 76)], 2), null);
});

test("recovers a part between two pieces while preserving clearance on both sides", () => {
  const sheet = { width: 100, height: 100 };
  const parts = [rect(0, 0, 35, 100), rect(65, 0, 35, 100)];
  assert.deepEqual(findRemnant(sheet, parts, 2), { ...rect(37, 0, 26, 100), area: 2600 });
  assert.deepEqual(findRemnant(sheet, parts.slice().reverse(), 2), findRemnant(sheet, parts, 2));
});

test("recovers rectangle from an offset concave sheet and keeps notch excluded", () => {
  const sheet = outline([[-50, 7], [100, 7], [100, 39], [-10, 39], [-10, 107], [-50, 107]]);
  const part = rect(-40, 7, 20, 22);
  const result = findRemnant(sheet, [part], 1);
  assert.deepEqual(result, { ...rect(-19, 7, 119, 32), area: 3808 });
});

test("optimizes an empty triangle and a slender slanted strip between vertex heights", () => {
  const triangle = outline([[0, 0], [100, 0], [0, 100]]);
  assert.deepEqual(findRemnant(triangle, [], 0), { ...rect(0, 0, 50, 50), area: 2500 });
  const strip = outline([[0, 0], [4, 0], [1004, 1000], [1000, 1000]]);
  const r = findRemnant(strip, [], 0);
  close(r.width, 2);
  close(r.height, 2);
  close(r.area, 4);
  assert.ok(r.x >= r.y + r.height - 1e-8 && r.x + r.width <= r.y + 4 + 1e-8);
});

test("never crosses an active obstacle or sloping side", () => {
  const sheet = outline([[0, 0], [100, 0], [75, 100], [0, 100]]);
  const parts = [rect(0, 80, 25, 20), rect(30, 32, 33, 30), rect(80, 0, 10, 12)];
  const r = findRemnant(sheet, parts, 2.3);
  assert.ok(r.area > 2000);
  assert.ok(r.x >= 0 && r.y >= 0 && r.y + r.height <= 100 + 1e-8);
  assert.ok(r.x + r.width <= 100 - (r.y + r.height) / 4 + 1e-8);
  for (const p of parts) assert.ok(clearOf(r, p, 2.3));
});

test("matches independent exhaustive integer rectangles on 50 small notched layouts", () => {
  const sheet = outline([[0, 0], [12, 0], [12, 5], [8, 5], [8, 10], [0, 10]]);
  const notch = rect(8, 5, 4, 5);
  let state = 8316;
  function random(limit) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor(state / 2 ** 32 * limit);
  }
  for (let n = 0; n < 50; n++) {
    const parts = Array.from({ length: 5 }, () => rect(random(7), random(8), 1 + random(2), 1 + random(2)));
    const kerf = random(2);
    let expected = 0;
    for (let y = 0; y < 10; y++) for (let x = 0; x < 12; x++) {
      for (let height = 1; height <= 10 - y; height++) for (let width = 1; width <= 12 - x; width++) {
        if (width * height <= expected) continue;
        const r = rect(x, y, width, height);
        if (clearOf(r, notch, 0) && parts.every(p => clearOf(r, p, kerf))) expected = width * height;
      }
    }
    const result = findRemnant(sheet, parts, kerf);
    assert.equal(result?.area ?? 0, expected);
    if (result) {
      assert.ok(clearOf(result, notch, 0) && parts.every(p => clearOf(result, p, kerf)));
      assert.ok(result.x >= 0 && result.y >= 0 && result.x + result.width <= 12 && result.y + result.height <= 10);
    }
  }
});

test("checks all blockers even when their combined event count exceeds the row budget", () => {
  const parts = Array.from({ length: 210 }, (_, i) => rect(i % 3 * 15, i * 2.23, 10, 1.05));
  const r = findRemnant({ width: 120, height: 500 }, parts, 0.17);
  assert.ok(r.area >= 39000);
  assert.ok(parts.every(p => clearOf(r, p, 0.17)));
});

test("rejects invalid clearances, outlines and placement geometry", () => {
  const sheet = { width: 100, height: 30 };
  assert.throws(() => findRemnant(sheet, [], -1), RangeError);
  assert.throws(() => findRemnant({ polygon: [] }, [], 0), RangeError);
  assert.throws(() => findRemnant(sheet, [rect(Infinity, 0, 10, 10)]), RangeError);
  assert.throws(() => findRemnant(sheet, [rect(0, 0, 0, 10)]), RangeError);
});
