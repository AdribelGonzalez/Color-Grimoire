'use client';
// Turn a phone photo of a coloring page into a clean "scan", all on this device:
// find the page, straighten it (perspective warp from 4 corners), even out shadows
// and uneven light, and make the paper white with crisp lines.
import { loadBitmap } from './image';
import { encodePage } from './pageimage';

export interface Pt { x: number; y: number } // 0..1 of the image
export interface Quad { tl: Pt; tr: Pt; br: Pt; bl: Pt }
export type CleanMode = 'lines' | 'gray' | 'color' | 'none';

const WORK_MAX = 3000; // keep the source manageable on phones
export const OUT_MAX = 2000; // same size as imported pages (~235 dpi across a letter page)

/** Load a photo (EXIF orientation applied) onto a canvas no bigger than WORK_MAX. */
export async function loadPhoto(file: Blob): Promise<HTMLCanvasElement> {
  const img = await loadBitmap(file);
  const w0 = 'naturalWidth' in img ? img.naturalWidth : img.width, h0 = 'naturalHeight' in img ? img.naturalHeight : img.height;
  const s = Math.min(1, WORK_MAX / Math.max(w0, h0));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w0 * s));
  c.height = Math.max(1, Math.round(h0 * s));
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img as CanvasImageSource, 0, 0, c.width, c.height);
  if ('close' in img) img.close();
  return c;
}

/** Rotate a canvas a quarter turn (clockwise when dir = 1). */
export function rotate90(src: HTMLCanvasElement, dir: 1 | -1): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = src.height;
  c.height = src.width;
  const ctx = c.getContext('2d')!;
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((dir * Math.PI) / 2);
  ctx.drawImage(src, -src.width / 2, -src.height / 2);
  return c;
}

export const FULL: Quad = { tl: { x: 0, y: 0 }, tr: { x: 1, y: 0 }, br: { x: 1, y: 1 }, bl: { x: 0, y: 1 } };

/* ---------------- finding the page ---------------- */

/** Where the page is, and whether the guess is good enough to use without a look. */
export interface Found { quad: Quad; sure: boolean }

export function detectPage(src: HTMLCanvasElement): Quad {
  return findPage(src).quad;
}

/**
 * Find the page: paper is bright and colorless (a wooden desk, a hand or a lamp-lit wall are
 * not), so threshold "brightness minus color" on a small copy, cut thin bridges to things
 * touching it (a mug behind the book), keep the paper shape around the middle with the drawing
 * filled in, and fit the biggest 4-corner shape inside its outline. An open book then gets cut
 * at the fold, keeping the page with the drawing.
 */
export function findPage(src: HTMLCanvasElement): Found {
  const a = findWith(src, 1.5);
  if (a.sure) return a;
  // a white page on a pale, colorless table: brightness alone separates them better
  const b = findWith(src, 0);
  return b.sure ? b : a.quad === FAIL ? b : a;
}

const FAIL: Quad = { tl: { x: 0.02, y: 0.02 }, tr: { x: 0.98, y: 0.02 }, br: { x: 0.98, y: 0.98 }, bl: { x: 0.02, y: 0.98 } };

