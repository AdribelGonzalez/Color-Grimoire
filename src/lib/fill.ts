'use client';
// Paint-bucket fill for line art: find the white area under a tap (bounded by dark lines)
// and paint it, in one color or as a blend's gradient. Fills are recomputed from the image + pin
// positions, so only pins are stored.
import { hexToRgb } from './color';
import type { PatSpec } from './templates/draw';

/** wall[i] = 1 where there's a line. drawn: the pixels that are walls only because of lines I drew on the page
 *  (see drawnLines.ts); fills paint them in the color next to them, so no white gap shows where the line was. */
export interface LineArt { w: number; h: number; wall: Uint8Array; drawn?: Int32Array }
/** Which way a blend runs across its area: from its light end (x1, y1) to its dark end (x2, y2), each an
 *  offset from the pin in % of the image, so the aim moves with the pin. */
export type Aim = [number, number, number, number];
/** x/y in % of the image. blend: its colors light to dark; aim null = light at the top of the area, dark at the bottom. */
export interface FillSpec {
  x: number; y: number; hex: string; blend?: { hexes: string[]; aim?: Aim | null } | null;
  /** a pattern from my library instead: see patternFill.ts, which turns it into tex (the page covered in it) */
  pattern?: PatternLook | null;
  tex?: Uint8ClampedArray | null;
}
/** A pattern as a fill: a made one (spec) or a picture (image_path), at scale × its printed size. */
export interface PatternLook { spec: PatSpec | null; image_path: string | null; scale: number }

const MAX_SIDE = 1400; // work at a reduced size: fast on iPad, still smooth on screen

export async function loadLineArt(src: string, threshold = 170): Promise<LineArt> {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = src;
  await img.decode();
  const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale)), h = Math.max(1, Math.round(img.naturalHeight * scale));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  const wall = new Uint8Array(w * h);
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    wall[p] = lum < threshold ? 1 : 0;
  }
  return { w, h, wall };
}

// ------------------------------------------------------------------ areas
// Every open patch of the page, found once per picture: then a fill (or dragging a fill's label around,
// or aiming a blend) is a lookup instead of a fresh flood fill each time.
interface Areas {
  /** area number of each pixel, -1 on a line */
  id: Int32Array;
  /** the pixels of area a are px[start[a]] … px[start[a + 1] - 1] */
  start: Int32Array;
  px: Int32Array;
  /** per area: min x, min y, max x, max y */
  box: Int32Array;
}
const found = new WeakMap<LineArt, Areas>();

function areasOf(art: LineArt): Areas {
  const got = found.get(art);
  if (got) return got;
  const { w, h, wall } = art, N = w * h;
  const id = new Int32Array(N).fill(-1);
  let n = 0;
  const stack: number[] = [];
  for (let p0 = 0; p0 < N; p0++) {
    if (wall[p0] || id[p0] >= 0) continue;
    const a = n++;
    stack.push(p0 % w, (p0 / w) | 0);
    // scanline flood fill over open pixels not yet in an area
    while (stack.length) {
      const y = stack.pop()!, x0 = stack.pop()!;
      const row = y * w;
      let x = x0;
      while (x >= 0 && !wall[row + x] && id[row + x] < 0) x--;
      x++;
      let up = false, down = false;
      for (; x < w && !wall[row + x] && id[row + x] < 0; x++) {
        id[row + x] = a;
        if (y > 0) {
          const o = row - w + x, open = !wall[o] && id[o] < 0;
          if (open && !up) { stack.push(x, y - 1); up = true; } else if (!open) up = false;
        }
        if (y < h - 1) {
          const o = row + w + x, open = !wall[o] && id[o] < 0;
          if (open && !down) { stack.push(x, y + 1); down = true; } else if (!open) down = false;
        }
      }
    }
  }
  // group the pixels by area (a counting sort), and each area's bounding box
  const start = new Int32Array(n + 1);
  for (let p = 0; p < N; p++) if (id[p] >= 0) start[id[p] + 1]++;
  for (let a = 0; a < n; a++) start[a + 1] += start[a];
  const px = new Int32Array(start[n]), at = start.slice(0, n);
  const box = new Int32Array(n * 4);
  for (let a = 0; a < n; a++) { box[a * 4] = w; box[a * 4 + 1] = h; box[a * 4 + 2] = -1; box[a * 4 + 3] = -1; }
  for (let p = 0; p < N; p++) {
    const a = id[p];
    if (a < 0) continue;
    px[at[a]++] = p;
    const x = p % w, y = (p / w) | 0, b = a * 4;
    if (x < box[b]) box[b] = x;
    if (y < box[b + 1]) box[b + 1] = y;
    if (x > box[b + 2]) box[b + 2] = x;
    if (y > box[b + 3]) box[b + 3] = y;
  }
  const out = { id, start, px, box };
  found.set(art, out);
  return out;
}

