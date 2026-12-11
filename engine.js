/* Sheet outlines and optional internal no-cut zones are simple polygons in millimetres. */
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
    return readRing(sheet.polygon, "Sheet outline");
  }

  function polygonArea(points) {
    let twiceArea = 0;
    const origin = points[0];
    let previous = points[points.length - 1];
    for (const point of points) {
      twiceArea += cross(origin, previous, point);
      previous = point;
    }
    return Math.abs(twiceArea) / 2;
  }

  function cross(a, b, p) {
    return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
  }

  function onSegment(a, b, p) {
    return p.x >= Math.min(a.x, b.x) - EPS && p.x <= Math.max(a.x, b.x) + EPS &&
      p.y >= Math.min(a.y, b.y) - EPS && p.y <= Math.max(a.y, b.y) + EPS &&
      Math.abs(cross(a, b, p)) <= EPS * Math.hypot(b.x - a.x, b.y - a.y);
  }

  function segmentsMeet(a, b, c, d) {
    return onSegment(a, b, c) || onSegment(a, b, d) || onSegment(c, d, a) || onSegment(c, d, b) ||
      ((cross(a, b, c) > 0) !== (cross(a, b, d) > 0) &&
       (cross(c, d, a) > 0) !== (cross(c, d, b) > 0));
  }

  function readRing(raw, label) {
    if (!Array.isArray(raw) || raw.length < 3) throw new RangeError(label + " needs at least three points.");
    const points = Array.from(raw, p => {
      if (!Number.isFinite(p?.x) || !Number.isFinite(p?.y)) throw new RangeError(label + " coordinates must be finite.");
      return { x: p.x, y: p.y };
    });
    // Accept an explicitly closed polygon as well as the app's open vertex list.
    if (points.length > 3 && points[0].x === points.at(-1).x && points[0].y === points.at(-1).y) points.pop();
    const area = polygonArea(points);
    if (!Number.isFinite(area) || area <= EPS) throw new RangeError(label + " must enclose a finite area.");
    for (let i = 0; i < points.length; i++) {
      const next = (i + 1) % points.length;
      const a = points[i], b = points[next], previous = points[(i + points.length - 1) % points.length];
      if (onSegment(previous, a, b) || onSegment(a, b, previous)) {
        throw new RangeError(label + " has a repeated point or folded edge.");
      }
      for (let j = i + 1; j < points.length; j++) {
        const after = (j + 1) % points.length;
        if (j !== next && after !== i && segmentsMeet(a, b, points[j], points[after])) {
          throw new RangeError(label + " must not cross or touch itself.");
        }
      }
    }
    return points;
  }

  function boundariesMeet(first, second) {
    return first.some((a, i) => second.some((c, j) =>
      segmentsMeet(a, first[(i + 1) % first.length], c, second[(j + 1) % second.length])));
  }

  // Used after ruling out boundary contact. One vertex then establishes nesting.
  function containsPoint(ring, point) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i], b = ring[j];
      if ((a.y > point.y) !== (b.y > point.y) &&
          point.x < a.x + (point.y - a.y) * (b.x - a.x) / (b.y - a.y)) inside = !inside;
    }
    return inside;
  }

  function validateSheet(sheet) {
    if (!sheet || typeof sheet !== "object") throw new RangeError("Provide a measured sheet.");
    const polygon = getOutline(sheet);
    const rawHoles = sheet.holes === undefined ? [] : sheet.holes;
    if (!Array.isArray(rawHoles)) throw new RangeError("No-cut zones must be a list of polygons.");
    const holes = Array.from(rawHoles, (ring, i) => readRing(ring, "No-cut zone " + (i + 1)));
    let sheetArea = polygonArea(polygon);
    holes.forEach((hole, i) => {
      if (boundariesMeet(hole, polygon) || !containsPoint(polygon, hole[0])) {
        throw new RangeError("No-cut zone " + (i + 1) + " must lie strictly inside the sheet outline.");
      }
      for (let j = 0; j < i; j++) {
        const other = holes[j];
        if (boundariesMeet(hole, other) || containsPoint(other, hole[0]) || containsPoint(hole, other[0])) {
          throw new RangeError("No-cut zones must not overlap, contain or touch one another.");
        }
      }
      sheetArea -= polygonArea(hole);
    });
    if (!Number.isFinite(sheetArea) || sheetArea <= EPS) throw new RangeError("The sheet must enclose usable area.");
    return { polygon, holes, sheetArea };
  }

  function readKerf(value = 0) {
    const kerf = Number(value);
    if (!Number.isFinite(kerf) || kerf < 0) throw new RangeError("Kerf must be zero or greater.");
    return kerf;
  }

  // Between consecutive vertex heights, left and right boundaries are linear.
  // Their extreme x values across the entire band occur at its two ends.
  function prepareSheet(rings) {
    const levels = [...new Set(rings.flatMap(ring => ring.map(point => point.y)))].sort((a, b) => a - b);
    const edges = [];
    // Across disjoint interior rings, each edge crossing toggles material on/off.
    for (const ring of rings) {
      let previous = ring[ring.length - 1];
      for (const point of ring) {
        if (point.y !== previous.y) {
          edges.push({
            low: Math.min(previous.y, point.y),
            high: Math.max(previous.y, point.y),
            x: previous.x,
            y: previous.y,
            endX: point.x,
            endY: point.y,
            slope: (point.x - previous.x) / (point.y - previous.y)
          });
        }
        previous = point;
      }
    }
    const bands = [];
    for (let i = 1; i < levels.length; i++) {
      const top = levels[i - 1];
      const bottom = levels[i];
      const crossing = edges.filter(edge => edge.low <= top && edge.high >= bottom);
      // Rings do not cross inside a band. Compare the other end when two
      // edges meet at its top, even when no representable midpoint exists.
      crossing.sort((a, b) => xAt(a, top) - xAt(b, top) || xAt(a, bottom) - xAt(b, bottom));
      if (crossing.length % 2) throw new RangeError("Check the sheet outline.");
      bands.push({ top, bottom, crossing });
    }
    return { levels, bands, cache: new Map(), hasHoles: rings.length > 1 };
  }

  function xAt(edge, y) {
    if (y === edge.y) return edge.x;
    if (y === edge.endY) return edge.endX;
    return edge.x + ((y - edge.y) / (edge.endY - edge.y)) * (edge.endX - edge.x);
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
    // Never round a piece through a no-cut boundary, even by the fit tolerance.
    const boundaryTolerance = sheet.hasHoles ? 0 : EPS;
    if (maxY < minY - boundaryTolerance) return null;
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
        if (x + width > end + boundaryTolerance) continue;
        for (const other of obstacles) {
          if (x + width + gap <= other.x + EPS) break;
          if (y + height + gap <= other.y + EPS || y >= other.y + other.height + gap - EPS) continue;
          x = Math.max(x, other.x + other.width + gap);
          if (x + width > end + boundaryTolerance) break;
        }
        if (x + width <= end + boundaryTolerance) return { x, y, width, height };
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
        if (options.allowRotation && !piece.grainLocked && width !== height) {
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
        const placement = { ...best, id: piece.id, name: piece.name, rotated };
        if (piece.grainLocked) placement.grainLocked = true;
        placements.push(placement);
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
    const { polygon, holes, sheetArea } = validateSheet(sheet);
    const kerf = readKerf(options.kerf);
    const settings = { kerf, allowRotation: options.allowRotation !== false };
    const groups = pieces.map((piece, index) => {
      const quantity = Number(piece.quantity ?? 1);
      if (!Number.isSafeInteger(quantity) || quantity < 0) {
        throw new RangeError("Piece quantities must be nonnegative whole numbers.");
      }
      return {
        id: piece.id ?? index, name: piece.name ?? "Piece",
        width: positive(piece.width, "Piece width"), height: positive(piece.height, "Piece height"),
        quantity, index, grainLocked: piece.grainLocked === true
      };
    });
    const requested = groups.reduce((sum, p) => sum + p.quantity, 0);
    const orders = [
      p => p.width * p.height,
      p => Math.max(p.width, p.height),
      p => Math.min(p.width, p.height),
      p => -p.width * p.height
    ];
    const rings = [polygon, ...holes];
    const vertical = prepareSheet(rings);
    const horizontal = prepareSheet(rings.map(ring => ring.map(({ x, y }) => ({ x: y, y: x }))));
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

  // Include sheet corners and both kerf-offset ends of each placed part.
  // Sloping bands can have their best rectangle strictly between those events.
  function remnantRows(sheet, obstacles) {
    const min = sheet.levels[0], max = sheet.levels[sheet.levels.length - 1];
    const events = new Set(sheet.levels), extra = new Set();
    for (const { top, bottom } of obstacles) {
      if (top > min && top < max) events.add(top);
      if (bottom > min && bottom < max) events.add(bottom);
    }
    let sloping = false;
    for (const { top, bottom, crossing } of sheet.bands) {
      for (let i = 0; i < crossing.length; i += 2) {
        const left = crossing[i], right = crossing[i + 1];
        if (!left.slope && !right.slope) continue;
        sloping = true;
        // Starting at either band end, available width falls linearly with
        // height. Its area h*(width - loss*h) peaks at width/(2*loss).
        const downwardLoss = Math.max(0, left.slope) - Math.min(0, right.slope);
        const upwardLoss = Math.max(0, right.slope) - Math.min(0, left.slope);
        if (downwardLoss > 0) {
          const y = top + (xAt(right, top) - xAt(left, top)) / (2 * downwardLoss);
          if (y > top && y < bottom) extra.add(y);
        }
        if (upwardLoss > 0) {
          const y = bottom - (xAt(right, bottom) - xAt(left, bottom)) / (2 * upwardLoss);
          if (y > top && y < bottom) extra.add(y);
        }
      }
    }
    if (sloping) {
      for (let i = 1; i < 32; i++) extra.add(min + (max - min) * i / 32);
    }
    // Keep all physical boundaries first; thin even the event rows on a
    // dense contour. Every retained row pair still gets a full containment check.
    function sample(sorted, count) {
      if (sorted.length <= count) return sorted;
      if (count <= 1) return count ? [sorted[Math.floor(sorted.length / 2)]] : [];
      return Array.from({ length: count }, (_, i) => sorted[Math.round(i * (sorted.length - 1) / (count - 1))]);
    }
    const limit = 256;
    const hard = sample([...events].sort((a, b) => a - b), limit);
    const soft = [...extra].filter(y => !events.has(y)).sort((a, b) => a - b);
    return hard.concat(sample(soft, limit - hard.length)).sort((a, b) => a - b);
  }

  function subtractObstacles(spans, obstacles, top, bottom) {
    const free = [];
    for (const [start, end] of spans) {
      let cursor = start;
      for (const box of obstacles) {
        if (box.left >= end) break;
        if (box.right <= cursor || box.bottom <= top || box.top >= bottom) continue;
        if (box.left > cursor) free.push([cursor, box.left]);
        cursor = Math.max(cursor, box.right);
        if (cursor >= end) break;
      }
      if (end > cursor) free.push([cursor, end]);
    }
    return free;
  }

  // Returns the maximum-area rectangle among the sampled top/bottom pairs.
  // When all event rows are retained this search is exact on an orthogonal
  // outline. Sloping or especially detailed outlines use a bounded heuristic.
  function findRemnant(sheet, placements, kerf = 0) {
    const { polygon, holes } = validateSheet(sheet);
    const gap = readKerf(kerf);
    const obstacles = placements.map(({ x, y, width, height }) => {
      if (!Number.isFinite(x) || !Number.isFinite(y)) throw new RangeError("Placement coordinates must be finite.");
      return { left: x - gap, top: y - gap,
        right: x + positive(width, "Placement width") + gap,
        bottom: y + positive(height, "Placement height") + gap };
    }).sort((a, b) => a.left - b.left);
    const outline = prepareSheet([polygon, ...holes]);
    const rows = remnantRows(outline, obstacles);
    const strips = rows.slice(1).map((bottom, i) =>
      subtractObstacles(usableSpans(outline, rows[i], bottom - rows[i]), obstacles, rows[i], bottom));
    let best = null;
    for (let i = 0; i < strips.length; i++) {
      let common = strips[i];
      for (let j = i; j < strips.length; j++) {
        if (j > i) common = intersectIntervals(common, strips[j]);
        if (!common.length) break;
        const height = rows[j + 1] - rows[i];
        for (const [left, right] of common) {
          const width = right - left;
          const area = width * height;
          if (width > EPS && height > EPS && (!best || area > best.area)) {
            best = { x: left, y: rows[i], width, height, area };
          }
        }
      }
    }
    return best;
  }

  const api = { optimize, findRemnant, validateSheet };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.OffcutEngine = api;
})(globalThis);
