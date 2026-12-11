"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright");

const appURL = pathToFileURL(path.resolve(__dirname, "..", "index.html")).href;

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

async function readPdfPageCount(page) {
  const pdf = await page.pdf({format: "A4", printBackground: true});
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  return (pdf.toString("latin1").match(/\/Type\s*\/Page\b/g) || []).length;
}

async function denseCutSheet(page) {
  await page.locator(".piece-row").first().click();
  await saveForm(page, {width: 32, height: 20, quantity: 24});
  await page.locator("#print-cut-sheet").click();
  const dialog = page.getByRole("dialog", {name: "Print cut sheet"});
  const pages = dialog.locator(".cut-sheet-page");
  const pageCount = await pages.count();
  assert.ok(pageCount > 1);
  const numbers = await dialog.locator("tbody tr").evaluateAll(rows => rows.map(row => Number(row.dataset.cut)));
  assert.ok(numbers.length > 16);
  assert.deepEqual(numbers, numbers.map((_, i) => i + 1));
  const details = await pages.evaluateAll(sections => sections.slice(1).map(section => ({
    rows: Array.from(section.querySelectorAll("tbody tr"), row => row.dataset.cut),
    labels: Array.from(section.querySelectorAll(".cut-number"), label => label.dataset.cut),
    lines: Array.from(section.querySelectorAll(".cut-segment"), line => line.dataset.cut),
  })));
  for (const {rows, labels, lines} of details) {
    assert.deepEqual(rows, labels);
    assert.ok(rows.every(number => lines.includes(number)));
  }
  assert.equal(await readPdfPageCount(page), pageCount);
  await dialog.getByRole("button", {name: "Close cut sheet"}).click();
}

async function grainAndSharedCut(page) {
  for (let i = 0; i < 3; i++) {
    await page.locator(".piece-row").first().click();
    await page.locator("#remove-piece").click();
  }
  await page.locator("#edit-sheet").click();
  await saveForm(page, {width: 100, height: 140, rectangle: true});
  await page.locator("#add-piece").click();
  await saveForm(page, {name: "<Panel & one>", width: 120, height: 30, quantity: 1, grainLocked: true});
  assert.equal(await page.locator("#print-cut-sheet").isDisabled(), true);
  await page.reload();
  const lockedPiece = page.getByRole("button", {name: /Edit <Panel & one>/});
  assert.match(await lockedPiece.innerText(), /Grain locked/);
  await lockedPiece.click();
  assert.equal(await page.getByRole("checkbox", {name: "Lock grain"}).isChecked(), true);
  await page.locator("#close-editor").click();
  assert.equal(await page.locator("#fit-count").innerText(), "0 / 1 fitted");
  await lockedPiece.click();
  await saveForm(page, {grainLocked: false});
  assert.match(await page.locator("#diagram .od-part").getAttribute("aria-label"), /rotated 90 degrees/);

  await page.locator("#edit-sheet").click();
  await saveForm(page, {height: 100});
  await lockedPiece.click();
  await saveForm(page, {width: 57, height: 100, grainLocked: true});
  await page.locator("#add-piece").click();
  await saveForm(page, {name: "Panel two", width: 40, height: 100, quantity: 1});
  assert.equal(await page.locator("#fit-count").innerText(), "2 / 2 fitted");
  await page.locator("#diagram .od-grain").waitFor({state: "attached"});
  await page.locator("#timeline").fill("1");
  await page.locator("#print-cut-sheet").click();
  const dialog = page.getByRole("dialog", {name: "Print cut sheet"});
  assert.equal(await dialog.locator(".cut-piece").count(), 2);
  assert.equal(await dialog.locator(".cut-segment").count(), 1);
  assert.equal(await dialog.locator(".cut-number text").textContent(), "Cut #1");
  assert.deepEqual(await dialog.locator("tbody tr").first().locator("th, td").allTextContents(), [
    "Cut #1", "Vertical", "(58.5, 0)", "(58.5, 100)", "1 · <Panel & one> / 2 · Panel two",
  ]);
  assert.equal(await readPdfPageCount(page), 1);
  await page.evaluate(() => { window.print = () => { window.printCalls = (window.printCalls || 0) + 1; }; });
  await dialog.getByRole("button", {name: "Print / Save as PDF"}).click();
  assert.equal(await page.evaluate(() => window.printCalls), 1);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    dialog.getByRole("button", {name: "Download numbered SVG"}).click(),
  ]);
  assert.match(download.suggestedFilename(), /-numbered-cuts\.svg$/);
  const xml = await fs.readFile(await download.path(), "utf8");
  const svg = await page.evaluate(source => {
    const document = new DOMParser().parseFromString(source, "image/svg+xml");
    return {
      error: document.querySelector("parsererror")?.textContent,
      piece: document.querySelector(".cut-piece title")?.textContent,
      line: document.querySelector(".cut-segment")?.dataset.cut,
      label: document.querySelector(".cut-number text")?.textContent,
    };
  }, xml);
  assert.deepEqual(svg, {error: undefined, piece: "1 · <Panel & one>", line: "1", label: "Cut #1"});
  await dialog.getByRole("button", {name: "Close cut sheet"}).click();
  assert.equal(await page.locator("#step-label").innerText(), "1 / 2");
}

