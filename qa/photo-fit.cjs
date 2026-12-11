const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright");

const root = path.resolve(__dirname, "..");
const url = process.env.OFFCUT_APP_URL || pathToFileURL(path.join(root, "index.html")).href;
const evidence = process.argv.includes("--evidence");
const solid = [[0,0],[300,0],[300,200],[0,200]];
const cases = [
  {name:"trapezium", outline:[[55,0],[245,0],[300,200],[0,200]], reference:60},
  {name:"rhombus", outline:[[150,0],[300,100],[150,200],[0,100]], reference:80},
  {name:"triangle", outline:[[0,0],[300,200],[0,200]], reference:100},
  {name:"U-shape", outline:[[0,0],[70,0],[70,120],[230,120],[230,0],[300,0],[300,200],[0,200]], reference:120},
  {name:"curved-edge", reference:140},
  {name:"hole", outline:solid, holes:[[[110,70],[190,70],[190,130],[110,130]]], reference:160},
];

// Each pixel spans 2 mm. Rendering a new PNG exercises the actual file decoder and detector.
async function upload(page, dialog, fixture) {
  const png = await page.evaluate(spec => {
    const canvas = document.createElement("canvas");
    canvas.width = 360; canvas.height = 260;
    const ctx = canvas.getContext("2d");
    const background = "#263039";
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.translate(30, 30);
    ctx.fillStyle = "#e8c695";
    ctx.beginPath();
    if (spec.name === "curved-edge") {
      ctx.moveTo(0, 0); ctx.lineTo(145, 0);
      ctx.bezierCurveTo(235, 0, 300, 80, 300, 160);
      ctx.lineTo(300, 200); ctx.lineTo(0, 200);
    } else {
      for (const [i, [x, y]] of spec.outline.entries()) {
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
    }
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = background;
    for (const ring of spec.holes || []) {
      ctx.beginPath();
      ring.forEach(([x,y], i) => i ? ctx.lineTo(x,y) : ctx.moveTo(x,y));
      ctx.closePath(); ctx.fill();
    }
    ctx.resetTransform();
    ctx.strokeStyle = "white"; ctx.lineWidth = 1;
    const end = 180 + spec.reference / 2;
    ctx.beginPath(); ctx.moveTo(180, 240); ctx.lineTo(end, 240);
    for (const x of [180, end]) { ctx.moveTo(x, 235); ctx.lineTo(x, 245); }
    ctx.stroke();
    return canvas.toDataURL("image/png").split(",")[1];
  }, fixture);
  const buffer = Buffer.from(png, "base64");
  await dialog.locator("input[type=file]").setInputFiles({name:fixture.name + ".png", mimeType:"image/png", buffer});
  await dialog.locator(".ocp-editor").waitFor();
  if (evidence && fixture.name === "calibration-board") {
    await fs.writeFile(path.join(root, "evidence/calibration-board.png"), buffer);
  }
}

async function markRuler(page, dialog, length) {
  await dialog.locator('[data-action="reference"]').click();
  const canvas = dialog.locator(".ocp-picture canvas");
  await canvas.focus();
  // The keyboard crosshair starts in the centre. The printed first tick is 110 px below it.
  for (let i = 0; i < 11; i++) await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Enter");
  for (let i = 0; i < length / 20; i++) await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Enter");
  await dialog.getByLabel("Known reference length in millimetres").fill(String(length));
  await dialog.locator('[data-ui="dimensions"]').waitFor();
}

async function form(page, values) {
  const editor = page.locator("#editor form");
  for (const [key, value] of Object.entries(values)) {
    const field = editor.locator('[name="' + key + '"]');
    if (typeof value === "boolean") await field.setChecked(value);
    else await field.fill(String(value));
  }
  await editor.locator('[type="submit"]').click();
}

async function part(page, name, width, height) {
  await page.locator("#add-piece").click();
  await form(page, {name, width, height, quantity:1});
}

async function fileContents(page, button) {
  const [download] = await Promise.all([page.waitForEvent("download"), button.click()]);
  return fs.readFile(await download.path(), "utf8");
}

async function screenshot(dialog, name) {
  if (evidence) await dialog.screenshot({path:path.join(root, "evidence", name + ".png")});
}

async function calibration(page) {
  await part(page, "605 mm test strip", 605, 100);
  await page.locator("#import-btn").click();
  const dialog = page.locator(".oc-photo");
  await upload(page, dialog, {name:"calibration-board", outline:solid, reference:100});
  assert.ok(await dialog.locator('[data-action="accept"]').isDisabled(), "A fresh upload needs calibration");
  await markRuler(page, dialog, 100);
  const fit = dialog.locator('[data-ui="fit-preview"]');
  const bounds = dialog.locator('[data-ui="dimensions"]');
  const check = async (width, fitted) => {
    await dialog.getByText(fitted + " / 1 requested parts fit", {exact:true}).waitFor();
    assert.equal(Number((await bounds.innerText()).match(/[\d.]+/)[0]), width);
    assert.ok(await fit.isVisible());
  };
  await check(600, 0);
  await dialog.getByRole("button", {name:"Endpoint 2", exact:true}).click();
  const canvas = dialog.locator(".ocp-picture canvas");
  await canvas.focus();
  await page.keyboard.press("ArrowLeft"); await page.keyboard.press("ArrowLeft");
  await check(625, 1);
  const zoom = dialog.getByRole("button", {name:"Zoom detail"});
  if (await zoom.getAttribute("aria-pressed") !== "true") await zoom.click();
  await screenshot(dialog, "calibration-before-correction");
  await canvas.focus();
  await page.keyboard.press("ArrowRight"); await page.keyboard.press("ArrowRight");
  await check(600, 0);
  await screenshot(dialog, "calibration-after-correction");
  await dialog.locator('[data-action="accept"]').click();
  assert.equal(await page.locator("#fit-count").innerText(), "0 / 1 fitted");
  assert.match(await page.locator("#sheet-dim").innerText(), /600 × 400 mm/);
  assert.equal(await page.evaluate(() => document.activeElement.id), "import-btn");
  assert.match(await fileContents(page, page.locator("#csv-btn")), /"Unplaced","","A","605 mm test strip"/);
  console.log("PASS uploaded 600 × 400 board, 100 mm reference, 605 × 100 part rotation off: 600/0 → 625/1 → 600/0; final plan and CSV agree");
}

async function diagramMatchesCSV(plot, csv, width, height, batch) {
  const record = csv.split("\r\n").find(l => l.startsWith('"Fitted"')).split('","');
  const start = batch ? 7 : 5;
  const expected = record.slice(start, start + 4).map(Number);
  const drawn = await plot.evaluate((container, size) => {
    const stock = container.querySelector(".od-stock").getBBox();
    const part = container.querySelector(".od-part .od-border").getBBox();
    return [(part.x-stock.x)*size[0]/stock.width, (part.y-stock.y)*size[1]/stock.height,
      part.width*size[0]/stock.width, part.height*size[1]/stock.height];
  }, [width,height]);
  drawn.forEach((n, i) => assert.ok(Math.abs(n - expected[i]) < .005, JSON.stringify({drawn, expected})));
}

async function irregular(page) {
  await page.locator(".piece-row").click();
  await form(page, {name:"Edge crossing", width:560, height:350});
  await part(page, "Small coupon", 75, 50);
  for (const spec of cases) {
    await page.locator("#import-btn").click();
    const dialog = page.locator(".oc-photo");
    await upload(page, dialog, spec);
    await markRuler(page, dialog, spec.reference);
    await dialog.getByText("1 / 2 requested parts fit", {exact:true}).waitFor();
    await dialog.locator('[data-action="accept"]').click();
    const {sheet} = await page.evaluate(() => JSON.parse(localStorage.getItem("offcut-replay-studio-v1")));
    assert.ok(Math.abs(sheet.width-600) <= 5 && Math.abs(sheet.height-400) <= 5, spec.name+" bounds");
    assert.equal(sheet.holes?.length || 0, spec.holes?.length || 0);
    const plot = page.locator("#diagram");
    assert.equal(await plot.locator(".od-zone").count(), sheet.holes?.length || 0);
    assert.equal(await plot.locator(".od-part").count(), 1);
    assert.match(await page.locator("#unplaced").innerText(), /1 × Edge crossing/);
    const csv = await fileContents(page, page.locator("#csv-btn"));
    assert.match(csv, /"Fitted","1","B","Small coupon"/);
    assert.match(csv, /"Unplaced","","A","Edge crossing"/);
    await diagramMatchesCSV(plot, csv, sheet.width, sheet.height, false);

    await page.locator("#batch-btn").click();
    const batch = page.locator(".ocb-modal");
    await batch.locator('[data-action="run"]').click();
    await batch.getByText("Comparison complete.", {exact:true}).waitFor();
    for (const scenario of ["best", "baseline"]) {
      await batch.locator('[data-ui="scenario"]').selectOption(scenario);
      const layout = batch.locator('[data-ui="plot"]');
      assert.equal(await layout.locator(".od-zone").count(), sheet.holes?.length || 0);
      assert.equal(await layout.locator(".od-part").count(), 1);
      const csv = await fileContents(page, batch.locator('[data-action="export"]'));
      assert.match(csv, /"Fitted"[^\r\n]*"Small coupon"/);
      assert.match(csv, /"Unplaced"[^\r\n]*"Edge crossing"/);
      await diagramMatchesCSV(layout, csv, sheet.width, sheet.height, true);
    }
    await batch.locator('[data-action="close"]').click();
    console.log("PASS PNG upload:", spec.name, spec.reference + " mm reference; valid coupon fitted, crossing rejected; single/batch SVG positions match CSV");
  }
}

async function editExclusions(page) {
  await page.locator("#zones-btn").click();
  const editor = page.locator(".zone-editor");
  await editor.getByRole("button", {name:"Add zone", exact:true}).click();
  const coords = editor.getByRole("textbox").last();
  const save = editor.getByRole("button", {name:"Save zones"});
  await coords.fill("10,10\n20,10");
  assert.ok(await save.isDisabled(), "An unfinished zone must block application");
  await coords.fill("0,0\n30,10\n30,30");
  assert.ok(await save.isDisabled(), "An edge-touching zone must block application");
  await coords.fill("20,20\n45,20\n45,45\n20,45");
  await save.click();
  await page.reload();
  assert.equal(await page.locator("#diagram .od-zone").count(), 2);
  await page.locator("#edit-sheet").click();
  await form(page, {width:1200, height:800});
  const updated = await page.evaluate(() => JSON.parse(localStorage.getItem("offcut-replay-studio-v1")).sheet);
  assert.deepEqual(updated.holes[1][0], {x:40,y:40});
  await page.locator("#print-cut-sheet").click();
  assert.equal(await page.locator("#cut-sheet .cut-zone").count(), 2);
  await page.locator("#cut-sheet-close").click();

  await page.locator("#batch-btn").click();
  const batch = page.locator(".ocb-modal");
  await batch.locator(".ocb-stock input").first().uncheck();
  const name = "Uploaded stock with a void";
  await batch.locator('[name="name"]').fill(name);
  await batch.locator('[data-action="photo"]').click();
  const photo = page.locator(".oc-photo");
  const holed = cases.find(spec => spec.name === "hole");
  await upload(page, photo, holed);
  await markRuler(page, photo, holed.reference);
  await photo.locator('[data-action="accept"]').click();
  await batch.locator('[data-action="run"]').click();
  await batch.getByText("Comparison complete.", {exact:true}).waitFor();
  assert.equal(await batch.locator(".od-zone").count(), 1);
  await batch.getByRole("button", {name:"Edit exclusions for " + name}).click();
  await editor.getByRole("textbox").fill("2,2\n598,2\n598,398\n2,398");
  await save.click();
  await batch.locator('[data-action="run"]').click();
  await batch.getByText("Comparison complete.", {exact:true}).waitFor();
  assert.match(await batch.locator("tbody").innerText(), /0 \/ 2/);
  const csv = await fileContents(page, batch.locator('[data-action="export"]'));
  assert.doesNotMatch(csv, /"Fitted"/);
  assert.match(csv, /"Unplaced"[^\r\n]*"Small coupon"/);
  await batch.locator('[data-action="close"]').click();
  assert.equal(await page.locator("#diagram .od-zone").count(), 2, "Batch edits must leave workspace stock intact");
  await page.reload();
  await page.locator("#batch-btn").click();
  await batch.getByRole("button", {name:"Edit exclusions for " + name}).click();
  assert.equal(await editor.getByRole("textbox").inputValue(), "2, 2\n598, 2\n598, 398\n2, 398");
  await editor.getByRole("button", {name:"Cancel"}).click();
  await batch.locator('[data-action="close"]').click();
  await page.evaluate(() => {
    const key = "offcut-replay-studio-v1";
    const saved = JSON.parse(localStorage.getItem(key));
    saved.sheet.holes[0] = null;
    localStorage.setItem(key, JSON.stringify(saved));
  });
  await page.reload();
  assert.equal(await page.locator("#layout-status").innerText(), "Stock needs review");
  assert.ok(await page.locator("#export-btn").isDisabled());
  await page.locator("#zones-btn").click();
  assert.ok(await save.isDisabled());
  await editor.getByRole("textbox").first().fill("440,280\n760,280\n760,520\n440,520");
  await save.click();
  assert.equal(await page.locator("#diagram .od-zone").count(), 2);
  assert.equal(await page.locator(".piece-row").count(), 2, "Repair preserves the cut list");
  console.log("PASS editable single and batch exclusions, invalid-zone blocking, persistence, sheet resize, print and direct batch PNG import");
}

async function main() {
  const browser = await chromium.launch(process.env.BROWSER_PATH ? {executablePath:process.env.BROWSER_PATH} : {channel:"chromium"});
  try {
    const page = await browser.newPage({viewport:{width:1440,height:1050}, reducedMotion:"reduce"});
    page.setDefaultTimeout(7000);
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.goto(url);
    while (await page.locator(".piece-row").count()) {
      await page.locator(".piece-row").first().click();
      await page.locator("#remove-piece").click();
    }
    await page.locator("#settings-btn").click();
    await form(page, {kerf:0, rotation:false});
    await calibration(page);
    await irregular(page);
    await editExclusions(page);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
}
main().catch(error => {console.error(error); process.exitCode = 1;});
