/*
 * raster.js: turn type and vector marks into per-cell coverage, so the stage
 * can draw them in characters with the same light as everything else.
 *
 * Cells are taller than they are wide (aspect = cellH / cellW), so every
 * painter squeezes its drawing vertically by 1/aspect; on screen it comes back
 * to its true proportions.
 */

/* Coverage (0..1) for each cell of a rect (in cells), painted at S px per cell. */
export function coverage(rect, paint, S = 3) {
  const cols = Math.max(1, Math.round(rect.w)), rows = Math.max(1, Math.round(rect.h));
  const cv = document.createElement('canvas');
  cv.width = cols * S; cv.height = rows * S;
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#fff'; g.strokeStyle = '#fff';
  paint(g, cv.width, cv.height, S);
  const data = g.getImageData(0, 0, cv.width, cv.height).data;
  const cov = new Float32Array(cols * rows);
  let c0 = cols, c1 = -1, r0 = rows, r1 = -1;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      let sum = 0;
      for (let yy = 0; yy < S; yy++) {
        let k = ((r * S + yy) * cv.width + c * S) * 4 + 3;
        for (let xx = 0; xx < S; xx++, k += 4) sum += data[k];
      }
      const v = sum / (S * S * 255);
      cov[r * cols + c] = v;
      if (v > 0.05) { if (c < c0) c0 = c; if (c > c1) c1 = c; if (r < r0) r0 = r; if (r > r1) r1 = r; }
    }
  }
  return { cov, cols, rows, x: Math.round(rect.x), y: Math.round(rect.y), box: c1 < 0 ? null : { c0, c1, r0, r1 } };
}

/* Painter for SVG path data: fit the viewBox into the canvas, keep proportions. */
export function pathPainter(paths, viewBox, aspect, inner = 'translate(0,1254) scale(0.1,-0.1)') {
  const [vx, vy, vw, vh] = viewBox;
  const m = inner.match(/translate\(([-\d.]+),\s*([-\d.]+)\)\s*scale\(([-\d.]+),\s*([-\d.]+)\)/);
  const [tx, ty, sx, sy] = m ? m.slice(1).map(Number) : [0, 0, 1, 1];
  const shapes = paths.map((d) => new Path2D(d));
  return (g, W, H) => {
    // the drawing is squeezed by 1/aspect in y, so it is fitted against H * aspect
    const sc = Math.min(W / vw, (H * aspect) / vh) * 0.98;
    const ox = (W - vw * sc) / 2, oy = (H - (vh * sc) / aspect) / 2;
    g.save();
    g.setTransform(sc, 0, 0, sc / aspect, ox - vx * sc, oy - (vy * sc) / aspect);
    g.transform(sx, 0, 0, sy, tx, ty);
    for (const p of shapes) g.fill(p);
    g.restore();
  };
}

/* Painter for a line of type, fitted to the canvas (left, right or centre aligned). */
export function textPainter(text, aspect, { family = '"Redaction 35", "Redaction", Georgia, serif', italic = false, weight = 400, align = 'center', fill = 1, stroke = 0 } = {}) {
  return (g, W, H) => {
    const font = (px) => `${italic ? 'italic ' : ''}${weight} ${px}px ${family}`;
    g.font = font(100);
    const m = g.measureText(text);
    const w100 = Math.max(1, m.width);
    const asc = (m.actualBoundingBoxAscent || 72), desc = (m.actualBoundingBoxDescent || 20);
    const h100 = asc + desc;
    const px = Math.min((W * fill) / w100, ((H * aspect) * fill) / h100) * 100;
    g.font = font(px);
    g.save();
    g.scale(1, 1 / aspect);
    const tw = w100 * (px / 100);
    const x = align === 'left' ? 0 : align === 'right' ? W - tw : (W - tw) / 2;
    const y = (H * aspect - h100 * (px / 100)) / 2 + asc * (px / 100);
    g.textBaseline = 'alphabetic';
    g.fillText(text, x, y);
    if (stroke) { g.lineWidth = px * stroke; g.lineJoin = 'round'; g.strokeText(text, x, y); }
    g.restore();
  };
}

/* Holes: low-coverage cells the outside cannot reach (the bird's eye). */
export function findHoles(res) {
  const { cov, cols, rows } = res;
  const seen = new Uint8Array(cols * rows);
  const stack = [];
  const open = (i) => cov[i] < 0.5;
  for (let c = 0; c < cols; c++) { stack.push(c, (rows - 1) * cols + c); }
  for (let r = 0; r < rows; r++) { stack.push(r * cols, r * cols + cols - 1); }
  while (stack.length) {
    const i = stack.pop();
    if (seen[i] || !open(i)) continue;
    seen[i] = 1;
    const r = (i / cols) | 0, c = i - r * cols;
    if (c > 0) stack.push(i - 1);
    if (c < cols - 1) stack.push(i + 1);
    if (r > 0) stack.push(i - cols);
    if (r < rows - 1) stack.push(i + cols);
  }
  let n = 0, sx = 0, sy = 0;
  const cells = [];
  for (let i = 0; i < cols * rows; i++) {
    if (!seen[i] && open(i)) { const r = (i / cols) | 0, c = i - r * cols; n++; sx += c; sy += r; cells.push(i); }
  }
  if (!n) return null;
  return { cx: sx / n + 0.5, cy: sy / n + 0.5, n, cells };
}