function findWith(src: HTMLCanvasElement, colorWeight: number): Found {
  const fail = { quad: FAIL, sure: false };
  const S = 400;
  const s = Math.min(1, S / Math.max(src.width, src.height));
  const w = Math.max(8, Math.round(src.width * s)), h = Math.max(8, Math.round(src.height * s));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(src, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  const N = w * h;
  let sc = new Float32Array(N);
  for (let i = 0, p = 0; p < N; i += 4, p++) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    sc[p] = 0.299 * r + 0.587 * g + 0.114 * b - colorWeight * (Math.max(r, g, b) - Math.min(r, g, b));
  }
  sc = boxBlur(sc, w, h, 1);
  const thr = otsu(sc);
  const mask = new Uint8Array(N);
  for (let p = 0; p < N; p++) mask[p] = sc[p] > thr ? 1 : 0;

  // opening: shrink, label, grow back inside the mask
  const R = 2;
  const er = morph(mask, w, h, R, false);
  const { lab, sizes } = labels(er, w, h);
  const order = sizes.map((n, i) => [n, i]).slice(1).sort((x, y) => y[0] - x[0]).slice(0, 6);
  const mid = ((h / 2) | 0) * w + ((w / 2) | 0);
  let best: Uint8Array | null = null, bestScore = 0, bestArea = 0;
  for (const [n, id] of order) {
    if (n < N * 0.02) break;
    const one = new Uint8Array(N);
    for (let p = 0; p < N; p++) one[p] = lab[p] === id ? 1 : 0;
    const grown = morph(one, w, h, R, true);
    for (let p = 0; p < N; p++) grown[p] &= mask[p];
    const filled = fillHoles(grown, w, h);
    let area = 0, cx = 0, cy = 0;
    for (let p = 0; p < N; p++) if (filled[p]) { area++; cx += p % w; cy += (p / w) | 0; }
    cx = cx / area / w - 0.5; cy = cy / area / h - 0.5;
    const score = area * (filled[mid] ? 1 : 0.5) * (1 - Math.hypot(cx, cy));
    if (score > bestScore) { bestScore = score; best = filled; bestArea = area; }
  }
  if (!best || bestArea < N * 0.08) return fail;

  // convex outline, then the biggest quad on it
  const pts: [number, number][] = [];
  let edge = 0;
  for (let y = 0; y < h; y++) {
    let x0 = -1, x1 = -1;
    for (let x = 0; x < w; x++) if (best[y * w + x]) { if (x0 < 0) x0 = x; x1 = x; }
    if (x0 < 0) continue;
    pts.push([x0, y], [x1 + 1, y], [x0, y + 1], [x1 + 1, y + 1]);
    if (x0 === 0) edge++;
    if (x1 === w - 1) edge++;
    if (y === 0 || y === h - 1) edge += x1 - x0 + 1;
  }
  const hull = convexHull(pts);
  if (hull.length < 4) return fail;
  const hullArea = polyArea(hull);
  const quadPx = refineQuad(best, w, h, biggestQuad(hull));
  let quad: Quad = { tl: norm(quadPx[0], w, h), tr: norm(quadPx[1], w, h), br: norm(quadPx[2], w, h), bl: norm(quadPx[3], w, h) };
  const qa = quadArea(quad);
  if (qa < 0.08) return fail;

  // how well the quad matches the paper: little paper left out, little else let in
  const [inP, outP] = quadCover(best, w, h, quadPx);
  const fit = inP / bestArea, extra = outP / Math.max(1, inP);
  const perim = 2 * (w + h) * Math.sqrt(qa);
  let sure = fit > 0.85 && extra < 0.05 && hullArea > 0 && qa < 0.97 && edge < perim * 0.4 && corners90(quad, w, h);

  // an open book: keep the page with the drawing
  try {
    const cut = cutAtFold(c, quad);
    if (cut) quad = cut;
  } catch { sure = false; }
  return { quad, sure };
}

function otsu(v: Float32Array): number {
  const hist = new Array(256).fill(0);
  for (const x of v) hist[Math.min(255, Math.max(0, x | 0))]++;
  const total = v.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, best = 0, thr = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) { best = between; thr = t; }
  }
  return thr;
}

/** Binary dilate (grow) or erode with a square of radius r. */
function morph(m: Uint8Array, w: number, h: number, r: number, grow: boolean): Uint8Array {
  const f = rankFilter(Float32Array.from(m), w, h, r, grow);
  const o = new Uint8Array(m.length);
  for (let i = 0; i < o.length; i++) o[i] = f[i] > 0.5 ? 1 : 0;
  return o;
}

function labels(mask: Uint8Array, w: number, h: number) {
  const lab = new Int32Array(w * h);
  const stack: number[] = [];
  const sizes: number[] = [0];
  for (let p = 0; p < mask.length; p++) {
    if (!mask[p] || lab[p]) continue;
    const id = sizes.length;
    let n = 0;
    lab[p] = id; stack.push(p);
    while (stack.length) {
      const q = stack.pop()!;
      n++;
      const x = q % w, y = (q / w) | 0;
      if (x > 0 && mask[q - 1] && !lab[q - 1]) { lab[q - 1] = id; stack.push(q - 1); }
      if (x < w - 1 && mask[q + 1] && !lab[q + 1]) { lab[q + 1] = id; stack.push(q + 1); }
      if (y > 0 && mask[q - w] && !lab[q - w]) { lab[q - w] = id; stack.push(q - w); }
      if (y < h - 1 && mask[q + w] && !lab[q + w]) { lab[q + w] = id; stack.push(q + w); }
    }
    sizes.push(n);
  }
  return { lab, sizes };
}

/** Everything the shape encloses (the drawing inside the page) becomes part of it. */
function fillHoles(m: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(m.length).fill(1);
  const stack: number[] = [];
  const seed = (p: number) => { if (!m[p] && out[p]) { out[p] = 0; stack.push(p); } };
  for (let x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1); }
  while (stack.length) {
    const q = stack.pop()!;
    const x = q % w;
    if (x > 0) seed(q - 1);
    if (x < w - 1) seed(q + 1);
    if (q >= w) seed(q - w);
    if (q + w < m.length) seed(q + w);
  }
  return out;
}

