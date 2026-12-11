const test = require("node:test");
const assert = require("node:assert/strict");
const { rectify } = require("../perspective.js");
const { measure } = require("../photo.js");
const marks = require("../evidence/phone-grid-landmarks.json");

test("measures a held-out grid rectangle in the published tilted Samsung phone photo", () => {
  const reference = new Set(marks.reference.map((p) => JSON.stringify(p)));
  assert.ok(marks.outline.every((p) => !reference.has(JSON.stringify(p))));
  const raw = measure(
    marks.outline,
    marks.reference.slice(0, 2),
    marks.referenceWidthMM,
  );
  const { sheet } = rectify(
    marks.outline,
    marks.reference,
    marks.referenceWidthMM,
    marks.referenceHeightMM,
  );
  // Published 5 mm pitch. The hold-out is 14 × 6 cells; the reference is 8 × 7.
  assert.equal(marks.expectedWidthMM, 70);
  assert.equal(marks.expectedHeightMM, 30);
  assert.equal(sheet.width.toFixed(2), "71.13");
  assert.equal(sheet.height.toFixed(2), "30.36");
  assert.equal(raw.width.toFixed(2), "82.02");
  assert.equal(raw.height.toFixed(2), "36.25");
});
