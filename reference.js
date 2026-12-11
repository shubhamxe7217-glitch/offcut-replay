/* Locate a possible blank, light-coloured reference sheet. Its size must be confirmed by the user. */
(function (root) {
  "use strict";
  const turn = (a, b, c) =>
    (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const length = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  function area(points) {
    return (
      Math.abs(
        points.reduce((s, p, i) => {
          const q = points[(i + 1) % points.length];
          return s + p.x * q.y - q.x * p.y;
        }, 0),
      ) / 2
    );
  }
  function inside(p, outline) {
    let result = false;
    for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
      const a = outline[i],
        b = outline[j];
      if (
        a.y > p.y !== b.y > p.y &&
        p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x
      )
        result = !result;
    }
    return result;
  }
  function fourCorners(boundary) {
    boundary.sort((a, b) => a.x - b.x || a.y - b.y);
    function half(sequence) {
      const hull = [];
      for (const p of sequence) {
        while (hull.length >= 2 && turn(hull.at(-2), hull.at(-1), p) <= 0)
          hull.pop();
        hull.push(p);
      }
      hull.pop();
      return hull;
    }
    const corners = half(boundary).concat(half(boundary.reverse()));
    // Simplify pixel stair-steps in order of the area lost by removing a vertex.
    while (corners.length > 4) {
      let least = Infinity,
        remove = 0;
      for (let i = 0; i < corners.length; i++) {
        const loss = turn(
          corners[(i + corners.length - 1) % corners.length],
          corners[i],
          corners[(i + 1) % corners.length],
        );
        if (loss < least) {
          least = loss;
          remove = i;
        }
      }
      corners.splice(remove, 1);
    }
    if (corners.length !== 4) return null;
    const start = corners.reduce(
      (k, p, i) => (p.x + p.y < corners[k].x + corners[k].y ? i : k),
      0,
    );
    return corners.slice(start).concat(corners.slice(0, start));
  }
  function findPaper({ width, height, data }, outline) {
    if (!outline || outline.length < 3) return null;
    const size = width * height,
      mask = new Uint8Array(size),
      queue = new Int32Array(size);
    const sheetArea = area(outline);
    for (let i = 0; i < size; i++) {
      const k = 4 * i,
        low = Math.min(data[k], data[k + 1], data[k + 2]),
        high = Math.max(data[k], data[k + 1], data[k + 2]);
      if (low >= 165 && high - low <= 38) mask[i] = 1;
    }
    let best = null,
      bestArea = 0;
    for (let start = 0; start < size; start++) {
      if (mask[start] !== 1) continue;
      let count = 1,
        head = 0,
        touchesBorder = false;
      queue[0] = start;
      mask[start] = 2;
      const boundary = [];
      while (head < count) {
        const p = queue[head++],
          x = p % width,
          y = Math.floor(p / width);
        if (x === 0 || x === width - 1 || y === 0 || y === height - 1) {
          touchesBorder = true;
        }
        let edge = false;
        for (const n of [
          x > 0 ? p - 1 : -1,
          x + 1 < width ? p + 1 : -1,
          y > 0 ? p - width : -1,
          y + 1 < height ? p + width : -1,
        ]) {
          if (n < 0 || !mask[n]) {
            edge = true;
            continue;
          }
          if (mask[n] === 1) {
            mask[n] = 2;
            queue[count++] = n;
          }
        }
        if (edge) boundary.push({ x: x + 0.5, y: y + 0.5 });
      }
      if (
        touchesBorder ||
        count < Math.max(100, sheetArea * 0.015) ||
        count > sheetArea * 0.85 ||
        count <= bestArea
      )
        continue;
      if (!boundary.every((p) => inside(p, outline))) continue;
      const corners = fourCorners(boundary);
      if (!corners) continue;
      const a = area(corners);
      if (a <= 0 || count / a < 0.87 || count / a > 1.12) continue;
      const sides = corners.map((p, i) => length(p, corners[(i + 1) % 4]));
      if (Math.min(...sides) < 6) continue;
      const w = sides[0] + sides[2],
        h = sides[1] + sides[3];
      if (
        Math.max(w / h, h / w) > 2.35 ||
        Math.max(
          sides[0] / sides[2],
          sides[2] / sides[0],
          sides[1] / sides[3],
          sides[3] / sides[1],
        ) > 2.2
      )
        continue;
      best = { corners, preset: w > h ? "landscape" : "portrait" };
      bestArea = count;
    }
    return best;
  }
  const api = { findPaper };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.OffcutReference = api;
})(globalThis);