function convexHull(pts: [number, number][]): [number, number][] {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: [number, number][] = [], up: [number, number][] = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

function polyArea(p: [number, number][]): number {
  let a = 0;
  for (let i = 0; i < p.length; i++) { const u = p[i], v = p[(i + 1) % p.length]; a += u[0] * v[1] - v[0] * u[1]; }
  return Math.abs(a) / 2;
}

/** Count paper pixels inside the quad, and non-paper pixels inside it. */
function quadCover(m: Uint8Array, w: number, h: number, q: [number, number][]): [number, number] {
  let inP = 0, outP = 0;
  const ys = q.map((p) => p[1]);
  const y0 = Math.max(0, Math.floor(Math.min(...ys))), y1 = Math.min(h - 1, Math.ceil(Math.max(...ys)));
  for (let y = y0; y <= y1; y++) {
    const cy = y + 0.5;
    let xl = Infinity, xr = -Infinity;
    for (let i = 0; i < 4; i++) {
      const a = q[i], b = q[(i + 1) % 4];
      if ((a[1] <= cy && b[1] > cy) || (b[1] <= cy && a[1] > cy)) {
        const x = a[0] + ((cy - a[1]) / (b[1] - a[1])) * (b[0] - a[0]);
        if (x < xl) xl = x;
        if (x > xr) xr = x;
      }
    }
    if (xl > xr) continue;
    const x0 = Math.max(0, Math.ceil(xl - 0.5)), x1 = Math.min(w - 1, Math.floor(xr - 0.5));
    for (let x = x0; x <= x1; x++) if (m[y * w + x]) inP++; else outP++;
  }
  return [inP, outP];
}

/**
 * Nudge the corners until the quad hugs the paper: things stuck to the page's outline (a mug,
 * a lamp-lit wall) pull hull corners out, and every pixel of them the quad swallows costs more
 * than the paper it gains.
 */
function refineQuad(m: Uint8Array, w: number, h: number, start: [number, number][]): [number, number][] {
  const score = (q: [number, number][]) => { const [a, b] = quadCover(m, w, h, q); return a - 3 * b; };
  let q = start.map((p) => [p[0], p[1]] as [number, number]);
  let cur = score(q);
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  for (let step = Math.max(4, Math.round(Math.max(w, h) / 25)); step >= 1; step = step > 1 ? Math.floor(step / 2) : 0) {
    for (let round = 0; round < 40; round++) {
      let moved = false;
      for (let k = 0; k < 4; k++) {
        for (const [dx, dy] of dirs) {
          const t = q.slice();
          t[k] = [Math.min(w, Math.max(0, q[k][0] + dx * step)), Math.min(h, Math.max(0, q[k][1] + dy * step))];
          const sc = score(t);
          if (sc > cur) { cur = sc; q = t; moved = true; }
        }
      }
      if (!moved) break;
    }
  }
  return q;
}

/** The largest-area quad with corners on the hull, returned as tl, tr, br, bl. */
function biggestQuad(hull: [number, number][]): [number, number][] {
  const n = hull.length;
  const ext = (f: (p: [number, number]) => number) => hull.reduce((b, p, i) => (f(p) > f(hull[b]) ? i : b), 0);
  let idx = [ext((p) => -p[0] - p[1]), ext((p) => p[0] - p[1]), ext((p) => p[0] + p[1]), ext((p) => p[1] - p[0])];
  const area = (ix: number[]) => polyArea(ix.map((i) => hull[i]));
  for (let round = 0; round < 8; round++) {
    let moved = false;
    for (let k = 0; k < 4; k++) {
      const prev = idx[(k + 3) % 4], next = idx[(k + 1) % 4];
      let bestI = idx[k], bestA = area(idx);
      for (let i = (prev + 1) % n; i !== next; i = (i + 1) % n) {
        const t = idx.slice(); t[k] = i;
        const a = area(t);
        if (a > bestA + 1e-6) { bestA = a; bestI = i; }
      }
      if (bestI !== idx[k]) { idx[k] = bestI; moved = true; }
    }
    if (!moved) break;
  }
  if (new Set(idx).size < 4) idx = [ext((p) => -p[0] - p[1]), ext((p) => p[0] - p[1]), ext((p) => p[0] + p[1]), ext((p) => p[1] - p[0])];
  return idx.map((i) => hull[i]);
}

const norm = (p: [number, number], w: number, h: number): Pt => ({ x: Math.min(1, Math.max(0, p[0] / w)), y: Math.min(1, Math.max(0, p[1] / h)) });

/** Corners roughly square (in pixels), so it is a page seen at a sane angle. */
function corners90(q: Quad, w: number, h: number): boolean {
  const p = [q.tl, q.tr, q.br, q.bl].map((t) => [t.x * w, t.y * h]);
  for (let i = 0; i < 4; i++) {
    const a = p[(i + 3) % 4], b = p[i], c = p[(i + 1) % 4];
    const u = [a[0] - b[0], a[1] - b[1]], v = [c[0] - b[0], c[1] - b[1]];
    const cos = (u[0] * v[0] + u[1] * v[1]) / (Math.hypot(u[0], u[1]) * Math.hypot(v[0], v[1]) || 1);
    if (Math.abs(cos) > 0.5) return false; // outside 60°..120°
  }
  return true;
}

/** Point (u, v) of the unit square, mapped into the quad (normalized coords). */
function onQuad(m: number[], u: number, v: number): Pt {
  const z = m[6] * u + m[7] * v + 1;
  return { x: (m[0] * u + m[1] * v + m[2]) / z, y: (m[3] * u + m[4] * v + m[5]) / z };
}

/**
 * Straighten a small copy and look for a book fold: a dark valley in the plain margin
 * between the drawing and a side of the quad. Cut there, keeping the drawing's side.
 */
function cutAtFold(small: HTMLCanvasElement, q: Quad): Quad | null {
  const img = warp(small, q, 300);
  const { width: W, height: H, data } = img;
  const L = new Float32Array(W * H);
  for (let i = 0, p = 0; p < L.length; i += 4, p++) L[p] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  const sorted = Float32Array.from(L).sort();
  const paper = sorted[Math.floor(sorted.length * 0.8)];
  const mask = new Uint8Array(W * H);
  for (let p = 0; p < mask.length; p++) mask[p] = L[p] < paper * 0.55 ? 1 : 0;
  const box = drawingBox(mask, W, H);
  if (!box) return null;
  const [x0, y0, x1, y1] = box;
  if (x1 - x0 < W * 0.25 || y1 - y0 < H * 0.25) return null;

  // brightness along one axis, averaged across the drawing's extent on the other
  const prof = (n: number, at: (i: number, j: number) => number, j0: number, j1: number) => {
    const p = new Float32Array(n);
    for (let i = 0; i < n; i++) { let a = 0; for (let j = j0; j <= j1; j++) a += at(i, j); p[i] = a / (j1 - j0 + 1); }
    const sm = new Float32Array(n);
    for (let i = 0; i < n; i++) sm[i] = (p[Math.max(0, i - 1)] + p[i] + p[Math.min(n - 1, i + 1)]) / 3;
    return sm;
  };
  const valley = (p: Float32Array, a: number, b: number): number => {
    // a fold is a sharp dark dip or step in otherwise smooth, plain paper
    a = Math.max(0, a); b = Math.min(p.length, b);
    if (b - a < 8) return -1;
    let at = -1, best = paper * 0.08;
    for (let i = a + 2; i < b - 2; i++) { const g = Math.abs(p[i + 2] - p[i - 2]); if (g > best) { best = g; at = i; } }
    if (at < 0) return -1;
    let m = at;
    for (let i = Math.max(a, at - 4); i < Math.min(b, at + 5); i++) if (p[i] < p[m]) m = i;
    return m;
  };
  const px = prof(W, (x, y) => L[y * W + x], y0, y1);
  const py = prof(H, (y, x) => L[y * W + x], x0, x1);
  const pad = 3;
  let u0 = 0, u1 = 1, v0 = 0, v1 = 1;
  const l = valley(px, 0, x0 - pad); if (l > W * 0.03) u0 = l / W;
  const r = valley(px, x1 + pad + 1, W); if (r >= 0 && r < W * 0.97) u1 = r / W;
  const t = valley(py, 0, y0 - pad); if (t > H * 0.03) v0 = t / H;
  const b = valley(py, y1 + pad + 1, H); if (b >= 0 && b < H * 0.97) v1 = b / H;
  // printed art sits centered on its page: a side with far more margin than the opposite one
  // still holds the fold or the facing page, so trim it to match
  const even = (lo: number, hi: number, n: number, a: number, b: number): [number, number] => {
    const ml = a - lo * n, mh = hi * n - b;
    if (ml > mh * 1.3 + n * 0.015) lo = Math.max(lo, (a - mh) / n);
    else if (mh > ml * 1.3 + n * 0.015) hi = Math.min(hi, (b + ml) / n);
    return [lo, hi];
  };
  [u0, u1] = even(u0, u1, W, x0, x1 + 1);
  [v0, v1] = even(v0, v1, H, y0, y1 + 1);
  if (u0 === 0 && u1 === 1 && v0 === 0 && v1 === 1) return null;
  const m = squareToQuad([q.tl, q.tr, q.br, q.bl].map((p) => [p.x, p.y]) as [number, number][]);
  return { tl: onQuad(m, u0, v0), tr: onQuad(m, u1, v0), br: onQuad(m, u1, v1), bl: onQuad(m, u0, v1) };
}

const inset = (q: Quad, m: number): Quad => ({ tl: { x: q.tl.x + m, y: q.tl.y + m }, tr: { x: q.tr.x - m, y: q.tr.y + m }, br: { x: q.br.x - m, y: q.br.y - m }, bl: { x: q.bl.x + m, y: q.bl.y - m } });
function quadArea(q: Quad) {
  const p = [q.tl, q.tr, q.br, q.bl];
  let a = 0;
  for (let i = 0; i < 4; i++) { const u = p[i], v = p[(i + 1) % 4]; a += u.x * v.y - v.x * u.y; }
  return Math.abs(a) / 2;
}

/* ---------------- straightening ---------------- */

/** 3x3 homography (row-major, h33 = 1) that maps the unit square to the quad (in pixels). */
function squareToQuad(p: [number, number][]): number[] {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = p; // tl, tr, br, bl
  const dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2;
  const sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3;
  let g = 0, hh = 0;
  if (Math.abs(sx) > 1e-9 || Math.abs(sy) > 1e-9) {
    const den = dx1 * dy2 - dx2 * dy1;
    g = (sx * dy2 - dx2 * sy) / den;
    hh = (dx1 * sy - sx * dy1) / den;
  }
  return [x1 - x0 + g * x1, x3 - x0 + hh * x3, x0, y1 - y0 + g * y1, y3 - y0 + hh * y3, y0, g, hh, 1];
}

/** Output size for a quad: keep the page's proportions, longest side OUT_MAX (or less for small photos). */
export function outputSize(src: { width: number; height: number }, q: Quad, max = OUT_MAX): [number, number] {
  const P = (p: Pt) => [p.x * src.width, p.y * src.height];
  const len = (a: Pt, b: Pt) => { const [ax, ay] = P(a), [bx, by] = P(b); return Math.hypot(ax - bx, ay - by); };
  const w = Math.max(len(q.tl, q.tr), len(q.bl, q.br)), h = Math.max(len(q.tl, q.bl), len(q.tr, q.br));
  const s = Math.min(max / Math.max(w, h), max === OUT_MAX ? 1.5 : 4);
  return [Math.max(16, Math.round(w * s)), Math.max(16, Math.round(h * s))];
}

/** Cut the quad out of the photo and flatten it into a straight rectangle. */
export function warp(src: HTMLCanvasElement, q: Quad, max = OUT_MAX): ImageData {
  const [W, H] = outputSize(src, q, max);
  const sw = src.width, sh = src.height;
  const sd = src.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, sw, sh).data;
  const m = squareToQuad([q.tl, q.tr, q.br, q.bl].map((p) => [p.x * sw, p.y * sh]) as [number, number][]);
  const out = new ImageData(W, H);
  const od = out.data;
  for (let y = 0; y < H; y++) {
    const v = (y + 0.5) / H;
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W;
      const z = m[6] * u + m[7] * v + 1;
      let fx = (m[0] * u + m[1] * v + m[2]) / z - 0.5;
      let fy = (m[3] * u + m[4] * v + m[5]) / z - 0.5;
      fx = fx < 0 ? 0 : fx > sw - 1.001 ? sw - 1.001 : fx;
      fy = fy < 0 ? 0 : fy > sh - 1.001 ? sh - 1.001 : fy;
      const ix = fx | 0, iy = fy | 0, ax = fx - ix, ay = fy - iy;
      const i00 = (iy * sw + ix) * 4, i10 = i00 + 4, i01 = i00 + sw * 4, i11 = i01 + 4;
      const o = (y * W + x) * 4;
      for (let k = 0; k < 3; k++) {
        const top = sd[i00 + k] + (sd[i10 + k] - sd[i00 + k]) * ax;
        const bot = sd[i01 + k] + (sd[i11 + k] - sd[i01 + k]) * ax;
        od[o + k] = top + (bot - top) * ay;
      }
      od[o + 3] = 255;
    }
  }
  return out;
}

