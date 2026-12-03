'use client';
// Turn a phone photo of a coloring page into a clean "scan", all on this device:
// find the page, straighten it (perspective warp from 4 corners), even out shadows
// and uneven light, and make the paper white with crisp lines.
import { loadBitmap } from './image';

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

/**
 * Guess the page's 4 corners: the page is the big bright shape in the photo. Threshold a small
 * copy (Otsu), take the bright blob under the middle, and pick its extreme corners.
 * Falls back to the whole photo when nothing page-like stands out.
 */
export function detectPage(src: HTMLCanvasElement): Quad {
  const S = 360;
  const s = Math.min(1, S / Math.max(src.width, src.height));
  const w = Math.max(8, Math.round(src.width * s)), h = Math.max(8, Math.round(src.height * s));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(src, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  let g = new Float32Array(w * h);
  for (let i = 0, p = 0; p < g.length; i += 4, p++) g[p] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
  // blur away the drawing's lines so the page reads as one bright shape
  g = boxBlur(boxBlur(g, w, h, 3), w, h, 3);

  // Otsu threshold
  const hist = new Array(256).fill(0);
  for (const v of g) hist[Math.min(255, Math.max(0, v | 0))]++;
  const total = g.length;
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

  // label the bright blob nearest the middle (or the biggest one)
  const mask = new Uint8Array(w * h);
  for (let p = 0; p < g.length; p++) mask[p] = g[p] > thr ? 1 : 0;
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
  let pick = lab[((h / 2) | 0) * w + ((w / 2) | 0)];
  const biggest = sizes.reduce((b, n, i) => (n > sizes[b] ? i : b), 0);
  if (!pick || sizes[pick] < sizes[biggest] * 0.5) pick = biggest;
  if (!pick || sizes[pick] < total * 0.12) return inset(FULL, 0.02);

  // extreme points along the diagonals
  let tl = 0, tr = 0, br = 0, bl = 0;
  let vtl = Infinity, vtr = -Infinity, vbr = -Infinity, vbl = -Infinity;
  for (let p = 0; p < lab.length; p++) {
    if (lab[p] !== pick) continue;
    const x = (p % w) / w, y = ((p / w) | 0) / h;
    if (x + y < vtl) { vtl = x + y; tl = p; }
    if (x + y > vbr) { vbr = x + y; br = p; }
    if (x - y > vtr) { vtr = x - y; tr = p; }
    if (y - x > vbl) { vbl = y - x; bl = p; }
  }
  const pt = (p: number): Pt => ({ x: ((p % w) + 0.5) / w, y: (((p / w) | 0) + 0.5) / h });
  const q = { tl: pt(tl), tr: pt(tr), br: pt(br), bl: pt(bl) };
  return quadArea(q) < 0.1 ? inset(FULL, 0.02) : q;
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
export function outputSize(src: { width: number; height: number }, q: Quad): [number, number] {
  const P = (p: Pt) => [p.x * src.width, p.y * src.height];
  const len = (a: Pt, b: Pt) => { const [ax, ay] = P(a), [bx, by] = P(b); return Math.hypot(ax - bx, ay - by); };
  const w = Math.max(len(q.tl, q.tr), len(q.bl, q.br)), h = Math.max(len(q.tl, q.bl), len(q.tr, q.br));
  const s = Math.min(OUT_MAX / Math.max(w, h), 1.5);
  return [Math.max(16, Math.round(w * s)), Math.max(16, Math.round(h * s))];
}

/** Cut the quad out of the photo and flatten it into a straight rectangle. */
export function warp(src: HTMLCanvasElement, q: Quad): ImageData {
  const [W, H] = outputSize(src, q);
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
    const lo = t - 0.09, hi = t + 0.03;
    const v = new Uint8ClampedArray(w * h);
    for (let i = 0; i < n.length; i++) {
      const x = (n[i] - lo) / (hi - lo);
      v[i] = x <= 0 ? 0 : x >= 1 ? 255 : 255 * x * x * (3 - 2 * x);
    }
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

/** Encode a finished page for upload (WebP, JPEG fallback). */
export async function toBlob(img: ImageData): Promise<Blob> {
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  c.getContext('2d')!.putImageData(img, 0, 0);
  const enc = (type: string, q: number) => new Promise<Blob | null>((res) => c.toBlob(res, type, q));
  let b = await enc('image/webp', 0.9);
  if (!b || b.type !== 'image/webp') b = await enc('image/jpeg', 0.9);
  if (!b) throw new Error('Could not save the page');
  return b;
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
