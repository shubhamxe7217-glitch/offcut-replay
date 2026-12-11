const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const http = require("node:http");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright");

const root = path.resolve(__dirname, "..");
const mime = { ".html":"text/html", ".js":"text/javascript", ".css":"text/css", ".png":"image/png", ".webp":"image/webp", ".ttf":"font/ttf" };
async function localServer() {
  const server = http.createServer(async (req, res) => {
    let file;
    try {
      file = path.resolve(root, "." + decodeURIComponent(new URL(req.url, "http://localhost").pathname));
      if (!file.startsWith(root + path.sep)) throw new Error("Outside workspace");
      const body = await fs.readFile(file);
      res.writeHead(200, { "Content-Type": mime[path.extname(file)] || "application/octet-stream" }); res.end(body);
    } catch { res.writeHead(404); res.end(); }
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  return server;
}

async function addPhoto(page, frame) {
  await frame.locator('[name="name"]').fill("Calibrated bench sheet");
  await frame.locator('[data-action="photo"]').click();
  const dialog = page.locator(".oc-photo");
  await dialog.locator("input[type=file]").setInputFiles(path.join(root, "assets", "calibration-sample.png"));
  await dialog.getByText("Outline detected.", { exact:false }).waitFor();
  await dialog.locator('[data-action="reference"]').click();
  const canvas = dialog.locator(".ocp-picture canvas"), box = await canvas.boundingBox();
  for (const x of [225,345]) await page.mouse.click(box.x + box.width*x/920, box.y + box.height*249/640);
  await dialog.getByLabel("Known reference length in millimetres").fill("100");
  await dialog.locator('[data-action="accept"]').click();
  await frame.getByText("Calibrated bench sheet", {exact:true}).waitFor();
}

async function batch(browser, url, served) {
  const context = await browser.newContext({ viewport:{width:1440,height:1080}, reducedMotion:"reduce" });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const errors=[], workers=[];
    page.on("pageerror", e => errors.push(e.message));
    page.on("worker", w => workers.push(w.url()));
    await page.goto(url);
    await page.evaluate(() => {
      const original = window.OffcutBatch.optimizeAsync;
      window.cooperativeRuns = 0;
      window.OffcutBatch.optimizeAsync = (...args) => { window.cooperativeRuns++; return original(...args); };
    });
    await page.locator("#batch-btn").click();
    const frame=page.locator(".ocb-modal");
    if (!served) {
      await addPhoto(page,frame);
      await frame.locator('[name="name"]').fill("Bench square");
      await frame.locator('[name="width"]').fill("240");
      await frame.locator('[name="height"]').fill("240");
      await frame.getByRole("button",{name:"Add rectangle"}).click();
      assert.equal(await frame.locator(".ocb-stock input:checked").count(),3);
      await frame.locator('[data-action="close"]').click();
      await page.reload();
      await page.locator("#batch-btn").click();
      assert.equal(await frame.locator(".ocb-stock input:checked").count(),3);
      await frame.getByRole("checkbox",{name:/Bench square/}).uncheck();
      await frame.locator('[data-action="run"]').click();
      await frame.getByText("Comparison complete.",{exact:true}).waitFor();
      assert.match(await frame.locator('[data-ui="intro"]').innerText(), /2 sheet orders/);
    }
    await frame.locator('[data-action="demo"]').click();
    await frame.getByText("Comparison complete.",{exact:true}).waitFor();
    const rows=frame.locator("tbody tr");
    assert.deepEqual(await rows.nth(0).locator("td").allTextContents(), ["24 / 27","0.18755 m²","2"]);
    assert.deepEqual(await rows.nth(1).locator("td").allTextContents(), ["27 / 27","0.32255 m²","5"]);
    assert.match(await frame.locator('[data-ui="intro"]').innerText(), /10 sheet orders/);
    assert.equal(await frame.locator('[data-ui="sheet"] option').count(),5);
    if (served && process.argv.includes("--evidence")) {
      await page.evaluate(()=>document.fonts.ready);
      await fs.mkdir(path.join(root,"evidence"),{recursive:true});
      await page.screenshot({path:path.join(root,"evidence","batch-comparison.png")});
    }
    await frame.locator('[data-ui="sheet"]').selectOption("4");
    assert.equal(await frame.locator(".od-part").count(),2);
    const [download]=await Promise.all([page.waitForEvent("download"),frame.locator('[data-action="export"]').click()]);
    assert.match(download.suggestedFilename(), /batch-best.*\.csv/);
    const csv=await fs.readFile(await download.path(),"utf8");
    assert.match(csv, /"Sheet name".*"X \(mm\)".*"Y \(mm\)"/);
    const placed=csv.split("\r\n").filter(row=>row.startsWith('"Fitted"'));
    assert.equal(placed.length,27);
    assert.equal(new Set(placed.map(line=>line.split(",")[1])).size,5);
    await frame.locator('[data-ui="scenario"]').selectOption("baseline");
    assert.match(await frame.locator('[data-ui="unplaced"]').innerText(), /3 × Shelf rail/);
    const [baselineDownload]=await Promise.all([page.waitForEvent("download"),frame.locator('[data-action="export"]').click()]);
    assert.match(baselineDownload.suggestedFilename(), /batch-input-order.*\.csv/);
    const baselineRows=(await fs.readFile(await baselineDownload.path(),"utf8")).split("\r\n");
    assert.equal(baselineRows.filter(row=>row.startsWith('"Fitted"')).length,24);
    assert.match(baselineRows.find(row=>row.startsWith('"Unplaced"')), /"A","Shelf rail","3"/);
    if (!served) {
      await frame.locator('[data-action="restore"]').click();
      assert.equal(await frame.locator(".ocb-stock input").count(),3);
      assert.equal(await frame.locator(".ocb-stock input:checked").count(),2);
      assert.equal(await frame.getByRole("checkbox",{name:/Bench square/}).isChecked(),false);
      await frame.getByRole("button",{name:"Remove Bench square",exact:true}).click();
      assert.equal(await frame.locator(".ocb-stock input:checked").count(),2);
      // Reload resets the spy, so worker absence plus a complete local search verifies file mode.
      assert.equal(workers.length,0);
    } else {
      assert.ok(workers.some(u=>new URL(u).pathname.endsWith("/batch-worker.js")));
      assert.equal(await page.evaluate(()=>window.cooperativeRuns),0);
    }
    await page.setViewportSize({width:375,height:812});
    assert.ok(await frame.evaluate(d=>d.scrollWidth<=d.clientWidth+1),"mobile dialog overflows");
    assert.deepEqual(errors,[]);
    console.log("PASS batch comparison, sheet selection and cut manifest in " + (served ? "HTTP worker" : "offline file mode; photo and stock persistence verified"));
  } finally { await context.close(); }
}

async function main() {
  const browser=await chromium.launch(process.env.BROWSER_PATH ? {executablePath:process.env.BROWSER_PATH} : {channel:"chromium"});
  let server;
  try {
    server=await localServer();
    await batch(browser,"http://127.0.0.1:"+server.address().port+"/index.html",true);
    await batch(browser,pathToFileURL(path.join(root,"index.html")).href,false);
  } finally {
    if(server) await new Promise(resolve=>server.close(resolve));
    await browser.close();
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