/* ---------------- cleaning ---------------- */

export interface Prepared {
  w: number; h: number;
  rgb: Uint8ClampedArray; // the straightened photo
  n: Float32Array; // brightness relative to the paper under it: ~1 = paper, ~0 = ink (shadows removed)
  paper: [number, number, number]; // average paper color (for the color mode's white balance)
  smooth?: Float32Array; // n, smoothed a little more, for the black-and-white outline (made on first use)
}

/**
 * Estimate how bright the paper is everywhere (a blurry "paper only" map that ignores the
 * lines), then divide by it: shadows, gradients and a yellow cast all drop out.
 */
export function prepare(img: ImageData): Prepared {
  const { width: w, height: h, data: d } = img;
  const lum = new Float32Array(w * h);
  for (let i = 0, p = 0; p < lum.length; i += 4, p++) lum[p] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];

  // 1. brightest value per block (lines are thin, so the block max is the paper)
  const B = Math.max(8, Math.round(Math.max(w, h) / 90));
  const gw = Math.ceil(w / B), gh = Math.ceil(h / B);
  let grid = new Float32Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    // 95th-percentile-ish: max of a few rows' medians would be slower; a plain max with a
    // light pre-blur is robust enough and ignores single bright specks
    let mx = 0;
    const y1 = Math.min(h, (gy + 1) * B), x1 = Math.min(w, (gx + 1) * B);
    for (let y = gy * B; y < y1; y += 2) for (let x = gx * B; x < x1; x += 2) { const v = lum[y * w + x]; if (v > mx) mx = v; }
    grid[gy * gw + gx] = mx;
  }
  // 2. morphological closing (grow the paper, then shrink it back): fills in thick lines and
  //    gray/black areas up to ~1/8 of the page, but keeps the smooth shape of real shadows
  const R = 5;
  grid = minFilter(maxFilter(grid, gw, gh, R), gw, gh, R);
  // 3. big dark areas (black fills) must stay dark: the paper can't be much darker than the page's paper level
  const sorted = Float32Array.from(grid).sort();
  const level = sorted[Math.floor(sorted.length * 0.75)] || 255;
  for (let i = 0; i < grid.length; i++) grid[i] = Math.max(grid[i], level * 0.5, 8);
  // 4. smooth it
  grid = boxBlur(boxBlur(grid, gw, gh, 2), gw, gh, 2);

  // divide (bilinear upsample of the paper map)
  const n = new Float32Array(w * h);
  let pr = 0, pg = 0, pb = 0, pc = 0;
  for (let y = 0; y < h; y++) {
    const fy = Math.min(gh - 1.001, Math.max(0, (y + 0.5) / B - 0.5)), iy = fy | 0, ay = fy - iy;
    for (let x = 0; x < w; x++) {
      const fx = Math.min(gw - 1.001, Math.max(0, (x + 0.5) / B - 0.5)), ix = fx | 0, ax = fx - ix;
      const a = grid[iy * gw + ix], b = grid[iy * gw + Math.min(gw - 1, ix + 1)];
      const c = grid[Math.min(gh - 1, iy + 1) * gw + ix], e = grid[Math.min(gh - 1, iy + 1) * gw + Math.min(gw - 1, ix + 1)];
      const bg = (a + (b - a) * ax) * (1 - ay) + (c + (e - c) * ax) * ay;
      const p = y * w + x;
      const v = lum[p] / bg;
      n[p] = v;
      if (v > 0.9 && (p & 7) === 0) { const i = p * 4; pr += d[i] / bg; pg += d[i + 1] / bg; pb += d[i + 2] / bg; pc++; }
    }
  }
  const paper: [number, number, number] = pc ? [pr / pc, pg / pc, pb / pc] : [1, 1, 1];
  return { w, h, rgb: d, n: boxBlur(n, w, h, 1), paper };
}

