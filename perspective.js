/* Map one photographed plane to metric coordinates and back using a rectangular reference. */
(function (root) {
  "use strict";
  function invalid(message) {
    throw new RangeError(message);
  }
  function cross(a, b, c) {
    return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  }
  function inverse(m) {
    const [a, b, c, d, e, f, g, h, i] = m;
    const adj = [
      e * i - f * h,
      c * h - b * i,
      b * f - c * e,
      f * g - d * i,
      a * i - c * g,
      c * d - a * f,
      d * h - e * g,
      b * g - a * h,
      a * e - b * d,
    ];
    const det = a * adj[0] + b * adj[3] + c * adj[6];
    if (Math.abs(det) < 1e-10)
      invalid(
        "The reference is too narrow. Mark four widely separated corners.",
      );
    return adj.map((n) => n / det);
  }
  function project(m, x, y) {
    const w = m[6] * x + m[7] * y + m[8];
    if (!Number.isFinite(w) || Math.abs(w) < 1e-8)
      invalid("The outline is too close to the perspective horizon.");
    return {
      x: (m[0] * x + m[1] * y + m[2]) / w,
      y: (m[3] * x + m[4] * y + m[5]) / w,
    };
  }
  function calibration(corners, widthMM, heightMM) {
    if (
      !Array.isArray(corners) ||
      corners.length !== 4 ||
      corners.some((p) => !Number.isFinite(p?.x) || !Number.isFinite(p?.y))
    ) {
      invalid("Mark all four reference corners in order.");
    }
    if (![widthMM, heightMM].every((n) => Number.isFinite(n) && n > 0))
      invalid("Enter the physical width and height of the reference.");
    // Normalize image coordinates so the singularity checks do not depend on pixel resolution.
    const cx = corners.reduce((s, p) => s + p.x, 0) / 4,
      cy = corners.reduce((s, p) => s + p.y, 0) / 4;
    const scale = Math.max(
      ...corners.map((p) => Math.hypot(p.x - cx, p.y - cy)),
    );
    if (scale < 4) invalid("The reference is too small in the photo.");
    const q = corners.map((p) => ({
      x: (p.x - cx) / scale,
      y: (p.y - cy) / scale,
    }));
    for (let k = 0; k < 4; k++) {
      if (cross(q[k], q[(k + 1) % 4], q[(k + 2) % 4]) < 0.002)
        invalid(
          "Mark the rectangular reference clockwise, starting at its top left.",
        );
    }
    // Unit square -> normalized image quadrilateral. With a parallelogram, g and h both vanish.
    const [a, b, c, d] = q,
      ux = b.x - c.x,
      uy = b.y - c.y,
      vx = d.x - c.x,
      vy = d.y - c.y;
    const tx = a.x - b.x + c.x - d.x,
      ty = a.y - b.y + c.y - d.y;
    const det = ux * vy - vx * uy;
    const g = (tx * vy - vx * ty) / det,
      h = (ux * ty - tx * uy) / det;
    const forward = [
      b.x - a.x + g * b.x,
      d.x - a.x + h * d.x,
      a.x,
      b.y - a.y + g * b.y,
      d.y - a.y + h * d.y,
      a.y,
      g,
      h,
      1,
    ];
    const backward = inverse(forward);
    const referenceSign = Math.sign(
      backward[6] * q[0].x + backward[7] * q[0].y + backward[8],
    );
    return {
      toMetric(point) {
        const x = (point.x - cx) / scale,
          y = (point.y - cy) / scale;
        // A polygon crossing the vanishing line cannot be represented by a bounded rectangle.
        if (
          referenceSign * (backward[6] * x + backward[7] * y + backward[8]) <=
          1e-8
        )
          invalid("Sheet and reference must lie on one visible plane.");
        const p = project(backward, x, y);
        return { x: p.x * widthMM, y: p.y * heightMM };
      },
      toImage(point) {
        const p = project(forward, point.x / widthMM, point.y / heightMM);
        return { x: p.x * scale + cx, y: p.y * scale + cy };
      },
    };
  }
  function rectify(outline, corners, widthMM, heightMM) {
    if (
      !Array.isArray(outline) ||
      outline.length < 3 ||
      outline.some((p) => !Number.isFinite(p?.x) || !Number.isFinite(p?.y))
    ) {
      invalid("Trace a valid sheet outline first.");
    }
    const transform = calibration(corners, widthMM, heightMM);
    const points = outline.map((p) => transform.toMetric(p));
    const left = Math.min(...points.map((p) => p.x)),
      top = Math.min(...points.map((p) => p.y));
    const width = Math.max(...points.map((p) => p.x)) - left,
      height = Math.max(...points.map((p) => p.y)) - top;
    if (
      !(
        width > 0 &&
        height > 0 &&
        width * height > 0 &&
        Number.isFinite(width * height)
      )
    )
      invalid("The corrected sheet has invalid dimensions.");
    const polygon = points.map((p) => ({ x: p.x - left, y: p.y - top }));
    return {
      sheet: { width, height, polygon },
      origin: { x: left, y: top },
      transform,
    };
  }
  const api = { calibration, rectify };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.OffcutPerspective = api;
})(globalThis);
