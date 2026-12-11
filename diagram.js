(function (global) {
  "use strict";

  const SVG = "http://www.w3.org/2000/svg";
  const mono = "ui-monospace, 'Cascadia Code', Consolas, monospace";
  const sans = "Inter, 'Segoe UI', Arial, sans-serif";
  const hosts = new WeakMap();
  const pieceFills = ["#c4d9ae", "#9fbe9a", "#dae5b5", "#afcfb3", "#d2d7a1"];
  const stocks = {
    cardboard: ["#ebd9b6", "#bba580"],
    plywood: ["#ecdfbd", "#b8a780"],
    plastic: ["#d9e4e1", "#9cafa9"]
  };
  const number = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 });
  let sequence = 0;

  function node(tag, attrs, parent, label) {
    const element = document.createElementNS(SVG, tag);
    for (const [key, value] of Object.entries(attrs || {})) {
      element.setAttribute(key, value);
    }
    if (label !== undefined) element.textContent = label;
    if (parent) parent.appendChild(element);
    return element;
  }

  function line(parent, x1, y1, x2, y2, extra) {
    return node("line", { x1, y1, x2, y2, ...extra }, parent);
  }

  function dimension(parent, length, label, transform) {
    const group = node("g", { transform, "aria-hidden": "true" }, parent);
    const strokes = node("g", { stroke: "#788577", "stroke-width": 0.85, fill: "none" }, group);
    line(strokes, 0, -5, 0, 9);
    line(strokes, length, -5, length, 9);
    line(strokes, 0, 0, length, 0);
    for (const at of [0, length]) line(strokes, at - 2.5, 3, at + 2.5, -3);
    node("text", {
      x: length / 2, y: 0, "text-anchor": "middle", "dominant-baseline": "central",
      "font-family": mono, "font-size": 11, fill: "#465547", stroke: "#f6f7ef",
      "stroke-width": 7, "paint-order": "stroke", "stroke-linejoin": "round"
    }, group, label);
  }

  function makePatterns(svg, prefix, material) {
    const defs = node("defs", {}, svg);
    const grid = node("pattern", {
      id: prefix + "grid", width: 16, height: 16, patternUnits: "userSpaceOnUse"
    }, defs);
    node("circle", { cx: 1, cy: 1, r: 0.82, fill: "#cdd4c6" }, grid);
    const [base, stripe] = stocks[String(material).toLowerCase()] || stocks.plywood;
    const hatch = node("pattern", {
      id: prefix + "hatch", width: 7, height: 7, patternUnits: "userSpaceOnUse"
    }, defs);
    node("rect", { width: 7, height: 7, fill: base }, hatch);
    node("path", {
      d: "M-1 1l2 -2 M0 7l7 -7 M6 8l2 -2", stroke: stripe,
      "stroke-width": 0.8, fill: "none"
    }, hatch);
  }

  function measuredText(group, text, maxWidth) {
    group.textContent = text;
    const measured = group.getComputedTextLength();
    return measured > 0 ? measured <= maxWidth : text.length * 7.5 <= maxWidth;
  }

  function partLabel(group, part, box, code, pending) {
    const turn = box.w < 52 && box.h > box.w * 1.7;
    const w = turn ? box.h : box.w;
    const h = turn ? box.w : box.h;
    if (w < 27 || h < 14) return;
    const label = node("g", {
      transform: `translate(${box.x + box.w / 2} ${box.y + box.h / 2}) rotate(${turn ? -90 : 0})`,
      fill: pending ? "#5a6355" : "#294b35", "pointer-events": "none",
      "text-anchor": "middle", "aria-hidden": "true"
    }, group);
    const dim = number.format(part.width) + " × " + number.format(part.height);
    const compact = w < 84 || h < 36;
    const name = node("text", {
      x: 0, y: 0, "dominant-baseline": "central", "font-family": sans,
      "font-size": compact ? 11 : 14, "font-weight": 600
    }, label);
    let showsName = measuredText(name, String(part.name || code), w - 12);
    if (!showsName) {
      name.setAttribute("font-family", mono);
      if (!measuredText(name, code, w - 5)) name.textContent = "";
    }
    if (!compact) {
      const dimensions = node("text", {
        x: 0, y: 11, "dominant-baseline": "central", "font-family": mono,
        "font-size": 10.5, fill: pending ? "#636b5e" : "#46634c"
      }, label);
      if (measuredText(dimensions, dim, w - 10)) name.setAttribute("y", "-8");
      else dimensions.remove();
    }
    if (showsName && String(part.name) !== code && w >= 84 && h >= 75) {
      node("text", {
        x: -w / 2 + 7, y: -h / 2 + 13, "text-anchor": "start",
        "font-family": mono, "font-size": 9, "letter-spacing": 0.6
      }, label, code);
    }
  }

  function drawPart(svg, part, box, index, order, colorIndex, options) {
    const pending = options.step != null && index >= options.step;
    const activeCut = !pending && index + 1 === options.step;
    const highlighted = options.highlightedIndex === index;
    const selected = options.selectedId != null && options.selectedId === part.id;
    const shortId = String(part.id || "");
    const code = /^[a-z\d]{1,3}$/i.test(shortId) ? shortId.toUpperCase() + order : String(index + 1);
    const fullName = String(part.name || "Piece") + " " + order;
    const description = fullName + ", " + number.format(part.width) + " by " +
      number.format(part.height) + " millimetres" + (part.rotated ? ", rotated 90 degrees" : "") +
      (part.grainLocked ? ", grain locked along sheet width" : "");
    const g = node("g", { class: "od-part", "data-index": index }, svg);
    node("title", {}, g, description);
    if (highlighted) {
      g.setAttribute("data-highlighted", "true");
      g.setAttribute("tabindex", "-1");
      g.setAttribute("role", "img");
      g.setAttribute("aria-label", description);
    }
    if (typeof options.onSelect === "function") {
      g.setAttribute("role", "button");
      g.setAttribute("tabindex", "0");
      g.setAttribute("aria-label", description);
      g.setAttribute("aria-pressed", String(selected));
      g.addEventListener("click", () => options.onSelect(part.id));
      g.addEventListener("keydown", event => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          options.onSelect(part.id);
        }
      });
    }
    const rect = { x: box.x, y: box.y, width: box.w, height: box.h };
    const border = node("rect", {
      ...rect, class: "od-border", fill: pending ? "#faf9ec" : pieceFills[colorIndex % pieceFills.length],
      "fill-opacity": pending ? 0.55 : 1, stroke: selected || activeCut ? "#1d5539" : "#648065",
      "stroke-width": selected || activeCut ? 2.6 : 1.3, "stroke-linejoin": "round"
    }, g);
    if (pending) border.setAttribute("stroke-dasharray", "4 3");
    if (activeCut) {
      node("rect", {
        ...rect, class: "od-cut-trace", pathLength: 1, fill: "none", stroke: "#275e36",
        "stroke-width": 3.2, "stroke-dasharray": "1 1", "pointer-events": "none"
      }, g);
    }
    partLabel(g, part, box, code, pending);
    if (part.grainLocked && box.w >= 28 && box.h >= 26) {
      const x = box.x + box.w - 7;
      const y = box.y + box.h - 6;
      node("path", {
        d: `M${x - 15} ${y}h15m-3-2.5 3 2.5-3 2.5m-9-5-3 2.5 3 2.5`,
        class: "od-grain", fill: "none", stroke: "#294b35", "stroke-width": 1,
        "stroke-linecap": "round", "stroke-linejoin": "round",
        "aria-hidden": "true", "pointer-events": "none"
      }, g);
    }
  }

  function draw(container, state) {
    const options = state.options;
    const { sheet, placements = [], material, step } = options;
    const width = container.clientWidth || 760;
    const height = container.clientHeight || Math.max(245, width * 430 / 760);
    state.size = width + "/" + height;
    const focus = container.contains(document.activeElement) ? document.activeElement.getAttribute("data-index") : null;
    const svg = node("svg", {
      xmlns: SVG, viewBox: `0 0 ${width} ${height}`, role: "group",
      "aria-labelledby": state.prefix + "title " + state.prefix + "description"
    });
    container.replaceChildren(svg);
    node("title", { id: state.prefix + "title" }, svg, "Cutting layout");
    node("desc", { id: state.prefix + "description" }, svg, step == null
      ? `Planned layout of ${placements.length} pieces. Hatched areas show remaining offcut.`
      : `${step} of ${placements.length} pieces cut. Dashed outlines show remaining pieces.`);
    makePatterns(svg, state.prefix, material);
    node("rect", { width, height, fill: "#f6f7ef" }, svg);
    node("rect", { width, height, fill: `url(#${state.prefix}grid)` }, svg);
    if (!sheet || !(sheet.width > 0 && sheet.height > 0)) return;
    const left = width < 480 ? 37 : 58;
    const right = width < 480 ? 16 : 35;
    const top = height < 300 ? 32 : 45;
    const bottom = height < 300 ? 15 : 30;
    const scale = Math.min((width - left - right) / sheet.width, (height - top - bottom) / sheet.height);
    if (!(scale > 0) || !Number.isFinite(scale)) return;
    const sheetW = sheet.width * scale;
    const sheetH = sheet.height * scale;
    const ox = (width - sheetW + left - right) / 2;
    const oy = (height - sheetH + top - bottom) / 2;
    const polygon = sheet.polygon && sheet.polygon.length >= 3 ? sheet.polygon : [
      { x: 0, y: 0 }, { x: sheet.width, y: 0 },
      { x: sheet.width, y: sheet.height }, { x: 0, y: sheet.height }
    ];
    const projected = ring => ring.map(p => (ox + p.x * scale) + "," + (oy + p.y * scale)).join(" ");
    const holes = sheet.holes || [];
    dimension(svg, sheetW, number.format(sheet.width) + " mm", `translate(${ox} ${oy - 17})`);
    dimension(svg, sheetH, number.format(sheet.height) + " mm", `translate(${ox - 18} ${oy + sheetH}) rotate(-90)`);
    node("path", {
      class: "od-stock",
      d: [polygon, ...holes].map(ring => "M" + projected(ring) + "Z").join(" "), "fill-rule": "evenodd",
      fill: `url(#${state.prefix}hatch)`, stroke: "#877755", "stroke-width": 1.7, "stroke-linejoin": "round"
    }, svg);
    holes.forEach((ring, i) => {
      const zone = node("polygon", {class: "od-zone", points: projected(ring), fill: "#f4d7cf",
        stroke: "#904437", "stroke-dasharray": "4 2", "stroke-width": 1.5}, svg);
      node("title", {}, zone, "No-cut zone " + (i + 1));
    });
    if (options.remnant) {
      const r = options.remnant;
      const box = node("rect", {
        x: ox + r.x * scale, y: oy + r.y * scale, width: r.width * scale, height: r.height * scale,
        fill: "#f9df88", "fill-opacity": 0.8, stroke: "#88671b", "stroke-width": 2, "stroke-dasharray": "5 3"
      }, svg);
      node("title", {}, box, "Reusable offcut · " + number.format(r.width) + " × " + number.format(r.height) + " mm");
    }
    const types = new Map();
    const counts = new Map();
    placements.forEach((part, index) => {
      if (!types.has(part.id)) types.set(part.id, types.size);
      counts.set(part.id, (counts.get(part.id) || 0) + 1);
      const box = {
        x: ox + part.x * scale, y: oy + part.y * scale,
        w: part.width * scale, h: part.height * scale
      };
      drawPart(svg, part, box, index, counts.get(part.id), types.get(part.id), options);
    });
    if (focus !== null && /^\d+$/.test(focus)) {
      const target = svg.querySelector('[data-index="' + focus + '"]');
      if (target) target.focus({ preventScroll: true });
    }
  }

  function render(container, options) {
    if (!container || !options) throw new TypeError("A container and diagram options are required.");
    container.classList.add("offcut-diagram-host");
    let state = hosts.get(container);
    if (!state) {
      state = { prefix: "offcut-plot-" + (++sequence) + "-", size: "" };
      hosts.set(container, state);
      if (typeof ResizeObserver === "function") {
        state.observer = new ResizeObserver(() => {
          if (container.clientWidth && state.size !== container.clientWidth + "/" + container.clientHeight) {
            draw(container, state);
          }
        });
        state.observer.observe(container);
      }
    }
    state.options = options;
    draw(container, state);
  }

  function exportSvg(container) {
    const current = container && container.querySelector("svg");
    if (!current) throw new Error("Render a cutting diagram before exporting.");
    const copy = current.cloneNode(true);
    const bounds = current.viewBox.baseVal;
    copy.setAttribute("width", bounds.width);
    copy.setAttribute("height", bounds.height);
    copy.setAttribute("role", "img");
    for (const g of copy.querySelectorAll("[tabindex]")) {
      for (const attr of ["tabindex", "role", "aria-pressed"]) g.removeAttribute(attr);
    }
    return new XMLSerializer().serializeToString(copy);
  }

  global.OffcutDiagram = Object.freeze({ render, exportSvg });
})(window);
