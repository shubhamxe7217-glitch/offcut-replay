const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright");

const project = path.resolve(__dirname, "..");
const appURL = process.env.OFFCUT_APP_URL || pathToFileURL(path.join(project, "index.html")).href;
const evidenceDir = path.join(project, "evidence");
const captureEvidence = process.argv.includes("--evidence");
const pageErrors = [];

async function text(page, selector) {
  return (await page.locator(selector).innerText()).trim();
}

async function openApp(browser, viewport) {
  const context = await browser.newContext({ viewport, reducedMotion: "reduce", hasTouch: viewport.width === 390 });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on("pageerror", error => pageErrors.push(error.message));
  await page.goto(appURL);
  await page.locator("#diagram .od-part").first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  return { context, page };
}

async function saveScreenshot(page, filename, fullPage = false) {
  if (!captureEvidence) return;
  await fs.mkdir(evidenceDir, { recursive: true });
  await page.locator("#toast:empty").waitFor({ state: "attached" });
  await page.screenshot({ path: path.join(evidenceDir, filename), fullPage });
}

async function controlSelection(page) {
  const trigger = page.locator("#batch-btn");
  if (page.viewportSize().width === 390) await trigger.tap();
  else await trigger.click();
  const batch = page.locator(".ocb-modal");
  const name = batch.locator('[name="name"]');
  await name.fill("Workshop sheet");
  await name.press("Control+a");
  assert.deepEqual(await name.evaluate(el => [el.selectionStart, el.selectionEnd]), [0, 14]);
  await name.press("End");
  const compare = batch.locator('[data-action="run"]');
  await compare.scrollIntoViewIfNeeded();
  const box = await compare.boundingBox();
  await page.mouse.move(box.x + 22, box.y + box.height / 2);
  // Check at the second press, before the comparison moves focus.
  await page.mouse.down({clickCount: 2});
  const selected = await page.evaluate(() => getSelection().toString());
  await page.mouse.up({clickCount: 2});
  assert.equal(selected, "", "Repeated clicks must not select a button label");
  await batch.getByText("Comparison complete.", {exact:true}).waitFor();
  const table = await batch.locator("table").boundingBox();
  assert.ok(table.y >= 0 && table.y + table.height <= page.viewportSize().height, "Comparison should be on screen");
  await page.keyboard.press("Escape");
  await batch.waitFor({state:"hidden"});
  await page.locator("#used-stat").dblclick();
  assert.ok(await page.evaluate(() => getSelection().toString().length > 0), "Result text should stay selectable");
  await page.evaluate(() => getSelection().removeAllRanges());
}

async function sampleAndReplay(page) {
  assert.equal(await text(page, "#fit-count"), "7 / 7 fitted");
  assert.equal(await text(page, "#used-stat"), "0.238 m²");
  assert.equal(await text(page, "#util-stat"), "63.1%");
  assert.equal(await text(page, "#cost-stat"), "₹202.09");
  assert.equal(await text(page, "#savings-calculation"), "0.23775 m² × ₹850/m² = ₹202.09");
  await saveScreenshot(page, "planning-workspace.png", true);
  await page.locator("#play-btn").click();
  await page.locator(".od-cut-trace").waitFor();
  await page.locator("#overview-btn").click();
  assert.equal(await text(page, "#step-label"), "Overview");
  await page.locator("#timeline").fill("2");
  assert.equal(await text(page, "#step-label"), "2 / 7");
}

async function svgExport(page) {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.locator("#export-btn").click()
  ]);
  assert.match(download.suggestedFilename(), /\.svg$/);
  const markup = await fs.readFile(await download.path(), "utf8");
  const exportData = await page.evaluate(svg => {
    const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
    return {
      valid: !doc.querySelector("parsererror"),
      pieces: doc.querySelectorAll(".od-part").length,
      futurePieces: doc.querySelectorAll(".od-border[stroke-dasharray]").length
    };
  }, markup);
  assert.deepEqual(exportData, { valid: true, pieces: 7, futurePieces: 0 });
}

