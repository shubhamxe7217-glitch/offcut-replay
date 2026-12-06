(function (global) {
  "use strict";
  const MAX_STOCKS = 8;
  const MAX_COPIES = 100;
  const mm = n => Number(n).toLocaleString("en-IN", { maximumFractionDigits: 1 });
  const area = n => (n / 1e6).toLocaleString("en-IN", { maximumSignificantDigits: 5 }) + " m²";
  const money = n => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(n);
  const workerURL = new URL("batch-worker.js", document.currentScript.src).href;
  let active = null;
  const sessionStocks = new Map();
  const stockPrefix = material => "offcut-batch-stock-v1/" + encodeURIComponent(material) + "/";

  function savedStocks(material) {
    const prefix = stockPrefix(material), records = new Map();
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key?.startsWith(prefix)) continue;
        try {
          const s = JSON.parse(localStorage.getItem(key));
          if (s?.material === material && key === prefix + s.id && typeof s.name === "string" &&
              Number.isFinite(s.sheet?.width) && s.sheet.width > 0 && Number.isFinite(s.sheet.height) && s.sheet.height > 0 &&
              Number.isFinite(s.rate) && s.rate >= 0) records.set(key, s);
        } catch { /* Ignore unreadable individual records. */ }
      }
    } catch { /* File storage may be restricted by the browser. */ }
    for (const [key, s] of sessionStocks) if (key.startsWith(prefix)) records.set(key, s);
    return [...records.values()].filter(Boolean).sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  }
  function storeStock(stock, remove = false) {
    const key = stockPrefix(stock.material) + stock.id;
    try {
      if (remove) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(stock));
      sessionStocks.delete(key);
    } catch { sessionStocks.set(key, remove ? null : stock); }
  }

  function element(tag, text, parent) {
    const node = document.createElement(tag);
    node.textContent = text;
    if (parent) parent.append(node);
    return node;
  }
  function rectangle(id, name, width, height, material, rate) {
    return { id, name, material, rate, sheet: { width, height, material, polygon: [
      { x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: height }, { x: 0, y: height }
    ] } };
  }
  function workshopDemo() {
    const sizes = [[530,230], [505,225], [420,225], [355,185], [350,180]];
    const stocks = sizes.map(([width, height], i) => rectangle("S" + (i+1), "Plywood offcut S" + (i+1), width, height, "Plywood", 850));
    return { stocks, material: "Plywood", options: { kerf: 2, allowRotation: true }, pieces: [
      { id: "A", name: "Shelf rail", width: 500, height: 90, quantity: 4 },
      { id: "B", name: "Bin side", width: 105, height: 65, quantity: 10 },
      { id: "C", name: "Divider", width: 100, height: 65, quantity: 7 },
      { id: "D", name: "End panel", width: 80, height: 60, quantity: 6 }
    ] };
  }

  function exportManifest(scenario, pieces) {
    const rows = [["Status","Sheet ID","Sheet name","Sequence on sheet","Piece ID","Piece name","Quantity","X (mm)","Y (mm)","Width (mm)","Height (mm)","Rotated 90 degrees"]];
    const measured = n => Math.round(n * 1000) / 1000;
    for (const { stock, placements } of scenario.sheets) {
      placements.forEach((p, i) => rows.push(["Fitted", stock.id, stock.name, i+1, p.id, p.name, 1,
        measured(p.x), measured(p.y), measured(p.width), measured(p.height), p.rotated ? "Yes" : "No"]));
    }
    for (const p of scenario.unplaced) {
      const requested = pieces.find(item => item.id === p.id);
      rows.push(["Unplaced","","","",p.id,p.name,p.quantity,"","",requested.width,requested.height,""]);
    }
    function cell(value) {
      let s = String(value);
      if (typeof value === "string" && /^[\s]*[=+@-]/.test(s)) s = "'" + s;
      return '"' + s.replaceAll('"', '""') + '"';
    }
    const csv = "\uFEFF" + rows.map(row => row.map(cell).join(",")).join("\r\n") + "\r\n";
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url; link.download = "offcut-replay-batch-cut-list.csv";
    document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  function open(workspace) {
    if (active?.open) active.close();
    const opener = document.activeElement;
    const dialog = document.createElement("dialog");
    dialog.className = "ocb-modal";
    dialog.setAttribute("aria-labelledby", "ocb-title");
    dialog.innerHTML = `
      <header class="ocb-head"><div><h2 id="ocb-title">Virtual batch planner</h2>
        <p class="ocb-note">Fit a cut list across several physical sheets of the same material.</p></div>
        <button class="ocb-close" data-action="close" aria-label="Close batch planner">×</button></header>
      <div class="ocb-body"><div class="ocb-input">
        <fieldset><legend>Available sheets</legend><p class="ocb-note" data-ui="material"></p><div data-ui="stocks"></div></fieldset>
        <details class="ocb-add"><summary>Add a physical sheet</summary><form>
          <label class="ocb-field">Sheet name<input name="name" maxlength="70" placeholder="e.g. Bench offcut"></label>
          <button type="button" data-action="photo">Add sheet photo</button>
          <div class="ocb-dimensions"><label class="ocb-field">Width (mm)<input name="width" type="number" min="0.1" max="100000" step="any" required></label>
            <label class="ocb-field">Height (mm)<input name="height" type="number" min="0.1" max="100000" step="any" required></label></div>
          <button type="submit">Add rectangle</button></form></details>
        <details><summary data-ui="cut-list"></summary><ul class="ocb-request-list" data-ui="pieces"></ul></details>
        <p class="ocb-note" data-ui="settings"></p>
        <div class="ocb-actions"><button class="ocb-run" data-action="run">Compare layouts</button><button class="ocb-demo" data-action="demo">Run workshop demo</button>
          <button data-action="restore" hidden>Use workspace inputs</button><button data-action="stop" hidden>Stop search</button></div>
        <p class="ocb-note">Select up to 8 physical sheets for a cut list of up to 100 pieces.</p>
        <p role="status" aria-live="polite" data-ui="status"></p>
      </div><section class="ocb-output" aria-labelledby="ocb-results-title">
        <h3 id="ocb-results-title">Layout comparison</h3><p class="ocb-note" data-ui="intro">Compare the listed sheet order with alternative orders.</p>
        <div data-ui="results" hidden><table class="ocb-table"><thead><tr><th scope="col">Plan</th><th scope="col">Pieces fitted</th>
          <th scope="col">Area reused</th><th scope="col">Sheets used</th></tr></thead><tbody></tbody></table>
          <p data-ui="gain"></p><p class="ocb-note" data-ui="value"></p><div class="ocb-views">
            <label class="ocb-field">Inspect plan<select data-ui="scenario"><option value="best">Best found</option><option value="baseline">Input order</option></select></label>
            <label class="ocb-field">Sheet layout<select data-ui="sheet"></select></label></div>
          <div data-ui="plot" class="ocb-plot"></div><p data-ui="allocation" class="ocb-summary"></p>
          <p class="ocb-unplaced" data-ui="unplaced" hidden></p><button data-action="export">Export best cut list (CSV)</button>
          <p class="ocb-note">CSV coordinates start at the top-left of each sheet’s bounding box.</p>
        </div></section></div>`;
    document.body.append(dialog);
    active = dialog;
    const ui = key => dialog.querySelector('[data-ui="' + key + '"]');
    const action = key => dialog.querySelector('[data-action="' + key + '"]');
    const form = dialog.querySelector("form");
    let data, selected, demoMode, result = null, busy = false, ticket = 0;
    let closeWorker = null;
    const count = () => data.pieces.reduce((sum, p) => sum + p.quantity, 0);
    const status = message => { ui("status").textContent = message; };
    const emptyResult = "Compare the listed sheet order with alternative orders.";

    function configure() {
      const valid = selected.size && selected.size <= MAX_STOCKS && count() > 0 && count() <= MAX_COPIES;
      action("run").disabled = busy || !valid;
      action("stop").hidden = !busy;
      action("export").disabled = busy || !result;
    }
    function stop() {
      ticket++;
      if (closeWorker) closeWorker();
      busy = false; configure();
    }
    function clearResults() {
      stop();
      result = null;
      ui("results").hidden = true;
      ui("intro").textContent = emptyResult;
      configure();
    }
    function inputs() {
      ui("stocks").replaceChildren();
      data.stocks.forEach(stock => {
        const row = element("div", "", ui("stocks")); row.className = "ocb-stock-row";
        const label = element("label", "", row); label.className = "ocb-stock";
        const check = document.createElement("input"); check.type = "checkbox"; check.checked = selected.has(stock.id);
        label.append(check);
        const info = element("span", "", label);
        element("strong", stock.name, info);
        element("small", mm(stock.sheet.width) + " × " + mm(stock.sheet.height) + " mm", info);
        if (stock.added) {
          const remove = element("button", "Remove", row);
          remove.setAttribute("aria-label", "Remove " + stock.name);
          remove.onclick = () => {
            if (!demoMode) storeStock(stock, true);
            data.stocks = data.stocks.filter(s => s.id !== stock.id);
            selected.delete(stock.id); clearResults(); inputs(); status(stock.name + " removed.");
          };
        }
        check.onchange = () => {
          if (check.checked) selected.add(stock.id); else selected.delete(stock.id);
          clearResults();
          status(selected.size > MAX_STOCKS ? "Select at most 8 sheets." : "");
        };
      });
      if (!data.stocks.length) element("p", "Add a sheet to start.", ui("stocks"));
      ui("material").textContent = data.material + (demoMode ? " · temporary workshop demo stock." : " · check each physical sheet once.");
      ui("settings").textContent = mm(data.options.kerf) + " mm kerf · 90° rotation " + (data.options.allowRotation ? "allowed" : "off");
      ui("cut-list").textContent = "Requested cut list · " + count() + " pieces";
      ui("pieces").replaceChildren();
      data.pieces.forEach(p => element("li", p.quantity + " × " + p.name + " · " + mm(p.width) + " × " + mm(p.height) + " mm", ui("pieces")));
      configure();
    }
    function load(source, demo) {
      data = structuredClone(source);
      demoMode = demo;
      if (!demo) data.stocks.push(...savedStocks(data.material).filter(s => !data.stocks.some(existing => existing.id === s.id)));
      data.options = { kerf: 0, allowRotation: true, ...data.options };
      selected = new Set(data.stocks.slice(0, MAX_STOCKS).map(s => s.id));
      clearResults(); inputs(); status(count() > MAX_COPIES ? "Reduce the workspace cut list to 100 pieces." : "");
      action("restore").hidden = !demo;
      dialog.querySelector(".ocb-add").open = data.stocks.length < 2;
      form.reset();
    }
    function addStock(sheet, fallback) {
      const id = "stock-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2,10);
      let fallbackNumber = 1;
      while (data.stocks.some(s => s.name === fallback + " " + fallbackNumber)) fallbackNumber++;
      const name = form.elements.name.value.trim() || fallback + " " + fallbackNumber;
      const shape = { width: sheet.width, height: sheet.height };
      if (sheet.polygon) shape.polygon = sheet.polygon.map(({x,y}) => ({x,y}));
      const stock = { id, name, material: data.material, rate: data.stocks[0]?.rate ?? 0,
        sheet: shape, added: true, createdAt: Date.now() };
      data.stocks.push(stock);
      if (!demoMode) storeStock(stock);
      if (selected.size < MAX_STOCKS) selected.add(id);
      clearResults(); inputs(); form.reset();
      status(selected.has(id) ? name + " added to the batch." : name + " added. Deselect another sheet to include it.");
    }

    function showSheet() {
      const scenario = result[ui("scenario").value];
      const row = scenario.sheets[Number(ui("sheet").value)];
      ui("plot").hidden = !row;
      ui("allocation").textContent = "";
      if (!row) return;
      const summary = new Map();
      row.placements.forEach(p => summary.set(p.name, (summary.get(p.name) || 0) + 1));
      ui("allocation").textContent = Array.from(summary, ([name, qty]) => qty + " × " + name).join(" · ");
      OffcutDiagram.render(ui("plot"), { sheet: row.stock.sheet, placements: row.placements, material: data.material, step: null });
    }
    function views() {
      const scenario = result[ui("scenario").value];
      const selector = ui("sheet"); selector.replaceChildren();
      scenario.sheets.forEach((row, i) => selector.add(new Option((i + 1) + " · " + row.stock.name, i)));
      selector.disabled = !scenario.sheets.length;
      ui("unplaced").hidden = !scenario.unplaced.length;
      ui("unplaced").textContent = "Unplaced: " + scenario.unplaced.map(p => p.quantity + " × " + p.name).join(", ");
      showSheet();
    }
    function results() {
      ui("results").hidden = false;
      ui("intro").textContent = result.trials + " sheet order" + (result.trials === 1 ? "" : "s") + " evaluated with the same cut settings. Ranked by reused area, then fitted count and fewer sheets.";
      const tbody = dialog.querySelector("tbody"); tbody.replaceChildren();
      for (const [title, value] of [["Input order", result.baseline], ["Best found", result.best]]) {
        const row = element("tr", "", tbody), heading = element("th", title, row); heading.scope = "row";
        for (const v of [value.fitCount + " / " + count(), area(value.usedArea), value.sheetCount]) element("td", v, row);
      }
      const addedArea = result.best.usedArea - result.baseline.usedArea;
      ui("gain").textContent = addedArea > 1e-6 ? area(addedArea) + " more material reused than in input order." : "";
      ui("value").textContent = "Best plan replacement value: " + money(result.best.value) + " at the selected sheets’ rates.";
      ui("scenario").value = "best"; views();
    }
    function runWorker(stock, key, progress) {
      return new Promise((resolve, reject) => {
        const worker = new Worker(workerURL);
        function finish(callback, value) { worker.terminate(); closeWorker = null; callback(value); }
        closeWorker = () => finish(reject, new Error("Search stopped."));
        worker.onerror = () => finish(resolve, null);
        worker.onmessage = ({ data: message }) => {
          if (key !== ticket) return;
          if (message.result) finish(resolve, message.result);
          else if (message.error) finish(reject, new Error(message.error));
          else progress(message.completed, message.total);
        };
        worker.postMessage({ stocks: stock, pieces: data.pieces, options: data.options });
      });
    }
    async function run() {
      if (action("run").disabled) return;
      clearResults();
      const key = ticket, stock = data.stocks.filter(s => selected.has(s.id));
      const { pieces, options } = data;
      busy = true; configure(); status("Comparing sheet orders…");
      const progress = (completed, total) => {
        if (key !== ticket) throw new Error("Search stopped.");
        status("Compared " + completed + " of " + total + " orders.");
      };
      try {
        let output;
        if (location.protocol !== "file:" && typeof Worker === "function") {
          try { output = await runWorker(stock, key, progress); }
          catch (error) { if (key !== ticket || error.name !== "SecurityError") throw error; }
        }
        if (!output && key === ticket) output = await OffcutBatch.optimizeAsync(stock, pieces, options, progress);
        if (key !== ticket) return;
        result = output; results(); status("Comparison complete.");
        if (matchMedia("(max-width:700px)").matches) dialog.querySelector(".ocb-output").scrollIntoView({ block:"start" });
      } catch (error) {
        if (key === ticket) status(error.message || "Unable to compare layouts.");
      } finally { if (key === ticket) { busy = false; configure(); } }
    }
    form.onsubmit = event => {
      event.preventDefault();
      addStock({ width: form.elements.width.valueAsNumber, height: form.elements.height.valueAsNumber }, "Rectangle");
    };
    action("photo").onclick = () => {
      if (busy) status("Search stopped.");
      stop();
      OffcutPhoto.open(sheet => { if (dialog.open) addStock(sheet, "Photo sheet"); });
    };
    action("run").onclick = run;
    action("demo").onclick = () => { load(workshopDemo(), true); run(); };
    action("restore").onclick = () => load(workspace, false);
    action("stop").onclick = () => { stop(); status("Search stopped."); };
    action("close").onclick = () => dialog.close();
    action("export").onclick = () => {
      exportManifest(result.best, data.pieces);
      status("Best cut list exported with sheet names and coordinates in mm.");
    };
    ui("sheet").onchange = showSheet;
    ui("scenario").onchange = views;
    dialog.addEventListener("close", () => {
      stop(); dialog.remove();
      if (active === dialog) { active = null; if (opener?.isConnected) opener.focus(); }
    }, { once: true });
    load(workspace, false);
    dialog.showModal();
    action("close").focus();
  }
  global.OffcutBatchUI = { open };
})(window);
