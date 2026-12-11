const test = require("node:test");
const assert = require("node:assert/strict");
const { calibration, rectify } = require("../perspective.js");

// Independent forward camera with two perspective terms. Test points extend well outside the reference.
function camera({ x, y }) {
  const z = 1 + x * 0.00055 + y * 0.0009;
  return {
    x: (80 + 1.38 * x + 0.17 * y) / z,
    y: (65 + 0.12 * x + 1.16 * y) / z,
  };
}
const reference = [
  [0, 0],
  [210, 0],
  [210, 297],
  [0, 297],
].map(([x, y]) => camera({ x, y }));
const close = (n, expected) =>
  assert.ok(Math.abs(n - expected) < 1e-7, n + " vs " + expected);
test("rectifies an oblique A4 reference and an independent notched sheet", () => {
  const world = [
    [-50, -30],
    [550, -30],
    [550, 220],
    [350, 220],
    [350, 370],
    [-50, 370],
  ];
  const pixels = world.map(([x, y]) => camera({ x, y }));
  const { sheet, origin, transform } = rectify(pixels, reference, 210, 297);
  close(sheet.width, 600);
  close(sheet.height, 400);
  close(origin.x, -50);
  close(origin.y, -30);
  for (const [i, [x, y]] of world.entries()) {
    close(sheet.polygon[i].x, x + 50);
    close(sheet.polygon[i].y, y + 30);
    const source = transform.toImage({ x, y });
    close(source.x, pixels[i].x);
    close(source.y, pixels[i].y);
  }
});
test("affine camera reduces to two-axis scale and translation", () => {
  const map = calibration(
    [
      { x: 40, y: 20 },
      { x: 240, y: 20 },
      { x: 240, y: 140 },
      { x: 40, y: 140 },
    ],
    100,
    60,
  );
  const p = map.toMetric({ x: 140, y: 80 });
  close(p.x, 50);
  close(p.y, 30);
});
test("rejects crossed, tiny and near-collinear reference corners", () => {
  assert.throws(
    () =>
      calibration(
        [reference[0], reference[2], reference[1], reference[3]],
        210,
        297,
      ),
    /clockwise/,
  );
  assert.throws(
    () =>
      calibration(
        [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
          { x: 1, y: 1 },
          { x: 0, y: 1 },
        ],
        10,
        10,
      ),
    /small/,
  );
  assert.throws(
    () =>
      calibration(
        [
          { x: 0, y: 0 },
          { x: 400, y: 0 },
          { x: 400, y: 0.01 },
          { x: 0, y: 0.01 },
        ],
        10,
        10,
      ),
    /corners|clockwise/,
  );
  assert.throws(() => calibration(reference, 0, 297), /physical/);
});
test("rejects an outline that crosses the perspective horizon", () => {
  const trapezoid = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 75, y: 100 },
    { x: 25, y: 100 },
  ];
  assert.throws(
    () =>
      rectify(
        [
          { x: 0, y: 0 },
          { x: 50, y: 0 },
          { x: 50, y: 240 },
        ],
        trapezoid,
        100,
        100,
      ),
    /plane|horizon/,
  );
});
