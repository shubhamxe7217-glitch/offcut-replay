/* All geometry is in millimetres. The sheet may be a concave simple polygon. */
(function (root) {
  "use strict";

  const EPS = 1e-8;

  function positive(value, label) {
    const number = Number(value);
    if (!Number.isFinite(number) || number <= 0) {
      throw new RangeError(label + " must be positive.");
    }
    return number;
  }

  function getOutline(sheet) {
    if (sheet.polygon == null) {
      const width = positive(sheet.width, "Sheet width");
      const height = positive(sheet.height, "Sheet height");
      return [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: height }, { x: 0, y: height }];
    }
    if (!Array.isArray(sheet.polygon) || sheet.polygon.length < 3) {
      throw new RangeError("The sheet needs at least three outline points.");
    }
    return sheet.polygon.map(({ x, y }) => {
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        throw new RangeError("Sheet outline coordinates must be finite.");
      }
      return { x, y };
    });
  }

  function polygonArea(points) {
    let twiceArea = 0;
    let previous = points[points.length - 1];
    for (const point of points) {
      twiceArea += previous.x * point.y - previous.y * point.x;
      previous = point;
    }
    return Math.abs(twiceArea) / 2;
  }

  // Between consecutive vertex heights, left and right boundaries are linear.
  // Their extreme x values across the entire band occur at its two ends.
  function prepareSheet(points) {
    const levels = [...new Set(points.map(point => point.y))].sort((a, b) => a - b);
    const edges = [];
    let previous = points[points.length - 1];
    for (const point of points) {
      if (point.y !== previous.y) {
        edges.push({
          low: Math.min(previous.y, point.y),
          high: Math.max(previous.y, point.y),
          x: previous.x,
          y: previous.y,
          slope: (point.x - previous.x) / (point.y - previous.y)
        });
      }
      previous = point;
    }
    const bands = [];
    for (let i = 1; i < levels.length; i++) {
      const top = levels[i - 1];
      const bottom = levels[i];
      const middle = (top + bottom) / 2;
      const crossing = edges.filter(edge => edge.low <= top && edge.high >= bottom);
      crossing.sort((a, b) => xAt(a, middle) - xAt(b, middle));
      if (crossing.length % 2) throw new RangeError("Check the sheet outline.");
      bands.push({ top, bottom, crossing });
    }
    return { levels, bands, cache: new Map() };
  }

  function xAt(edge, y) {
    return edge.x + (y - edge.y) * edge.slope;
  }

  function intersectIntervals(first, second) {
    const common = [];
    let a = 0;
    let b = 0;
    while (a < first.length && b < second.length) {
      const left = Math.max(first[a][0], second[b][0]);
      const right = Math.min(first[a][1], second[b][1]);
      if (right >= left) common.push([left, right]);
      if (first[a][1] <= second[b][1]) a++;
      else b++;
    }
    return common;
  }

  // Intersecting every affected band also catches indentations that pass
  // through a rectangle even when all four rectangle corners lie inside.
  function usableSpans(sheet, y, height) {
    const cacheKey = y + "|" + height;
    if (sheet.cache.has(cacheKey)) return sheet.cache.get(cacheKey);
    let common = null;
    for (const band of sheet.bands) {
      if (band.top >= y + height) break;
      const top = Math.max(y, band.top);
      const bottom = Math.min(y + height, band.bottom);
      if (bottom <= top) continue;
      const spans = [];
      for (let i = 0; i < band.crossing.length; i += 2) {
        const leftEdge = band.crossing[i];
        const rightEdge = band.crossing[i + 1];
        const left = Math.max(xAt(leftEdge, top), xAt(leftEdge, bottom));
        const right = Math.min(xAt(rightEdge, top), xAt(rightEdge, bottom));
        if (right >= left) spans.push([left, right]);
      }
      common = common === null ? spans : intersectIntervals(common, spans);
      if (!common.length) break;
    }
    const result = common || [];
    sheet.cache.set(cacheKey, result);
    return result;
  }

  function firstPosition(sheet, obstacles, width, height, gap) {
    const minY = sheet.levels[0];
    const maxY = sheet.levels[sheet.levels.length - 1] - height;
    if (maxY < minY - EPS) return null;
    const rows = new Set([minY, maxY]);
    function addRow(y) {
      if (y >= minY - EPS && y <= maxY + EPS) {
        rows.add(Math.max(minY, Math.min(maxY, y)));
      }
    }
    for (const y of sheet.levels) {
      addRow(y);
      addRow(y - height);
    }
    for (const other of obstacles) {
      addRow(other.y + other.height + gap);
      addRow(other.y - gap - height);
    }
    // Extra rows sample sloping edges where a useful placement can lie
    // between all the sheet and obstacle vertex heights.
    if (sheet.bands.length > 1 || sheet.bands[0].crossing.some(edge => edge.slope !== 0)) {
      for (let i = 1; i < 24; i++) addRow(minY + (maxY - minY) * i / 24);
    }

    for (const y of [...rows].sort((a, b) => a - b)) {
      for (const [start, end] of usableSpans(sheet, y, height)) {
        let x = start;
        if (x + width > end + EPS) continue;
        for (const other of obstacles) {
          if (x + width + gap <= other.x + EPS) break;
          if (y + height + gap <= other.y + EPS || y >= other.y + other.height + gap - EPS) continue;
          x = Math.max(x, other.x + other.width + gap);
          if (x + width > end + EPS) break;
        }
        if (x + width <= end + EPS) return { x, y, width, height };
      }
    }
    return null;
  }

  function pack(sheet, groups, options, sideways) {
    const placements = [];
    const unplaced = [];
    let usedArea = 0;
    for (const piece of groups) {
      const width = sideways ? piece.height : piece.width;
      const height = sideways ? piece.width : piece.height;
      for (let copy = 0; copy < piece.quantity; copy++) {
        const obstacles = placements.slice().sort((a, b) => a.x - b.x);
        let best = firstPosition(sheet, obstacles, width, height, options.kerf);
        let rotated = false;
        if (options.allowRotation && width !== height) {
          const other = firstPosition(sheet, obstacles, height, width, options.kerf);
          if (other && (!best || other.y < best.y - EPS ||
              (Math.abs(other.y - best.y) < EPS && other.x < best.x - EPS))) {
            best = other;
            rotated = true;
          }
        }
        if (!best) {
          unplaced.push({ id: piece.id, name: piece.name, quantity: piece.quantity - copy });
          break;
        }
        placements.push({ ...best, id: piece.id, name: piece.name, rotated });
        usedArea += piece.width * piece.height;
      }
    }
    if (sideways) {
      for (const p of placements) {
        [p.x, p.y] = [p.y, p.x];
        [p.width, p.height] = [p.height, p.width];
      }
    }
    return { placements, unplaced, usedArea };
  }

  function optimize(sheet, pieces, options = {}) {
    const points = getOutline(sheet);
    const sheetArea = polygonArea(points);
    if (sheetArea <= EPS) throw new RangeError("The sheet outline must enclose an area.");
    const kerf = Number(options.kerf ?? 0);
    if (!Number.isFinite(kerf) || kerf < 0) throw new RangeError("Kerf must be zero or greater.");
    const settings = { kerf, allowRotation: options.allowRotation !== false };
    const groups = pieces.map((piece, index) => {
      const quantity = Number(piece.quantity ?? 1);
      if (!Number.isSafeInteger(quantity) || quantity < 0) {
        throw new RangeError("Piece quantities must be nonnegative whole numbers.");
      }
      return {
        id: piece.id ?? index, name: piece.name ?? "Piece",
        width: positive(piece.width, "Piece width"), height: positive(piece.height, "Piece height"),
        quantity, index
      };
    });
    const requested = groups.reduce((sum, p) => sum + p.quantity, 0);
    const orders = [
      p => p.width * p.height,
      p => Math.max(p.width, p.height),
      p => Math.min(p.width, p.height),
      p => -p.width * p.height
    ];
    const vertical = prepareSheet(points);
    const horizontal = prepareSheet(points.map(({ x, y }) => ({ x: y, y: x })));
    const tried = new Set();
    let best = null;
    for (const score of orders) {
      const ordered = groups.slice().sort((a, b) => score(b) - score(a) || a.index - b.index);
      const key = ordered.map(group => group.index).join(",");
      if (tried.has(key)) continue;
      tried.add(key);
      for (const sideways of [false, true]) {
        const plan = pack(sideways ? horizontal : vertical, ordered, settings, sideways);
        if (!best || plan.usedArea > best.usedArea + EPS ||
            (Math.abs(plan.usedArea - best.usedArea) <= EPS && plan.placements.length > best.placements.length)) {
          best = plan;
        }
        if (best.placements.length === requested) break;
      }
      if (best.placements.length === requested) break;
    }
    return { ...best, sheetArea, utilization: Math.min(100, 100 * best.usedArea / sheetArea) };
  }

  const api = { optimize };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.OffcutEngine = api;
})(globalThis);
