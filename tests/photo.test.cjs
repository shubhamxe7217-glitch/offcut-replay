const test = require('node:test');
const assert = require('node:assert/strict');
const { detectOutline, isSimple, measure } = require('../photo.js');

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
  assert.throws(() => detectOutline(frame((x, y) => lShape(x, y) && !(x > 9 && x < 15 && y > 15 && y < 21))), /hole-free/);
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

test('rejects self-intersections, folded edges and invalid references', () => {
  assert.equal(isSimple(points([[0, 0], [10, 0], [5, 0], [5, 8]])), false);
  assert.equal(isSimple(points([[0, 0], [10, 10], [10, 0], [0, 8]])), false);
  assert.throws(() => measure(points([[0, 0], [5, 0], [0, 5]]), points([[1, 1], [1, 1]]), 2), /distinct/);
  assert.throws(() => measure(points([[0, 0], [5, 0], [0, 5]]), points([[1, 1], [4, 5]]), 0), /positive/);
});