async function batchCutSheet(page) {
  await page.locator("#batch-btn").click();
  const batch = page.getByRole("dialog", {name: "Virtual batch planner"});
  await batch.getByRole("button", {name: "Run workshop demo"}).click();
  await batch.getByText("Comparison complete.", {exact: true}).waitFor();
  const scenario = batch.getByLabel("Inspect plan");
  const sheet = batch.getByLabel("Sheet layout");
  const print = batch.getByRole("button", {name: "Print selected sheet"});
  const preview = page.getByRole("dialog", {name: "Print cut sheet"});

  for (const [mode, label] of [["best", "Best by reused area"], ["baseline", "Input order"]]) {
    await scenario.selectOption(mode);
    await sheet.selectOption("1");
    const selectedName = await sheet.locator("option:checked").textContent();
    const partCount = await batch.locator(".od-part").count();
    await print.click();
    const description = await preview.locator(".cut-sheet-page").first().locator("p").first().textContent();
    assert.ok(description.includes(selectedName.slice(selectedName.indexOf(" · ") + 3) + " · " + label));
    assert.equal(await preview.locator(".cut-sheet-page").first().locator(".cut-piece").count(), partCount);
    assert.equal(await readPdfPageCount(page), await preview.locator(".cut-sheet-page").count());
    await preview.getByRole("button", {name: "Close cut sheet"}).click();
    assert.equal(await batch.isVisible(), true);
    assert.equal(await scenario.inputValue(), mode);
    assert.equal(await sheet.inputValue(), "1");
  }
  await batch.getByRole("button", {name: "Close batch planner"}).click();
  assert.equal(await page.locator("dialog[open]").count(), 0);
  await page.locator("#cut-sheet-pages:empty").waitFor({state: "attached"});
}

async function main() {
  const browser = await chromium.launch(process.env.BROWSER_PATH
    ? {executablePath: process.env.BROWSER_PATH}
    : {channel: "chromium"});
  try {
    const errors = [];
    async function openApp() {
      const page = await browser.newPage({viewport: {width: 1280, height: 960}});
      page.on("pageerror", error => errors.push(error.message));
      await page.goto(appURL);
      return page;
    }
    await denseCutSheet(await openApp());
    console.log("PASS dense cut sheet diagrams, coordinate tables and PDF pagination");
    await grainAndSharedCut(await openApp());
    console.log("PASS grain editing and persistence, shared kerf, SVG and print controls");
    await batchCutSheet(await openApp());
    console.log("PASS prints the selected stock from both batch allocations");
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
