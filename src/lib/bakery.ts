'use client';
// The bakery from Coco Wyo's "Cozy Days" (page 20), repainted with each color harmony for the color wheel
// guide. The page itself comes from my Books (it's never stored in the app); these are only the paint pins:
// a spot inside every area of the page, and which part of the palette it takes.
import { areaAt, loadLineArt, renderFills, type LineArt } from './fill';
import { hexToOklch, oklchToHex } from './harmony';
import { signedUrl, supabase } from './supabase';
import { spot } from './wheel';

export const BAKERY = { book: 'Cozy Days', page: 20 };
/** The drawing's frame inside the page (x0, y0, x1, y1 in %), with a hair of margin: the picture is cut to it. */
const FRAME = [3.4, 6.5, 93.3, 94.9];
export const BAKERY_RATIO = '1177 / 1238';

/** The palette's parts. A main color (a1) with its dark (a0), light (a2) and pale (a3) steps; a support color
 *  (b1, light b2); an accent (c1, pale c2); a second accent (d1, light d2); and three neutrals that stay put. */
export type Slot = 'a0' | 'a1' | 'a2' | 'a3' | 'b1' | 'b2' | 'c1' | 'c2' | 'd1' | 'd2' | 'n1' | 'n2' | 'n3';
export type BakeryPaint = Record<Slot, string>;
type Team = 'A' | 'B' | 'C' | 'D';

/** How the artist colored it: Coco Wyo's "Purple Plum" palette. */
export const PLUM: BakeryPaint = {
  a0: '#8c2550', a1: '#a8509d', a2: '#f8a1d5', a3: '#b8a1d5', b1: '#999646', b2: '#c9c568', c1: '#ff869d', c2: '#ffd3dc',
  d1: '#f29856', d2: '#ffd565', n1: '#fdf2d4', n2: '#e7a778', n3: '#af8c72',
};

/** Each colored part: its team, then lightness added and chroma kept, from the team's color. */
const STEPS: Record<Exclude<Slot, 'n1' | 'n2' | 'n3'>, [Team, number, number]> = {
  a0: ['A', -0.17, 0.95], a1: ['A', 0, 1], a2: ['A', 0.16, 0.6], a3: ['A', 0.23, 0.38],
  b1: ['B', -0.04, 0.85], b2: ['B', 0.1, 0.6], c1: ['C', 0.02, 0.95], c2: ['C', 0.2, 0.3], d1: ['D', 0, 1], d2: ['D', 0.13, 0.65],
};

/** Where a team sits: [turn round the wheel from the main color in degrees, lightness added, chroma kept]. */
export type Turn = [number, number?, number?];
export type Turns = Record<'B' | 'C' | 'D', Turn>;

/** The palette for a harmony, from a spot on the wheel. With `yours`, the main color is that exact color. */
export function bakeryPaint(base: number, turns: Turns, yours?: string | null): BakeryPaint {
  const team: Record<Team, [number, number, number]> = { A: hexToOklch(yours ?? spot(base).hex), B: [0, 0, 0], C: [0, 0, 0], D: [0, 0, 0] };
  for (const t of ['B', 'C', 'D'] as const) {
    const [off, dL = 0, k = 1] = turns[t], [L, C, h] = hexToOklch(spot(base + off / 30).hex);
    team[t] = [L + dL, C * k, h];
  }
  const p = { n1: PLUM.n1, n2: PLUM.n2, n3: PLUM.n3 } as BakeryPaint;
  for (const [s, [t, dL, k]] of Object.entries(STEPS) as [Slot, [Team, number, number]][]) {
    const [L, C, h] = team[t];
    p[s] = s === 'a1' && yours ? yours : oklchToHex([Math.min(0.965, Math.max(0.3, L + dL)), C * k, h]);
  }
  return p;
}

/** The palette's colors to show as chips (neutrals left out). */
export const bakeryChips = (p: BakeryPaint) => [...new Set([p.a0, p.a1, p.a2, p.b1, p.c1, p.d1])];