/** The area under a point (x/y in % of the image), or -1. A tap right on a line steps to the nearest open pixel. */
export function areaAt(art: LineArt, xPct: number, yPct: number): number {
  const { w, h, wall } = art, { id } = areasOf(art);
  const sx = Math.min(w - 1, Math.max(0, Math.round((xPct / 100) * w)));
  const sy = Math.min(h - 1, Math.max(0, Math.round((yPct / 100) * h)));
  if (!wall[sy * w + sx]) return id[sy * w + sx];
  for (let r = 1; r <= 8; r++) {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const x = sx + dx, y = sy + dy;
      if (x >= 0 && y >= 0 && x < w && y < h && !wall[y * w + x]) return id[y * w + x];
    }
  }
  return -1;
}

// ------------------------------------------------------------------ painting
type Shade = (p: number) => number; // pixel → index into a 256-step color table
const LUT = 256;

/** The color table of a blend (light to dark, evenly spaced), as packed RGB. */
function table(hexes: string[]): Uint32Array {
  const stops = hexes.map(hexToRgb), k = stops.length, t = new Uint32Array(LUT);
  for (let j = 0; j < LUT; j++) {
    const seg = (j / (LUT - 1)) * (k - 1), i = Math.min(k - 2, Math.floor(seg)), f = seg - i;
    const a = stops[i], b = stops[i + 1];
    t[j] = (Math.round(a[0] + (b[0] - a[0]) * f) << 16) | (Math.round(a[1] + (b[1] - a[1]) * f) << 8) | Math.round(a[2] + (b[2] - a[2]) * f);
  }
  return t;
}

/** Where each pixel of the area sits along the blend, 0 (light) to 1 (dark). */
function shadeOf(f: FillSpec, a: number, A: Areas, w: number, h: number): Shade {
  const aim = f.blend?.aim;
  if (aim) {
    const x1 = ((f.x + aim[0]) / 100) * w, y1 = ((f.y + aim[1]) / 100) * h;
    const dx = ((aim[2] - aim[0]) / 100) * w, dy = ((aim[3] - aim[1]) / 100) * h, L2 = dx * dx + dy * dy;
    if (L2 >= 4) {
      return (p) => {
        const t = (((p % w) - x1) * dx + (((p / w) | 0) - y1) * dy) / L2;
        return t <= 0 ? 0 : t >= 1 ? LUT - 1 : Math.round(t * (LUT - 1));
      };
    }
  }
  // no aim: light at the top of the area, dark at the bottom
  const top = A.box[a * 4 + 1], span = Math.max(1, A.box[a * 4 + 3] - top);
  return (p) => {
    const t = (((p / w) | 0) - top) / span;
    return t <= 0 ? 0 : t >= 1 ? LUT - 1 : Math.round(t * (LUT - 1));
  };
}