async function savedRemnant(page) {
  await page.locator("#show-remnant").click();
  assert.equal(await page.locator("#show-remnant").getAttribute("aria-pressed"), "true");
  await page.locator("#save-remnant").click();
  assert.equal(await text(page, "#library-count"), "(1)");
  assert.ok(await page.locator("#save-remnant").isDisabled());
  await page.locator("#library-btn").click();
  await page.locator(".ocl-use").click();
  assert.equal(await text(page, "#sheet-source"), "Saved offcut");
}

async function importFixture(page) {
  await page.locator("#import-btn").click();
  const dialog = page.locator(".oc-photo");
  await dialog.locator("input[type=file]").setInputFiles(path.join(project, "assets", "calibration-sample.png"));
  await dialog.getByText("Outline detected.", { exact: false }).waitFor();
  await dialog.locator('[data-action="reference"]').click();
  const canvas = dialog.locator(".ocp-picture canvas");
  const size = await canvas.evaluate(element => ({ width: element.width, height: element.height }));
  const box = await canvas.boundingBox();
  // Endpoints of the printed 100 mm reference in the 920 × 640 fixture.
  for (const x of [225, 345]) {
    await page.mouse.click(box.x + box.width * x / size.width, box.y + box.height * 249 / size.height);
  }
  await dialog.getByLabel("Known reference length in millimetres").fill("100");
  await dialog.locator("[data-ui=dimensions]").waitFor();
  const measurement = await dialog.locator("[data-ui=dimensions]").innerText();
  const bounds = (measurement.match(/[\d.]+/g) || []).map(Number);
  assert.equal(bounds.length, 2);
  assert.ok(Math.abs(bounds[0] - 600) < 8 && Math.abs(bounds[1] - 400) < 6, measurement);
  await saveScreenshot(page, "calibrated-photo.png");
  await dialog.locator('[data-action="accept"]').click();
  assert.equal(await text(page, "#sheet-source"), "Calibrated photo");
}

async function saveForm(page, fields) {
  const form = page.locator("#editor form");
  for (const [name, value] of Object.entries(fields)) {
    const control = form.locator('[name="' + name + '"]');
    if (typeof value === "boolean") await control.setChecked(value);
    else await control.fill(String(value));
  }
  await form.locator('[type="submit"]').click();
  await page.locator("#editor").waitFor({ state: "hidden" });
}

