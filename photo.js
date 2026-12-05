/* Offcut Replay — photo measurements in the image plane. */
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

  function isSimple(points) {
    if (points.length < 3 || area(points) < 2) return false;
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

  function simplifyPath(points, epsilon) {
    const first = points[0], last = points[points.length - 1];
    const dx = last.x - first.x, dy = last.y - first.y;
    const length2 = dx * dx + dy * dy;
    let maximum = epsilon, split = -1;
    for (let i = 1; i < points.length - 1; i++) {
      const p = points[i];
      const t = length2 ? Math.max(0, Math.min(1, ((p.x - first.x) * dx + (p.y - first.y) * dy) / length2)) : 0;
      const difference = Math.hypot(p.x - first.x - t * dx, p.y - first.y - t * dy);
      if (difference > maximum) {
        maximum = difference;
        split = i;
      }
    }
    if (split < 0) return [first, last];
    return simplifyPath(points.slice(0, split + 1), epsilon).slice(0, -1)
      .concat(simplifyPath(points.slice(split), epsilon));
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
  function detectOutline(image) {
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
    flood(0, 0, 4);
    for (let p = 0; p < n; p++) {
      if (mask[p] === 0 && flood(p, 0, 4) >= Math.max(4, Math.min(20, largest * 0.00015))) {
        throw new Error('A gap or dark patch was detected inside the sheet. Trace one continuous, hole-free region.');
      }
    }
    const filled = (x, y) => x >= 0 && x < w && y >= 0 && y < h && mask[y * w + x] === 3;
    const dx = [1, 0, -1, 0], dy = [0, 1, 0, -1];
    const rightCell = [[0, 0], [-1, 0], [-1, -1], [0, -1]];
    const leftCell = [[0, -1], [0, 0], [-1, 0], [-1, -1]];
    const sx = start % w, sy = Math.floor(start / w);
    let x = sx, y = sy, dir = 0, steps = 0;
    const turns = [{ x, y }];
    do {
      x += dx[dir]; y += dy[dir];
      const next = [(dir + 1) % 4, dir, (dir + 3) % 4].find(d =>
        filled(x + rightCell[d][0], y + rightCell[d][1]) && !filled(x + leftCell[d][0], y + leftCell[d][1]));
      if (next === undefined || ++steps > 4 * largest + 4) throw new Error('Trace the sheet outline by hand to resolve its edge.');
      if (next !== dir && (x !== sx || y !== sy)) turns.push({ x, y });
      dir = next;
    } while (x !== sx || y !== sy || dir !== 0);
    let far = 1;
    for (let i = 2; i < turns.length; i++) if (distance(turns[i], turns[0]) > distance(turns[far], turns[0])) far = i;
    const epsilon = Math.max(0.8, Math.max(w, h) / 300);
    const polygon = simplifyPath(turns.slice(0, far + 1), epsilon).slice(0, -1)
      .concat(simplifyPath(turns.slice(far).concat(turns[0]), epsilon).slice(0, -1));
    if (polygon.length > 160 || !isSimple(polygon)) throw new Error('The edge is ambiguous. Trace one simple outline around usable material.');
    return polygon;
  }

  function measure(outline, reference, millimeters) {
    if (!isSimple(outline)) throw new Error('Close a valid outline first.');
    if (reference.length !== 2 || distance(...reference) < 2) throw new Error('Choose two distinct reference points.');
    if (!Number.isFinite(millimeters) || millimeters <= 0) throw new Error('Enter a positive reference length in millimetres.');
    const scale = millimeters / distance(...reference);
    const left = Math.min(...outline.map(p => p.x)), top = Math.min(...outline.map(p => p.y));
    const polygon = outline.map(p => ({ x: (p.x - left) * scale, y: (p.y - top) * scale }));
    const width = Math.max(...polygon.map(p => p.x)), height = Math.max(...polygon.map(p => p.y));
    if (!Number.isFinite(width * height) || width * height === 0) throw new Error('Enter a measurable reference length.');
    return { width, height, polygon };
  }

  // The geometry can also be regression-tested without a browser.
  if (typeof module === 'object' && module.exports) module.exports = { detectOutline, isSimple, measure };
  if (typeof window === 'undefined') return;

  let active = null;
  function open(onAccept) {
    if (active) active.close();
    const previousFocus = document.activeElement;
    const dialog = document.createElement('dialog');
    dialog.className = 'oc-photo';
    dialog.setAttribute('aria-labelledby', 'oc-photo-title');
    dialog.innerHTML = `
      <div class="ocp-header"><h2 id="oc-photo-title">Import a sheet photo</h2>
        <button type="button" class="ocp-x" data-action="cancel" aria-label="Close photo import">×</button></div>
      <div class="ocp-body"><p class="ocp-intro">Photograph one flat sheet from directly above on a contrasting background. Include a known length in the same plane.</p>
        <label class="ocp-file"><span data-ui="file-label">Choose a photo</span><input type="file" accept="image/png,image/jpeg,image/webp,image/avif,image/gif,image/bmp"></label>
        <div class="ocp-editor" hidden>
          <div class="ocp-picture"><canvas tabindex="0" aria-label="Sheet photo. Use arrow keys to position the crosshair, Shift to move faster and Enter to mark a point."></canvas></div>
          <div class="ocp-controls">
            <div><h3>Sheet outline</h3><p data-ui="outline-info"></p>
              <div class="ocp-actions"><button data-action="redraw">Trace outline</button><button data-action="undo" hidden>Undo point</button><button data-action="finish" hidden>Close outline</button></div>
            </div>
            <div><h3>Reference length</h3><p data-ui="ref-info"></p>
              <div class="ocp-actions"><button data-action="reference">Mark endpoints</button><label class="ocp-length"><input type="number" aria-label="Known reference length in millimetres" step="any" min="0" placeholder="Length"><span>mm</span></label></div>
            </div>
            <p class="ocp-measure" data-ui="dimensions" aria-live="polite" hidden></p>
          </div>
        </div>
        <p role="status" class="ocp-status"></p>
      </div>
      <div class="ocp-footer"><button data-action="cancel">Cancel</button><button class="ocp-accept" data-action="accept" disabled>Use measured sheet</button></div>`;
    document.body.appendChild(dialog);
    const el = selector => dialog.querySelector(selector);
    const ui = key => el('[data-ui="' + key + '"]');
    const button = key => el('[data-action="' + key + '"]');
    const canvas = el('canvas'), ctx = canvas.getContext('2d');
    const status = el('[role="status"]'), editor = el('.ocp-editor');
    const fileInput = el('input[type="file"]'), lengthInput = el('input[type="number"]');
    let src = null, points = [], ref = [], mode = 'review', revision = 0, dragging = -1;
    let savedPoint = null, crosshair = null, measured = null;
    const say = message => { status.textContent = message; };
    dialog.addEventListener('close', () => {
      revision++;
      dialog.remove();
      if (active === dialog) { active = null; previousFocus?.focus(); }
    });
    function paint() {
      if (!src) return;
      ctx.drawImage(src, 0, 0);
      const unit = canvas.width / (canvas.getBoundingClientRect().width || canvas.width);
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
      path(points, mode !== 'trace', '#d2fc88', mode !== 'trace' ? 'rgba(149,210,83,.13)' : '', true);
      path(ref, false, '#ffce67', '', true);
      if (crosshair) {
        const { x, y } = crosshair, span = 9 * unit;
        ctx.beginPath();
        ctx.moveTo(x - span, y); ctx.lineTo(x + span, y);
        ctx.moveTo(x, y - span); ctx.lineTo(x, y + span);
        ctx.strokeStyle = '#091b14'; ctx.lineWidth = 4 * unit; ctx.stroke();
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 2 * unit; ctx.stroke();
      }
    }
    function refresh() {
      ui('outline-info').textContent = mode === 'trace'
        ? 'Tap each corner in order, then close the outline. ' + points.length + ' marked.'
        : points.length ? 'Review the green edge. Drag a corner or trace it again.' : 'Trace the usable area.';
      ui('ref-info').textContent = mode === 'ref'
        ? (ref.length ? 'Mark the other end of the known length.' : 'Mark the first endpoint on the photo.')
        : ref.length === 2 ? 'Gold line marks the known length. Enter its value.' : 'Mark both ends of a ruler segment or known sheet edge.';
      button('undo').hidden = button('finish').hidden = mode !== 'trace';
      button('undo').disabled = !points.length;
      button('finish').disabled = points.length < 3;
      button('reference').disabled = mode === 'trace' || !points.length;
      button('reference').textContent = ref.length === 2 ? 'Mark again' : 'Mark endpoints';
      measured = null;
      if (mode === 'review') {
        try { measured = measure(points, ref, lengthInput.valueAsNumber); } catch (_) { /* Incomplete measurement. */ }
      }
      button('accept').disabled = !measured;
      ui('dimensions').hidden = !measured;
      if (measured) ui('dimensions').textContent = 'Measured bounds: ' + measured.width.toLocaleString(undefined, { maximumFractionDigits: 1 }) + ' × ' + measured.height.toLocaleString(undefined, { maximumFractionDigits: 1 }) + ' mm';
      paint();
    }
    async function loadFile(file) {
      if (!file) return;
      const token = ++revision;
      src = null; measured = null; points = []; ref = []; mode = 'review'; crosshair = null;
      lengthInput.value = ''; editor.hidden = true; button('accept').disabled = true;
      ui('file-label').textContent = 'Choose a photo';
      if (file.size > 32 * 1024 * 1024) { say('Choose an image smaller than 32 MB.'); return; }
      say('Reading the photo…');
      const url = URL.createObjectURL(file);
      try {
        const image = new Image();
        image.src = url;
        await image.decode();
        if (token !== revision || !dialog.open) return;
        const size = Math.min(1, 1400 / Math.max(image.naturalWidth, image.naturalHeight));
        const w = Math.max(1, Math.round(image.naturalWidth * size)), h = Math.max(1, Math.round(image.naturalHeight * size));
        if (w < 16 || h < 16) throw new Error('small');
        src = document.createElement('canvas');
        canvas.width = src.width = w; canvas.height = src.height = h;
        const sourceCtx = src.getContext('2d');
        sourceCtx.fillStyle = '#fff'; sourceCtx.fillRect(0, 0, w, h); sourceCtx.drawImage(image, 0, 0, w, h);
        const down = document.createElement('canvas');
        const s = Math.min(1, 460 / Math.max(w, h));
        down.width = Math.max(1, Math.round(w * s)); down.height = Math.max(1, Math.round(h * s));
        const small = down.getContext('2d', { willReadFrequently: true });
        small.drawImage(src, 0, 0, down.width, down.height);
        editor.hidden = false;
        ui('file-label').textContent = 'Change photo';
        try {
          points = detectOutline(small.getImageData(0, 0, down.width, down.height))
            .map(p => ({ x: p.x * w / down.width, y: p.y * h / down.height }));
          say('Outline detected. Check the boundary and exclude damaged areas before setting the scale.');
        } catch (error) { mode = 'trace'; say(error.message); }
        refresh();
      } catch (error) {
        if (token === revision) say(error.message === 'small' ? 'Choose a larger photo to measure the sheet.' : 'Cannot open this image. Try a JPG, PNG or WebP photo.');
      } finally { URL.revokeObjectURL(url); }
    }
    function addPoint(p) {
      if (mode === 'trace') {
        if (points.length >= 160) { say('Use up to 160 corners in a single outline.'); return; }
        if (points.length && distance(p, points[points.length - 1]) < 1) return;
        points.push(p); say('');
      } else if (mode === 'ref') {
        if (ref.length && distance(ref[0], p) < 2) { say('Mark a second endpoint farther from the first.'); return; }
        ref.push(p);
        if (ref.length === 2) { mode = 'review'; lengthInput.focus(); say('Enter the actual distance between the gold endpoints.'); }
      }
      refresh();
    }
    function imagePoint(e) {
      const b = canvas.getBoundingClientRect();
      return { x: Math.max(0, Math.min(canvas.width, (e.clientX - b.left) * canvas.width / b.width)),
        y: Math.max(0, Math.min(canvas.height, (e.clientY - b.top) * canvas.height / b.height)) };
    }
    canvas.addEventListener('pointerdown', e => {
      if (e.button !== 0 || !e.isPrimary) return;
      const p = imagePoint(e); crosshair = null;
      if (mode !== 'review') { addPoint(p); return; }
      const radius = 12 * canvas.width / canvas.getBoundingClientRect().width;
      let best = radius; dragging = -1;
      points.forEach((v, i) => { const d = distance(p, v); if (d <= best) { dragging = i; best = d; } });
      if (dragging >= 0) { savedPoint = points[dragging]; canvas.setPointerCapture(e.pointerId); }
    });
    canvas.addEventListener('pointermove', e => {
      if (dragging >= 0) { points[dragging] = imagePoint(e); paint(); }
    });
    function endDrag(e) {
      if (dragging < 0) return;
      if (e.type === 'pointercancel' || !isSimple(points)) {
        points[dragging] = savedPoint;
        if (e.type !== 'pointercancel') say('That corner crosses an edge. Choose a point inside the boundary.');
      } else { say('Outline adjusted.'); }
      dragging = -1; refresh();
    }
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
    canvas.addEventListener('keydown', e => {
      if (mode === 'review') return;
      const dirs = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      if (e.key !== 'Enter' && !dirs[e.key]) return;
      e.preventDefault();
      if (!crosshair) crosshair = { x: canvas.width / 2, y: canvas.height / 2 };
      if (e.key === 'Enter') { addPoint({ ...crosshair }); return; }
      const step = e.shiftKey ? 10 : 1;
      crosshair.x = Math.max(0, Math.min(canvas.width, crosshair.x + dirs[e.key][0] * step));
      crosshair.y = Math.max(0, Math.min(canvas.height, crosshair.y + dirs[e.key][1] * step));
      paint();
    });
    dialog.addEventListener('click', e => {
      const action = e.target.closest('button')?.dataset.action;
      if (!action) return;
      if (action === 'cancel') { dialog.close(); return; }
      if (action === 'accept' && measured) {
        const result = measured;
        dialog.close();
        onAccept(result);
        return;
      }
      if (action === 'redraw') { mode = 'trace'; points = []; crosshair = null; say('Mark corners around one continuous, hole-free area.'); }
      if (action === 'undo') { points.pop(); say('Last corner removed.'); }
      if (action === 'finish') {
        if (points.length > 3 && distance(points[0], points[points.length - 1]) < 1) points.pop();
        if (isSimple(points)) { mode = 'review'; say('Outline closed.'); }
        else say('Edges must form one closed shape without crossing. Undo the last point or trace again.');
      }
      if (action === 'reference') { ref = []; mode = 'ref'; crosshair = null; say('Mark the endpoints of a known length.'); }
      refresh();
      if ((action === 'redraw' || action === 'reference') && !editor.hidden) canvas.focus();
    });
    lengthInput.addEventListener('input', refresh);
    fileInput.addEventListener('change', () => { const file = fileInput.files[0]; fileInput.value = ''; loadFile(file); });
    active = dialog;
    dialog.showModal();
    fileInput.focus();
  }
  window.OffcutPhoto = { open };
})();
