const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright");

const root = path.resolve(__dirname, "..");
const appURL = pathToFileURL(path.join(root, "index.html")).href;
const corners = [[270, 150], [470, 130], [505, 370], [235, 390]];
// A 500 × 500 mm notched sheet with a 210 × 297 mm A4 reference, projected into image space.
const sheet = [[189, 117], [640, 70], [742, 302], [517, 320], [553, 534], [67, 562]];

async function openPhoto(page) {
  await page.locator("#import-btn").click();
  const dialog = page.getByRole("dialog", { name: "Import a sheet photo" });
  await dialog.waitFor();
  return dialog;
}

async function bounds(dialog) {
  const measurement = dialog.locator("[data-ui=dimensions]");
  await measurement.waitFor();
  return (await measurement.innerText()).match(/[\d.]+/g).map(Number);
}

async function clickPoints(page, dialog, points) {
  const canvas = dialog.locator(".ocp-picture canvas");
  await canvas.scrollIntoViewIfNeeded();
  const [size, box] = await Promise.all([
    canvas.evaluate(element => [element.width, element.height]),
    canvas.boundingBox()
  ]);
  for (const [x, y] of points) {
    await page.mouse.click(box.x + x * box.width / size[0], box.y + y * box.height / size[1]);
  }
}

async function photoCoordinates(dialog, points) {
  const canvas = dialog.locator(".ocp-picture canvas");
  await canvas.scrollIntoViewIfNeeded();
  const [size, box] = await Promise.all([
    canvas.evaluate(element => [element.width, element.height]),
    canvas.boundingBox()
  ]);
  return points.map(([x, y]) => ({
    x: box.x + x * box.width / size[0],
    y: box.y + y * box.height / size[1]
  }));
}

async function saveEvidence(dialog, filename) {
  if (!process.argv.includes("--evidence")) return;
  const dir = path.join(root, "evidence");
  await fs.mkdir(dir, { recursive: true });
  await dialog.screenshot({ path: path.join(dir, filename) });
}

async function demo(page) {
  const dialog = await openPhoto(page);
  await dialog.getByRole("button", { name: "Try sample photo" }).click();
  assert.deepEqual(await bounds(dialog), [600, 400]);
  const use = dialog.getByRole("button", { name: "Use measured sheet" });
  assert.ok(await use.isEnabled());
  await saveEvidence(dialog, "photo-demo.png");
  await dialog.getByRole("button", { name: "Mark again" }).click();
  assert.ok(await use.isDisabled());
  await dialog.getByRole("button", { name: "Cancel marking" }).click();
  assert.deepEqual(await bounds(dialog), [600, 400]);
  await use.click();
  assert.equal(await page.locator("#sheet-source").innerText(), "Calibrated photo");
}

async function mousePhotoEdits(page) {
  const dialog = await openPhoto(page);
  await dialog.getByRole("button", { name: "Try sample photo" }).click();
  assert.deepEqual(await bounds(dialog), [600, 400]);
  const use = dialog.getByRole("button", { name: "Use measured sheet" });
  const zoom = dialog.getByRole("button", { name: "Zoom detail" });
  await zoom.click();
  const detail = dialog.locator("[data-ui=zoom-canvas]");
  await detail.scrollIntoViewIfNeeded();
  const box = await detail.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.63, box.y + box.height / 2, { steps: 4 });
  assert.ok((await bounds(dialog))[0] > 620, "dragging endpoint 1 in the zoom view increases sheet width live");
  assert.ok(await use.isDisabled(), "the current edit must finish before accepting");
  await page.mouse.up();
  assert.equal(await dialog.getByRole("button", { name: "Endpoint 1" }).getAttribute("aria-pressed"), "true");
  const undo = dialog.getByRole("button", { name: "Undo scale edit" });
  await undo.click();
  assert.deepEqual(await bounds(dialog), [600, 400]);

  await zoom.click();
  await dialog.getByRole("button", { name: "Outline", exact: true }).click();
  const [corner, adjusted] = await photoCoordinates(dialog, [[100, 80], [86, 80]]);
  await page.mouse.move(corner.x, corner.y);
  await page.mouse.down();
  await page.mouse.move(adjusted.x, adjusted.y, { steps: 4 });
  await page.mouse.up();
  const [width, height] = await bounds(dialog);
  assert.ok(Math.abs(width - 611.7) < 2 && Math.abs(height - 400) < 1,
    "moving the outline changes only its bounds, preserving the 100 mm scale");
  assert.ok(await undo.isDisabled(), "an outline drag does not edit the scale");
  await dialog.getByRole("button", { name: "Reset scale" }).click();
  assert.deepEqual(await bounds(dialog), [width, height]);
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
}

async function touchPhotoEdits(browser) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true
  });
  try {
    const page = await context.newPage();
    await page.goto(appURL);
    const dialog = await openPhoto(page);
    await dialog.getByRole("button", { name: "Try sample photo" }).click();
    assert.deepEqual(await bounds(dialog), [600, 400]);
    const [endpoint, adjusted] = await photoCoordinates(dialog, [[344, 248], [368, 248]]);
    const touch = await context.newCDPSession(page);
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [endpoint] });
    await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [adjusted] });
    assert.ok((await bounds(dialog))[0] < 550, "dragging endpoint 2 on mobile updates the calibration live");
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    assert.equal(await dialog.getByRole("button", { name: "Endpoint 2" }).getAttribute("aria-pressed"), "true");
    assert.ok(await dialog.getByRole("button", { name: "Use measured sheet" }).isEnabled());
    await dialog.getByRole("button", { name: "Reset scale" }).click();
    assert.deepEqual(await bounds(dialog), [600, 400]);
  } finally { await context.close(); }
}

