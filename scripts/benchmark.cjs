/* Reproduce the synthetic stock-order comparison with node scripts/benchmark.cjs. */
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const batch = require("../batch.js");
const engine = require("../engine.js");

const SEED = 20261206;
const JOBS = 30;
const DIMENSION_STEP = 5; // Generated cut sizes are multiples of five millimetres.
const partFamilies = [
  ["Back panel", 165, 325, 130, 235],
  ["Shelf", 165, 325, 75, 150],
  ["Side panel", 125, 250, 85, 175],
  ["Divider", 95, 240, 55, 125],
  ["Brace", 125, 265, 40, 80],
  ["Base plate", 140, 290, 105, 200]
];
const materialNames = ["Cardboard", "Plywood", "Plastic"];

// Fixtures are generated completely before any solver runs. This 32-bit LCG,
// its seed and the ranges above define the workload independently of the results.
function generateJobs() {
  let state = SEED;
  function draw(min, max) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return min + Math.floor(state / 2 ** 32 * (max - min + 1));
  }
  function length(min, max) {
    return DIMENSION_STEP * draw(min / DIMENSION_STEP, max / DIMENSION_STEP);
  }
  return Array.from({ length: JOBS }, (_, index) => {
    const material = materialNames[index % materialNames.length];
    const options = { kerf: draw(4, 6) / 2, allowRotation: true };
    const stocks = Array.from({ length: 4 }, (_, n) => {
      const width = length(310, 600), height = length(195, 360);
      const sheet = { width, height };
      // Rectangular or a top-down L shape with the lower-right corner removed.
      if (draw(1, 4) === 1) {
        const cutX = width - length(55, 135), cutY = height - length(45, 105);
        sheet.polygon = [[0, 0], [width, 0], [width, cutY], [cutX, cutY], [cutX, height], [0, height]]
          .map(([x, y]) => ({ x, y }));
      }
      return { id: "S" + (n + 1), material, rate: 0, sheet };
    });
    const families = partFamilies.slice();
    const groupCount = draw(4, 6);
    const pieces = Array.from({ length: groupCount }, (_, n) => {
      const [name, minW, maxW, minH, maxH] = families.splice(draw(0, families.length - 1), 1)[0];
      return { id: "P" + (n + 1), name, width: length(minW, maxW), height: length(minH, maxH), quantity: 1 };
    });
    const count = draw(15, 30);
    for (let i = groupCount; i < count; i++) pieces[draw(0, groupCount - 1)].quantity++;
    return { id: "J" + String(index + 1).padStart(2, "0"), stocks, pieces, options };
  });
}

function inputOrderReference(job) {
  let pending = job.pieces;
  const sheets = [];
  for (const stock of job.stocks) {
    if (pending.length === 0) break;
    const plan = engine.optimize(stock.sheet, pending, job.options);
    if (plan.placements.length) sheets.push({ id: stock.id, placements: plan.placements });
    const missing = new Map(plan.unplaced.map(row => [row.id, row.quantity]));
    pending = pending.filter(row => missing.has(row.id)).map(row => ({ ...row, quantity: missing.get(row.id) }));
  }
  return sheets;
}

function auditScenario(job, scenario) {
  const sizes = new Map(job.pieces.map(p => [p.id, p]));
  const accounted = new Map(job.pieces.map(p => [p.id, 0]));
  const usedStock = new Set();
  let fitted = 0, area = 0;
  for (const result of scenario.sheets) {
    const stock = job.stocks.find(s => s.id === result.stock.id);
    assert.ok(stock && !usedStock.has(stock.id));
    usedStock.add(stock.id);
    const { width: sw, height: sh, polygon } = stock.sheet;
    let sheetAreaFitted = 0;
    for (const [i, r] of result.placements.entries()) {
      const p = sizes.get(r.id);
      assert.ok(p && (job.options.allowRotation || !r.rotated));
      assert.equal(r.width, r.rotated ? p.height : p.width);
      assert.equal(r.height, r.rotated ? p.width : p.height);
      const right = r.x + r.width, bottom = r.y + r.height;
      assert.ok(r.x >= 0 && r.y >= 0 && right <= sw && bottom <= sh);
      if (polygon) assert.ok(right <= polygon[3].x || bottom <= polygon[3].y);
      for (const q of result.placements.slice(0, i)) {
        const gap = job.options.kerf;
        assert.ok(right + gap <= q.x || q.x + q.width + gap <= r.x ||
          bottom + gap <= q.y || q.y + q.height + gap <= r.y);
      }
      accounted.set(p.id, accounted.get(p.id) + 1);
      fitted++;
      sheetAreaFitted += p.width * p.height;
    }
    assert.ok(result.placements.length > 0);
    assert.equal(result.usedArea, sheetAreaFitted);
    area += sheetAreaFitted;
  }
  for (const row of scenario.unplaced) {
    assert.ok(accounted.has(row.id) && Number.isInteger(row.quantity) && row.quantity > 0);
    accounted.set(row.id, accounted.get(row.id) + row.quantity);
  }
  for (const p of job.pieces) assert.equal(accounted.get(p.id), p.quantity);
  assert.equal(scenario.fitCount, fitted);
  assert.equal(scenario.usedArea, area);
  assert.equal(scenario.sheetCount, usedStock.size);
}