/** Paint all fills (later ones win) onto a transparent canvas the size of the line art. */
export function renderFills(art: LineArt, fills: FillSpec[], canvas?: HTMLCanvasElement): HTMLCanvasElement {
  const { w, h } = art;
  const c = canvas ?? document.createElement('canvas');
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const ctx = c.getContext('2d')!;
  const out = ctx.createImageData(w, h);
  const px = out.data;
  const A = fills.length ? areasOf(art) : null;
  const N = w * h;
  for (const f of fills) {
    const a = areaAt(art, f.x, f.y);
    if (a < 0 || !A) continue;
    const hexes = f.blend?.hexes.length ? f.blend.hexes : [f.hex];
    const lut = hexes.length > 1 ? table(hexes) : null, shade = lut ? shadeOf(f, a, A, w, h) : null;
    const [r0, g0, b0] = hexToRgb(hexes[0]);
    const tex = f.tex;
    const put = (i: number, at: number) => {
      if (tex) { const t = at * 4; px[i] = tex[t]; px[i + 1] = tex[t + 1]; px[i + 2] = tex[t + 2]; }
      else if (lut) { const v = lut[shade!(at)]; px[i] = v >> 16; px[i + 1] = (v >> 8) & 255; px[i + 2] = v & 255; }
      else { px[i] = r0; px[i + 1] = g0; px[i + 2] = b0; }
      px[i + 3] = 255;
    };
    for (let k = A.start[a], end = A.start[a + 1]; k < end; k++) {
      const p = A.px[k];
      put(p * 4, p);
      // grow one pixel into the anti-aliased edge so no white halo shows next to the lines
      const x = p % w;
      if (x > 0 && A.id[p - 1] !== a && px[(p - 1) * 4 + 3] === 0) put((p - 1) * 4, p - 1);
      if (x < w - 1 && A.id[p + 1] !== a && px[(p + 1) * 4 + 3] === 0) put((p + 1) * 4, p + 1);
      if (p >= w && A.id[p - w] !== a && px[(p - w) * 4 + 3] === 0) put((p - w) * 4, p - w);
      if (p + w < N && A.id[p + w] !== a && px[(p + w) * 4 + 3] === 0) put((p + w) * 4, p + w);
    }
  }
  // my drawn lines are walls, not ink: paint them in the color beside them, a pixel at a time from each side,
  // so the areas they split meet edge to edge when the lines are hidden or left off the print
  let todo = fills.length ? art.drawn : undefined;
  for (let pass = 0; todo?.length && pass < 8; pass++) {
    const left: number[] = [], from: number[] = [];
    for (let j = 0; j < todo.length; j++) {
      const p = todo[j];
      if (px[p * 4 + 3]) continue;
      const x = p % w;
      const q = x > 0 && px[(p - 1) * 4 + 3] ? p - 1 : x < w - 1 && px[(p + 1) * 4 + 3] ? p + 1
        : p >= w && px[(p - w) * 4 + 3] ? p - w : p + w < N && px[(p + w) * 4 + 3] ? p + w : -1;
      if (q < 0) left.push(p); else from.push(p, q);
    }
    if (!from.length) break;
    for (let j = 0; j < from.length; j += 2) {
      const i = from[j] * 4, s = from[j + 1] * 4;
      px[i] = px[s]; px[i + 1] = px[s + 1]; px[i + 2] = px[s + 2]; px[i + 3] = 255;
    }
    todo = Int32Array.from(left);
  }
  ctx.putImageData(out, 0, 0);
  return c;
}

// ------------------------------------------------------------------ turning a blend by angle
// deg: which way the blend runs, light to dark, clockwise on screen; 0 = light at the top, dark at the bottom.
const dirOf = (deg: number) => { const r = (deg * Math.PI) / 180; return [-Math.sin(r), Math.cos(r)]; };

/** An aim across the whole area at x/y (in % of the image), turned deg; null = the area isn't found. */
export function aimAcross(art: LineArt, x: number, y: number, deg: number): Aim | null {
  const a = areaAt(art, x, y);
  if (a < 0) return null;
  const { w, h } = art, b = areasOf(art).box;
  const l = b[a * 4], t = b[a * 4 + 1], r = b[a * 4 + 2], btm = b[a * 4 + 3];
  const cx = (l + r) / 2, cy = (t + btm) / 2, [dx, dy] = dirOf(deg);
  const half = Math.max(1, ((r - l) / 2) * Math.abs(dx) + ((btm - t) / 2) * Math.abs(dy));
  const px = (v: number) => (v / w) * 100, py = (v: number) => (v / h) * 100;
  const k = (n: number) => +n.toFixed(3);
  return [k(px(cx - dx * half) - x), k(py(cy - dy * half) - y), k(px(cx + dx * half) - x), k(py(cy + dy * half) - y)];
}
/** Which way an aim runs (see aimAcross), rounded to whole degrees, 0 to 359. */
export function aimAngle(art: LineArt, aim: Aim | null | undefined): number {
  if (!aim) return 0;
  const dx = ((aim[2] - aim[0]) / 100) * art.w, dy = ((aim[3] - aim[1]) / 100) * art.h;
  return ((Math.round((Math.atan2(-dx, dy) * 180) / Math.PI) % 360) + 360) % 360;
}
/** The same aim, light and dark swapped. */
export const flipAim = (aim: Aim): Aim => [aim[2], aim[3], aim[0], aim[1]];
