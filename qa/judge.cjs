const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright");

const root = path.resolve(__dirname, "..");
const url = process.env.OFFCUT_APP_URL || pathToFileURL(path.join(root, "index.html")).href;
const capture = process.argv.includes("--evidence");

async function screenshot(page, name, width) {
  if (!capture) return;
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path.join(root, "evidence", "judge-" + name + "-" + width + ".png") });
}

async function runDemo(browser, width, height, reducedMotion) {
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion });
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  try {
    await page.goto(url);
    await screenshot(page, "after", width);
    if (width > 390) {
      await page.locator("#settings-btn").click();
      const settings = page.getByRole("dialog", { name: "Cut settings" });
      await settings.locator('[name="kerf"]').fill("3.5");
      await settings.locator('[name="rate"]').fill("1234");
      await settings.locator('[name="rotation"]').uncheck();
      await settings.getByRole("button", { name: "Save settings" }).click();
      await page.getByRole("button", { name: "Virtual batch planner" }).click();
      const batch = page.getByRole("dialog", { name: "Virtual batch planner" });
      const add = batch.locator(".ocb-add");
      if (!(await add.evaluate(details => details.open))) await add.locator("summary").click();
      await batch.locator('[name="name"]').fill("Customer stock");
      await batch.locator('[name="width"]').fill("250");
      await batch.locator('[name="height"]').fill("190");
      await batch.getByRole("button", { name: "Add rectangle" }).click();
      await batch.getByRole("button", { name: "Close batch planner" }).click();
    }

    const workspace = () => page.evaluate(() => {
      const stored = Object.fromEntries(Object.keys(localStorage).sort().map(key => [key, localStorage.getItem(key)]));
      return { stored, sheet: document.querySelector("#sheet-dim").textContent, fit: document.querySelector("#fit-count").textContent };
    });
    const before = await workspace();
    const trigger = page.getByRole("button", { name: "Try the 30-second demo" });
    const batch = page.getByRole("dialog", { name: "Virtual batch planner" });
    await trigger.focus();
    await page.keyboard.press("Enter");
    await batch.getByText("Comparison complete.", { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => document.activeElement.id), "ocb-results-title");
    assert.deepEqual(await batch.locator("tbody tr").evaluateAll(rows => rows.map(row => [...row.cells].map(cell => cell.textContent))), [
      ["Input order", "24 / 27", "0.18755 m²", "2"],
      ["Best by reused area", "27 / 27", "0.32255 m²", "5"],
    ]);
    assert.equal(await batch.locator('[data-ui="gain"]').innerText(), "3 more parts fitted · +0.135 m² reused · 2 → 5 offcuts opened");
    assert.match(await batch.locator('[data-ui="value"]').innerText(), /Synthetic demo replacement value.*₹114\.75.*₹850\/m².*Actual cash savings/);
    assert.match(await batch.locator('[data-ui="rail-story"]').innerText(), /3 shelf rails unplaced/);
    assert.equal(await batch.locator('[data-ui="baseline-mini"] .ocb-mini-rail').count(), 1);
    assert.equal(await batch.locator('[data-ui="best-mini"] .ocb-mini-rail').count(), 4);
    assert.equal(await batch.locator(".ocb-missing-rails i").count(), 3);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "Workspace overflows viewport");
    assert.ok(await batch.evaluate(dialog => dialog.scrollWidth <= dialog.clientWidth + 1), "Batch dialog overflows viewport");
    const table = await batch.locator("table").boundingBox();
    const railStory = await batch.locator('[data-ui="rail-story"]').boundingBox();
    const plot = await batch.locator('[data-ui="plot"]').boundingBox();
    assert.ok(table.y >= 0 && railStory.y + railStory.height < height && table.y < plot.y, "Comparison is visible above the diagram");
    await screenshot(page, "comparison-after", width);

    const replay = batch.locator('[data-ui="demo-replay"]');
    const play = replay.locator('[data-action="play"]');
    const skip = replay.getByRole("button", { name: "Skip replay" });
    if (reducedMotion === "reduce") {
      await replay.getByRole("button", { name: "Show input order" }).press("Enter");
      assert.equal(await replay.getAttribute("data-step"), "before");
      await replay.getByRole("button", { name: "Show recovered rails" }).press("Enter");
      assert.equal(await replay.getAttribute("data-step"), "after");
      assert.equal(await replay.evaluate(section => section.getAnimations({ subtree: true }).length), 0);
      await replay.getByRole("button", { name: "Reset replay" }).press("Enter");
      assert.equal(await replay.getAttribute("data-step"), "");
      assert.equal(await play.evaluate(button => button === document.activeElement), true);
    } else {
      await play.press("Enter");
      assert.equal(await replay.getAttribute("data-step"), "before");
      assert.equal(await skip.evaluate(button => button === document.activeElement), true);
      await skip.press("Enter");
      assert.equal(await replay.getAttribute("data-step"), "after");
      await skip.waitFor({ state: "hidden" });
      assert.equal(await play.evaluate(button => button === document.activeElement), true);
      await play.press("Enter");
      await batch.locator('[data-step="reveal"]').waitFor();
      assert.equal(await replay.evaluate(section => section.getAnimations({ subtree: true })
        .filter(animation => animation.animationName === "ocb-spread-sheet").length), 5);
      await skip.waitFor({ state: "hidden" });
      assert.equal(await replay.getAttribute("data-step"), "after");
      assert.equal(await play.evaluate(button => button === document.activeElement), true);
    }

    const rails = replay.locator('[data-ui="rail-links"] button');
    const miniRails = await replay.locator(".ocb-mini-recovered").evaluateAll(placements => placements.map(rail => [
      rail.closest("[data-stock]").dataset.stock,
      ...["x", "y", "width", "height"].map(name => Number(rail.getAttribute(name))),
    ]));
    assert.equal(await rails.count(), 3);
    assert.equal(miniRails.length, 3);
    const inspected = [];
    for (let i = 0; i < miniRails.length; i++) {
      const [stock, x, y] = miniRails[i];
      const rail = rails.nth(i);
      await rail.press("Enter");
      assert.match(await batch.locator('[data-ui="sheet"] option:checked').textContent(), new RegExp(stock + "$"));
      assert.equal(await rail.getAttribute("aria-current"), "location");
      const target = batch.locator(".od-part[data-highlighted]");
      assert.match(await target.getAttribute("aria-label"), /^Shelf rail/);
      assert.equal(await target.evaluate(placement => placement === document.activeElement), true);
      assert.equal(await target.locator(".od-border").evaluate(placement => getComputedStyle(placement).fill), "rgb(246, 217, 147)");
      assert.equal(await batch.locator('[data-ui="rail-target"]').innerText(), "Selected placement · X " + x + " mm · Y " + y + " mm");
      inspected.push(stock + ":" + await target.getAttribute("data-index"));
    }
    assert.equal(new Set(inspected).size, 3);

    for (const [selection, count] of [["best", 27], ["baseline", 24]]) {
      await batch.getByLabel("Inspect plan").selectOption(selection);
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        batch.getByRole("button", { name: "Export selected plan (CSV)" }).click(),
      ]);
      const rows = (await fs.readFile(await download.path(), "utf8")).split("\r\n");
      assert.equal(rows.filter(row => row.startsWith('"Fitted"')).length, count);
      if (selection === "baseline") assert.match(rows.find(row => row.startsWith('"Unplaced"')), /"Shelf rail","3"/);
      else {
        const csvRails = rows.filter(row => row.startsWith('"Fitted"') && row.includes('"Shelf rail"'))
          .map(row => row.slice(1, -1).split('","'))
          .map(row => [row[1], ...row.slice(7, 11).map(Number)]);
        for (const rail of miniRails) assert.ok(csvRails.some(row => JSON.stringify(row) === JSON.stringify(rail)));
      }
    }
    await page.keyboard.press("Escape");
    await batch.waitFor({ state: "hidden" });
    await page.waitForFunction(() => document.activeElement.id === "judge-demo-btn");
    assert.deepEqual(await workspace(), before);
    assert.deepEqual(errors, []);
    console.log("PASS one-action workshop demo, actual rail layouts, both CSVs and workspace preservation at " + width + " px");
  } finally {
    await page.close();
  }
}

async function main() {
  const browser = await chromium.launch(process.env.BROWSER_PATH ? { executablePath: process.env.BROWSER_PATH } : { channel: "chromium" });
  try {
    if (capture) await fs.mkdir(path.join(root, "evidence"), { recursive: true });
    await runDemo(browser, 1440, 1000, "no-preference");
    await runDemo(browser, 390, 844, "reduce");
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