/** x, y (in % of the page) inside every area, and the part of the palette it takes. */
const PINS: [number, number, Slot][] = [
  [21.73, 9.11, 'b2'], [84.61, 12.82, 'a1'], [19.21, 18.68, 'a2'], [24.41, 9.32, 'b1'], [10.73, 12.89, 'a1'], [69.02, 17.25, 'd2'], [77.5, 20.46, 'a2'],
  [31.74, 13.04, 'd1'], [37.93, 14.46, 'd1'], [45.65, 14.18, 'd1'], [57.33, 14.68, 'd1'], [51.99, 12.32, 'd1'], [64.44, 14.04, 'd1'], [75.21, 12.25, 'b2'],
  [74.52, 17.54, 'b1'], [30.52, 20.82, 'a2'], [54.28, 21.89, 'a2'], [57.41, 21.82, 'a2'], [34.26, 25.04, 'a1'], [20.89, 24.89, 'a1'], [9.51, 25.11, 'a1'],
  [85.6, 25.04, 'a1'], [47.4, 25.61, 'a1'], [74.29, 25.32, 'a1'], [61.15, 25.75, 'a1'], [12.03, 42.75, 'n1'], [43.12, 40.04, 'n1'], [69.02, 34.89, 'n1'],
  [31.74, 30.75, 'd2'], [26.39, 28.96, 'a0'], [78.57, 28.61, 'd1'], [46.41, 29.18, 'a0'], [39.23, 29.18, 'a1'], [14.25, 30.32, 'd2'], [40.45, 34.46, 'd2'],
  [54.28, 33.89, 'n2'], [75.13, 31.96, 'd2'], [20.05, 34.61, 'd2'], [13.87, 33.75, 'd2'], [11.5, 34.32, 'd2'], [33.58, 35.18, 'a1'], [60.16, 37.75, 'n2'],
  [53.9, 38.04, 'n3'], [30.83, 38.32, 'n1'], [40.83, 37.32, 'a1'], [88.96, 43.75, 'n1'], [86.06, 40.32, 'n2'], [39.69, 38.75, 'a0'], [76.43, 43.75, 'n3'],
  [55.12, 41.68, 'b2'], [71.93, 40.54, 'n2'], [31.28, 41.04, 'c1'], [67.72, 41.61, 'n3'], [37.17, 46.11, 'n1'], [66.58, 45.32, 'b2'], [83.92, 44.11, 'b2'],
  [56.11, 45.61, 'n3'], [81.93, 47.39, 'd2'], [14.63, 53.18, 'a1'], [21.96, 58.96, 'a1'], [7.83, 54.04, 'a1'], [54.58, 50.39, 'a0'], [61.38, 55.18, 'c2'],
  [80.71, 56.46, 'd1'], [86.82, 55.18, 'd1'], [44.73, 55.25, 'c1'], [43.51, 56.61, 'c1'], [32.12, 57.39, 'n1'], [46.64, 57.32, 'n1'], [83.61, 63.61, 'b1'],
  [28.23, 69.68, 'b2'], [36.17, 64.25, 'n1'], [75.36, 59.32, 'n1'], [79.64, 59.39, 'n1'], [44.88, 61.04, 'n3'], [41.37, 67.82, 'n1'], [27.62, 64.32, 'b1'],
  [48.4, 63.04, 'n1'], [56.42, 62.18, 'd1'], [39, 62.61, 'c1'], [69.94, 64.25, 'c1'], [22.35, 68.11, 'c1'], [88.2, 66.46, 'a3'], [9.97, 68.11, 'a0'],
  [89.72, 68.46, 'a3'], [47.17, 71.89, 'n2'], [81.32, 70.04, 'a3'], [67.27, 71.96, 'n2'], [84.76, 73.04, 'n2'], [55.65, 72.04, 'n2'], [76.43, 71.11, 'n2'],
  [89.57, 71.46, 'a3'], [15.39, 72.32, 'n2'], [79.64, 71.61, 'a3'], [29.68, 75.61, 'c1'], [78.65, 73.54, 'a3'], [89.72, 74.11, 'a3'], [55.42, 79.25, 'n3'],
  [80.18, 75.75, 'a3'], [34.11, 76.61, 'n1'], [40.76, 78.39, 'c1'], [84.99, 77.04, 'n3'], [90.26, 76.39, 'b1'], [24.26, 79.18, 'd2'], [80.48, 77.82, 'b1'],
  [73.22, 77.96, 'a3'], [73.22, 79.96, 'a3'], [89.11, 84.75, 'b2'], [75.29, 81.11, 'a3'], [78.88, 80.68, 'n3'], [83.77, 81.61, 'b1'], [76.59, 82.82, 'b1'],
  [5.77, 85.39, 'b2'], [15.78, 85.04, 'c1'], [9.89, 83.75, 'c1'], [29.53, 84.54, 'a1'], [67.49, 85.32, 'n1'], [40.83, 85.18, 'a1'], [73.76, 87.75, 'c1'],
  [82.09, 89.54, 'b1'], [10.89, 88.25, 'd2'], [13.71, 89.96, 'c1'], [75.97, 88.54, 'n1'], [17.99, 90.75, 'b2'], [69.94, 91.61, 'b2'], [12.03, 91.75, 'b1'],
  [9.74, 92.32, 'b1'],
];

