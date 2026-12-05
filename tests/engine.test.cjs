const test = require("node:test");
const assert = require("node:assert/strict");
const { optimize } = require("../engine.js");

function piece(id, width, height, quantity = 1) {
  return { id, name: id, width, height, quantity };
}

const noTurn = { allowRotation: false };

test("respects an exact kerf gap and accounts only for reused area", () => {
  const parts = [piece("panel", 50, 50, 3)];
  const result = optimize({ width: 103, height: 50 }, parts, { kerf: 3 });
  assert.deepEqual(result.placements.map(p => [p.x, p.y]), [[0, 0], [53, 0]]);
  assert.deepEqual(result.unplaced, [{ id: "panel", name: "panel", quantity: 1 }]);
  assert.equal(result.sheetArea, 5150);
  assert.equal(result.usedArea, 5000);
  assert.equal(result.utilization, 100 * 5000 / 5150);
  assert.equal(optimize({ width: 102.9, height: 50 }, parts, { kerf: 3 }).placements.length, 1);
});

test("rotation is reported in the original sheet frame and can be disabled", () => {
  const sheet = { width: 80, height: 40 };
  const parts = [piece("side", 40, 80)];
  assert.equal(optimize(sheet, parts, noTurn).placements.length, 0);
  assert.deepEqual(optimize(sheet, parts).placements[0], {
    id: "side", name: "side", x: 0, y: 0, width: 80, height: 40, rotated: true
  });
});

test("rejects a rectangle that bridges an indentation with all four corners on the sheet", () => {
  const polygon = [[0, 0], [30, 0], [30, 70], [70, 70], [70, 0], [100, 0], [100, 100], [0, 100]]
    .map(([x, y]) => ({ x, y }));
  const pieces = [piece("bridge", 100, 100), piece("strip", 30, 100, 2), piece("foot", 40, 30)];
  const result = optimize({ polygon }, pieces, noTurn);
  assert.equal(result.sheetArea, 7200);
  assert.equal(result.usedArea, 7200);
  assert.equal(result.utilization, 100);
  assert.deepEqual(result.unplaced, [{ id: "bridge", name: "bridge", quantity: 1 }]);
  assert.deepEqual(result.placements.map(p => [p.x, p.y]), [[0, 0], [70, 0], [30, 70]]);
  assert.deepEqual(optimize({ polygon: polygon.slice().reverse() }, pieces, noTurn), result);
});

test("checks sloping boundaries along the full height", () => {
  const polygon = [{ x: 10, y: 20 }, { x: 110, y: 20 }, { x: 10, y: 120 }];
  const result = optimize({ polygon }, [piece("large", 50.1, 50), piece("fits", 50, 50)], noTurn);
  assert.equal(result.placements.length, 1);
  assert.deepEqual(result.placements.map(p => [p.id, p.x, p.y]), [["fits", 10, 20]]);
  assert.equal(result.usedArea, 2500);
  assert.equal(result.sheetArea, 5000);
});

test("estimates utilization from only the placed requests", () => {
  const result = optimize({ width: 100, height: 100 }, [piece("big", 100, 80), piece("square", 50, 50, 4)]);
  assert.equal(result.usedArea, 10000);
  assert.equal(result.placements.length, 4);
  assert.deepEqual(result.unplaced, [{ id: "big", name: "big", quantity: 1 }]);
});

test("empty lists and invalid inputs are explicit", () => {
  const sheet = { width: 100, height: 100 };
  assert.deepEqual(optimize(sheet, []), { placements: [], unplaced: [], usedArea: 0, sheetArea: 10000, utilization: 0 });
  assert.throws(() => optimize(sheet, [piece("zero", 0, 10)]), RangeError);
  assert.throws(() => optimize(sheet, [piece("fraction", 10, 10, 1.5)]), RangeError);
  assert.throws(() => optimize(sheet, [], { kerf: -1 }), RangeError);
  assert.throws(() => optimize({ polygon: [] }, []), RangeError);
});

test("handles nearly level contour vertices from image coordinates", () => {
  const polygon = Array.from({ length: 72 }, (_, i) => ({
    x: 300 + 300 * Math.cos(i * Math.PI / 36), y: 250 + 245 * Math.sin(i * Math.PI / 36)
  }));
  const result = optimize({ polygon }, [piece("panel", 250, 200)]);
  assert.equal(result.placements.length, 1);
});

test("mixed requests stay inside a concave sheet and keep their pairwise clearance", () => {
  const polygon = [[0, 0], [280, 0], [250, 180], [180, 180], [180, 110], [100, 110], [100, 180], [0, 180]]
    .map(([x, y]) => ({ x, y }));
  const parts = [piece("shelf", 75, 50, 4), piece("side", 42, 70, 5), piece("tag", 30, 18, 20)];
  const kerf = 2.5;
  const result = optimize({ polygon }, parts, { kerf });
  assert.ok(result.placements.length > 12);
  for (const [i, p] of result.placements.entries()) {
    const right = p.x + p.width;
    const bottom = p.y + p.height;
    assert.ok(p.x >= 0 && p.y >= 0 && bottom <= 180 + 1e-7);
    assert.ok(right <= 280 - bottom / 6 + 1e-7);
    assert.ok(right <= 100 + 1e-7 || p.x >= 180 - 1e-7 || bottom <= 110 + 1e-7);
    for (const other of result.placements.slice(0, i)) {
      assert.ok(right + kerf <= other.x + 1e-7 || other.x + other.width + kerf <= p.x + 1e-7 ||
                bottom + kerf <= other.y + 1e-7 || other.y + other.height + kerf <= p.y + 1e-7);
    }
  }
  for (const part of parts) {
    const placed = result.placements.filter(p => p.id === part.id).length;
    const missing = result.unplaced.find(p => p.id === part.id)?.quantity || 0;
    assert.equal(placed + missing, part.quantity);
  }
});