/**
 * Render the cleaned page. strength 0..100: how much of the faint gray counts as line
 * (higher = darker, bolder lines and more kept detail; lower = whiter paper).
 */
export function render(p: Prepared, mode: CleanMode, strength: number, out?: ImageData): ImageData {
  const { w, h, n, rgb } = p;
  const img = out && out.width === w && out.height === h ? out : new ImageData(w, h);
  const o = img.data;
  const t = 0.55 + (strength / 100) * 0.35; // threshold on the paper-relative brightness
  if (mode === 'none') {
    o.set(rgb);
    return img;
  }
  if (mode === 'lines') {
    // only pure black and pure white. The cut follows a lightly smoothed copy of the page, so the outline
    // is smooth instead of tracing paper grain, camera noise and JPEG blocks (which made the edges ragged)
    const s = (p.smooth ??= boxBlur(boxBlur(boxBlur(n, w, h, 1), w, h, 1), w, h, 1));
    const cut = t - 0.03;
    const v = new Uint8ClampedArray(w * h);
    for (let i = 0; i < s.length; i++) v[i] = s[i] < cut ? 0 : 255;
    despeckle(v, w, h, Math.max(4, Math.round((Math.max(w, h) / 1000) ** 2 * 5)));
    for (let i = 0, j = 0; i < v.length; i++, j += 4) { o[j] = o[j + 1] = o[j + 2] = v[i]; o[j + 3] = 255; }
    return img;
  }
  // gray and color: a levels curve, paper → white, ink → black, shades in between
  const white = t + 0.12, black = Math.max(0.05, t - 0.5);
  const lev = (x: number) => { const y = (x - black) / (white - black); return y <= 0 ? 0 : y >= 1 ? 255 : 255 * Math.pow(y, 1.25); };
  if (mode === 'gray') {
    for (let i = 0, j = 0; i < n.length; i++, j += 4) { o[j] = o[j + 1] = o[j + 2] = lev(n[i]); o[j + 3] = 255; }
    return img;
  }
  // color: scale each pixel by its paper-relative brightness, then white-balance on the paper
  const [pr, pg, pb] = p.paper;
  for (let i = 0, j = 0; i < n.length; i++, j += 4) {
    const L = 0.299 * rgb[j] + 0.587 * rgb[j + 1] + 0.114 * rgb[j + 2] || 1;
    const k = lev(n[i]) / L;
    o[j] = rgb[j] * k / pr;
    o[j + 1] = rgb[j + 1] * k / pg;
    o[j + 2] = rgb[j + 2] * k / pb;
    o[j + 3] = 255;
  }
  return img;
}