// ------------------------------------------------------------------ the page, from my Books
/** mask: the white around the drawing, to cut away */
interface Page { art: LineArt; img: HTMLImageElement; mask: HTMLCanvasElement }
let page: Promise<Page | null> | null = null;

async function findPage(): Promise<Page | null> {
  const sb = supabase();
  const { data: books } = await sb.from('books').select('id').ilike('title', `%${BAKERY.book}%`);
  if (!books?.length) return null;
  const { data: pages } = await sb.from('book_pages').select('image_path')
    .in('book_id', books.map((b) => b.id)).eq('page_number', BAKERY.page).limit(1);
  const url = await signedUrl(pages?.[0]?.image_path);
  if (!url) return null;
  const src = URL.createObjectURL(await (await fetch(url)).blob());
  const img = new Image();
  img.src = src;
  await img.decode();
  const art = await loadLineArt(src);
  // make sure it's the same drawing the pins were placed on: every pin in its own area, none outside it
  const hit = new Set(PINS.map(([x, y]) => areaAt(art, x, y)));
  if (hit.has(-1) || hit.has(areaAt(art, 0.5, 0.5)) || hit.size < PINS.length - 8) return null;
  return { art, img, mask: renderFills(art, [{ x: 0.5, y: 0.5, hex: '#000000' }]) };
}

/** The bakery page if it's in my Books (null if not, or while signed out). Looked up once per visit. */
export function loadBakery(): Promise<Page | null> {
  return (page ??= findPage().catch(() => null));
}

const pictures = new Map<string, Promise<string | null>>();
let paintCanvas: HTMLCanvasElement | undefined;

/** The bakery painted with a palette, as an image link (null without the page). */
export function bakeryPicture(p: BakeryPaint, width = 640): Promise<string | null> {
  const key = Object.values(p).join('') + width;
  let got = pictures.get(key);
  if (!got) {
    got = loadBakery().then(async (pg) => {
      if (!pg) return null;
      const { art, img, mask } = pg;
      paintCanvas = renderFills(art, PINS.map(([x, y, s]) => ({ x, y, hex: p[s] })), paintCanvas);
      const [x0, y0, x1, y1] = FRAME.map((v) => v / 100);
      const cut = (W: number, H: number) => [x0 * W, y0 * H, (x1 - x0) * W, (y1 - y0) * H] as const;
      const c = document.createElement('canvas');
      c.width = width;
      c.height = Math.round(((y1 - y0) * art.h * width) / ((x1 - x0) * art.w));
      const g = c.getContext('2d')!;
      g.imageSmoothingQuality = 'high';
      g.fillStyle = '#fff';
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(paintCanvas, ...cut(art.w, art.h), 0, 0, c.width, c.height);
      g.globalCompositeOperation = 'multiply'; // the lines on top of the colors, like in the planner
      g.drawImage(img, ...cut(img.naturalWidth, img.naturalHeight), 0, 0, c.width, c.height);
      g.globalCompositeOperation = 'destination-out'; // and no white page around the drawing
      g.drawImage(mask, ...cut(art.w, art.h), 0, 0, c.width, c.height);
      const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/png'));
      return blob ? URL.createObjectURL(blob) : null;
    });
    pictures.set(key, got);
  }
  return got;
}
