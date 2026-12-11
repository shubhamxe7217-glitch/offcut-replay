const test = require('node:test');
const assert = require('node:assert/strict');
const { detectOutline, detectStock, isSimple, measure, measurePerspective } = require('../photo.js');
const { calibration, rectify } = require('../perspective.js');

function frame(material, width = 60, height = 50) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const gray = 215 + ((x + y) % 10);
      data.set(material(x, y) ? [143, 84, 34, 255] : [gray, gray, gray, 255], (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

const points = list => list.map(([x, y]) => ({ x, y }));
const lShape = (x, y) => x >= 5 && x < 45 && y >= 5 && y < 35 && (x < 22 || y < 15);

test('isolates the largest material while retaining the concavity', () => {
  const polygon = detectOutline(frame((x, y) => lShape(x, y) || (x > 50 && x < 55 && y > 2 && y < 6)));
  assert.deepEqual(polygon, points([[5, 5], [45, 5], [45, 15], [22, 15], [22, 35], [5, 35]]));
});

test('avoids filling detected internal holes', () => {
  const image = frame((x, y) => lShape(x, y) && !(x > 9 && x < 15 && y > 15 && y < 21));
  const { polygon, holes } = detectStock(image);
  assert.deepEqual(polygon, points([[5, 5], [45, 5], [45, 15], [22, 15], [22, 35], [5, 35]]));
  assert.deepEqual(holes, [points([[10, 16], [15, 16], [15, 21], [10, 21]])]);
  assert.throws(() => detectOutline(image), /hole-free/);
});

test('retains a small detected edge notch and interior gap', () => {
  const stock = detectStock(frame((x, y) => lShape(x, y) && !(x === 10 && (y === 5 || y === 10))));
  assert.equal(stock.polygon.length, 10);
  assert.deepEqual(stock.holes, [points([[10, 10], [11, 10], [11, 11], [10, 11]])]);
});

test('rejects a noisy mask when its exclusions exceed the safe tracing limit', () => {
  const image = frame((x, y) => lShape(x, y) && !(x % 3 === 0 && y % 3 === 0 && y > 6));
  assert.throws(() => detectStock(image), /More than 32 possible gaps/);
});

test('requires a visible edge and rejects empty scenes', () => {
  assert.throws(() => detectOutline(frame(() => false)), /No clear sheet/);
  assert.throws(() => detectOutline(frame((x, y) => x < 12 && y > 13 && y < 35)), /photo edge/);
});

test('converts known distances and keeps an origin-relative polygon', () => {
  const outline = detectOutline(frame(lShape));
  const sheet = measure(outline, points([[1, 1], [4, 5]]), 20);
  assert.equal(sheet.width, 160);
  assert.equal(sheet.height, 120);
  assert.deepEqual(sheet.polygon[3], { x: 68, y: 40 });
});

test('aligns the measured sheet to its reference edge when requested', () => {
  const outline = points([[140, 80], [500, 560], [180, 800], [-180, 320]]);
  const sheet = measure(outline, outline.slice(0, 2), 600, true);
  assert.deepEqual(sheet, {
    width: 600, height: 400,
    polygon: points([[0, 0], [600, 0], [600, 400], [0, 400]])
  });
});

test('maps exclusion zones with the outline under both calibration methods', () => {
  const outline = points([[20, 10], [90, 10], [90, 60], [20, 60]]);
  const hole = points([[30, 20], [40, 20], [40, 30], [30, 30]]);
  const expected = points([[20, 20], [40, 20], [40, 40], [20, 40]]);
  assert.deepEqual(measure(outline, outline.slice(0, 2), 140, false, [hole]).holes, [expected]);
  const rotate = p => ({ x: 200 + (3 * p.x - 4 * p.y) / 5, y: 40 + (4 * p.x + 3 * p.y) / 5 });
  const rotated = outline.map(rotate);
  const aligned = measure(rotated, rotated.slice(0, 2), 140, true, [hole.map(rotate)]);

  const corners = points([[140, 20], [450, 65], [390, 285], [105, 330]]);
  const project = calibration(corners, 80, 60).toImage;
  const scaled = p => project({ x: p.x * 2, y: p.y * 2 });
  const corrected = measurePerspective(rectify, outline.map(scaled), corners, 80, 60, [hole.map(scaled)]);
  for (const [i, p] of expected.entries()) {
    for (const measured of [aligned.holes[0][i], corrected.sheet.holes[0][i]]) {
      assert.ok(Math.abs(measured.x - p.x) < 1e-8 && Math.abs(measured.y - p.y) < 1e-8);
    }
  }
});

test('blocks incomplete, intersecting, nested, and edge-crossing exclusion zones', () => {
  const outline = points([[0, 0], [40, 0], [40, 12], [16, 12], [16, 30], [0, 30]]);
  const ref = outline.slice(0, 2);
  const hole = points([[2, 2], [10, 2], [10, 10], [2, 10]]);
  assert.throws(() => measure(outline, ref, 40, false, [hole.slice(0, 2)]), /closed shape/);
  assert.throws(() => measure(outline, ref, 40, false, [hole, points([[5, 5], [6, 5], [6, 6], [5, 6]])]), /overlaps/);
  assert.throws(() => measure(outline, ref, 40, false, [hole, points([[10, 4], [13, 4], [13, 8], [10, 8]])]), /touches/);
  assert.throws(() => measure(outline, ref, 40, false, [points([[12, 25], [30, 8], [13, 10]])]), /strictly inside/);
});

test('rejects self-intersections, folded edges and invalid references', () => {
  assert.equal(isSimple(points([[0, 0], [10, 0], [5, 0], [5, 8]])), false);
  assert.equal(isSimple(points([[0, 0], [10, 10], [10, 0], [0, 8]])), false);
  assert.throws(() => measure(points([[0, 0], [5, 0], [0, 5]]), points([[1, 1], [1, 1]]), 2), /distinct/);
  assert.throws(() => measure(points([[0, 0], [5, 0], [0, 5]]), points([[1, 1], [4, 5]]), 0), /positive/);
});