/**
 * Center the drawing on the cleaned page: find the drawing (the dense block of ink), drop
 * whatever sits apart from it (staples, the fold, a sliver of the facing page) and give it
 * the same white margin on every side.
 */
/**
 * The drawing's box: the biggest blob of ink that doesn't run into the edge, everything inside
 * its box, and other big blobs. Staples, the fold and slivers of the facing page are small or
 * run into the edge, so they're left out.
 */
function drawingBox(ink: Uint8Array, W: number, H: number): [number, number, number, number] | null {
  const { lab, sizes } = labels(ink, W, H);
  const n = sizes.length;
  if (n < 2) return null;
  const bx0 = new Int32Array(n).fill(W), by0 = new Int32Array(n).fill(H), bx1 = new Int32Array(n).fill(-1), by1 = new Int32Array(n).fill(-1);
  for (let y = 0, p = 0; y < H; y++) for (let x = 0; x < W; x++, p++) {
    const l = lab[p];
    if (!l) continue;
    if (x < bx0[l]) bx0[l] = x;
    if (x > bx1[l]) bx1[l] = x;
    if (y < by0[l]) by0[l] = y;
    if (y > by1[l]) by1[l] = y;
  }
  const edge = (l: number) => bx0[l] <= 1 || by0[l] <= 1 || bx1[l] >= W - 2 || by1[l] >= H - 2;
  let main = 0;
  for (let l = 1; l < n; l++) if (!edge(l) && sizes[l] > (main ? sizes[main] : 0)) main = l;
  if (!main) return null;
  const pad = Math.round(Math.max(W, H) * 0.008);
  let x0 = bx0[main], x1 = bx1[main], y0 = by0[main], y1 = by1[main];
  const mx0 = x0 - pad, mx1 = x1 + pad, my0 = y0 - pad, my1 = y1 + pad;
  for (let l = 1; l < n; l++) {
    if (l === main || edge(l)) continue;
    const inside = bx0[l] >= mx0 && bx1[l] <= mx1 && by0[l] >= my0 && by1[l] <= my1;
    if (inside || sizes[l] > sizes[main] * 0.15) {
      x0 = Math.min(x0, bx0[l]); x1 = Math.max(x1, bx1[l]); y0 = Math.min(y0, by0[l]); y1 = Math.max(y1, by1[l]);
    }
  }
  return [x0, y0, x1, y1];
}

