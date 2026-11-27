// Color science for photographed swatch cards: white-balance against the paper, robust sampling,
// and a 4-corner grid so one photo fills a whole set.
import { clamp, rgbToHex, type RGB } from './color';

const toLin = (c: number) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const fromLin = (c: number) => 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

export interface Pt { x: number; y: number } // 0..1 of the image
export interface Quad { tl: Pt; tr: Pt; br: Pt; bl: Pt }

/** Median color of a square region (robust to marker streaks, paper grain and specks). */
export function sampleRegion(data: ImageData, cx: number, cy: number, radius: number): RGB {
  const { width: w, height: h, data: d } = data;
  const x0 = Math.max(0, Math.round(cx - radius)), x1 = Math.min(w - 1, Math.round(cx + radius));
  const y0 = Math.max(0, Math.round(cy - radius)), y1 = Math.min(h - 1, Math.round(cy + radius));
  const step = Math.max(1, Math.floor((x1 - x0) / 24));
  const r: number[] = [], g: number[] = [], b: number[] = [];
  for (let y = y0; y <= y1; y += step) for (let x = x0; x <= x1; x += step) {
    const i = (y * w + x) * 4;
    r.push(d[i]); g.push(d[i + 1]); b.push(d[i + 2]);
  }
  const med = (a: number[]) => { if (!a.length) return 0; a.sort((p, q) => p - q); return a[Math.floor(a.length / 2)]; };
  return [med(r), med(g), med(b)];
}

/** Per-channel gains (in linear light) that turn the photographed paper into the real paper color. */
export function whiteBalance(paperPhoto: RGB, paperTrue: RGB): [number, number, number] {
  return [0, 1, 2].map((i) => toLin(paperTrue[i]) / Math.max(1e-4, toLin(paperPhoto[i]))) as [number, number, number];
}

export function correct(rgb: RGB, gains: [number, number, number] | null): string {
  if (!gains) return rgbToHex(rgb);
  return rgbToHex(rgb.map((v, i) => clamp(fromLin(Math.min(1, toLin(v) * gains[i])), 0, 255)));
}

/** Point inside the (possibly tilted) grid: u across, v down, both 0..1. */
export function quadPoint(q: Quad, u: number, v: number): Pt {
  return {
    x: (1 - u) * (1 - v) * q.tl.x + u * (1 - v) * q.tr.x + u * v * q.br.x + (1 - u) * v * q.bl.x,
    y: (1 - u) * (1 - v) * q.tl.y + u * (1 - v) * q.tr.y + u * v * q.br.y + (1 - u) * v * q.bl.y,
  };
}

/** Cell centers in reading order (row by row, or column by column). */
export function gridCells(q: Quad, rows: number, cols: number, byColumn: boolean): { r: number; c: number; p: Pt }[] {
  const out: { r: number; c: number; p: Pt }[] = [];
  const push = (r: number, c: number) => out.push({ r, c, p: quadPoint(q, (c + 0.5) / cols, (r + 0.5) / rows) });
  if (byColumn) { for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) push(r, c); }
  else { for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) push(r, c); }
  return out;
}

/** Sampling radius for a grid cell: about a quarter of the cell, so edges and labels are ignored. */
export function cellRadius(q: Quad, rows: number, cols: number, w: number, h: number) {
  const cw = (Math.hypot((q.tr.x - q.tl.x) * w, (q.tr.y - q.tl.y) * h) + Math.hypot((q.br.x - q.bl.x) * w, (q.br.y - q.bl.y) * h)) / 2 / cols;
  const ch = (Math.hypot((q.bl.x - q.tl.x) * w, (q.bl.y - q.tl.y) * h) + Math.hypot((q.br.x - q.tr.x) * w, (q.br.y - q.tr.y) * h)) / 2 / rows;
  return Math.max(2, Math.min(cw, ch) * 0.22);
}
