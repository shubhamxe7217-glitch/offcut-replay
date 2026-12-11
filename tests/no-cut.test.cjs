const test = require('node:test');
const assert = require('node:assert/strict');
const { optimize, findRemnant, validateSheet } = require('../engine.js');
const batch = require('../batch.js');

const ring = pairs => pairs.map(([x, y]) => ({ x, y }));
const box = (x, y, w, h) => ring([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]);
const part = (id, width, height, quantity = 1) => ({ id, name: id, width, height, quantity });
const noTurn = { allowRotation: false };

test('a part spanning an internal zone is unplaced, even with every corner on material', () => {
  const sheet = { width: 100, height: 60, holes: [box(35, 20, 30, 20)] };
  const demand = [part('bridge', 100, 60), part('side', 35, 60, 2), part('rail', 30, 20, 2)];
  const result = optimize(sheet, demand, noTurn);
  assert.deepEqual(result.unplaced, [{ id: 'bridge', name: 'bridge', quantity: 1 }]);
  assert.equal(result.sheetArea, 5400);
  assert.equal(result.usedArea, 5400);
  assert.equal(result.utilization, 100);
  for (const p of result.placements) {
    assert.ok(p.x + p.width <= 35 || p.x >= 65 || p.y + p.height <= 20 || p.y >= 40);
  }
  assert.equal(findRemnant(sheet, result.placements), null);
  assert.equal(optimize(sheet, [part('over', 35 + 1e-9, 60)], noTurn).placements.length, 0);
});

test('sloping and concave no-cut polygons preserve usable space inside their bounding boxes', () => {
  const shapes = [
    { hole: ring([[10, 10], [90, 10], [10, 90]]), square: 45, origin: 50 },
    { hole: ring([[10, 10], [90, 10], [90, 20], [20, 20], [20, 90], [10, 90]]), square: 80, origin: 20 },
  ];
  for (const { hole, square, origin } of shapes) {
    const sheet = { width: 100, height: 100, holes: [hole] };
    const result = optimize(sheet, [part('panel', square, square)]);
    assert.equal(result.placements.length, 1);
    const p = result.placements[0];
    if (square === 45) assert.ok(p.x + p.y >= 100);
    else assert.deepEqual([p.x, p.y], [origin, origin]);
    const remnant = findRemnant(sheet, []);
    assert.deepEqual(remnant, { x: origin, y: origin, width: 100 - origin, height: 100 - origin, area: (100 - origin) ** 2 });
    assert.deepEqual(optimize({ ...sheet, holes: [hole.toReversed()] }, [part('panel', square, square)]), result);
  }
});

test('recovery excludes multiple zones and reserves kerf against placed parts', () => {
  const sheet = { width: 120, height: 70, holes: [box(15, 2, 3, 65), box(94, 2, 6, 65)] };
  const placed = [{ x: 18, y: 0, width: 20, height: 70 }];
  assert.deepEqual(findRemnant(sheet, placed, 2), { x: 40, y: 0, width: 54, height: 70, area: 3780 });
  assert.equal(validateSheet(sheet).sheetArea, 120 * 70 - 9 * 65);
});

test('invalid geometry fails closed in validation, placement, recovery and batch', () => {
  const notched = ring([[0, 0], [10, 0], [10, 4], [6, 4], [6, 10], [0, 10]]);
  const invalid = [
    null, {}, [null], [[]], [ring([[0, 0], [1, 1], [2, 2]])],
    [ring([[1, 1], [8, 1], [3, 3], [5, 0.5]])],
    [ring([[1, 1], [3, 1], [2, 1], [1, 3]])],
    [ring([[1, 1], [1, NaN], [3, 3]])],
    [box(-2, -2, 1, 1)], [box(8, 6, 1, 1)], [box(0, 1, 2, 2)],
    [ring([[3, 6], [5, 8], [9, 2]])], // vertices inside but one edge bridges the notch
    [box(1, 1, 2, 2), box(3, 3, 2, 2)], [box(1, 1, 2, 2), box(2, 2, 2, 2)],
    [box(1, 1, 4, 4), box(2, 2, 1, 1)], [box(2, 2, 1, 1), box(1, 1, 4, 4)],
  ];
  for (const holes of invalid) {
    const sheet = { polygon: notched, holes };
    assert.throws(() => validateSheet(sheet), RangeError);
    assert.throws(() => optimize(sheet, []), RangeError);
    assert.throws(() => findRemnant(sheet, []), RangeError);
    assert.throws(() => batch.optimize([{ id: 'stock', rate: 0, sheet }], []), RangeError);
  }
});

test('equal-area stocks with different zone locations keep distinct batch fits', async () => {
  const stock = (id, x) => ({ id, rate: 1000, sheet: { width: 100, height: 50, holes: [box(x, 10, 10, 20)] } });
  const stocks = [stock('middle', 45), stock('near-edge', 5)];
  const demand = [part('panel', 65, 50, 2)];
  const result = batch.optimize(stocks, demand, noTurn);
  assert.deepEqual(await batch.optimizeAsync(stocks, demand, noTurn), result);
  for (const plan of [result.baseline, result.best]) {
    assert.equal(plan.sheetCount, 1);
    assert.equal(plan.sheets[0].stock.id, 'near-edge');
    assert.equal(plan.stockArea, 4800);
    assert.equal(plan.sheets[0].sheetArea, 4800);
    assert.equal(plan.value, 3.25);
    assert.deepEqual(plan.unplaced, [{ id: 'panel', name: 'panel', quantity: 1 }]);
  }
});