export function centerDrawing(img: ImageData): ImageData {
  const { width: W, height: H, data } = img;
  const ink = new Uint8Array(W * H);
  for (let p = 0, i = 0; p < ink.length; p++, i += 4) ink[p] = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114 < 128 ? 1 : 0;
  const box = drawingBox(ink, W, H);
  if (!box) return img;
  const [x0, y0, x1, y1] = box;
  const dw = x1 - x0 + 1, dh = y1 - y0 + 1;
  if (dw < W * 0.3 || dh < H * 0.3) return img;
  const m4 = [x0, W - 1 - x1, y0, H - 1 - y1].sort((a, b) => a - b);
  const m = Math.max(Math.round(Math.max(dw, dh) * 0.03), Math.round((m4[1] + m4[2]) / 2));
  const ow = dw + 2 * m, oh = dh + 2 * m;
  const out = new ImageData(ow, oh);
  const o = out.data;
  o.fill(255);
  for (let y = 0; y < dh; y++) {
    const si = ((y0 + y) * W + x0) * 4, di = ((m + y) * ow + m) * 4;
    o.set(data.subarray(si, si + dw * 4), di);
  }
  return out;
}

/** Encode a finished page for upload (gray PNG for line art, else WebP/JPEG; see pageimage.ts). */
export async function toBlob(img: ImageData): Promise<Blob> {
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  c.getContext('2d')!.putImageData(img, 0, 0);
  return encodePage(c);
}

