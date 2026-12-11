const test = require("node:test");
const assert = require("node:assert/strict");
const { findPaper } = require("../reference");
const outline = [
  { x: 12, y: 10 },
  { x: 188, y: 10 },
  { x: 188, y: 150 },
  { x: 12, y: 150 },
];
function fixture(rects) {
  const width = 200,
    height = 160,
    data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const white = rects.some(
        ([l, t, r, b]) => x >= l && x < r && y >= t && y < b,
      );
      data.set(
        white ? [248, 244, 235, 255] : [175, 130, 80, 255],
        4 * (y * width + x),
      );
    }
  return { width, height, data };
}
test("finds a light rectangle within stock and orders corners for perspective", () => {
  const result = findPaper(fixture([[45, 25, 105, 111]]), outline);
  assert.equal(result.preset, "portrait");
  assert.deepEqual(result.corners, [
    { x: 45.5, y: 25.5 },
    { x: 104.5, y: 25.5 },
    { x: 104.5, y: 110.5 },
    { x: 45.5, y: 110.5 },
  ]);
});
test("ignores white background, a strip and an area crossing the sheet boundary", () => {
  assert.equal(
    findPaper(
      fixture([
        [0, 0, 200, 7],
        [25, 90, 170, 101],
        [3, 15, 40, 60],
      ]),
      outline,
    ),
    null,
  );
});
