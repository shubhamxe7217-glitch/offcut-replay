/* Offcut Replay — sheet photo calibration and outline review. */
(function () {
  'use strict';

  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const cross = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);

  function area(points) {
    return Math.abs(points.reduce((sum, p, i) => {
      const q = points[(i + 1) % points.length];
      return sum + p.x * q.y - p.y * q.x;
    }, 0)) / 2;
  }

  function onSegment(a, b, p) {
    return Math.abs(cross(a, b, p)) < 1e-6 &&
      p.x >= Math.min(a.x, b.x) - 1e-6 && p.x <= Math.max(a.x, b.x) + 1e-6 &&
      p.y >= Math.min(a.y, b.y) - 1e-6 && p.y <= Math.max(a.y, b.y) + 1e-6;
  }

  function intersects(a, b, c, d) {
    if (onSegment(a, b, c) || onSegment(a, b, d) || onSegment(c, d, a) || onSegment(c, d, b)) return true;
    return (cross(a, b, c) > 0) !== (cross(a, b, d) > 0) &&
      (cross(c, d, a) > 0) !== (cross(c, d, b) > 0);
  }

  function isSimple(points, minimumArea = 2) {
    if (points.length < 3 || area(points) < minimumArea) return false;
    for (let i = 0; i < points.length; i++) {
      const next = (i + 1) % points.length;
      if (distance(points[i], points[next]) < 0.01) return false;
      const prev = points[(i + points.length - 1) % points.length];
      if (onSegment(prev, points[i], points[next]) || onSegment(points[i], points[next], prev)) return false;
      for (let j = i + 1; j < points.length; j++) {
        const after = (j + 1) % points.length;
        if (j === next || after === i) continue;
        if (intersects(points[i], points[next], points[j], points[after])) return false;
      }
    }
    return true;
  }

  function containsPoint(polygon, point) {
    let inside = false;
    for (let i = 0; i < polygon.length; i++) {
      const a = polygon[i], b = polygon[(i + 1) % polygon.length];
      if (onSegment(a, b, point)) return false;
      if ((a.y > point.y) !== (b.y > point.y)
          && point.x < a.x + (point.y - a.y) * (b.x - a.x) / (b.y - a.y)) inside = !inside;
    }
    return inside;
  }

  function edgesCross(first, second) {
    return first.some((a, i) => second.some((c, j) =>
      intersects(a, first[(i + 1) % first.length], c, second[(j + 1) % second.length])));
  }

  function validateZones(outline, holes) {
    if (!isSimple(outline)) throw new Error('Close a valid sheet outline first.');
    holes.forEach((hole, i) => {
      const zone = 'Exclusion zone ' + (i + 1);
      if (!isSimple(hole, 0.01)) throw new Error(zone + ' needs a closed shape without crossing edges.');
      if (!containsPoint(outline, hole[0]) || edgesCross(outline, hole)) {
        throw new Error(zone + ' must be strictly inside the sheet. Trace damage at the edge as part of the outer outline.');
      }
      for (let j = 0; j < i; j++) {
        const other = holes[j];
        if (containsPoint(other, hole[0]) || containsPoint(hole, other[0]) || edgesCross(hole, other)) {
          throw new Error(zone + ' overlaps or touches another zone. Trace a single zone around connected damage.');
        }
      }
    });
  }

  function simplifyPath(points, epsilon, keepIndentations) {
    const first = points[0], last = points[points.length - 1];
    const dx = last.x - first.x, dy = last.y - first.y;
    const length2 = dx * dx + dy * dy;
    let maximum = epsilon, split = -1, inward = 0, indentation = -1;
    for (let i = 1; i < points.length - 1; i++) {
      const p = points[i];
      const t = length2 ? Math.max(0, Math.min(1, ((p.x - first.x) * dx + (p.y - first.y) * dy) / length2)) : 0;
      const difference = Math.hypot(p.x - first.x - t * dx, p.y - first.y - t * dy);
      if (difference > maximum) {
        maximum = difference;
        split = i;
      }
      const depth = keepIndentations ? cross(first, last, p) : 0;
      if (depth > inward) { inward = depth; indentation = i; }
    }
    if (split < 0) split = indentation;
    if (split < 0) return [first, last];
    return simplifyPath(points.slice(0, split + 1), epsilon, keepIndentations).slice(0, -1)
      .concat(simplifyPath(points.slice(split), epsilon, keepIndentations));
  }

  function percentile(list, fraction) {
    return list.sort((a, b) => a - b)[Math.floor((list.length - 1) * fraction)];
  }

  function otsu(histogram, count) {
    let sum = 0, leftCount = 0, leftSum = 0, best = -1, threshold = 0;
    histogram.forEach((n, i) => { sum += n * i; });
    for (let i = 0; i < histogram.length; i++) {
      leftCount += histogram[i];
      leftSum += histogram[i] * i;
      if (!leftCount || leftCount === count) continue;
      const difference = leftSum / leftCount - (sum - leftSum) / (count - leftCount);
      const score = leftCount * (count - leftCount) * difference * difference;
      if (score > best) {
        best = score;
        threshold = i;
      }
    }
    return threshold;
  }

  // Search connected cells, then trace their pixel boundary, preserving concave corners.
  function detectStock(image) {
    const { width: w, height: h, data } = image;
    const n = w * h;
    const rim = [];
    for (let x = 0; x < w; x++) rim.push(x, (h - 1) * w + x);
    for (let y = 1; y < h - 1; y++) rim.push(y * w, y * w + w - 1);
    const bg = [0, 1, 2].map(c => percentile(rim.map(p => data[4 * p + c]), 0.5));
    const histogram = new Uint32Array(256), differences = new Uint8Array(n);
    for (let p = 0; p < n; p++) {
      const offset = 4 * p;
      const d = Math.max(
        Math.abs(data[offset] - bg[0]),
        Math.abs(data[offset + 1] - bg[1]),
        Math.abs(data[offset + 2] - bg[2])
      );
      histogram[d]++;
      differences[p] = d;
    }
    const threshold = Math.max(14, otsu(histogram, n), percentile(rim.map(p => differences[p]), 0.85) + 6);
    const mask = differences.map(d => d > threshold ? 1 : 0);
    const queue = new Int32Array(n);
    function flood(start, target, mark) {
      let head = 0, length = 1;
      queue[0] = start;
      mask[start] = mark;
      function add(p) {
        if (mask[p] === target) {
          mask[p] = mark;
          queue[length++] = p;
        }
      }
      while (head < length) {
        const p = queue[head++], x = p % w;
        if (x) add(p - 1);
        if (x + 1 < w) add(p + 1);
        if (p >= w) add(p - w);
        if (p + w < n) add(p + w);
      }
      return length;
    }
    let largest = 0, start = -1;
    for (let p = 0; p < n; p++) {
      if (mask[p] !== 1) continue;
      const size = flood(p, 1, 2);
      if (size > largest) { largest = size; start = p; }
    }
    if (largest < Math.max(16, n * 0.008)) throw new Error('No clear sheet edge found. Trace the usable material by hand.');
    flood(start, 2, 3);
    if (rim.some(p => mask[p] === 3)) throw new Error('The detected sheet reaches the photo edge. Trace the usable area or choose a wider photo.');
    for (let p = 0; p < n; p++) if (mask[p] !== 3) mask[p] = 0;
    const dx = [1, 0, -1, 0], dy = [0, 1, 0, -1];
    const rightCell = [[0, 0], [-1, 0], [-1, -1], [0, -1]];
    const leftCell = [[0, -1], [0, 0], [-1, 0], [-1, -1]];
    function contour(first, size, mark, epsilon) {
      const filled = (x, y) => x >= 0 && x < w && y >= 0 && y < h && mask[y * w + x] === mark;
      const sx = first % w, sy = Math.floor(first / w);
      let x = sx, y = sy, dir = 0, steps = 0;
      const turns = [{ x, y }];
      do {
        x += dx[dir]; y += dy[dir];
        const next = [(dir + 1) % 4, dir, (dir + 3) % 4].find(d =>
          filled(x + rightCell[d][0], y + rightCell[d][1]) && !filled(x + leftCell[d][0], y + leftCell[d][1]));
        if (next === undefined || ++steps > 4 * size + 4) return null;
        if (next !== dir && (x !== sx || y !== sy)) turns.push({ x, y });
        dir = next;
      } while (x !== sx || y !== sy || dir !== 0);
      let far = 1;
      for (let i = 2; i < turns.length; i++) if (distance(turns[i], turns[0]) > distance(turns[far], turns[0])) far = i;
      const keepIndentations = mark === 3;
      const polygon = simplifyPath(turns.slice(0, far + 1), epsilon, keepIndentations).slice(0, -1)
        .concat(simplifyPath(turns.slice(far).concat(turns[0]), epsilon, keepIndentations).slice(0, -1));
      return polygon.length <= 160 && isSimple(polygon, mark === 5 ? 0.01 : 2) ? polygon : null;
    }
    flood(0, 0, 4);
    const holes = [];
    for (let p = 0; p < n; p++) {
      if (mask[p] !== 0) continue;
      const size = flood(p, 0, 5);
      if (holes.length < 32) {
        // Keep a conservative box when the pixel boundary is too complex to trace.
        const hole = contour(p, size, 5, 0);
        let minX = w, minY = h, maxX = 0, maxY = 0;
        if (!hole) for (let i = 0; i < size; i++) {
          const x = queue[i] % w, y = Math.floor(queue[i] / w);
          minX = Math.min(minX, x); minY = Math.min(minY, y);
          maxX = Math.max(maxX, x + 1); maxY = Math.max(maxY, y + 1);
        }
        holes.push(hole || [{ x: minX, y: minY }, { x: maxX, y: minY }, { x: maxX, y: maxY }, { x: minX, y: maxY }]);
      } else {
        throw new RangeError('More than 32 possible gaps were found. This photo cannot be applied safely. Use a clearer overhead shot on a plain, contrasting surface.');
      }
      for (let i = 0; i < size; i++) mask[queue[i]] = 4;
    }
    const polygon = contour(start, largest, 3, 0) || contour(start, largest, 3, Math.max(0.8, Math.max(w, h) / 300));
    return { polygon, holes };
  }

  function detectOutline(image) {
    const stock = detectStock(image);
    if (!stock.polygon) throw new Error('The edge is ambiguous. Trace one simple outline around usable material.');
    if (stock.holes.length) throw new Error('A hole-free outline requires stock without internal gaps.');
    return stock.polygon;
  }

  function outlineBounds(outline, edge, holes = []) {
    if (edge) {
      const [first, second] = edge;
      const length = distance(first, second);
      const dx = (second.x - first.x) / length;
      const dy = (second.y - first.y) / length;
      const align = p => {
        const x = p.x - first.x, y = p.y - first.y;
        return { x: x * dx + y * dy, y: y * dx - x * dy };
      };
      outline = outline.map(align);
      holes = holes.map(hole => hole.map(align));
    }
    const left = Math.min(...outline.map(p => p.x)), top = Math.min(...outline.map(p => p.y));
    const translate = p => ({ x: p.x - left, y: p.y - top });
    const polygon = outline.map(translate);
    return { width: Math.max(...polygon.map(p => p.x)), height: Math.max(...polygon.map(p => p.y)), polygon,
      holes: holes.map(hole => hole.map(translate)) };
  }

  function longestEdge(outline) {
    let index = -1, longest = 2;
    outline.forEach((point, i) => {
      const length = distance(point, outline[(i + 1) % outline.length]);
      if (length > longest) { index = i; longest = length; }
    });
    return index;
  }

  function measure(outline, reference, millimeters, alignToEdge = false, holes = []) {
    validateZones(outline, holes);
    if (reference.length !== 2 || distance(...reference) < 2) throw new Error('Choose two distinct reference points.');
    if (!Number.isFinite(millimeters) || millimeters <= 0) throw new Error('Enter a positive reference length in millimetres.');
    const scale = millimeters / distance(...reference);
    const bounds = outlineBounds(outline, alignToEdge ? reference : null, holes);
    const scalePoint = p => ({ x: p.x * scale, y: p.y * scale });
    const polygon = bounds.polygon.map(scalePoint);
    const width = bounds.width * scale, height = bounds.height * scale;
    if (!Number.isFinite(width * height) || width * height === 0) throw new Error('Enter a measurable reference length.');
    const sheet = { width, height, polygon };
    if (holes.length) sheet.holes = bounds.holes.map(hole => hole.map(scalePoint));
    return sheet;
  }

  function measurePerspective(rectify, outline, reference, width, height, holes = []) {
    validateZones(outline, holes);
    const correction = rectify(outline, reference, width, height);
    const { sheet, origin, transform } = correction;
    if (holes.length) sheet.holes = holes.map(hole => hole.map(point => {
      const p = transform.toMetric(point);
      return { x: p.x - origin.x, y: p.y - origin.y };
    }));
    return correction;
  }

  // The geometry can also be regression-tested without a browser.
  if (typeof module === 'object' && module.exports) module.exports = { detectOutline, detectStock, isSimple, measure, measurePerspective };
  if (typeof window === 'undefined') return;

  const sampleOutline = [[100, 80], [820, 80], [820, 380], [580, 380], [580, 560], [100, 560]];
  const sampleEndpoints = [[224, 248], [344, 248]];
  // Independently marked intersections on the 5 mm grid. See evidence/phone-grid-landmarks.json.
  const phoneReference = [[200.3535, 214.5045], [266.4057, 215.9192], [267.832, 273.7837], [196.5033, 272.8456]];
  const phoneOutline = [[213.9409, 281.4765], [339.8957, 282.8075], [347.2198, 341.3552], [211.7434, 341.179]];
  const cornerNames = ['top left', 'top right', 'bottom right', 'bottom left'];
  const referenceSizes = { portrait: [210, 297], landscape: [297, 210] };
  const lengthUnits = {
    mm: { millimeters: 1, name: 'millimetres' },
    cm: { millimeters: 10, name: 'centimetres' },
    in: { millimeters: 25.4, name: 'inches' }
  };

  function paintCorrected(preview, correction, source) {
    const { sheet, origin, transform } = correction;
    const ctx = preview.getContext('2d');
    const inset = 12;
    const scale = Math.min((preview.width - 2 * inset) / sheet.width, (preview.height - 2 * inset) / sheet.height);
    const x = (preview.width - sheet.width * scale) / 2;
    const y = (preview.height - sheet.height * scale) / 2;
    const outline = new Path2D();
    [sheet.polygon, ...(sheet.holes || [])].forEach(ring => {
      ring.forEach((p, i) => outline[i === 0 ? 'moveTo' : 'lineTo'](x + p.x * scale, y + p.y * scale));
      outline.closePath();
    });
    ctx.clearRect(0, 0, preview.width, preview.height);
    ctx.fillStyle = '#cdddb8';
    ctx.fill(outline, 'evenodd');
    if (source) {
      const raster = document.createElement('canvas');
      raster.width = Math.max(1, Math.ceil(sheet.width * scale));
      raster.height = Math.max(1, Math.ceil(sheet.height * scale));
      const rasterCtx = raster.getContext('2d');
      const warped = rasterCtx.createImageData(raster.width, raster.height);
      for (let row = 0; row < raster.height; row++) {
        for (let col = 0; col < raster.width; col++) {
          if (!ctx.isPointInPath(outline, x + col + 0.5, y + row + 0.5, 'evenodd')) continue;
          const p = transform.toImage({ x: origin.x + (col + 0.5) / scale, y: origin.y + (row + 0.5) / scale });
          const u = Math.floor(p.x), v = Math.floor(p.y);
          if (u < 0 || u >= source.width || v < 0 || v >= source.height) continue;
          const input = 4 * (v * source.width + u);
          const output = 4 * (row * raster.width + col);
          warped.data[output] = source.data[input];
          warped.data[output + 1] = source.data[input + 1];
          warped.data[output + 2] = source.data[input + 2];
          warped.data[output + 3] = 255;
        }
      }
      rasterCtx.putImageData(warped, 0, 0);
      ctx.save();
      ctx.clip(outline, 'evenodd');
      ctx.drawImage(raster, x, y);
      ctx.restore();
    }
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#466846';
    ctx.stroke(outline);
  }

  let active = null;
  function open(onAccept, { previewFit } = {}) {
    if (active) active.close();
    const previousFocus = document.activeElement;
    const dialog = document.createElement('dialog');
    dialog.className = 'oc-photo';
    dialog.setAttribute('aria-labelledby', 'oc-photo-title');
    dialog.innerHTML = `
      <div class="ocp-header"><h2 id="oc-photo-title">Import a sheet photo</h2>
        <button type="button" class="ocp-x" data-action="cancel" aria-label="Close photo import">×</button></div>
      <div class="ocp-body"><p class="ocp-intro">Photograph one flat sheet on a contrasting background. Keep the reference in the same plane as the sheet.</p>
        <div class="ocp-actions">
          <label class="ocp-file"><span data-ui="file-label">Choose a photo</span><input type="file" accept="image/png,image/jpeg,image/webp,image/avif,image/gif,image/bmp"></label>
          <button type="button" data-action="sample">Try sample photo</button>
          <button type="button" data-action="phone">Try tilted phone photo</button>
        </div>
        <p class="ocp-credit" data-ui="phone-credit" hidden>Grid calibration check. The gold 40 × 35 mm reference and green 70 × 30 mm check use separate regions of the 5 mm grid. <a href="assets/phone-grid-license.txt" target="_blank" rel="noopener">Photo credit and CC BY 4.0 license</a></p>
        <p role="status" class="ocp-status"></p>
        <div class="ocp-editor" hidden>
          <div class="ocp-visuals">
            <div class="ocp-actions ocp-tools" role="group" aria-label="Photo editing mode">
              <button data-action="outline-mode" aria-pressed="true">Outline</button>
              <button data-action="scale-mode" aria-pressed="false">Scale</button>
              <button data-action="zoom" aria-pressed="false">Zoom detail</button>
            </div>
            <div class="ocp-picture"><canvas tabindex="0" aria-label="Sheet photo. Use arrow keys to position the crosshair, Shift to move faster and Enter to mark a point."></canvas></div>
            <figure class="ocp-preview ocp-detail" data-ui="zoom-view" hidden>
              <figcaption data-ui="zoom-label"></figcaption>
              <canvas data-ui="zoom-canvas" width="360" height="126" aria-label="Magnified photo detail"></canvas>
            </figure>
            <figure class="ocp-preview" data-ui="preview" hidden>
              <figcaption>Corrected top-down preview</figcaption>
              <canvas data-ui="corrected" width="400" height="200" role="img" aria-label="Perspective-corrected view of the measured sheet"></canvas>
            </figure>
          </div>
          <div class="ocp-controls">
            <div><h3>Sheet outline</h3><p data-ui="outline-info"></p>
              <div class="ocp-actions"><button data-action="redraw">Trace outline</button><button data-action="undo" hidden>Undo point</button><button data-action="finish" hidden>Close outline</button></div>
              <p class="ocp-zone-info" data-ui="zone-info"></p>
              <div class="ocp-actions" data-ui="zones" role="group" aria-label="Exclusion zones"></div>
              <div class="ocp-actions ocp-zone-actions">
                <button data-action="zone-add">Add exclusion zone</button>
                <button data-action="zone-trace" hidden>Retrace zone</button>
                <button data-action="zone-remove" hidden>Remove zone</button>
                <button data-action="zone-undo" hidden>Undo zone point</button>
                <button data-action="zone-finish" hidden>Close exclusion zone</button>
                <button data-action="zone-cancel" hidden>Cancel zone</button>
              </div>
            </div>
            <div><h3>Calibration</h3>
              <div class="ocp-paper" data-ui="paper" hidden>
                <p>A light rectangle was detected. If it is an A4 sheet, use it as your reference.</p>
                <button data-action="paper">Use A4 reference</button>
              </div>
              <label class="ocp-field">Calibration method
                <select data-ui="method">
                  <option value="length">2-point length (overhead photo)</option>
                  <option value="perspective">4-corner perspective</option>
                </select>
              </label>
              <p data-ui="method-help"></p>
              <div data-ui="rectangle" hidden>
                <label class="ocp-field">Reference rectangle
                  <select data-ui="preset">
                    <option value="portrait">A4 portrait (210 × 297 mm)</option>
                    <option value="landscape">A4 landscape (297 × 210 mm)</option>
                    <option value="custom">Custom card</option>
                  </select>
                </label>
                <div class="ocp-actions ocp-custom" data-ui="custom" hidden>
                  <label class="ocp-field">Width (mm)<input type="number" data-ui="card-width" step="any" min="0"></label>
                  <label class="ocp-field">Height (mm)<input type="number" data-ui="card-height" step="any" min="0"></label>
                </div>
              </div>
              <p data-ui="ref-info" aria-live="polite"></p>
              <div class="ocp-actions">
                <button data-action="reference">Mark endpoints</button>
                <button data-action="use-edge" hidden>Use highlighted edge</button>
                <div class="ocp-length" data-ui="length-label" hidden>
                  <input type="number" data-ui="length" aria-label="Known reference length in millimetres" inputmode="decimal" step="any" min="0" placeholder="Length">
                  <select data-ui="length-unit" aria-label="Reference length unit"><option value="mm">mm</option><option value="cm">cm</option><option value="in">in</option></select>
                </div>
                <button data-action="ref-undo" hidden>Undo mark</button>
                <button data-action="ref-cancel" hidden>Cancel marking</button>
              </div>
              <div class="ocp-actions ocp-reference-actions" data-ui="ref-edits" hidden>
                <div class="ocp-actions" role="group" aria-label="Select a scale mark">
                  <button data-action="mark-0" aria-pressed="false">Endpoint 1</button><button data-action="mark-1" aria-pressed="false">Endpoint 2</button>
                  <button data-action="mark-2" aria-pressed="false" hidden>Bottom right</button><button data-action="mark-3" aria-pressed="false" hidden>Bottom left</button>
                </div>
                <button data-action="ref-edit-undo" disabled>Undo scale edit</button>
                <button data-action="ref-reset">Reset scale</button>
              </div>
              <p class="ocp-error" data-ui="ref-error" role="alert" hidden></p>
            </div>
            <div class="ocp-measure" data-ui="measurements" aria-live="polite" hidden>
              <p data-ui="pixel-bounds" hidden></p>
              <p data-ui="dimensions" hidden></p>
              <p data-ui="fit-preview" hidden></p>
            </div>
          </div>
        </div>
      </div>
      <div class="ocp-footer"><button data-action="cancel">Cancel</button><button class="ocp-accept" data-action="accept" disabled>Use measured sheet</button></div>`;
    document.body.appendChild(dialog);
    const el = selector => dialog.querySelector(selector);
    const ui = key => el('[data-ui="' + key + '"]');
    const button = key => el('[data-action="' + key + '"]');
    const canvas = el('.ocp-picture canvas'), ctx = canvas.getContext('2d');
    const status = el('[role="status"]'), editor = el('.ocp-editor');
    const fileInput = el('input[type="file"]'), lengthInput = ui('length'), lengthUnit = ui('length-unit');
    const method = ui('method'), preset = ui('preset'), cardWidth = ui('card-width'), cardHeight = ui('card-height');
    const zoomCanvas = ui('zoom-canvas'), zoomCtx = zoomCanvas.getContext('2d');
    let src = null, pixels = null, points = [], zones = [], references, mode = 'review', edit = 'outline', revision = 0;
    let drag = null, savedRef = null, crosshair = null, measured = null, zoom = false, zoomView = null;
    let selectedMark = 0, selectedZone = -1, draftZone = [], zoomPoint = null;
    let edgeIndex = -1, edgeConfirmed = false, photoScale = 1, realPhoto = false, paper = null;
    let histories, baseline, fitTimer, fitKey = '', fitText = '';
    const usesCorners = () => method.value === 'perspective';
    const suggestsEdge = () => !usesCorners() && mode === 'review' && edgeIndex >= 0 && !references.length.length;
    const marks = () => suggestsEdge()
      ? [points[edgeIndex], points[(edgeIndex + 1) % points.length]]
      : references[method.value];
    const snapshot = () => ({
      marks: references[method.value].slice(), edgeConfirmed, length: lengthInput.value, unit: lengthUnit.value,
      preset: preset.value, width: cardWidth.value, height: cardHeight.value
    });
    function restore(state) {
      references[method.value] = state.marks.slice();
      if (usesCorners()) {
        preset.value = state.preset;
        cardWidth.value = state.width;
        cardHeight.value = state.height;
      } else {
        edgeConfirmed = state.edgeConfirmed;
        lengthInput.value = state.length;
        lengthUnit.value = state.unit;
      }
    }
    function remember(state) {
      const history = histories[method.value];
      history.push(state);
      if (history.length > 50) history.shift();
    }
    const clamp = p => ({ x: Math.max(0, Math.min(canvas.width, p.x)), y: Math.max(0, Math.min(canvas.height, p.y)) });
    const zonePolygons = () => zones.map(zone => zone.points);
    const say = message => { status.textContent = message; };
    dialog.addEventListener('close', () => {
      revision++;
      clearTimeout(fitTimer);
      dialog.remove();
      if (active === dialog) { active = null; previousFocus?.focus(); }
    });
    function drawLayer(ctx, unit) {
      ctx.drawImage(src, 0, 0);
      function path(vertices, closed, color, fill, dots) {
        if (!vertices.length) return;
        ctx.beginPath();
        ctx.moveTo(vertices[0].x, vertices[0].y);
        vertices.slice(1).forEach(p => ctx.lineTo(p.x, p.y));
        if (closed) ctx.closePath();
        if (fill) { ctx.fillStyle = fill; ctx.fill(); }
        ctx.strokeStyle = '#173926'; ctx.lineWidth = 4 * unit; ctx.stroke();
        ctx.strokeStyle = color; ctx.lineWidth = 2 * unit; ctx.stroke();
        if (dots) vertices.forEach(p => {
          ctx.beginPath(); ctx.arc(p.x, p.y, 3.4 * unit, 0, 2 * Math.PI);
          ctx.fillStyle = color; ctx.fill();
          ctx.strokeStyle = '#173926'; ctx.lineWidth = unit; ctx.stroke();
        });
      }
      path(points, mode !== 'trace', '#d2fc88', mode !== 'trace' ? 'rgba(149,210,83,.13)' : '', edit === 'outline');
      zones.forEach((zone, i) => {
        if (mode === 'zone' && i === selectedZone) return;
        const active = edit === 'outline' && i === selectedZone;
        path(zone.points, true, active ? '#ffb0aa' : '#ff8479', 'rgba(128,27,24,.38)', active);
      });
      if (mode === 'zone') path(draftZone, false, '#ffb0aa', '', true);
      const ref = marks();
      if (edit === 'scale') {
        path(ref, usesCorners() && ref.length === 4, '#ffce67', '', true);
        ctx.font = 'bold ' + 11 * unit + 'px system-ui';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ref.forEach((p, i) => {
          if (mode === 'review' && i === selectedMark && !suggestsEdge()) {
            ctx.beginPath();
            ctx.arc(p.x, p.y, 7 * unit, 0, 2 * Math.PI);
            ctx.lineWidth = 2 * unit;
            ctx.strokeStyle = '#fff';
            ctx.stroke();
          }
          const x = Math.max(9 * unit, Math.min(canvas.width - 9 * unit, p.x));
          const y = p.y > 25 * unit ? p.y - 15 * unit : p.y + 15 * unit;
          ctx.beginPath();
          ctx.arc(x, y, 8 * unit, 0, 2 * Math.PI);
          ctx.fillStyle = '#443314'; ctx.fill();
          ctx.fillStyle = '#ffce67'; ctx.fillText(i + 1, x, y);
        });
      }
      if (crosshair) {
        const { x, y } = crosshair, span = 9 * unit;
        ctx.beginPath();
        ctx.moveTo(x - span, y); ctx.lineTo(x + span, y);
        ctx.moveTo(x, y - span); ctx.lineTo(x, y + span);
        ctx.strokeStyle = '#091b14'; ctx.lineWidth = 4 * unit; ctx.stroke();
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 2 * unit; ctx.stroke();
      }
    }
    function paint() {
      if (!src) return;
      const unit = canvas.width / (canvas.getBoundingClientRect().width || canvas.width);
      drawLayer(ctx, unit);
      if (!zoom) return;
      const selected = edit === 'scale' && mode === 'review' ? marks()[selectedMark] : null;
      const center = crosshair || selected || zoomPoint || { x: canvas.width / 2, y: canvas.height / 2 };
      const scale = Math.max(2, 4 / unit);
      zoomView = drag?.target === zoomCanvas ? drag.view : {
        x: center.x - zoomCanvas.width / scale / 2,
        y: center.y - zoomCanvas.height / scale / 2,
        scale
      };
      zoomCtx.fillStyle = '#e8ece5';
      zoomCtx.fillRect(0, 0, zoomCanvas.width, zoomCanvas.height);
      zoomCtx.save();
      zoomCtx.setTransform(zoomView.scale, 0, 0, zoomView.scale, -zoomView.x * zoomView.scale, -zoomView.y * zoomView.scale);
      drawLayer(zoomCtx, 1 / zoomView.scale);
      zoomCtx.restore();
      ui('zoom-label').textContent = selected
        ? 'Detail of ' + (usesCorners() ? cornerNames[selectedMark] : 'endpoint ' + (selectedMark + 1))
        : 'Photo detail';
    }
    function updateFit() {
      const target = ui('fit-preview');
      const key = previewFit && measured ? JSON.stringify(measured) : '';
      clearTimeout(fitTimer);
      if (!key) { target.hidden = true; return; }
      if (key === fitKey) {
        target.textContent = fitText;
        target.hidden = !fitText;
        return;
      }
      target.textContent = 'Checking current fit…';
      target.hidden = false;
      const sheet = measured;
      fitTimer = setTimeout(() => {
        try {
          fitText = previewFit(sheet);
          fitKey = key;
          target.textContent = fitText;
          target.hidden = !fitText;
        } catch (_) { target.hidden = true; }
      }, drag ? 100 : 0);
    }
    function refreshZones() {
      const tracing = mode === 'zone';
      const target = ui('zones');
      if (target.children.length !== zones.length) {
        target.replaceChildren(...zones.map((_, i) => {
          const choice = document.createElement('button');
          choice.dataset.action = 'zone-select';
          choice.dataset.zone = i;
          choice.textContent = 'Zone ' + (i + 1);
          return choice;
        }));
      }
      Array.from(target.children).forEach((choice, i) => {
        choice.disabled = mode !== 'review';
        choice.setAttribute('aria-pressed', String(i === selectedZone && edit === 'outline'));
      });
      const selected = zones[selectedZone];
      const detected = zones.filter(zone => zone.detected).length;
      ui('zone-info').textContent = tracing
        ? 'Mark corners around the damaged area, then close the zone. ' + draftZone.length + ' marked.'
        : detected
          ? detected + (detected === 1 ? ' internal gap detected. ' : ' internal gaps detected. ')
            + 'Review the red zones against the photo.'
          : 'Trace holes and damage as exclusion zones.';
      button('zone-add').hidden = mode !== 'review';
      button('zone-add').disabled = !points.length;
      button('zone-trace').hidden = button('zone-remove').hidden = mode !== 'review' || !selected;
      button('zone-undo').hidden = button('zone-finish').hidden = button('zone-cancel').hidden = !tracing;
      button('zone-undo').disabled = !draftZone.length;
      button('zone-finish').disabled = draftZone.length < 3;
    }
    function refresh() {
      const ref = marks(), corners = usesCorners(), marking = mode === 'ref', edge = suggestsEdge();
      const total = corners ? 4 : 2;
      const review = mode === 'review' && points.length > 0;
      const unit = lengthUnits[lengthUnit.value];
      button('outline-mode').setAttribute('aria-pressed', String(edit === 'outline'));
      button('scale-mode').setAttribute('aria-pressed', String(edit === 'scale'));
      button('outline-mode').disabled = mode !== 'review' && edit !== 'outline';
      button('scale-mode').disabled = !points.length || (mode !== 'review' && edit !== 'scale');
      button('zoom').setAttribute('aria-pressed', String(zoom));
      ui('zoom-view').hidden = !zoom;
      ui('outline-info').textContent = mode === 'trace'
        ? 'Tap each corner in order, then close the outline. ' + points.length + ' marked.'
        : points.length ? 'Review the green outline against the material. Drag corners in Outline mode.' : 'Trace the usable area.';
      ui('method-help').textContent = corners
        ? 'For an angled photo, mark a flat rectangle of known size in the same plane as the sheet.'
        : 'Shoot straight overhead with the ruler in the sheet’s plane. Moving a marker corrects a missed click. For perspective distortion from a tilted camera, use 4-corner perspective.';
      if (mode === 'trace') {
        ui('ref-info').textContent = 'Close the outline to see pixel bounds and set the scale.';
      } else if (mode === 'zone') {
        ui('ref-info').textContent = 'Close or cancel the exclusion zone to finish measurement.';
      } else if (corners) {
        ui('ref-info').textContent = marking
          ? 'Mark the ' + cornerNames[ref.length] + ' corner (' + (ref.length + 1) + ' of 4).'
          : ref.length === 4 ? 'Adjust the gold corners by dragging or selecting a mark and using the arrow keys.'
            : 'Mark the rectangle clockwise from its top left corner.';
      } else {
        ui('ref-info').textContent = marking
          ? (ref.length ? 'Mark the other end of the known length.' : 'Mark the first endpoint on the photo.')
          : edge ? (edgeConfirmed ? 'Enter the measured length of the gold edge.' : 'Use the highlighted edge if you know its measured length, or mark a different reference.')
            : ref.length === 2 ? 'Drag either gold mark, or select an endpoint and use the arrow keys. Enter the actual length between the marks.'
              : 'Mark both ends of a ruler segment or known sheet edge.';
      }
      method.disabled = !review;
      ui('rectangle').hidden = !corners;
      ui('custom').hidden = preset.value !== 'custom';
      ui('paper').hidden = !paper || !review || !!references.perspective.length;
      ui('length-label').hidden = corners || !review || ref.length !== 2 || (edge && !edgeConfirmed);
      lengthInput.setAttribute('aria-label', 'Known reference length in ' + unit.name);
      button('redraw').disabled = mode === 'ref' || mode === 'zone';
      button('undo').hidden = button('finish').hidden = mode !== 'trace';
      button('undo').disabled = !points.length;
      button('finish').disabled = points.length < 3;
      button('reference').hidden = !src || marking;
      button('reference').disabled = !review;
      button('reference').textContent = edge ? 'Mark other endpoints'
        : ref.length === total ? 'Mark again' : corners ? 'Mark corners' : 'Mark endpoints';
      button('use-edge').hidden = !edge || edgeConfirmed;
      button('ref-undo').hidden = button('ref-cancel').hidden = !marking;
      button('ref-undo').disabled = !ref.length;
      ui('ref-edits').hidden = !review || (!histories[method.value].length && (edge || !ref.length));
      for (let i = 0; i < 4; i++) {
        const mark = button('mark-' + i);
        mark.hidden = edge || i >= ref.length;
        mark.textContent = corners ? cornerNames[i][0].toUpperCase() + cornerNames[i].slice(1) : 'Endpoint ' + (i + 1);
        mark.setAttribute('aria-pressed', String(i === selectedMark && edit === 'scale'));
      }
      button('ref-edit-undo').disabled = !histories[method.value].length;
      refreshZones();
      measured = null;
      let correction = null, error = '';
      if (review) {
        try {
          const holes = zonePolygons();
          validateZones(points, holes);
          if (corners && ref.length === total) {
            const [width, height] = referenceSizes[preset.value] || [cardWidth.valueAsNumber, cardHeight.valueAsNumber];
            correction = measurePerspective(window.OffcutPerspective.rectify, points, ref, width, height, holes);
            measured = correction.sheet;
          } else if (!corners && ref.length === total && (!edge || edgeConfirmed)) {
            if (distance(...ref) < 8) throw new Error('Choose two marks farther apart so the reference is clear.');
            if (lengthInput.value || lengthInput.validity.badInput) {
              measured = measure(points, ref, lengthInput.valueAsNumber * unit.millimeters, edge, holes);
            }
          }
          if (measured && window.OffcutEngine?.validateSheet) window.OffcutEngine.validateSheet(measured);
        } catch (problem) { error = problem.message; measured = null; correction = null; }
      }
      ui('ref-error').textContent = error;
      ui('ref-error').hidden = !error;
      button('accept').disabled = !measured || !!drag;
      const showPixels = realPhoto && points.length > 0 && mode !== 'trace';
      ui('measurements').hidden = !showPixels && !measured;
      ui('pixel-bounds').hidden = !showPixels;
      if (showPixels) {
        const bounds = outlineBounds(points);
        ui('pixel-bounds').textContent = 'Outline in photo: ' + Math.round(bounds.width / photoScale)
          + ' × ' + Math.round(bounds.height / photoScale) + ' px';
      }
      ui('dimensions').hidden = !measured;
      if (measured) ui('dimensions').textContent = 'Measured bounds: ' + measured.width.toLocaleString(undefined, { maximumFractionDigits: 1 }) + ' × ' + measured.height.toLocaleString(undefined, { maximumFractionDigits: 1 }) + ' mm';
      ui('preview').hidden = !correction;
      if (correction && !drag) paintCorrected(ui('corrected'), correction, pixels);
      updateFit();
      paint();
    }
    async function loadPhoto(file, demo) {
      const sample = demo === 'sample', phone = demo === 'phone';
      const token = ++revision;
      src = null; pixels = null; measured = null; points = []; references = { length: [], perspective: [] };
      zones = []; selectedZone = -1; draftZone = []; selectedMark = 0; savedRef = null;
      mode = 'review'; edit = file ? 'outline' : 'scale'; crosshair = null; drag = null;
      zoom = false; zoomPoint = null; edgeIndex = -1; edgeConfirmed = false; paper = null;
      histories = { length: [], perspective: [] };
      clearTimeout(fitTimer); fitKey = ''; fitText = '';
      realPhoto = !!file;
      method.value = phone ? 'perspective' : 'length';
      preset.value = phone ? 'custom' : 'portrait';
      cardWidth.value = phone ? '40' : '';
      cardHeight.value = phone ? '35' : '';
      ui('phone-credit').hidden = true;
      lengthInput.value = ''; lengthUnit.value = 'mm'; editor.hidden = true; button('accept').disabled = true;
      ui('file-label').textContent = 'Choose a photo';
      if (file?.size > 32 * 1024 * 1024) { say('Choose an image smaller than 32 MB.'); return; }
      say('Reading the photo…');
      const url = file ? URL.createObjectURL(file) : phone ? 'assets/phone-grid.png' : 'assets/calibration-sample.png';
      try {
        const image = new Image();
        image.src = url;
        await image.decode();
        if (token !== revision || !dialog.open) return;
        const size = Math.min(1, 1400 / Math.max(image.naturalWidth, image.naturalHeight));
        photoScale = size;
        const w = Math.max(1, Math.round(image.naturalWidth * size)), h = Math.max(1, Math.round(image.naturalHeight * size));
        if (w < 16 || h < 16) throw new Error('small');
        src = document.createElement('canvas');
        canvas.width = src.width = w; canvas.height = src.height = h;
        const sourceCtx = src.getContext('2d', { willReadFrequently: true });
        sourceCtx.fillStyle = '#fff'; sourceCtx.fillRect(0, 0, w, h); sourceCtx.drawImage(image, 0, 0, w, h);
        editor.hidden = false;
        ui('file-label').textContent = 'Change photo';
        const scaleMarks = marks => marks.map(([x, y]) => ({ x: x * size, y: y * size }));
        if (phone) {
          points = scaleMarks(phoneOutline);
          references.perspective = scaleMarks(phoneReference);
          ui('phone-credit').hidden = false;
          say('');
        } else {
          const down = document.createElement('canvas');
          const s = Math.min(1, 460 / Math.max(w, h));
          down.width = Math.max(1, Math.round(w * s)); down.height = Math.max(1, Math.round(h * s));
          const small = down.getContext('2d', { willReadFrequently: true });
          small.drawImage(src, 0, 0, down.width, down.height);
          try {
            const frame = small.getImageData(0, 0, down.width, down.height);
            const stock = detectStock(frame);
            const displayPoint = p => ({ x: p.x * w / down.width, y: p.y * h / down.height });
            zones = stock.holes.map(hole => ({ points: hole.map(displayPoint), detected: true }));
            if (!stock.polygon) throw new Error('The edge is ambiguous. Trace the outer outline and review the exclusion zones.');
            points = stock.polygon.map(displayPoint);
            if (realPhoto) {
              edgeIndex = longestEdge(points);
              const candidate = window.OffcutReference?.findPaper(frame, stock.polygon);
              if (candidate) paper = { ...candidate, corners: candidate.corners.map(displayPoint) };
            }
          } catch (error) {
            if (error instanceof RangeError) {
              editor.hidden = true;
              say(error.message);
              return;
            }
            if (sample && error.name === 'SecurityError') {
              // Opaque file: origins can draw bundled PNGs but cannot read their pixels.
              points = scaleMarks(sampleOutline);
            } else { mode = 'trace'; edit = 'outline'; say(error.message); }
          }
        }
        if (sample) {
          references.length = scaleMarks(sampleEndpoints);
          lengthInput.value = '100';
          if (points.length) say('Sample photo loaded with its 100 mm reference marked.');
        } else if (file && points.length) {
          say('Outline detected.');
        }
        try { pixels = sourceCtx.getImageData(0, 0, w, h); } catch (error) {
          if (error.name !== 'SecurityError') throw error;
        }
        baseline = {
          length: { ...snapshot(), marks: references.length.slice() },
          perspective: { ...snapshot(), marks: references.perspective.slice() }
        };
        refresh();
      } catch (error) {
        if (token === revision) say(error.message === 'small' ? 'Choose a larger photo to measure the sheet.' : 'Cannot open this image. Try a JPG, PNG or WebP photo.');
      } finally { if (file) URL.revokeObjectURL(url); }
    }
    function addPoint(p) {
      const tracing = mode === 'trace' || mode === 'zone';
      if (tracing) {
        const vertices = mode === 'zone' ? draftZone : points;
        if (vertices.length >= 160) { say('Use up to 160 corners in one shape.'); return; }
        if (vertices.length && distance(p, vertices[vertices.length - 1]) < 1) return;
        vertices.push(p); say('');
      } else if (mode === 'ref') {
        const ref = marks();
        if (ref.some(point => distance(point, p) < 2)) { say('Mark a distinct point farther from the previous marks.'); return; }
        ref.push(p);
        say('');
        if (ref.length === (usesCorners() ? 4 : 2)) {
          remember(savedRef);
          if (!usesCorners() && savedRef.edgeConfirmed) lengthInput.value = '';
          edgeConfirmed = false;
          selectedMark = 0;
          mode = 'review'; crosshair = null;
        }
      }
      refresh();
      if (!tracing && mode === 'review' && !usesCorners() && !lengthInput.value) lengthInput.focus();
    }
    function imagePoint(e, view, box) {
      const target = e.currentTarget;
      const b = box || target.getBoundingClientRect();
      const x = (e.clientX - b.left) * target.width / b.width;
      const y = (e.clientY - b.top) * target.height / b.height;
      return view ? { x: view.x + x / view.scale, y: view.y + y / view.scale } : { x, y };
    }
    function startDrag(e) {
      if (e.button !== 0 || !e.isPrimary) return;
      const target = e.currentTarget;
      const view = target === zoomCanvas ? zoomView : null;
      const box = target.getBoundingClientRect();
      const p = clamp(imagePoint(e, view, box));
      crosshair = null; zoomPoint = p;
      if (mode !== 'review') { addPoint(p); return; }
      let best = 14 * target.width / box.width / (view?.scale || 1);
      const consider = (vertices, zone) => vertices.forEach((point, i) => {
        const gap = distance(p, point);
        if (gap >= best) return;
        best = gap;
        drag = { target, view, box, vertices, i, point, anchor: p, zone, pointer: e.pointerId };
      });
      if (edit === 'scale' && !suggestsEdge()) consider(marks(), -1);
      if (edit === 'outline') {
        consider(points, -1);
        zones.forEach((zone, i) => consider(zone.points, i));
      }
      if (!drag) { paint(); return; }
      if (edit === 'scale') {
        selectedMark = drag.i;
        drag.before = snapshot();
      } else { selectedZone = drag.zone; }
      target.setPointerCapture(e.pointerId);
      refresh();
    }
    function moveDrag(e) {
      if (!drag) {
        if (zoom && e.currentTarget === canvas && e.pointerType === 'mouse' && (edit === 'outline' || mode !== 'review')) {
          zoomPoint = clamp(imagePoint(e));
          paint();
        }
        return;
      }
      if (drag.pointer !== e.pointerId) return;
      const p = imagePoint(e, drag.view, drag.box);
      const point = clamp({ x: drag.point.x + p.x - drag.anchor.x, y: drag.point.y + p.y - drag.anchor.y });
      drag.vertices[drag.i] = point;
      zoomPoint = point;
      refresh();
    }
    function endDrag(e) {
      if (!drag || drag.pointer !== e.pointerId) return;
      const { vertices, i, point, before } = drag;
      if (e.type === 'pointercancel' || (vertices === points && !isSimple(points))) {
        vertices[i] = point;
        if (e.type !== 'pointercancel') say('That corner crosses an edge. Choose a different point.');
      } else if (distance(vertices[i], point) > 0) {
        const adjustEdge = vertices === points && edgeIndex >= 0 && !references.length.length
          && (i === edgeIndex || i === (edgeIndex + 1) % points.length);
        if (adjustEdge && lengthInput.value) {
          lengthInput.value = '';
          edgeConfirmed = false;
          say('Gold edge adjusted. Confirm its actual length again.');
        } else if (before) {
          remember(before);
          say('');
        } else if (vertices !== points) {
          say('Exclusion zone adjusted.');
        } else { say('Outline adjusted.'); }
      }
      drag = null; refresh();
    }
    [canvas, zoomCanvas].forEach(target => {
      target.addEventListener('pointerdown', startDrag);
      target.addEventListener('pointermove', moveDrag);
      target.addEventListener('pointerup', endDrag);
      target.addEventListener('pointercancel', endDrag);
      target.addEventListener('lostpointercapture', endDrag);
    });
    dialog.addEventListener('keydown', e => {
      const markButton = e.target.dataset.action?.match(/^mark-([0-3])$/);
      if (e.target !== canvas && !markButton) return;
      const dirs = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      const movement = dirs[e.key];
      const step = e.shiftKey ? 10 : 1;
      const move = p => clamp({ x: p.x + movement[0] * step, y: p.y + movement[1] * step });
      if (mode === 'review') {
        const i = markButton ? Number(markButton[1]) : selectedMark;
        if (!movement || (!markButton && edit !== 'scale') || suggestsEdge() || !marks()[i]) return;
        e.preventDefault();
        edit = 'scale'; selectedMark = i;
        remember(snapshot());
        marks()[i] = move(marks()[i]);
        refresh();
        return;
      }
      if (e.key !== 'Enter' && !movement) return;
      e.preventDefault();
      if (!crosshair) crosshair = zoomPoint || { x: canvas.width / 2, y: canvas.height / 2 };
      if (e.key === 'Enter') { addPoint({ ...crosshair }); return; }
      crosshair = move(crosshair);
      paint();
    });
    dialog.addEventListener('click', e => {
      const control = e.target.closest('button');
      const action = control?.dataset.action;
      if (!action) return;
      if (action === 'cancel') { dialog.close(); return; }
      if (action === 'sample' || action === 'phone') { loadPhoto(null, action); return; }
      if (action === 'accept' && measured && !drag) {
        const result = measured;
        dialog.close();
        onAccept(result);
        return;
      }
      if (action === 'paper' && paper) {
        method.value = 'perspective';
        remember(snapshot());
        edit = 'scale'; selectedMark = 0;
        preset.value = paper.preset;
        references.perspective = paper.corners.slice();
        say('A4 reference applied. Check that the gold corners match the paper.');
      }
      if (action === 'outline-mode' || action === 'scale-mode') {
        edit = action === 'outline-mode' ? 'outline' : 'scale';
        crosshair = null;
      }
      if (action === 'zoom') zoom = !zoom;
      if (action === 'use-edge') {
        remember(snapshot());
        edit = 'scale';
        edgeConfirmed = true;
      }
      if (/^mark-[0-3]$/.test(action)) {
        edit = 'scale'; selectedMark = Number(action.slice(-1));
      }
      if (action === 'redraw') {
        if (edgeIndex >= 0 && !references.length.length) lengthInput.value = '';
        edgeIndex = -1; edgeConfirmed = false; selectedZone = -1;
        mode = 'trace'; edit = 'outline'; points = []; crosshair = null; say('');
      }
      if (action === 'undo') { points.pop(); say('Last corner removed.'); }
      if (action === 'finish') {
        if (points.length > 3 && distance(points[0], points[points.length - 1]) < 1) points.pop();
        if (isSimple(points)) {
          mode = 'review';
          if (realPhoto && !references.length.length) edgeIndex = longestEdge(points);
          say('Outline closed.');
        }
        else say('Edges must form one closed shape without crossing. Undo the last point or trace again.');
      }
      if (action === 'reference') {
        savedRef = snapshot();
        references[method.value] = [];
        mode = 'ref'; edit = 'scale'; crosshair = null; say('');
      }
      if (action === 'ref-undo') { marks().pop(); crosshair = null; say(''); }
      if (action === 'ref-cancel') {
        restore(savedRef);
        mode = 'review'; crosshair = null; say('');
      }
      if (action === 'ref-edit-undo') {
        restore(histories[method.value].pop());
        selectedMark = Math.max(0, Math.min(selectedMark, marks().length - 1));
        edit = 'scale'; say('');
      }
      if (action === 'ref-reset') {
        remember(snapshot());
        restore(baseline[method.value]);
        selectedMark = 0;
        edit = 'scale'; say('Scale reset.');
      }
      if (action === 'zone-select') {
        selectedZone = Number(control.dataset.zone);
        const [first] = zones[selectedZone].points;
        zoomPoint = first; edit = 'outline';
      }
      if (action === 'zone-add' || action === 'zone-trace') {
        if (action === 'zone-add') selectedZone = -1;
        draftZone = [];
        mode = 'zone'; edit = 'outline'; crosshair = null; say('');
      }
      if (action === 'zone-undo') { draftZone.pop(); say(''); }
      if (action === 'zone-finish') {
        if (draftZone.length > 3 && distance(draftZone[0], draftZone[draftZone.length - 1]) < 1) draftZone.pop();
        const i = selectedZone >= 0 ? selectedZone : zones.length;
        const updated = zonePolygons();
        updated[i] = draftZone;
        try {
          validateZones(points, updated);
          zones[i] = { points: draftZone, detected: false };
          selectedZone = i; mode = 'review'; crosshair = null;
          say('Exclusion zone closed.');
        } catch (problem) { say(problem.message); }
      }
      if (action === 'zone-cancel') {
        draftZone = []; mode = 'review'; crosshair = null; say('');
      }
      if (action === 'zone-remove') {
        zones.splice(selectedZone, 1); selectedZone = -1; say('Exclusion zone removed.');
      }
      refresh();
      if (['redraw', 'reference', 'ref-undo', 'zone-add', 'zone-trace', 'zone-undo'].includes(action)) canvas.focus();
      if (action === 'ref-cancel') button('reference').focus();
      if (action === 'use-edge') lengthInput.focus();
      if (action === 'zone-cancel' || action === 'zone-remove') button('zone-add').focus();
      if (action === 'zone-finish' && mode === 'review') ui('zones').children[selectedZone].focus();
      if ((action === 'ref-edit-undo' || action === 'ref-reset') && control.disabled) button('reference').focus();
    });
    [lengthInput, cardWidth, cardHeight].forEach(input => input.addEventListener('input', refresh));
    method.addEventListener('change', () => {
      edit = 'scale'; selectedMark = 0; crosshair = null;
      refresh();
    });
    [preset, lengthUnit].forEach(select => select.addEventListener('change', refresh));
    fileInput.addEventListener('change', () => {
      const file = fileInput.files[0];
      fileInput.value = '';
      if (file) loadPhoto(file);
    });
    active = dialog;
    dialog.showModal();
    fileInput.focus();
  }
  window.OffcutPhoto = { open };
})();
