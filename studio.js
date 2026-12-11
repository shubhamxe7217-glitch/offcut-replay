(function () {
  "use strict";
  const byId = (id) => document.getElementById(id);
  const icons = {
    recover: '<path d="M3 4h18v8h-8v8H3Z"/><path d="m6 15 4-4m-4 0 7-7" />',
    download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
    print: '<path d="M7 8V3h10v5m-10 9H4V8h16v9h-3M7 14h10v7H7ZM7 11h1"/>',
    scan: '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M5 12h14"/>',
    "arrow-right": '<path d="M4 12h15m-6-6 6 6-6 6"/>',
    "arrow-up-right": '<path d="M6 18 18 6M7 6h11v11"/>',
    sliders:
      '<path d="M3 7h4m4 0h10M3 17h10m4 0h4"/><circle cx="9" cy="7" r="2"/><circle cx="15" cy="17" r="2"/>',
    layers: '<path d="m3 8 9-5 9 5-9 5-9-5Zm0 4.5 9 5 9-5m-18 4.5 9 5 9-5"/>',
    sheet:
      '<path d="m2 10 11-6 9 5-11 6-9-5Zm0 0v3l9 5 11-6V9M2 15l9 5 11-6"/>',
    grid: '<rect x="3" y="3" width="8" height="10" rx="1"/><rect x="14" y="3" width="7" height="6" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="8" height="5" rx="1"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    pencil: '<path d="m4 16-1 5 5-1L20 8l-4-4L4 16Zm10-10 4 4"/>',
    nest: '<path d="M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6"/><path d="M7 7h5v10H7zm8 0h2v4h-2zm0 7h2v3h-2z"/>',
    play: '<path d="m7 4 13 8-13 8Z" fill="currentColor" stroke="none"/>',
    pause: '<path d="M7 5v14m10-14v14" stroke-width="4"/>',
    reset: '<path d="M4 11a8 8 0 1 1 2 7M4 5v6h6"/>',
    pie: '<path d="M11 3a9 9 0 1 0 10 10H11V3Zm4 0v6h6a8 8 0 0 0-6-6Z"/>',
    coins:
      '<ellipse cx="10" cy="7" rx="7" ry="3"/><path d="M3 7v4c0 2 3 3 7 3s7-1 7-3V7M3 11v4c0 2 3 3 7 3m4 0c4 0 7-2 7-4m-7 8c4 0 7-2 7-4v-4"/>',
    x: '<path d="m6 6 12 12M18 6 6 18"/>',
  };
  function paintIcons(root = document) {
    root.querySelectorAll("[data-icon]").forEach((el) => {
      el.innerHTML =
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        icons[el.dataset.icon] +
        "</svg>";
    });
  }
  const samples = [
    {
      material: "Plywood",
      width: 800,
      height: 500,
      notchWidth: 165,
      notchHeight: 140,
      rate: 850,
    },
    {
      material: "Cardboard",
      width: 650,
      height: 450,
      notchWidth: 0,
      notchHeight: 0,
      rate: 90,
    },
    {
      material: "Plastic",
      width: 700,
      height: 480,
      notchWidth: 120,
      notchHeight: 110,
      rate: 620,
    },
  ];
  const mm = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 });
  const calculationNumber = new Intl.NumberFormat("en-IN", { maximumSignificantDigits: 15 });
  const currency = new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  });
  const storageKey = "offcut-replay-studio-v1";
  function makeSheet(sample) {
    const {
      width: w,
      height: h,
      notchWidth: nw,
      notchHeight: nh,
      material,
    } = sample;
    const coords = nw
      ? [
          [0, 0],
          [w, 0],
          [w, h - nh],
          [w - nw, h - nh],
          [w - nw, h],
          [0, h],
        ]
      : [
          [0, 0],
          [w, 0],
          [w, h],
          [0, h],
        ];
    return {
      width: w,
      height: h,
      material,
      source: "Sample sheet",
      polygon: coords.map(([x, y]) => ({ x, y })),
    };
  }
  const defaultState = {
    sheet: makeSheet(samples[0]),
    rate: samples[0].rate,
    kerf: 3,
    allowRotation: true,
    pieces: [
      { id: "A", name: "Side panel", width: 310, height: 200, quantity: 2 },
      { id: "B", name: "Shelf", width: 250, height: 160, quantity: 2 },
      { id: "C", name: "Brace", width: 150, height: 75, quantity: 3 },
    ],
  };
  function restoredState() {
    try {
      const data = JSON.parse(localStorage.getItem(storageKey));
      if (
        data &&
        samples.some((s) => s.material === data.sheet?.material) &&
        data.sheet.width > 0 &&
        data.sheet.height > 0 &&
        Array.isArray(data.sheet.polygon) &&
        data.sheet.polygon.length >= 3 &&
        data.sheet.polygon.length <= 1000 &&
        Array.isArray(data.pieces) &&
        data.pieces.every(
          (p) =>
            typeof p.name === "string" &&
            typeof p.id === "string" &&
            Number.isInteger(p.quantity) &&
            p.quantity > 0 &&
            p.width > 0 &&
            p.height > 0,
        ) &&
        data.pieces.reduce((n, p) => n + p.quantity, 0) <= 100 &&
        Number.isFinite(data.rate) &&
        data.rate >= 0 &&
        Number.isFinite(data.kerf) &&
        data.kerf >= 0 &&
        typeof data.allowRotation === "boolean"
      ) {
        delete data.pending;
        return data;
      }
    } catch {
      /* Local file storage may be unavailable. */
    }
    return JSON.parse(JSON.stringify(defaultState));
  }
  let state = restoredState();
  let plan = null,
    step = null,
    selectedId = null,
    timer = null,
    toastTimer = null;
  let remnant = null,
    showRemnant = false;
  function save() {
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
    } catch {
      /* The current session remains usable. */
    }
  }
  const setText = (id, value) => {
    byId(id).textContent = value;
  };
  function toast(message) {
    clearTimeout(toastTimer);
    setText("toast", message);
    toastTimer = setTimeout(() => setText("toast", ""), 2800);
  }
  function stop() {
    clearInterval(timer);
    timer = null;
  }
  function totalRequested() {
    return state.pieces.reduce((n, p) => n + p.quantity, 0);
  }
  function area(value) {
    return (
      new Intl.NumberFormat("en-IN", { maximumSignificantDigits: 3 }).format(
        value / 1000000,
      ) + " m²"
    );
  }
  function remnantKey() {
    if (!remnant) return "";
    const signature = JSON.stringify([
      state.sheet.stockId || state.sheet.source,
      state.sheet.material,
      state.sheet.polygon,
      ...(state.sheet.holes?.length ? [state.sheet.holes] : []),
      plan.placements.map((p) => [p.x, p.y, p.width, p.height]),
      state.kerf,
      remnant,
    ]);
    let hash = 2166136261;
    for (let i = 0; i < signature.length; i++)
      hash = Math.imul(hash ^ signature.charCodeAt(i), 16777619);
    return "offcut-" + (hash >>> 0).toString(36);
  }
  function stockFamily(sheet) {
    return sheet.rootStockId || sheet.stockId || "sample-" + sheet.material;
  }
  function batchPlanner(demo = false) {
    stop();
    renderDiagram();
    const { sheet, pieces, rate, kerf, allowRotation } = state;
    const stocks = [{ id: "active", name: sheet.material + " · current sheet", sheet, rate }];
    const usedFamilies = new Set([stockFamily(sheet)]);
    let records = [];
    try { records = OffcutLibrary.list(); } catch { /* Additional stock can be entered in the planner. */ }
    for (const record of records) {
      const family = record.rootStockId || record.key;
      if (record.material !== sheet.material || usedFamilies.has(family) || record.key === remnantKey()) continue;
      stocks.push({ id: record.key, name: record.name, sheet: makeSheet(record), rate: record.rate });
      usedFamilies.add(family);
    }
    OffcutBatchUI.open({ stocks, pieces, material: sheet.material, options: {kerf, allowRotation} }, { demo });
  }
  function renderRemnant() {
    let items = [];
    try {
      items = OffcutLibrary.list();
    } catch {
      /* Planning also works with browser storage disabled. */
    }
    setText("library-count", "(" + items.length + ")");
    const saved = remnant && items.some((item) => item.key === remnantKey());
    const canSave = remnant && remnant.width >= 0.1 && remnant.height >= 0.1;
    setText(
      "remnant-details",
      canSave
        ? mm.format(remnant.width) +
            " × " +
            mm.format(remnant.height) +
            " mm · rectangular stock available after this plan"
        : "No reusable rectangle found in this plan.",
    );
    byId("show-remnant").disabled = !canSave;
    byId("show-remnant").setAttribute("aria-pressed", String(showRemnant));
    setText("show-remnant", showRemnant ? "Hide on plan" : "Show on plan");
    byId("save-remnant").disabled = !canSave || saved;
    byId("save-remnant").lastChild.textContent = saved
      ? "Saved to library"
      : "Save offcut";
  }
  function renderDiagram() {
    if (plan?.error) {
      setText("diagram", plan.error);
      byId("play-btn").disabled = byId("timeline").disabled = byId("overview-btn").disabled = true;
      return;
    }
    OffcutDiagram.render(byId("diagram"), {
      sheet: state.sheet,
      placements: plan?.placements || [],
      step,
      selectedId,
      remnant: showRemnant && step === null ? remnant : null,
      material: state.sheet.material,
      onSelect: (id) => editPiece(id),
    });
    const n = plan?.placements.length || 0;
    byId("timeline").max = Math.max(n, 1);
    byId("timeline").value = step ?? 0;
    byId("timeline").setAttribute(
      "aria-valuetext",
      step === null ? "Overview" : step + " of " + n + " pieces",
    );
    setText("step-label", step === null ? "Overview" : step + " / " + n);
    byId("play-btn").disabled = byId("timeline").disabled = !n;
    byId("overview-btn").disabled = step === null;
    setText(
      "play-label",
      timer ? "Pause" : step !== null && step < n ? "Continue" : "Play replay",
    );
    const glyph = byId("play-btn").firstElementChild;
    glyph.dataset.icon = timer ? "pause" : "play";
    paintIcons(byId("play-btn"));
  }
  function renderPieces() {
    const list = byId("piece-list");
    list.replaceChildren();
    state.pieces.forEach((p) => {
      const row = document.createElement("button");
      row.type = "button";
      row.className = "piece-row";
      row.innerHTML =
        '<span class="part-id"></span><span class="piece-data"><strong></strong><span class="meta"></span></span><span class="qty"></span><span class="edit-glyph" data-icon="pencil"></span>';
      row.querySelector(".part-id").textContent = p.id;
      row.querySelector("strong").textContent = p.name;
      row.querySelector(".meta").textContent =
        mm.format(p.width) + " × " + mm.format(p.height) + " mm" +
        (p.grainLocked ? " · Grain locked ↔" : "");
      row.querySelector(".qty").textContent = "×" + p.quantity;
      row.setAttribute(
        "aria-label",
        "Edit " + p.name + ", " + p.quantity + " requested" +
          (p.grainLocked ? ", grain locked along sheet width" : ""),
      );
      row.addEventListener("click", () => editPiece(p.id));
      list.append(row);
    });
    if (!state.pieces.length) {
      const empty = document.createElement("p");
      empty.className = "empty";
      empty.textContent = "Add a piece to start a cutting plan.";
      list.append(empty);
    }
    paintIcons(list);
  }
  function render() {
    const s = state.sheet,
      n = plan.placements.length,
      total = totalRequested();
    setText("sheet-name", s.material + " offcut");
    setText(
      "sheet-dim",
      mm.format(s.width) + " × " + mm.format(s.height) + " mm",
    );
    setText("sheet-source", s.source);
    setText("sheet-area", area(plan.sheetArea));
    const zoneCount = s.holes?.length || 0;
    setText("zones-btn", zoneCount ? "No-cut zones (" + zoneCount + ")" : "Mark holes or damage");
    byId("zone-key").hidden = !zoneCount;
    byId("material-symbol").dataset.material = s.material;
    byId("edit-sheet").disabled = Boolean(plan.error);
    if (plan.error) {
      setText("layout-status", "Stock needs review");
      setText("sheet-area", "—");
      setText("fit-count", "Check the no-cut zones or import a new sheet.");
      for (const id of ["export-btn", "print-cut-sheet", "csv-btn", "optimize-btn"]) byId(id).disabled = true;
      for (const id of ["cost-stat", "used-stat", "util-stat"]) setText(id, "—");
      renderPieces();
      renderDiagram();
      renderRemnant();
      return;
    }
    setText(
      "layout-status",
      !total
        ? "Ready for pieces"
        : n === total
          ? "Layout ready"
          : n
            ? "Partial fit"
            : "No pieces fit",
    );
    byId("layout-status").classList.toggle("partial", n < total);
    setText("fit-count", n + " / " + total + " fitted");
    const missed = plan.unplaced;
    byId("unplaced").hidden = !missed.length;
    setText(
      "unplaced",
      missed.length
        ? "Couldn’t fit " +
            missed.map((p) => p.quantity + " × " + p.name).join(", ") +
            ". Try smaller dimensions or a different sheet."
        : "",
    );
    setText("used-stat", area(plan.usedArea));
    setText("util-stat", mm.format(plan.utilization) + "%");
    setText(
      "remainder-stat",
      area(Math.max(0, plan.sheetArea - plan.usedArea)) + " outside fitted pieces",
    );
    const fittedSquareMetres = plan.usedArea / 1000000;
    const savings = currency.format(fittedSquareMetres * state.rate);
    setText("cost-stat", savings);
    setText(
      "savings-calculation",
      calculationNumber.format(fittedSquareMetres) + " m² × ₹" +
        calculationNumber.format(state.rate) + "/m² = " + savings,
    );
    byId("export-btn").disabled = !n;
    byId("print-cut-sheet").disabled = !n;
    byId("csv-btn").disabled = !total;
    byId("optimize-btn").disabled = !total;
    renderPieces();
    renderDiagram();
    renderRemnant();
  }
  function optimize(announce = true) {
    stop();
    step = null;
    selectedId = null;
    try {
      plan = OffcutEngine.optimize(state.sheet, state.pieces, {
        kerf: state.kerf,
        allowRotation: state.allowRotation,
      });
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      // Retain a damaged saved plan for correction instead of overwriting it with sample stock.
      plan = { error: error.message, placements: [], sheetArea: 0 };
      remnant = null;
      render();
      return;
    }
    remnant = plan.placements.length
      ? OffcutEngine.findRemnant(state.sheet, plan.placements, state.kerf)
      : null;
    showRemnant = false;
    save();
    render();
    if (announce) {
      const total = totalRequested();
      toast(
        total
          ? "Layout updated · " + plan.placements.length + " of " + total + " pieces fit"
          : "Layout updated · ready for pieces",
      );
    }
  }
  const dialog = byId("editor"),
    body = byId("editor-body");
  function show(title, html) {
    stop();
    renderDiagram();
    setText("editor-title", title);
    body.innerHTML = html;
    paintIcons(body);
    dialog.showModal();
  }
  function close() {
    dialog.close();
  }
  dialog.addEventListener("close", () => {
    selectedId = null;
    renderDiagram();
  });
  byId("close-editor").onclick = close;
  function form(title, fields, buttonText, onSave, extra = "") {
    show(
      title,
      '<form class="form-layout">' +
        fields +
        '<p class="form-error" role="alert"></p><div class="form-actions">' +
        extra +
        '<button type="submit" class="button optimize"></button></div></form>',
    );
    const el = body.querySelector("form");
    el.querySelector('[type="submit"]').textContent = buttonText;
    el.onsubmit = (event) => {
      event.preventDefault();
      const error = onSave(new FormData(el));
      if (error) el.querySelector(".form-error").textContent = error;
      else close();
    };
    return el;
  }
  function pieceId() {
    let n = 0;
    while (true) {
      let k = n++,
        id = "";
      do {
        id = String.fromCharCode(65 + (k % 26)) + id;
        k = Math.floor(k / 26) - 1;
      } while (k >= 0);
      if (!state.pieces.some((p) => p.id === id)) return id;
    }
  }
  const sizeFields =
    '<div class="two"><label>Width (mm)<input name="width" type="number" min="0.1" max="100000" step="any" required></label><label>Height (mm)<input name="height" type="number" min="0.1" max="100000" step="any" required></label></div>';
  function editPiece(id) {
    const existing = state.pieces.find((p) => p.id === id);
    selectedId = id ?? null;
    const el = form(
      existing ? "Edit piece" : "Add a piece",
      '<p class="form-hint">Enter a rectangular part. Use equal sides for a square. For a custom design, reserve its full rectangular blank and mark the final shape with a template.</p>' +
        '<label>Piece name<input name="name" maxlength="50" required></label>' +
        sizeFields +
        '<label>Quantity<input name="quantity" type="number" min="1" max="100" step="1" required></label>' +
        '<div><label class="check"><input type="checkbox" name="grainLocked" aria-describedby="grain-hint">Lock grain</label>' +
        '<p class="form-hint" id="grain-hint">Keep the piece width parallel to the sheet width. Locked pieces stay unrotated.</p></div>',
      existing ? "Save piece" : "Add piece",
      (data) => {
        const name = data.get("name").trim();
        if (!name) return "Enter a piece name.";
        const quantity = Number(data.get("quantity"));
        if (totalRequested() - (existing?.quantity || 0) + quantity > 100)
          return "A plan can include up to 100 pieces.";
        const piece = {
          id: existing?.id || pieceId(),
          name,
          width: Number(data.get("width")),
          height: Number(data.get("height")),
          quantity,
          grainLocked: data.has("grainLocked"),
        };
        if (existing) Object.assign(existing, piece);
        else state.pieces.push(piece);
        optimize();
      },
      existing
        ? '<button type="button" class="small-link danger" id="remove-piece">Remove piece</button>'
        : "",
    );
    const initial = existing || {
      name: "",
      width: "",
      height: "",
      quantity: 1,
    };
    for (const key of ["name", "width", "height", "quantity"])
      el.elements[key].value = initial[key];
    el.elements.grainLocked.checked = initial.grainLocked === true;
    if (existing)
      byId("remove-piece").onclick = () => {
        state.pieces = state.pieces.filter((p) => p.id !== id);
        optimize();
        close();
      };
    el.elements.name.focus();
  }
  function editSheet() {
    const s = state.sheet;
    const el = form(
      "Edit material sheet",
      '<label>Material<select name="material"><option>Plywood</option><option>Cardboard</option><option>Plastic</option></select></label>' +
        sizeFields +
        '<label class="check"><input type="checkbox" name="rectangle">Use a rectangular stock outline</label><p class="form-hint">Width and height resize the outline and its no-cut zones. The checkbox replaces the outside edge only.</p>',
      "Apply sheet",
      (data) => {
        const w = Number(data.get("width")),
          h = Number(data.get("height")),
          material = data.get("material"),
          rectangle = data.has("rectangle");
        const resize = p => ({ x: p.x * w / s.width, y: p.y * h / s.height });
        const polygon = rectangle
          ? makeSheet({ width: w, height: h, material }).polygon
          : s.polygon.map(resize);
        const next = {
          ...s,
          width: w,
          height: h,
          material,
          polygon,
          holes: (s.holes || []).map(ring => ring.map(resize)),
          source: rectangle
            ? "Manual rectangle"
            : w === s.width && h === s.height
              ? s.source
              : "Resized outline",
        };
        try { OffcutEngine.validateSheet(next); }
        catch (error) { return error.message; }
        if (material !== s.material)
          state.rate = samples.find((item) => item.material === material).rate;
        state.sheet = next;
        optimize();
      },
    );
    for (const key of ["width", "height", "material"])
      el.elements[key].value = s[key];
  }
  function settings(rateOnly = false) {
    const el = form(
      rateOnly ? "Material rate" : "Cut settings",
      (rateOnly
        ? ""
        : '<label>Cut width / kerf (mm)<input type="number" name="kerf" step="any" min="0" max="100" required></label><label class="check"><input type="checkbox" name="rotation">Allow 90° rotation</label>') +
        '<label>Replacement material rate (₹/m²)<input type="number" name="rate" step="any" min="0" max="10000000" required></label><p class="form-hint">Fitted area × your supplier’s rate estimates replacement value. Actual savings depend on the purchase you avoid.</p>',
      "Save settings",
      (data) => {
        const newKerf = rateOnly ? state.kerf : Number(data.get("kerf")),
          rotate = rateOnly ? state.allowRotation : data.has("rotation");
        const layoutChanged =
          newKerf !== state.kerf || rotate !== state.allowRotation;
        Object.assign(state, {
          kerf: newKerf,
          allowRotation: rotate,
          rate: Number(data.get("rate")),
        });
        if (layoutChanged) optimize();
        else {
          save();
          render();
          toast("Material rate saved");
        }
      },
    );
    el.elements.rate.value = state.rate;
    if (!rateOnly) {
      el.elements.kerf.value = state.kerf;
      el.elements.rotation.checked = state.allowRotation;
    }
  }
  function chooseSample() {
    show("Choose a sample sheet", '<div class="sample-options"></div>');
    const list = body.firstElementChild;
    samples.forEach((s) => {
      const item = document.createElement("button");
      item.className = "sample-option";
      item.innerHTML =
        '<span class="material-symbol" data-icon="sheet"></span><span><strong>' +
        s.material +
        " offcut</strong><small>" +
        s.width +
        " × " +
        s.height +
        " mm · " +
        (s.notchWidth ? "Notched sheet" : "Rectangle") +
        '</small></span><span data-icon="arrow-right"></span>';
      item.firstElementChild.dataset.material = s.material;
      item.onclick = () => {
        state.sheet = makeSheet(s);
        state.rate = s.rate;
        optimize(false);
        close();
        toast(s.material + " sample loaded");
      };
      list.append(item);
    });
    paintIcons(list);
  }
  function exportPlan() {
    if (!plan?.placements.length) return;
    stop();
    step = null;
    selectedId = null;
    renderDiagram();
    const svg = OffcutDiagram.exportSvg(byId("diagram"));
    download(svg, "image/svg+xml;charset=utf-8", "plan.svg");
    toast("Full layout exported as SVG");
  }
  function download(content, mime, suffix) {
    const link = document.createElement("a");
    const url = URL.createObjectURL(new Blob([content], { type: mime }));
    link.href = url;
    link.download =
      "offcut-replay-" + state.sheet.material.toLowerCase() + "-" + suffix;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  function exportCutList() {
    if (!plan) return;
    const formatNumber = (n) => Math.round(n * 1000) / 1000;
    const rows = [
      [
        "Status",
        "Sequence",
        "Piece ID",
        "Name",
        "Quantity",
        "X (mm)",
        "Y (mm)",
        "Width (mm)",
        "Height (mm)",
        "Rotated 90 degrees",
        "Grain locked along sheet width",
      ],
    ];
    plan.placements.forEach((p, i) =>
      rows.push([
        "Fitted",
        i + 1,
        p.id,
        p.name,
        1,
        formatNumber(p.x),
        formatNumber(p.y),
        formatNumber(p.width),
        formatNumber(p.height),
        p.rotated ? "Yes" : "No",
        p.grainLocked ? "Yes" : "No",
      ]),
    );
    plan.unplaced.forEach((p) => {
      const request = state.pieces.find((item) => item.id === p.id);
      rows.push([
        "Unplaced",
        "",
        p.id,
        p.name,
        p.quantity,
        "",
        "",
        request.width,
        request.height,
        "",
        request.grainLocked ? "Yes" : "No",
      ]);
    });
    function cell(value) {
      let text = String(value);
      if (typeof value === "string" && /^[\s]*[=+@-]/.test(text))
        text = "'" + text;
      return '"' + text.replaceAll('"', '""') + '"';
    }
    download(
      "\uFEFF" +
        rows.map((row) => row.map(cell).join(",")).join("\r\n") +
        "\r\n",
      "text/csv;charset=utf-8",
      "cut-list.csv",
    );
    toast("Cut list exported as CSV");
  }
  byId("csv-btn").onclick = exportCutList;
  byId("show-remnant").onclick = () => {
    stop();
    step = null;
    showRemnant = !showRemnant;
    renderDiagram();
    renderRemnant();
  };
  byId("save-remnant").onclick = () => {
    if (!remnant) return;
    try {
      const added = OffcutLibrary.save({
        key: remnantKey(),
        rootStockId: stockFamily(state.sheet),
        name: state.sheet.material + " remnant",
        material: state.sheet.material,
        width: remnant.width,
        height: remnant.height,
        rate: state.rate,
      });
      renderRemnant();
      toast(
        added
          ? "Offcut saved to your library"
          : "This offcut is already in your library",
      );
    } catch (error) {
      toast(error.message);
    }
  };
  byId("library-btn").onclick = () => {
    stop();
    renderDiagram();
    OffcutLibrary.open((item) => {
      state.sheet = {
        ...makeSheet(item),
        source: "Saved offcut",
        stockId: item.key,
        rootStockId: item.rootStockId || item.key,
      };
      state.rate = item.rate;
      optimize(false);
      toast("Saved offcut loaded into the workspace");
    });
    document
      .querySelector("dialog[open]")
      ?.addEventListener("close", renderRemnant, { once: true });
  };
  window.addEventListener("storage", renderRemnant);
  byId("add-piece").onclick = () => editPiece(null);
  byId("edit-sheet").onclick = editSheet;
  byId("zones-btn").onclick = () => OffcutZones.open(state.sheet, sheet => {
    state.sheet = sheet;
    optimize();
  });
  byId("sample-btn").onclick = chooseSample;
  byId("batch-btn").onclick = () => batchPlanner();
  byId("judge-demo-btn").onclick = () => batchPlanner(true);
  byId("settings-btn").onclick = () => settings();
  byId("rate-btn").onclick = () => settings(true);
  byId("optimize-btn").onclick = () => optimize();
  byId("export-btn").onclick = exportPlan;
  byId("print-cut-sheet").onclick = () => {
    if (!plan?.placements.length) return;
    OffcutCutSheet.open({
      sheet: state.sheet,
      placements: plan.placements,
      kerf: state.kerf,
      unplaced: plan.unplaced,
    });
  };
  byId("import-btn").onclick = () => {
    stop();
    renderDiagram();
    OffcutPhoto.open((measured) => {
      state.sheet = {
        ...measured,
        material: state.sheet.material,
        source: "Calibrated photo",
        stockId: globalThis.crypto?.randomUUID?.() || "photo-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2),
      };
      optimize(false);
      toast("Photo outline applied. Use Edit to change material.");
    }, {previewFit(sheet) {
      const result = OffcutEngine.optimize(sheet, state.pieces, {kerf: state.kerf, allowRotation: state.allowRotation});
      return result.placements.length + " / " + totalRequested() + " requested parts fit";
    }});
  };
  byId("guide-btn").onclick = () =>
    show(
      "Workspace guide",
      '<div class="guide"><ol><li><strong>Measure the stock</strong><p>Trace the outside edge of the offcut and mark holes or damage as no-cut zones. For an overhead photo, mark two ruler ticks in the same plane as the stock.</p></li><li><strong>Fit the parts</strong><p>Enter rectangles or squares. For a shaped part, reserve its enclosing rectangle. The planner counts the whole blank and leaves the final shaping to your template.</p></li><li><strong>Review the layout</strong><p>Inspect the fitted count and estimated replacement value, then export the diagram or cut list. The replay shows piece positions in layout order.</p></li></ol></div>',
    );
  byId("play-btn").onclick = () => {
    const n = plan?.placements.length || 0;
    if (!n) return;
    if (timer) {
      stop();
      renderDiagram();
      return;
    }
    if (step === null || step >= n) step = 0;
    timer = setInterval(() => {
      step = Math.min(n, step + 1);
      if (step === n) stop();
      renderDiagram();
    }, 850);
    renderDiagram();
  };
  byId("timeline").oninput = (e) => {
    stop();
    step = Number(e.target.value);
    renderDiagram();
  };
  byId("overview-btn").onclick = () => {
    stop();
    step = null;
    renderDiagram();
  };
  window.addEventListener("pagehide", stop);
  paintIcons();
  optimize(false);
})();
