const test = require('node:test');
const assert = require('node:assert/strict');
const single = require('../engine.js');
const { optimize, optimizeAsync } = require('../batch.js');

const stock = (id, width, height, rate = 850) => ({ id, name: 'Stock ' + id, material: 'Plywood', sheet: { width, height }, rate });
const part = (id, width, height, quantity) => ({ id, name: 'Part ' + id, width, height, quantity });

test('a matched-settings stock-order comparison recovers all three outstanding shelf rails', () => {
  const sheets = [[530, 230], [505, 225], [420, 225], [355, 185], [350, 180]].map(([w, h], i) => stock(i, w, h));
  const pieces = [part('rail', 500, 90, 4), part('side', 105, 65, 10), part('divider', 100, 65, 7), part('end', 80, 60, 6)];
  const progress = [];
  const { baseline, best, trials } = optimize(sheets, pieces, { kerf: 2, allowRotation: true }, (done, total) => progress.push([done, total]));
  assert.equal(baseline.fitCount, 24);
  assert.equal(baseline.usedArea, 187550);
  assert.deepEqual(baseline.unplaced, [{ id: 'rail', name: 'Part rail', quantity: 3 }]);
  assert.equal(best.fitCount, 27);
  assert.deepEqual(best.unplaced, []);
  assert.equal(best.usedArea, 322550);
  assert.equal(best.sheetCount, 5);
  assert.ok(Math.abs(best.value - baseline.value - 114.75) < 1e-8);
  assert.equal(trials, 10);
  assert.deepEqual(progress, Array.from({ length: trials }, (_, i) => [i + 1, trials]));
});

test('applies the chosen rotation setting to the input-order baseline and to the search', () => {
  const sheets = [stock('thin', 45, 18)];
  const pieces = [part('strip', 18, 45, 2)];
  for (const allowRotation of [false, true]) {
    const options = { kerf: 2, allowRotation };
    const expected = single.optimize(sheets[0].sheet, pieces, options);
    const { baseline, best, trials } = optimize(sheets, pieces, options);
    assert.equal(trials, 1);
    assert.deepEqual(baseline.unplaced, expected.unplaced);
    assert.deepEqual(best, baseline);
    assert.deepEqual(baseline.sheets.flatMap(s => s.placements), expected.placements);
  }
});

test('conserves copies, original dimensions, polygon containment, kerf and stock-specific value', () => {
  const sheets = [stock('L', 96, 80, 410), stock('R', 87, 49, 720), stock('T', 25, 20, 90)];
  sheets[0].sheet.polygon = [[0, 0], [96, 0], [96, 31], [42, 31], [42, 80], [0, 80]].map(([x, y]) => ({ x, y }));
  const pieces = [part('A', 22, 43, 8), part('B', 27, 18, 5), part('C', 10, 22, 5), part('oversize', 1000, 2000, 2)];
  const before = JSON.stringify([sheets, pieces]);
  const inputs = new Map(pieces.map(p => [p.id, p]));
  const { best, baseline, trials } = optimize(sheets, pieces, { kerf: 2, allowRotation: true });
  assert.equal(trials, 6);
  assert.equal(JSON.stringify([sheets, pieces]), before);
  for (const plan of [best, baseline]) {
    const counts = new Map(pieces.map(p => [p.id, 0]));
    const opened = new Set();
    let expectedValue = 0, area = 0, purchasedArea = 0;
    for (const { stock, placements, sheetArea, usedArea } of plan.sheets) {
      assert.ok(placements.length > 0 && !opened.has(stock.id));
      opened.add(stock.id);
      assert.equal(sheetArea, stock.id === 'L' ? 96 * 31 + 42 * 49 : stock.sheet.width * stock.sheet.height);
      purchasedArea += sheetArea;
      let localArea = 0;
      placements.forEach((p, i) => {
        const requested = inputs.get(p.id);
        assert.deepEqual([p.width, p.height], p.rotated ? [requested.height, requested.width] : [requested.width, requested.height]);
        assert.ok(p.x >= 0 && p.y >= 0 && p.x + p.width <= stock.sheet.width && p.y + p.height <= stock.sheet.height);
        if (stock.id === 'L') assert.ok(p.x + p.width <= 42 || p.y + p.height <= 31);
        for (const other of placements.slice(0, i)) {
          assert.ok(p.x + p.width + 2 <= other.x || other.x + other.width + 2 <= p.x ||
            p.y + p.height + 2 <= other.y || other.y + other.height + 2 <= p.y);
        }
        counts.set(p.id, counts.get(p.id) + 1);
        localArea += p.width * p.height;
      });
      assert.equal(usedArea, localArea);
      area += usedArea;
      expectedValue += usedArea / 1e6 * stock.rate;
    }
    assert.equal(plan.fitCount, [...counts.values()].reduce((a, b) => a + b, 0));
    for (const p of plan.unplaced) counts.set(p.id, counts.get(p.id) + p.quantity);
    for (const p of pieces) assert.equal(counts.get(p.id), p.quantity);
    assert.equal(plan.sheetCount, opened.size);
    assert.equal(plan.usedArea, area);
    assert.equal(plan.stockArea, purchasedArea);
    assert.ok(Math.abs(plan.value - expectedValue) < 1e-10);
  }
});