const jobs = generateJobs();
const fingerprint = createHash("sha256").update(JSON.stringify(jobs)).digest("hex");
const rows = [];
for (const job of jobs) {
  const { best, baseline, trials } = batch.optimize(job.stocks, job.pieces, job.options);
  auditScenario(job, baseline);
  auditScenario(job, best);
  assert.deepEqual(baseline.sheets.map(s => ({ id: s.stock.id, placements: s.placements })), inputOrderReference(job),
    job.id + ": baseline must match stock input order with identical kerf and rotation settings");
  rows.push({
    job: job.id, trials, requested: job.pieces.reduce((n, p) => n + p.quantity, 0),
    baseMM2: baseline.usedArea, bestMM2: best.usedArea, gainMM2: best.usedArea - baseline.usedArea,
    baseFit: baseline.fitCount, bestFit: best.fitCount, baseSheets: baseline.sheetCount, bestSheets: best.sheetCount
  });
}

const total = key => rows.reduce((n, row) => n + row[key], 0);
const ids = selected => selected.map(row => row.job).join(", ") || "none";
const wins = rows.filter(r => r.gainMM2 > 0), ties = rows.filter(r => r.gainMM2 === 0), losses = rows.filter(r => r.gainMM2 < 0);
const gain = total("gainMM2"), baseArea = total("baseMM2");
const squareMeters = area => (area / 1e6).toFixed(6);
console.log("Synthetic stock-order benchmark | seed " + SEED + " | jobs SHA-256 " + fingerprint);
console.log("Job  Trials  Requested   Input mm²    Best mm²    Gain mm²  Fitted input→best  Sheets input→best");
for (const r of rows) {
  console.log([r.job, String(r.trials).padStart(6), String(r.requested).padStart(10),
    String(r.baseMM2).padStart(11), String(r.bestMM2).padStart(11), String(r.gainMM2).padStart(11),
    (r.baseFit + "→" + r.bestFit).padStart(18), (r.baseSheets + "→" + r.bestSheets).padStart(18)].join(" "));
}
const stockCount = jobs.reduce((n, job) => n + job.stocks.length, 0);
const concave = jobs.reduce((n, job) => n + job.stocks.filter(s => s.sheet.polygon).length, 0);
console.log("\nAcross " + jobs.length + " jobs, " + stockCount + " stocks were offered (" + concave + " concave) for " + total("requested") + " requested pieces.");
console.log("Fitted area improved in " + wins.length + " jobs, tied in " + ties.length + " and decreased in " + losses.length + ".");
console.log("The search includes the input order and ranks by fitted area first, so a tie is the lowest expected outcome.");
console.log("Total fitted area went from " + squareMeters(baseArea) + " to " + squareMeters(total("bestMM2")) +
  " m², a gain of " + squareMeters(gain) + " m² (" + (100 * gain / baseArea).toFixed(2) + "% of input-order fitted area).");
console.log("Total fitted pieces went from " + total("baseFit") + " to " + total("bestFit") + ".");
console.log("Stocks carrying at least one piece went from " + total("baseSheets") + " to " + total("bestSheets") + ".");
console.log("Jobs with lower fitted area (" + ids(losses) + "), fewer fitted pieces (" + ids(rows.filter(r => r.bestFit < r.baseFit)) +
  "), or more stocks used (" + ids(rows.filter(r => r.bestSheets > r.baseSheets)) + ").");
console.log("Each job starts with fresh stock. Piece counts give every part equal weight regardless of size. " +
  "The results describe simulated material use for these 30 inputs.");
