(function (global) {
  "use strict";

  const SVG = "http://www.w3.org/2000/svg";
  const EPS = 1e-7;
  const CUTS_PER_PAGE = 16;
  const DRAWING_WIDTH = 680;
  const DRAWING_HEIGHT = 330;
  const CUT_COLOR = "#174e70";
  const format = value => String(Math.round(value * 1000) / 1000);

  function sheetOutline(sheet) {
    return sheet.polygon || [
      { x: 0, y: 0 }, { x: sheet.width, y: 0 },
      { x: sheet.width, y: sheet.height }, { x: 0, y: sheet.height },
    ];
  }

  function stockEdges(polygon) {
    const edges = { x: [], y: [] };
    for (let i = 0; i < polygon.length; i++) {
      const a = polygon[i], b = polygon[(i + 1) % polygon.length];
      for (const axis of ["x", "y"]) {
        const along = axis === "x" ? "y" : "x";
        if (Math.abs(a[axis] - b[axis]) <= EPS && Math.abs(a[along] - b[along]) > EPS) {
          edges[axis].push({
            at: a[axis], from: Math.min(a[along], b[along]), to: Math.max(a[along], b[along]),
          });
        }
      }
    }
    return edges;
  }

  // A stock edge can cover all or only part of a finished piece edge.
  function uncovered(from, to, edges) {
    const ranges = [];
    let cursor = from;
    for (const edge of edges.sort((a, b) => a.from - b.from)) {
      if (edge.to <= cursor + EPS) continue;
      if (edge.from >= to - EPS) break;
      if (edge.from > cursor + EPS) ranges.push([cursor, edge.from]);
      cursor = Math.max(cursor, edge.to);
      if (cursor >= to - EPS) break;
    }
    if (cursor < to - EPS) ranges.push([cursor, to]);
    return ranges;
  }

  function buildCuts(sheet, placements, kerf) {
    const stock = stockEdges(sheetOutline(sheet));
    const cutsByAxis = { x: [], y: [] };
    placements.forEach(({x, y, width, height}, piece) => {
      const right = x + width;
      const bottom = y + height;
      const sides = [
        { axis: "y", edge: y, offset: -1, from: x, to: right },
        { axis: "x", edge: right, offset: 1, from: y, to: bottom },
        { axis: "y", edge: bottom, offset: 1, from: x, to: right },
        { axis: "x", edge: x, offset: -1, from: y, to: bottom },
      ];
      sides.forEach(({axis, edge, offset, from, to}, side) => {
        const existing = stock[axis].filter(value => Math.abs(value.at - edge) <= EPS);
        for (const [start, end] of uncovered(from, to, existing)) {
          cutsByAxis[axis].push({
            axis, at: edge + offset * kerf / 2, from: start, to: end,
            piece, order: piece * 4 + side,
          });
        }
      });
    });

    const cuts = [];
    for (const axis of ["x", "y"]) {
      const lines = [];
      for (const cut of cutsByAxis[axis].sort((a, b) => a.at - b.at)) {
        let line = lines.at(-1);
        if (!line || Math.abs(line.at - cut.at) > EPS) {
          line = { at: cut.at, segments: [] };
          lines.push(line);
        }
        line.segments.push(cut);
      }
      for (const line of lines) {
        let current;
        for (const cut of line.segments.sort((a, b) => a.from - b.from)) {
          if (current && cut.from <= current.to + EPS) {
            current.to = Math.max(current.to, cut.to);
            current.order = Math.min(current.order, cut.order);
            current.pieces.add(cut.piece);
          } else {
            current = { ...cut, at: line.at, pieces: new Set([cut.piece]) };
            cuts.push(current);
          }
        }
      }
    }
    return cuts.sort((a, b) => a.order - b.order || a.from - b.from)
      .map((cut, i) => ({ ...cut, number: i + 1 }));
  }

  function svgNode(tag, attrs, parent, label) {
    const element = document.createElementNS(SVG, tag);
    for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value);
    if (label !== undefined) element.textContent = label;
    if (parent) parent.append(element);
    return element;
  }

  function element(tag, parent, label) {
    const child = document.createElement(tag);
    if (label !== undefined) child.textContent = label;
    parent.append(child);
    return child;
  }

  function coordinates(cut) {
    return cut.axis === "x"
      ? [cut.at, cut.from, cut.at, cut.to]
      : [cut.from, cut.at, cut.to, cut.at];
  }

  function pieceCode(piece, index) {
    return String(index + 1) + " · " + piece.name;
  }

  function drawLabel(svg, cut, segment, used) {
    const text = "Cut #" + cut.number;
    const width = text.length * 6.2 + 8;
    const [x1, y1, x2, y2] = segment;
    const horizontal = cut.axis === "y";
    let chosen;
    for (const fraction of [0.5, 0.25, 0.75, 0, 1]) {
      const x = x1 + (x2 - x1) * fraction;
      const y = y1 + (y2 - y1) * fraction;
      for (const offset of [-12, 12, -25, 25]) {
        const labelX = horizontal ? x : x + offset + Math.sign(offset) * width / 2;
        const labelY = horizontal ? y + offset : y;
        const box = { x: labelX - width / 2, y: labelY - 8 };
        if (box.x < 2 || box.x + width > DRAWING_WIDTH - 75 ||
            box.y < 2 || box.y + 16 > DRAWING_HEIGHT - 2) continue;
        if (used.some(other => box.x < other.x + other.width + 2 && box.x + width + 2 > other.x &&
            box.y < other.y + 18 && box.y + 18 > other.y)) continue;
        chosen = { ...box, width, anchorX: x, anchorY: y };
        break;
      }
      if (chosen) break;
    }
    if (!chosen) {
      const y = 7 + used.filter(box => box.x === DRAWING_WIDTH - 72).length * 19;
      chosen = { x: DRAWING_WIDTH - 72, y, width, anchorX: (x1 + x2) / 2, anchorY: (y1 + y2) / 2 };
    }
    used.push(chosen);
    const { x, y, anchorX, anchorY } = chosen;
    const label = svgNode("g", { class: "cut-number", "data-cut": cut.number }, svg);
    svgNode("line", {
      x1: anchorX, y1: anchorY, x2: x + width / 2, y2: y + 8,
      stroke: "#5e7480", "stroke-width": 0.8,
    }, label);
    svgNode("circle", { cx: anchorX, cy: anchorY, r: 1.45, fill: CUT_COLOR }, label);
    svgNode("rect", { x, y, width, height: 16, rx: 2, fill: "#fff", stroke: CUT_COLOR }, label);
    svgNode("text", {
      x: x + width / 2, y: y + 11.5, "text-anchor": "middle",
      fill: "#102c3e", "font-size": 11, "font-weight": 700,
    }, label, text);
  }

  function draw(sheet, placements, cuts, highlighted, title) {
    const svg = svgNode("svg", {
      viewBox: "0 0 " + DRAWING_WIDTH + " " + DRAWING_HEIGHT,
      class: "cut-drawing", role: "img", "aria-label": title, "font-family": "Arial, sans-serif",
    });
    svgNode("title", {}, svg, title);
    svgNode("rect", { width: DRAWING_WIDTH, height: DRAWING_HEIGHT, fill: "#fff" }, svg);
    const allCoordinates = cuts.map(coordinates);
    const minX = Math.min(0, ...allCoordinates.flatMap(([x1, , x2]) => [x1, x2]));
    const minY = Math.min(0, ...allCoordinates.flatMap(([, y1, , y2]) => [y1, y2]));
    const maxX = Math.max(sheet.width, ...allCoordinates.flatMap(([x1, , x2]) => [x1, x2]));
    const maxY = Math.max(sheet.height, ...allCoordinates.flatMap(([, y1, , y2]) => [y1, y2]));
    const w = maxX - minX, h = maxY - minY;
    const scale = Math.min((DRAWING_WIDTH - 110) / w, (DRAWING_HEIGHT - 48) / h);
    const x = value => (DRAWING_WIDTH - 75 - w * scale) / 2 + (value - minX) * scale;
    const y = value => (DRAWING_HEIGHT - h * scale) / 2 + (value - minY) * scale;
    svgNode("polygon", {
      points: sheetOutline(sheet).map(p => x(p.x) + "," + y(p.y)).join(" "),
      fill: "#f0f1ef", stroke: "#58615b", "stroke-width": 1.5,
    }, svg);
    for (const [i, ring] of (sheet.holes || []).entries()) {
      const zone = svgNode("polygon", {
        class: "cut-zone", points: ring.map(p => x(p.x) + "," + y(p.y)).join(" "),
        fill: "#dbd8d5", stroke: "#76473b", "stroke-dasharray": "4 2",
      }, svg);
      svgNode("title", {}, zone, "No-cut zone " + (i + 1));
    }
    placements.forEach((part, index) => {
      const width = part.width * scale;
      const height = part.height * scale;
      const piece = svgNode("g", { class: "cut-piece", "data-piece": index + 1 }, svg);
      svgNode("title", {}, piece, pieceCode(part, index));
      svgNode("rect", {
        x: x(part.x), y: y(part.y), width, height, fill: "#fff",
        stroke: "#777", "stroke-width": 1,
      }, piece);
      if (width >= 20 && height >= 14) svgNode("text", {
        x: x(part.x) + width / 2, y: y(part.y) + height / 2 + 3.5,
        "text-anchor": "middle", "font-size": 11, fill: "#555",
      }, piece, String(index + 1) + (part.grainLocked && width >= 34 ? " ↔" : ""));
    });
    svgNode("text", {
      x: x(0), y: y(0) - 8, fill: "#343b37", "font-size": 10,
      "font-weight": 700, "text-anchor": "middle",
    }, svg, "0, 0");
    const labels = [];
    const active = highlighted === null ? new Set(cuts) : new Set(highlighted);
    cuts.forEach((cut, i) => {
      const [x1, y1, x2, y2] = allCoordinates[i];
      const segment = [x(x1), y(y1), x(x2), y(y2)];
      const [sx, sy, ex, ey] = segment;
      const line = svgNode("line", {
        x1: sx, y1: sy, x2: ex, y2: ey,
        stroke: active.has(cut) ? CUT_COLOR : "#9fa6a8",
        "stroke-width": active.has(cut) ? 2 : 0.75,
        class: "cut-segment", "data-cut": cut.number,
      }, svg);
      svgNode("title", {}, line, "Cut #" + cut.number + " · (" +
        format(x1) + ", " + format(y1) + ") to (" + format(x2) + ", " + format(y2) + ") mm");
      if (highlighted && active.has(cut)) labels.push([cut, segment]);
    });
    const used = [];
    for (const [cut, segment] of labels) drawLabel(svg, cut, segment, used);
    return svg;
  }

  function cutTable(page, cuts, placements) {
    const table = element("table", page);
    const columns = element("colgroup", table);
    for (const width of [12, 16, 15, 15, 42]) {
      element("col", columns).style.width = width + "%";
    }
    const heading = element("tr", element("thead", table));
    for (const title of ["Cut", "Direction", "Start (mm)", "End (mm)", "Pieces"]) {
      element("th", heading, title).scope = "col";
    }
    const body = element("tbody", table);
    for (const cut of cuts) {
      const row = element("tr", body);
      row.dataset.cut = cut.number;
      const [x1, y1, x2, y2] = coordinates(cut).map(format);
      element("th", row, "Cut #" + cut.number).scope = "row";
      element("td", row, cut.axis === "x" ? "Vertical" : "Horizontal");
      element("td", row, "(" + x1 + ", " + y1 + ")");
      element("td", row, "(" + x2 + ", " + y2 + ")");
      const pieces = Array.from(cut.pieces).sort((a, b) => a - b);
      element("td", row, pieces.map(index => pieceCode(placements[index], index)).join(" / "));
    }
  }

  function downloadDrawings(drawings, material) {
    const height = DRAWING_HEIGHT + 35;
    const file = svgNode("svg", {
      width: DRAWING_WIDTH, height: height * drawings.length,
      viewBox: "0 0 " + DRAWING_WIDTH + " " + height * drawings.length,
      "font-family": "Arial, sans-serif",
    });
    drawings.forEach(({ svg, title }, index) => {
      const group = svgNode("g", { transform: "translate(0 " + index * height + ")" }, file);
      svgNode("rect", { width: DRAWING_WIDTH, height, fill: "#fff" }, group);
      svgNode("text", { x: 14, y: 22, "font-size": 16, "font-weight": 700 }, group, title);
      const drawing = svg.cloneNode(true);
      drawing.setAttribute("y", "32");
      drawing.setAttribute("width", DRAWING_WIDTH);
      drawing.setAttribute("height", DRAWING_HEIGHT);
      group.append(drawing);
    });
    const fileData = new Blob([new XMLSerializer().serializeToString(file)], { type: "image/svg+xml;charset=utf-8" });
    const anchor = document.createElement("a");
    anchor.href = URL.createObjectURL(fileData);
    anchor.download = "offcut-replay-" + material.toLowerCase() + "-numbered-cuts.svg";
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(anchor.href), 2000);
  }

  function open({sheet, placements, kerf, material = sheet.material, unplaced = [], name = material + " offcut"}) {
    const dialog = document.getElementById("cut-sheet");
    const container = document.getElementById("cut-sheet-pages");
    const download = document.getElementById("cut-sheet-svg");
    const cuts = buildCuts(sheet, placements, kerf);
    const drawings = [];
    container.replaceChildren();
    const dense = cuts.length > CUTS_PER_PAGE;

    function addPage(title, highlighted) {
      const page = element("section", container);
      page.className = "cut-sheet-page";
      element("h2", page, title);
      element("p", page, name + " · " + format(sheet.width) + " × " + format(sheet.height) + " mm · " +
        format(kerf) + " mm kerf · " + placements.length + " fitted");
      const drawing = draw(sheet, placements, cuts, highlighted, title);
      page.append(drawing);
      drawings.push({ svg: drawing, title: name + " · " + title });
      element("p", page, "Coordinates run right (X) and down (Y) from the sheet’s top-left bounding corner." +
        (sheet.holes?.length ? " Dashed outlines mark excluded holes or damage." : "") +
        (placements.some(piece => piece.grainLocked) ? " ↔ marks locked grain along sheet width." : ""));
      if (highlighted?.length) cutTable(page, highlighted, placements);
      return page;
    }

    const overview = addPage(dense ? "Cut sheet overview" : "Numbered cut sheet", dense ? null : cuts);
    if (cuts.length) {
      element("p", overview,
        "Lines show blade centerlines. Cut numbers follow layout order. Check tool access and support before choosing the cutting order.");
    } else {
      element("p", overview, "The fitted piece follows the existing stock edges.");
    }
    if (unplaced.length) {
      element("p", overview, "Unplaced pieces: " + unplaced.map(piece => piece.quantity + " × " + piece.name).join(", "));
    }
    if (dense) {
      for (let i = 0; i < cuts.length; i += CUTS_PER_PAGE) {
        const group = cuts.slice(i, i + CUTS_PER_PAGE);
        addPage("Cuts #" + group[0].number + "–#" + group.at(-1).number, group);
      }
    }
    download.onclick = () => downloadDrawings(drawings, material);
    document.getElementById("cut-sheet-print").onclick = () => window.print();
    document.getElementById("cut-sheet-close").onclick = () => dialog.close();
    dialog.addEventListener("close", () => {
      if (dialog.open) return;
      container.replaceChildren();
      download.onclick = null;
    }, { once: true });
    dialog.showModal();
  }

  global.OffcutCutSheet = Object.freeze({ open });
})(window);