async function editedPlan(page) {
  for (let i = 0; i < 3; i++) {
    await page.locator(".piece-row").first().click();
    await page.locator("#remove-piece").click();
  }
  assert.ok(await page.locator("#optimize-btn").isDisabled());
  assert.equal(await text(page, "#fit-count"), "0 / 0 fitted");
  assert.equal(await text(page, "#cost-stat"), "₹0.00");
  await page.locator("#edit-sheet").click();
  await saveForm(page, { width: 100, height: 100, rectangle: true });
  await page.locator("#settings-btn").click();
  await saveForm(page, { kerf: 0, rotation: false, rate: 1000 });
  await page.locator("#add-piece").click();
  await saveForm(page, { name: "Coupon", width: 80.375, height: 49.9375, quantity: 2 });
  assert.equal(await text(page, "#layout-status"), "Layout ready");
  assert.equal(await text(page, "#fit-count"), "2 / 2 fitted");
  assert.equal(await text(page, "#util-stat"), "80.3%");
  assert.equal(await text(page, "#cost-stat"), "₹8.03");
  assert.equal(await text(page, "#savings-calculation"), "0.008027453125 m² × ₹1,000/m² = ₹8.03");

  await page.locator("#settings-btn").click();
  await saveForm(page, { kerf: 1 });
  assert.equal(await text(page, "#layout-status"), "Partial fit");
  assert.equal(await text(page, "#fit-count"), "1 / 2 fitted");
  assert.equal(await text(page, "#util-stat"), "40.1%");
  assert.equal(await text(page, "#cost-stat"), "₹4.01");
  assert.match(await text(page, "#unplaced"), /1 × Coupon/);

  await page.evaluate(() => {
    const key = "offcut-replay-studio-v1";
    const saved = JSON.parse(localStorage.getItem(key));
    saved.pending = true;
    localStorage.setItem(key, JSON.stringify(saved));
  });
  await page.reload();
  assert.equal(await text(page, "#layout-status"), "Partial fit");
  assert.ok(await page.locator("#export-btn").isEnabled());
  await page.locator("#optimize-btn").click();
  assert.equal(await text(page, "#fit-count"), "1 / 2 fitted");
  assert.equal(await text(page, "#cost-stat"), "₹4.01");
  await page.locator("#rate-btn").click();
  await saveForm(page, { rate: 2000.125 });
  assert.equal(await text(page, "#used-stat"), "0.00401 m²");
  assert.equal(await text(page, "#cost-stat"), "₹8.03");
  assert.equal(await text(page, "#savings-calculation"), "0.0040137265625 m² × ₹2,000.125/m² = ₹8.03");
  await page.reload();
  assert.equal(await text(page, "#cost-stat"), "₹8.03");
  assert.equal(await text(page, "#fit-count"), "1 / 2 fitted");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.locator("#csv-btn").click()
  ]);
  assert.match(download.suggestedFilename(), /\.csv$/);
  const csv = await fs.readFile(await download.path(), "utf8");
  assert.match(csv, /"Fitted","1","A","Coupon","1"/);
  assert.match(csv, /"Unplaced","","A","Coupon","1"/);

  await page.locator(".piece-row").first().click();
  await saveForm(page, { quantity: 3 });
  assert.equal(await text(page, "#fit-count"), "1 / 3 fitted");
  await page.locator("#edit-sheet").click();
  await saveForm(page, { height: 102 });
  assert.equal(await text(page, "#fit-count"), "2 / 3 fitted");
  await page.locator(".piece-row").first().click();
  await saveForm(page, { width: 48, height: 50 });
  assert.equal(await text(page, "#fit-count"), "3 / 3 fitted");
  assert.equal(await text(page, "#cost-stat"), "₹14.40");
}

async function mobile(browser, width) {
  const { context, page } = await openApp(browser, { width, height: 812 });
  try {
    if (width === 390) await controlSelection(page);
    const layout = await page.evaluate(() => {
      const plot = document.querySelector("#diagram").getBoundingClientRect();
      const svg = document.querySelector("#diagram svg").getBoundingClientRect();
      return { overflows: document.documentElement.scrollWidth > innerWidth,
        heightDifference: Math.abs(plot.height - svg.height) };
    });
    assert.equal(layout.overflows, false, "Horizontal overflow at " + width + " px");
    assert.ok(layout.heightDifference <= 1, "Clipped diagram at " + width + " px");
    await page.locator("#sample-btn").click();
    await page.locator(".sample-option").filter({ hasText: "Cardboard offcut" }).click();
    assert.equal(await text(page, "#sheet-name"), "Cardboard offcut");
  } finally {
    await context.close();
  }
}

async function main() {
  const browser = await chromium.launch(process.env.BROWSER_PATH
    ? { executablePath: process.env.BROWSER_PATH }
    : { channel: "chromium" });
  try {
    const { context, page } = await openApp(browser, { width: 1440, height: 1080 });
    await sampleAndReplay(page);
    await svgExport(page);
    await controlSelection(page);
    console.log("PASS sample metrics, replay and SVG download");
    await importFixture(page);
    console.log("PASS image outline detection and calibrated dimensions");
    await editedPlan(page);
    console.log("PASS automatic recalculation, partial fit, savings, saved plan migration and CSV download");
    await savedRemnant(page);
    console.log("PASS saving a remnant and reusing it from the offcut library");
    await context.close();
    for (const width of [390, 375, 320]) await mobile(browser, width);
    console.log("PASS desktop and 390 px button selection, touch activation and selectable inputs/results");
    assert.deepEqual(pageErrors, []);
    console.log("PASS 375 px and 320 px layouts, sample switching and browser error check");
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
