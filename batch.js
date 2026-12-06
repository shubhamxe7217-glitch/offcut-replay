/* Compare complete cutting plans across interchangeable, same-material stocks. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./engine.js'));
  else root.OffcutBatch = factory(root.OffcutEngine);
})(globalThis, function (engine) {
  'use strict';

  function difference(a, b) {
    // Equivalent areas may be accumulated in different orders.
    return Math.abs(a - b) <= 16 * Number.EPSILON * Math.max(Math.abs(a), Math.abs(b)) ? 0 : a - b;
  }

  function better(candidate, incumbent) {
    const byArea = difference(candidate.usedArea, incumbent.usedArea);
    if (byArea) return byArea > 0;
    if (candidate.fitCount !== incumbent.fitCount) return candidate.fitCount > incumbent.fitCount;
    if (candidate.sheetCount !== incumbent.sheetCount) return candidate.sheetCount < incumbent.sheetCount;
    return difference(candidate.stockArea, incumbent.stockArea) < 0;
  }

  function readPieces(pieces) {
    if (!Array.isArray(pieces)) throw new TypeError('Provide a list of requested pieces.');
    const ids = new Set();
    let copies = 0;
    return pieces.map((piece, index) => {
      const { id = index, name = 'Piece' } = piece;
      const width = Number(piece.width), height = Number(piece.height);
      const quantity = Number(piece.quantity ?? 1);
      if (ids.has(id)) throw new RangeError('Each piece type needs a unique ID.');
      if (![width, height].every(n => Number.isFinite(n) && n > 0) || !Number.isFinite(width * height)) {
        throw new RangeError('Piece dimensions must be positive and finite.');
      }
      if (!Number.isSafeInteger(quantity) || quantity < 0) throw new RangeError('Quantities must be nonnegative whole numbers.');
      copies += quantity;
      if (copies > 100) throw new RangeError('A batch can request up to 100 individual pieces.');
      ids.add(id);
      return { id, name, width, height, quantity, grainLocked: piece.grainLocked === true };
    });
  }

  function readStocks(stocks) {
    if (!Array.isArray(stocks) || stocks.length > 8) throw new RangeError('Choose up to 8 stocks for a batch.');
    const ids = new Set(), materials = new Set(), shapes = new Map();
    return stocks.map((stock, index) => {
      if (stock.id == null || ids.has(stock.id)) throw new RangeError('Each stock item needs a unique ID.');
      ids.add(stock.id);
      const material = stock.material ?? stock.sheet?.material;
      if (material) materials.add(String(material).trim().toLowerCase());
      if (materials.size > 1) throw new RangeError('Use one material per batch.');
      const rate = Number(stock.rate);
      if (!Number.isFinite(rate) || rate < 0) throw new RangeError('Every stock needs a nonnegative material rate.');
      if (!stock.sheet) throw new RangeError('Every stock needs a measured sheet.');
      const { width, height, polygon } = stock.sheet;
      const key = JSON.stringify(polygon ? polygon.map(p => [p.x, p.y]) : [[0, 0], [width, 0], [width, height], [0, height]]);
      if (!shapes.has(key)) {
        // Use the same polygon validation and area as the placement engine.
        const area = engine.optimize(stock.sheet, []).sheetArea;
        if (!Number.isFinite(area)) throw new RangeError('Stock area must be finite.');
        shapes.set(key, { shapeId: shapes.size, area });
      }
      return { index, stock, rate, ...shapes.get(key) };
    });
  }

  function stockOrders(inventory, copies) {
    const indices = inventory.map(row => row.index);
    const orders = new Map();
    function add(order) { orders.set(order.join(','), order); }
    add(indices);
    if (!copies) return [indices];
    if (indices.length < 4 || (indices.length === 4 && copies <= 48)) {
      function permute(prefix, rest) {
        if (!rest.length) { add(prefix); return; }
        rest.forEach((i, position) => permute([...prefix, i], rest.filter((_, k) => k !== position)));
      }
      permute([], indices);
      return [...orders.values()];
    }

    // Try each stock in first position and use different small/large-stock
    // preferences for the suffix. Keep the search affordable for a full cut list.
    const smallFirst = [...indices].sort((i, j) => inventory[i].area - inventory[j].area || i - j);
    const largeFirst = [...smallFirst].reverse();
    add(smallFirst);
    add(largeFirst);
    add([...indices].reverse());
    for (const first of indices) add([first, ...smallFirst.filter(i => i !== first)]);
    for (const first of smallFirst) add([first, ...largeFirst.filter(i => i !== first)]);
    return [...orders.values()].slice(0, 12);
  }

  // Both entry points drive this generator. After every stock, callers running
  // on the UI thread can yield before starting another single-sheet search.
  function* search(stocks, pieces, options, onProgress) {
    const groups = readPieces(pieces);
    const inventory = readStocks(stocks);
    const kerf = Number(options.kerf ?? 0);
    if (!Number.isFinite(kerf) || kerf < 0) throw new RangeError('Kerf must be nonnegative and finite.');
    const requested = groups.map(p => p.quantity);
    const copies = requested.reduce((sum, quantity) => sum + quantity, 0);
    const rotate = options.allowRotation !== false && groups.some(p => p.quantity && p.width !== p.height);
    const orders = stockOrders(inventory, copies);
    const byId = new Map(groups.map((p, i) => [p.id, i]));
    const cache = new Map();
    function fit(row, remaining, allowRotation) {
      const turn = allowRotation && groups.some((p, i) => remaining[i] && p.width !== p.height);
      const key = row.shapeId + '|' + Number(turn) + '|' + remaining.join(',');
      if (!cache.has(key)) {
        const demand = groups.flatMap((p, i) => remaining[i] ? [{ ...p, quantity: remaining[i] }] : []);
        const plan = engine.optimize(row.stock.sheet, demand, { kerf, allowRotation: turn });
        const left = Array(groups.length).fill(0);
        for (const item of plan.unplaced) left[byId.get(item.id)] = item.quantity;
        cache.set(key, { placements: plan.placements, usedArea: plan.usedArea, left });
      }
      return cache.get(key);
    }

    let best, baseline, completed = 0;
    for (const order of orders) {
      const sheets = [];
      let remaining = requested, stockArea = 0, value = 0;
      for (const i of order) {
        if (!remaining.some(n => n > 0)) break;
        const row = inventory[i], placement = fit(row, remaining, rotate);
        if (placement.placements.length) {
          sheets.push({ stock: row.stock, placements: placement.placements, usedArea: placement.usedArea, sheetArea: row.area });
          stockArea += row.area;
          value += placement.usedArea * row.rate / 1e6;
        }
        remaining = placement.left;
        yield;
      }
      const unplaced = [];
      let usedArea = 0, fitCount = 0;
      groups.forEach((piece, i) => {
        const fitted = piece.quantity - remaining[i];
        usedArea += fitted * piece.width * piece.height;
        fitCount += fitted;
        if (remaining[i]) unplaced.push({ id: piece.id, name: piece.name, quantity: remaining[i] });
      });
      const scenario = { sheets, unplaced, usedArea, fitCount, sheetCount: sheets.length, stockArea, value };
      if (!baseline) baseline = scenario;
      if (!best || better(scenario, best)) best = scenario;
      completed++;
      if (onProgress) onProgress(completed, orders.length);
    }
    return { best, baseline, trials: completed };
  }

  function optimize(stocks, pieces, options = {}, onProgress) {
    const steps = search(stocks, pieces, options, onProgress);
    let step = steps.next();
    while (!step.done) step = steps.next();
    return step.value;
  }

  async function optimizeAsync(stocks, pieces, options = {}, onProgress) {
    const steps = search(stocks, pieces, options, onProgress);
    let deadline = performance.now() + 12;
    let step = steps.next();
    while (!step.done) {
      if (performance.now() >= deadline) {
        await new Promise(resolve => setTimeout(resolve, 0));
        deadline = performance.now() + 12;
      }
      step = steps.next();
    }
    return step.value;
  }
  return { optimize, optimizeAsync };
});