test('breaks equal-coverage ties using opened sheet count and then total opened area', () => {
  const sheets = [stock('A', 40, 30), stock('B', 40, 30), stock('large', 98, 30), stock('just-enough', 82, 30)];
  const result = optimize(sheets, [part('side', 40, 30, 2)], { kerf: 2 });
  assert.equal(result.baseline.sheetCount, 2);
  assert.equal(result.best.sheetCount, 1);
  assert.equal(result.best.sheets[0].stock.id, 'just-enough');
  assert.equal(result.best.stockArea, 82 * 30);
  assert.equal(result.trials, 24);
});

test('prefers larger fitted area even if fewer parts fit, then prefers more parts on equal area', () => {
  const scenarios = [
    { stocks: [[7, 7], [3, 5], [6, 7]], parts: [[5, 1, 4], [6, 2, 5], [2, 3, 5]], scores: [86, 12, 92, 11] },
    { stocks: [[9, 6], [7, 7], [3, 3]], parts: [[4, 3, 5], [4, 2, 4], [2, 3, 5]], scores: [94, 10, 94, 11] },
  ];
  for (const item of scenarios) {
    const sheets = item.stocks.map(([w, h], i) => stock(i, w, h));
    const pieces = item.parts.map(([w, h, q], i) => part(i, w, h, q));
    const { best, baseline } = optimize(sheets, pieces, { kerf: 0, allowRotation: false });
    assert.deepEqual([baseline.usedArea, baseline.fitCount, best.usedArea, best.fitCount], item.scores);
  }
});

test('empty inventory preserves the whole demand and empty demand opens no stock', () => {
  const empty = optimize([], [part('A', 20, 10, 2)]);
  assert.deepEqual(empty.best.unplaced, [{ id: 'A', name: 'Part A', quantity: 2 }]);
  assert.deepEqual(empty.best.sheets, []);
  assert.equal(empty.best.value, 0);
  const { best } = optimize([stock('A', 100, 50)], []);
  assert.deepEqual(best.unplaced, []);
  assert.equal(best.stockArea, 0);
});

test('shares geometry work between equivalent physical stocks and repeated remaining requests', t => {
  const instrumented = t.mock.method(single, 'optimize');
  const sheets = [stock('A', 20, 20), stock('B', 20, 20)];
  const { best, trials } = optimize(sheets, [part('square', 20, 20, 2)]);
  assert.equal(trials, 2);
  assert.equal(best.sheetCount, 2);
  const realFits = instrumented.mock.calls.filter(call => call.arguments[1].length);
  assert.deepEqual(realFits.map(call => call.arguments[1][0].quantity), [2, 1]);
});

test('bounds larger jobs, rejects ambiguous demand and matches the asynchronous fallback', async () => {
  const sheets = Array.from({ length: 8 }, (_, i) => stock(i, 35 + i, 35 + i));
  const pieces = [part('square', 20, 20, 100)];
  const sync = optimize(sheets, pieces, { kerf: 2 });
  assert.ok(sync.trials <= 12);
  const counts = [];
  const asyncResult = await optimizeAsync(sheets, pieces, { kerf: 2 }, n => counts.push(n));
  assert.deepEqual(asyncResult, sync);
  assert.equal(counts.length, sync.trials);
  assert.throws(() => optimize(sheets, [part('A', 1, 1, 101)]), /100/);
  assert.throws(() => optimize([...sheets, stock(9, 10, 10)], []), /8 stocks/);
  assert.throws(() => optimize(sheets, [pieces[0], pieces[0]]), /unique ID/);
  assert.throws(() => optimize([sheets[0], sheets[0]], []), /unique ID/);
  assert.throws(() => optimize([sheets[0], { ...sheets[1], material: 'Plastic' }], []), /one material/);
});