async function phoneGrid(page, hosted = false) {
  const dialog = await openPhoto(page);
  await dialog.getByRole("button", { name: "Try tilted phone photo" }).click();
  assert.deepEqual(await bounds(dialog), [71.1, 30.4]);
  assert.equal(await dialog.getByLabel("Calibration method").inputValue(), "perspective");
  assert.equal(await dialog.getByLabel("Width (mm)", { exact: true }).inputValue(), "40");
  assert.equal(await dialog.getByLabel("Height (mm)", { exact: true }).inputValue(), "35");
  assert.equal(await dialog.getByRole("link", { name: "Photo credit and CC BY 4.0 license" }).getAttribute("href"),
    "assets/phone-grid-license.txt");
  const preview = dialog.getByRole("img", { name: "Perspective-corrected view of the measured sheet" });
  await preview.waitFor();
  if (hosted) {
    const center = await preview.evaluate(canvas => Array.from(
      canvas.getContext("2d").getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data
    ));
    assert.equal(center[3], 255);
    assert.notDeepEqual(center, [205, 221, 184, 255]); // The hosted preview uses the corrected texture.
    await saveEvidence(dialog, "phone-grid-calibration.png");
  }
  await dialog.getByRole("button", { name: "Use measured sheet" }).click();
  await dialog.waitFor({ state: "hidden" });
}

async function skewedFixture(page) {
  const png = await page.evaluate(({ sheet, corners }) => {
    const canvas = document.createElement("canvas");
    canvas.width = 920;
    canvas.height = 640;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#2e333a";
    ctx.fillRect(0, 0, 920, 640);
    for (const [polygon, color] of [[sheet, "#d8ab79"], [corners, "#faf0e1"]]) {
      ctx.beginPath();
      polygon.forEach(([x, y], i) => ctx[i ? "lineTo" : "moveTo"](x, y));
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    }
    return canvas.toDataURL().split(",")[1];
  }, { sheet, corners });
  return { name: "skewed-a4-reference.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") };
}

async function perspective(page) {
  const dialog = await openPhoto(page);
  await dialog.locator("input[type=file]").setInputFiles(await skewedFixture(page));
  await dialog.getByText("Outline detected.", { exact: false }).waitFor();
  await dialog.getByLabel("Calibration method").selectOption("perspective");
  const preset = dialog.getByLabel("Reference rectangle");
  assert.deepEqual(await preset.locator("option").allTextContents(), [
    "A4 portrait (210 × 297 mm)", "A4 landscape (297 × 210 mm)", "Custom card"
  ]);
  const use = dialog.getByRole("button", { name: "Use measured sheet" });
  await dialog.getByRole("button", { name: "Mark corners" }).click();
  await clickPoints(page, dialog, [[250, 200], [350, 200]]);
  await dialog.getByRole("button", { name: "Undo mark" }).click();
  await dialog.getByText("Mark the top right corner (2 of 4).", { exact: true }).waitFor();
  await clickPoints(page, dialog, [[350, 200], [450, 200], [550, 200]]);
  const error = dialog.getByRole("alert");
  await error.waitFor();
  assert.match(await error.innerText(), /rectangular reference|too narrow/);
  assert.ok(await use.isDisabled());

  await dialog.getByRole("button", { name: "Mark again" }).click();
  await clickPoints(page, dialog, corners);
  const [width, height] = await bounds(dialog);
  assert.ok(Math.abs(width - 500) < 10 && Math.abs(height - 500) < 10, [width, height]);
  const preview = dialog.getByRole("img", { name: "Perspective-corrected view of the measured sheet" });
  await preview.waitFor();
  // The corrected footprint is square, and its missing lower-right notch stays transparent.
  const pixels = await preview.evaluate(canvas => {
    const ctx = canvas.getContext("2d");
    return [[125, 40], [275, 40], [125, 160], [275, 160]].map(([x, y]) => ctx.getImageData(x, y, 1, 1).data[3]);
  });
  assert.deepEqual(pixels, [255, 255, 255, 0]);
  await saveEvidence(dialog, "perspective-calibration.png");

  await preset.selectOption("landscape");
  const [landscapeWidth, landscapeHeight] = await bounds(dialog);
  assert.ok(Math.abs(landscapeWidth - width * 297 / 210) < 0.2);
  assert.ok(Math.abs(landscapeHeight - height * 210 / 297) < 0.2);
  await preset.selectOption("custom");
  await error.waitFor();
  assert.ok(await use.isDisabled());
  await dialog.getByLabel("Width (mm)", { exact: true }).fill("105");
  await dialog.getByLabel("Height (mm)", { exact: true }).fill("148.5");
  const [cardWidth, cardHeight] = await bounds(dialog);
  assert.ok(Math.abs(cardWidth - width / 2) < 0.2);
  assert.ok(Math.abs(cardHeight - height / 2) < 0.2);
  await preset.selectOption("portrait");
  await use.click();
  await dialog.waitFor({ state: "hidden" });
  assert.equal(await page.locator("#sheet-source").innerText(), "Calibrated photo");
}

(async () => {
  const browser = await chromium.launch({ channel: "chromium" });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1080 }, reducedMotion: "reduce" });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(appURL);
    await demo(page);
    await mousePhotoEdits(page);
    await touchPhotoEdits(browser);
    await phoneGrid(page);
    await perspective(page);
    await page.route("http://localhost/**", route => {
      const pathname = new URL(route.request().url()).pathname;
      return route.fulfill({ path: path.join(root, pathname) });
    });
    await page.goto("http://localhost/index.html");
    await phoneGrid(page, true);
    assert.deepEqual(errors, []);
    console.log("Photo checks passed for the offline sample, tilted phone grid and four-corner calibration.");
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