/* ---------------- small helpers ---------------- */

function boxBlur(src: Float32Array, w: number, h: number, r: number): Float32Array<ArrayBuffer> {
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  for (let y = 0; y < h; y++) {
    let acc = 0, cnt = 0;
    const row = y * w;
    for (let x = -r; x < w + r; x++) {
      if (x + r < w) { acc += src[row + x + r]; cnt++; }
      if (x - r - 1 >= 0) { acc -= src[row + x - r - 1]; cnt--; }
      if (x >= 0 && x < w) tmp[row + x] = acc / cnt;
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0, cnt = 0;
    for (let y = -r; y < h + r; y++) {
      if (y + r < h) { acc += tmp[(y + r) * w + x]; cnt++; }
      if (y - r - 1 >= 0) { acc -= tmp[(y - r - 1) * w + x]; cnt--; }
      if (y >= 0 && y < h) out[y * w + x] = acc / cnt;
    }
  }
  return out;
}

/** Square max (or min) filter, done as a row pass then a column pass. */
function rankFilter(src: Float32Array, w: number, h: number, r: number, max: boolean): Float32Array<ArrayBuffer> {
  const pick = max ? Math.max : Math.min;
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let m = src[y * w + x];
    for (let xx = Math.max(0, x - r); xx <= Math.min(w - 1, x + r); xx++) m = pick(m, src[y * w + xx]);
    tmp[y * w + x] = m;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let m = tmp[y * w + x];
    for (let yy = Math.max(0, y - r); yy <= Math.min(h - 1, y + r); yy++) m = pick(m, tmp[yy * w + x]);
    out[y * w + x] = m;
  }
  return out;
}
const maxFilter = (s: Float32Array, w: number, h: number, r: number) => rankFilter(s, w, h, r, true);
const minFilter = (s: Float32Array, w: number, h: number, r: number) => rankFilter(s, w, h, r, false);

/** Turn tiny isolated dark dots (paper grain, dust) white. */
function despeckle(v: Uint8ClampedArray, w: number, h: number, maxArea: number) {
  const seen = new Uint8Array(w * h);
  const stack: number[] = [], comp: number[] = [];
  for (let p = 0; p < v.length; p++) {
    if (seen[p] || v[p] >= 128) continue;
    comp.length = 0;
    seen[p] = 1; stack.push(p);
    let big = false;
    while (stack.length) {
      const q = stack.pop()!;
      if (!big) { comp.push(q); if (comp.length > maxArea) big = true; }
      const x = q % w;
      if (x > 0 && !seen[q - 1] && v[q - 1] < 128) { seen[q - 1] = 1; stack.push(q - 1); }
      if (x < w - 1 && !seen[q + 1] && v[q + 1] < 128) { seen[q + 1] = 1; stack.push(q + 1); }
      if (q >= w && !seen[q - w] && v[q - w] < 128) { seen[q - w] = 1; stack.push(q - w); }
      if (q + w < v.length && !seen[q + w] && v[q + w] < 128) { seen[q + w] = 1; stack.push(q + w); }
    }
    if (!big) for (const q of comp) {
      v[q] = 255;
      // soften the anti-aliased rim around the removed dot too
      for (const r of [q - 1, q + 1, q - w, q + w]) if (r >= 0 && r < v.length && v[r] < 255) v[r] = 255;
    }
  }
}
