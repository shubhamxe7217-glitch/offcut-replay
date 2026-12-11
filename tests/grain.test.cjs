const test = require("node:test");
const assert = require("node:assert/strict");
const engine = require("../engine.js");
const batch = require("../batch.js");
const sheet = { width: 55, height: 100 };
const piece = {
  id: "A",
  name: "Grain-sensitive rail",
  width: 90,
  height: 50,
  quantity: 1,
};
test("a grain lock prevents rotation in both packing directions", () => {
  const options = { allowRotation: true, kerf: 2 };
  assert.equal(
    engine.optimize(sheet, [piece], options).placements[0].rotated,
    true,
  );
  const plan = engine.optimize(
    sheet,
    [{ ...piece, grainLocked: true }],
    options,
  );
  assert.equal(plan.placements.length, 0);
  assert.equal(plan.unplaced[0].quantity, 1);
});
test("batch carries each grain lock until a correctly oriented stock can fit it", () => {
  const stocks = [sheet, { width: 105, height: 55 }].map((s, i) => ({
    sheet: s,
    id: "S" + i,
    rate: 500,
  }));
  const pieces = [
    { ...piece, grainLocked: true },
    { ...piece, id: "B", grainLocked: false },
  ];
  const { best, baseline } = batch.optimize(stocks, pieces, {
    allowRotation: true,
    kerf: 2,
  });
  for (const scenario of [best, baseline]) {
    assert.equal(scenario.fitCount, 2);
    const locked = scenario.sheets
      .flatMap((s) => s.placements)
      .find((p) => p.id === "A");
    assert.equal(locked.rotated, false);
    assert.equal(locked.grainLocked, true);
    assert.equal(locked.width, piece.width);
  }
});
