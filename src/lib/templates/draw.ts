// Print templates: palette cards, page palettes and blend cards, drawn as SVG.
// Ported from Carla's approved mockup (templates v2). Units are points (72 = 1 inch);
// every card sits on a shared cut grid of 2 × 2.625 in squares (144 × 189 pt).
import SHAPES from './shapes.json';

export type Mode = 'bw' | 'line' | 'fill' | 'both';
/** Black & white (with or without codes on the page). */
export const isBW = (m: Mode) => m === 'bw' || m === 'line';
export type FontKey = 'Gaegu' | 'Fredoka' | 'Mali';
export type PaperKey = 'letter' | '9x12';
export type Theme = 'cute' | 'witchy';
/** A color on a card: its marker code, hex and name; key = which stash color it is ('c:…' or 's:…'), when known.
 *  match: set when the color stands in for a planned color the chosen set doesn't have: how close it is. */
export interface TColor { code: string; hex: string; name: string; key?: string | null; match?: Match }
export type Match = 'twin' | 'close' | 'far';
/** What every drawing needs: print mode, code font, and which shape goes on swatch i. On screen (coloring
 *  sessions) also: `badges` (a dot on each stand-in color, see Match) and `paper` (colors as they look on it). */
export interface Ctx { mode: Mode; font: FontKey; assign: string[]; theme?: Theme; badges?: boolean; paper?: { paper: string; desat: number } | null }
interface Font { fam: string; w: number; it?: boolean }

interface ShapeLib {
  order: string[]; labels: Record<string, string>; paths: Record<string, string>;
  ink: Record<string, string>; fillp: Record<string, string>; shine: Record<string, string>;
  extra: Record<string, string>; evenodd: string[]; fromPics: string[];
}
export const SH = SHAPES as unknown as ShapeLib;
/** Carla's six approved shapes come first in the library. */
export const MY_SHAPES = SH.order.slice(0, 6);
export const DEFAULT_SET = ['flower', 'puffy', 'seashell', 'pinwheel', 'bear', 'bubble'];
export const WITCHY_SET = ['mushroom', 'moon', 'cat', 'star', 'crystal', 'potion'];
export const THEMES: Record<Theme, string> = { cute: 'Cute', witchy: 'Witchy' };

/** Every card keeps the marker code under each swatch, whatever the mode. So the modes only differ on a page
 *  palette, where "codes" are the little code tags on the page itself (fill and line = the page without them).
 *  Other cards get just MODES: there fill looks the same as both, and line the same as bw (see cardMode). */
export const MODES: Partial<Record<Mode, string>> = { bw: 'Black & white + codes', both: 'Filled + codes' };
export const PAGE_MODES: Record<Mode, string> = { bw: 'Black & white + codes', line: 'Black & white', fill: 'Filled', both: 'Filled + codes' };
export const MODE_TXT: Record<Mode, string> = { bw: 'B&W + codes', line: 'B&W', fill: 'Filled', both: 'Filled + codes' };
/** A mode as a card that isn't a page palette shows it: one of the MODES. */
export const cardMode = (m: Mode): Mode => (m === 'fill' ? 'both' : m === 'line' ? 'bw' : m);
export const FONTS: Record<FontKey, Font> = { Gaegu: { fam: 'Gaegu', w: 700 }, Fredoka: { fam: 'Fredoka', w: 600 }, Mali: { fam: 'Mali', w: 600 } };
const LABEL: Font = { fam: 'Quicksand', w: 500 }, NAMEF: Font = { fam: 'Quicksand', w: 600 }, NUMF: Font = { fam: 'Quicksand', w: 700 };
export const PAPERS: Record<PaperKey, { label: string; w: number; h: number }> = {
  letter: { label: 'Letter', w: 612, h: 792 },
  '9x12': { label: '9 × 12', w: 648, h: 864 },
};
/** Fonts the cards use; load them before measuring text. */
export const FONT_LOADS = ['400 20px "Instrument Serif"', 'italic 400 20px "Instrument Serif"', 'italic 600 20px "Cormorant Garamond"', '700 20px "Cormorant Garamond"', '700 20px Gaegu', '600 20px Fredoka', '600 20px Mali', '500 20px Quicksand', '600 20px Quicksand', '700 20px Quicksand'];

// ------------------------------------------------------------------ helpers
export const esc = (s: string) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
let cv: CanvasRenderingContext2D | null = null;
const measured = new Map<string, number>();
/** Width of a string at font size 1. */
export function ratio(str: string, f: Font): number {
  const k = `${f.fam}${f.w}${f.it ? 'i' : ''}|${str}`;
  let r = measured.get(k);
  if (r == null) {
    if (!cv && typeof document !== 'undefined') cv = document.createElement('canvas').getContext('2d');
    if (cv) { cv.font = `${f.it ? 'italic ' : ''}${f.w} 100px "${f.fam}"`; r = cv.measureText(str).width / 100; } else r = str.length * 0.55;
    measured.set(k, r);
  }
  return r;
}
/** Forget measurements (call once the fonts have loaded). */
export const clearMeasure = () => measured.clear();
const fit = (str: string, maxW: number, maxSize: number, f: Font) => Math.min(maxSize, maxW / Math.max(ratio(str, f), 0.01));
const n2 = (v: number) => +(+v).toFixed(2);
const hash = (s: string) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36) + s.length; };
interface TOpts { anchor?: string; fill?: string; extra?: string }
function T(x: number, y: number, str: string, size: number, f: Font = LABEL, { anchor = 'start', fill = '#000', extra = '' }: TOpts = {}) {
  return `<text x="${n2(x)}" y="${n2(y)}" font-family="${f.fam}" font-weight="${f.w}"${f.it ? ' font-style="italic"' : ''} font-size="${n2(size)}" text-anchor="${anchor}" fill="${fill}" ${extra}>${esc(str)}</text>`;
}
const dots = (x1: number, y1: number, x2: number, y2: number, w = 0.75) =>
  `<line x1="${n2(x1)}" y1="${n2(y1)}" x2="${n2(x2)}" y2="${n2(y2)}" stroke="#000" stroke-width="${w}" stroke-dasharray="0 2.1" stroke-linecap="round"/>`;
const rect = (x: number, y: number, w: number, h: number, r: number, sw = 0.8, fill = 'none') =>
  `<rect x="${n2(x)}" y="${n2(y)}" width="${n2(w)}" height="${n2(h)}" rx="${r}" fill="${fill}" stroke="#000" stroke-width="${sw}"/>`;
const labelLine = (x: number, y: number, label: string, xEnd: number, size: number) =>
  T(x, y, label, size) + dots(x + ratio(label, LABEL) * size + 4, y + 0.7, xEnd, y + 0.7);
/** The set footer, "Set: Ohuhu · Bobbie Goods 48": small and grey, shrunk to fit maxW ("Set:" goes first if it's tight). Returns its width too. */
function setFoot(x: number, y: number, name: string, maxW: number, anchor: 'start' | 'middle' | 'end' = 'end') {
  let str = 'Set: ' + name;
  if (maxW / ratio(str, LABEL) < 5) str = name;
  const size = Math.min(6, maxW / Math.max(ratio(str, LABEL), 0.01));
  return { svg: T(x, y, str, size, LABEL, { anchor, fill: '#555' }), w: ratio(str, LABEL) * size };
}
/** The bottom row of a card: a Notes line, with the set footer at the end of it when there is one. */
function notesRow(x: number, y: number, xEnd: number, foot?: string) {
  if (!foot) return labelLine(x, y, 'Notes', xEnd, 7);
  const f = setFoot(xEnd, y, foot, (xEnd - x) * 0.68);
  return labelLine(x, y, 'Notes', xEnd - f.w - 6, 7) + f.svg;
}
function wrapName(str: string, maxW: number, size: number, f = NAMEF): string[] {
  if (ratio(str, f) * size <= maxW) return [str];
  const words = str.split(' ');
  let a = words[0], i = 1;
  while (i < words.length && ratio(a + ' ' + words[i], f) * size <= maxW) a += ' ' + words[i++];
  return [a, words.slice(i).join(' ')].filter(Boolean);
}
function nameLines(str: string, maxW: number, size: number) { // wrap at one size; shrink only if a single word is wider than the space
  if (!str) return { lines: [] as string[], size };
  const lines = wrapName(str, maxW, size);
  return { lines, size: Math.min(size, ...lines.map((l) => maxW / ratio(l, NAMEF))) };
}
/** CIE Lab lightness, chroma and hue of a hex color. */
export function lab(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const x = (r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047, y = r * 0.2126 + g * 0.7152 + b * 0.0722, z = (r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const L = 116 * f(y) - 16, A = 500 * (f(x) - f(y)), B = 200 * (f(y) - f(z));
  return { L, C: Math.hypot(A, B), h: ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360 };
}

// ------------------------------------------------------------------ shapes: which shape goes on swatch i
export function assignShapes(set: string[], order: 'order' | 'random', seed: number, n = 64): string[] {
  const use = set.filter((k) => SH.paths[k] || SH.ink[k]);
  const pool = use.length ? use : ['flower'];
  if (order === 'order') return Array.from({ length: n }, (_, i) => pool[i % pool.length]);
  let s = seed * 9973 + pool.length * 31;
  const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    let pick = pool[Math.floor(rnd() * pool.length)];
    if (pool.length > 1) while (pick === out[i - 1]) pick = pool[Math.floor(rnd() * pool.length)];
    out.push(pick);
  }
  return out;
}
const STROKE = 1.4; // line width in shape units (a 24-unit box): thick and soft, like the Coco Wyo palettes
/** One shape in a 24-unit box. Shapes traced from Carla's pictures keep their black line exactly as drawn (a filled shape); color goes only inside. */
export function shapePaths(sh: string, fill: string, sw = STROKE, ink = '#000'): string {
  const shine = SH.shine?.[sh] && fill !== 'none' ? `<path d="${SH.shine[sh]}" fill="#fff" fill-opacity="0.6"/>` : '';
  if (SH.ink?.[sh]) {
    return (fill !== 'none' ? `<path d="${SH.fillp[sh]}" fill="${fill}"/>` : '') + shine + `<path d="${SH.ink[sh]}" fill="${ink}" fill-rule="evenodd"/>`;
  }
  return `<path d="${SH.paths[sh]}" fill="${fill}"${SH.evenodd?.includes(sh) ? ' fill-rule="evenodd"' : ''} stroke="${ink}" stroke-width="${(+sw).toFixed(3)}" stroke-linejoin="round" stroke-linecap="round"/>` +
    shine + (SH.extra?.[sh] ? `<path d="${SH.extra[sh]}" fill="${ink}"/>` : '');
}
/** Witchy theme: little ink details on top of some shapes (spots, a sleepy face, facets, a potion's surface). */
const WITCHY_DETAIL: Record<string, string> = {
  mushroom: '<circle cx="8" cy="7.5" r="1.3"/><circle cx="14.5" cy="5.2" r="1"/><circle cx="17.5" cy="9.5" r="1.4"/><circle cx="11.5" cy="10.5" r="0.8"/>',
  cat: '<path d="M7.6,13 q1.4,1.2 2.8,0 M13.6,13 q1.4,1.2 2.8,0" fill="none"/><path d="M11.3,15 h1.4 l-0.7,0.8 z"/>',
  crystal: '<path d="M6,7.2 H18 M10,7.2 L12,1.6 L14,7.2 M10,7.2 L11.2,22.4 M14,7.2 L12.8,22.4" fill="none" stroke-width="0.6"/>',
  potion: '<path d="M5.6,14.6 q3.2,-1.6 6.4,0 t6.4,0" fill="none" stroke-width="0.7"/><circle cx="9" cy="18" r="0.7" stroke="none"/><circle cx="14" cy="17.2" r="0.5" stroke="none"/>',
  moon: '<circle cx="9" cy="10" r="0.9" stroke="none"/><circle cx="7.4" cy="15" r="0.6" stroke="none"/>',
};
/** The dot colors match the Twin / Close / Stand-in pills. */
export const MATCH_FILL: Record<Match, string> = { twin: '#bdf2ee', close: '#ffeab3', far: '#ffd1de' };
export function swatch(cx: number, cy: number, size: number, color: TColor | null | undefined, idx: number, ctx: Ctx, mode: Mode = ctx.mode) {
  const sh = ctx.assign[idx % ctx.assign.length] ?? 'flower', k = size / 24, filled = !!color && !isBW(mode);
  const dot = ctx.badges && color?.match
    ? `<circle cx="${n2(cx + 9.5 * k)}" cy="${n2(cy - 9.5 * k)}" r="${n2(Math.max(2.6, 3.6 * k))}" fill="${MATCH_FILL[color.match]}" stroke="#000" stroke-width="${n2(Math.max(0.6, 0.8 * k))}"><title>${color.match === 'twin' ? 'Twin' : color.match === 'close' ? 'Close' : 'Stand-in'}</title></circle>`
    : '';
  const det = ctx.theme === 'witchy' && WITCHY_DETAIL[sh] ? `<g fill="#000" stroke="#000" stroke-width="0.8" stroke-linecap="round">${WITCHY_DETAIL[sh]}</g>` : '';
  return `<g transform="translate(${n2(cx - 12 * k)},${n2(cy - 12 * k)}) scale(${k.toFixed(4)})">${shapePaths(sh, filled ? color!.hex : 'none')}${det}</g>${dot}`;
}
/** A filled swatch with its code under it, for the "which shape goes where" preview. */
export const assignTile = (c: TColor, i: number, ctx: Ctx) =>
  `<svg width="62" height="74" viewBox="0 0 46 55" xmlns="http://www.w3.org/2000/svg">${swatch(23, 20, 34, c, i, ctx, 'fill')}${c.code ? T(23, 51, c.code, fit(c.code, 44, 9.5, FONTS[ctx.font]), FONTS[ctx.font], { anchor: 'middle' }) : ''}</svg>`;
/** The code (bold, cute font) with the name under it: on every card, in every mode. */
function codeName(x: number, cy: number, maxW: number, c: TColor, codeSize: number, nameSize: number, ctx: Ctx, anchor = 'start', top = false) {
  const f = FONTS[ctx.font];
  let s = '';
  const showCode = !!c.code;
  const nl = nameLines(c.name, maxW, nameSize);
  const cs = c.code ? fit(c.code, maxW, codeSize, f) : codeSize;
  const total = (showCode ? cs * 0.95 : 0) + nl.lines.length * nl.size * 1.15;
  let y = top ? cy : cy - total / 2;
  if (showCode) { y += cs * 0.8; s += T(x, y, c.code, cs, f, { anchor }); y += cs * 0.15; }
  nl.lines.forEach((ln) => { y += nl.size * 1.1; s += T(x, y, ln, nl.size, NAMEF, { anchor }); });
  return s;
}

// ------------------------------------------------------------------ palette cards: 6 to 24 colors
/** width, height (pt), columns, rows. All sizes use the same 144 × 189 cut squares. */
export const CARD_SIZES: Record<number, [number, number, number, number]> = {
  6: [144, 189, 2, 3], 8: [144, 189, 2, 4], 10: [144, 378, 2, 5], 12: [144, 378, 2, 6], 16: [144, 378, 2, 8], 20: [288, 378, 4, 5], 24: [288, 378, 4, 6],
};
export const SIZES = Object.keys(CARD_SIZES).map(Number);
export const PER_SHEET: Record<number, string> = { 6: '16 a sheet', 8: '16 a sheet', 10: '8 a sheet', 12: '8 a sheet', 16: '8 a sheet', 20: '4 a sheet', 24: '4 a sheet' };
export const sizeFor = (n: number) => SIZES.find((k) => k >= n) ?? 24;
export const inchOf = (v: number) => (v / 72).toFixed(3).replace(/0+$/, '').replace(/\.$/, '');

/** slot.foot: the set every color comes from, for the footer. */
export function paletteCard(size: number, slot: { title: string; colors: (TColor | null)[]; foot?: string } | null, ctx: Ctx): string {
  if (ctx.theme === 'witchy') return witchyCard(size, slot, ctx);
  const [w, h, cols, rows] = CARD_SIZES[size];
  let s = '';
  const f = FONTS[ctx.font];
  if (slot) {
    const lx = 11 + ratio('Palette', LABEL) * 7.8 + 5;
    s += T(11, 20.6, 'Palette', 7.8) + dots(lx - 1, 21.3, w - 11, 21.3);
    s += T(lx + 1, 19.4, slot.title, fit(slot.title, w - 13 - lx, 11.5, f), f);
  } else s += labelLine(11, 20.6, 'Palette', w - 11, 7.8);
  s += labelLine(11, 36, 'Page', w / 2 - 6, 7) + labelLine(w / 2 + 2, 36, 'Date', w - 11, 7);
  const top = 46, bottom = h - 24, pitchY = (bottom - top) / rows, colW = (w - 22) / cols;
  const under = pitchY >= 48; // roomy rows: shape on top, code + name under it
  const sz = under ? Math.min(pitchY - 24, 38, colW - 18) : Math.min(pitchY - 5, 34, colW * 0.44);
  for (let j = 0; j < cols * rows; j++) {
    const col = Math.floor(j / rows), row = j % rows; // fill down the first column, then the next
    const x0 = 11 + col * colW, c = slot?.colors[j];
    if (under) {
      const cx = x0 + colW / 2, y0 = top + pitchY * row + 1, cy = y0 + sz / 2;
      s += swatch(cx, cy, sz, c, j, ctx);
      if (c) s += codeName(cx, y0 + sz + 2.5, colW - 6, c, 9, 5.6, ctx, 'middle', true);
      else s += dots(cx - colW * 0.32, y0 + sz + 10, cx + colW * 0.32, y0 + sz + 10);
      continue;
    }
    const cy = top + pitchY * (row + 0.5);
    s += swatch(x0 + sz / 2 + 1, cy, sz, c, j, ctx);
    const tx = x0 + sz + 5;
    if (c) s += codeName(tx, cy, colW - sz - 8, c, Math.min(9, pitchY * 0.3), Math.min(6, 4.6 + pitchY * 0.03), ctx);
    else s += dots(tx, cy + 4.6, x0 + colW - 4, cy + 4.6);
  }
  return s + notesRow(11, h - 11, w - 11, slot?.foot);
}

// ------------------------------------------------------------------ witchy palette cards
const DISP: Font = { fam: 'Instrument Serif', w: 400, it: true }, SERIF: Font = { fam: 'Cormorant Garamond', w: 600, it: true }, CAPS: Font = { fam: 'Cormorant Garamond', w: 700 };
/** A four-point sparkle. */
const sparkle = (x: number, y: number, r: number) => {
  const q = r * 0.18;
  return `<path d="M${n2(x)},${n2(y - r)} Q${n2(x + q)},${n2(y - q)} ${n2(x + r)},${n2(y)} Q${n2(x + q)},${n2(y + q)} ${n2(x)},${n2(y + r)} Q${n2(x - q)},${n2(y + q)} ${n2(x - r)},${n2(y)} Q${n2(x - q)},${n2(y - q)} ${n2(x)},${n2(y - r)} Z" fill="#000"/>`;
};
/** Vintage frame: a double rule with notched (ticket) corners and a sparkle on each corner. */
function witchyFrame(w: number, h: number) {
  const r = 6, edge = (a: number) => `M${a + r},${a} H${w - a - r} A${r},${r} 0 0 0 ${w - a},${a + r} V${h - a - r} A${r},${r} 0 0 0 ${w - a - r},${h - a} H${a + r} A${r},${r} 0 0 0 ${a},${h - a - r} V${a + r} A${r},${r} 0 0 0 ${a + r},${a} Z`;
  return `<path d="${edge(4.5)}" fill="none" stroke="#000" stroke-width="0.95"/><path d="${edge(7)}" fill="none" stroke="#000" stroke-width="0.35"/>` +
    [[4.5, 4.5], [w - 4.5, 4.5], [4.5, h - 4.5], [w - 4.5, h - 4.5]].map(([x, y]) => sparkle(x, y, 2.6)).join('');
}
const serifLine = (x: number, y: number, label: string, xEnd: number, size: number) =>
  T(x, y, label, size, SERIF) + dots(x + ratio(label, SERIF) * size + 4, y + 0.6, xEnd, y + 0.6);
function witchyCard(size: number, slot: { title: string; colors: (TColor | null)[]; foot?: string } | null, ctx: Ctx): string {
  const [w, h, cols, rows] = CARD_SIZES[size], f = FONTS[ctx.font], cx = w / 2;
  const cap = 'P\u2009A\u2009L\u2009E\u2009T\u2009T\u2009E', capW = ratio(cap, CAPS) * 4.8;
  let s = witchyFrame(w, h) + T(cx, 19.5, cap, 4.8, CAPS, { anchor: 'middle' }) + sparkle(cx - capW / 2 - 4, 17.9, 1.6) + sparkle(cx + capW / 2 + 4, 17.9, 1.6);
  if (slot) s += T(cx, 34, slot.title, fit(slot.title, w - 26, w > 150 ? 18 : 15, DISP), DISP, { anchor: 'middle' });
  else s += dots(18, 34, w - 18, 34);
  s += serifLine(12.5, 47, 'Page', cx - 5, 6.4) + serifLine(cx + 1, 47, 'Date', w - 12.5, 6.4);
  const top = 53, bottom = h - 20, pitchY = (bottom - top) / rows, colW = (w - 24) / cols;
  const under = pitchY >= 48; // roomy rows: shape on top, code + name under it
  const sz = under ? Math.min(pitchY - 24, 36, colW - 18) : Math.min(pitchY - 8, 28, colW * 0.42);
  for (let j = 0; j < cols * rows; j++) {
    const col = Math.floor(j / rows), row = j % rows; // fill down the first column, then the next
    const x0 = 12 + col * colW, c = slot?.colors[j];
    if (under) {
      const X = x0 + colW / 2, y0 = top + pitchY * row + 1;
      s += swatch(X, y0 + sz / 2, sz, c, j, ctx);
      if (c) {
        if (c.code) s += T(X, y0 + sz + 10, c.code, fit(c.code, colW - 6, 9, f), f, { anchor: 'middle' });
        if (c.name) s += T(X, y0 + sz + (c.code ? 16.5 : 10), c.name, fit(c.name, colW - 6, 6, SERIF), SERIF, { anchor: 'middle' });
      } else s += dots(X - colW * 0.32, y0 + sz + 10, X + colW * 0.32, y0 + sz + 10);
      continue;
    }
    const cy = top + pitchY * (row + 0.5), tx = x0 + sz + 6, room = colW - sz - 8;
    s += swatch(x0 + sz / 2 + 2, cy, sz, c, j, ctx);
    if (c) {
      if (c.code) s += T(tx, cy + (c.name ? 1 : 3), c.code, fit(c.code, room, 9, f), f);
      if (c.name) s += T(tx, cy + (c.code ? 8 : 3), c.name, fit(c.name, room, 5.8, SERIF), SERIF);
    } else s += dots(tx, cy + 4.6, x0 + colW - 4, cy + 4.6);
  }
  const fw = slot?.foot ? Math.min(ratio('Set: ' + slot.foot, SERIF) * 5, (w - 25) * 0.6) : 0;
  s += serifLine(12.5, h - 12, 'Notes', w - 12.5 - (fw ? fw + 6 : 0), 6.4);
  if (slot?.foot) s += T(w - 12.5, h - 12, 'Set: ' + slot.foot, fit('Set: ' + slot.foot, fw, 5, SERIF), SERIF, { anchor: 'end', fill: '#555' });
  return s;
}

// ------------------------------------------------------------------ page palette: the planned page with its pins, and its colors (4 × 5.25 in)
/** dots: a blend's pin (code is then the blend's name): the colors its area uses, light to dark */
export interface PagePin { x: number; y: number; code: string; hex: string; dots?: string[] }
/** A blend on the page: its colors stay together on the card, outlined, under its name. */
export interface PageGroup { name: string; colors: TColor[] }
export interface PageSlot {
  title: string; label: string; colors: TColor[]; pins: PagePin[];
  /** the page's blends, after its colors */
  groups?: PageGroup[];
  /** the set every color comes from, for the footer */
  foot?: string;
  /** line art (B&W) and the page with its fills (Filled); null while loading */
  lineUrl: string | null; fillUrl: string | null; aspect: number;
  /** fill the rest of a partial last row with empty spots, to write in extra colors */
  pad?: boolean;
}
/** A spot under the page: a color, an empty spot that moves a blend on to the next row (skip), or one of blend g's colors. */
interface Cell { c: TColor | null; skip?: boolean; g?: number }
/** The page's colors, then each blend's colors together; a blend that fits on a row starts a new row rather than split. */
function pageCells(colors: TColor[], groups: PageGroup[], perRow: number): Cell[] {
  const cells: Cell[] = colors.map((c) => ({ c }));
  groups.forEach((g, gi) => {
    const col = cells.length % perRow;
    if (col && g.colors.length <= perRow && col + g.colors.length > perRow) while (cells.length % perRow) cells.push({ c: null, skip: true });
    for (const c of g.colors) cells.push({ c, g: gi });
  });
  return cells;
}
/** Spots this big (pt) or bigger are easy to color in and to read; smaller, and the card tries another layout. */
const GOOD_SPOT = 17.9;
interface PageLayout { perRow: number; artH: number; cells: Cell[]; rows: number; colW: number; pitchY: number; sz: number }
/** How the colors sit under the page. Most pages keep the usual card: the page at full size and 8 spots a row.
 *  When the spots would come out too small (lots of colors, or blends that need rows of their own), the card
 *  tries 10, then 12 spots a row, then a slightly shorter page with more room for rows, and keeps the first
 *  layout with good-sized spots that doesn't break a blend over two rows (if none does, the biggest spots). */
function pageLayout(slot: PageSlot, w: number, h: number, perRow: number, artH: number, boxTop: number): PageLayout {
  const groups = slot.groups ?? [], footH = slot.foot ? 12 : 0, longest = Math.max(0, ...groups.map((g) => g.colors.length));
  const one = (perRow: number, artH: number) => {
    const cells = pageCells(slot.colors, groups, perRow), rows = Math.max(1, Math.ceil(cells.length / perRow)), colW = (w - 24) / perRow;
    const pitchY = (h - (boxTop + artH + 8) - 6 - footH) / rows;
    // a row with a blend needs a little more height, for its outline and name
    const sz = Math.min(28, pitchY - (groups.length ? 22 : 16), colW - 4);
    // (a broken blend counts as a point smaller, so of two layouts with the same spots, the unbroken one wins)
    return { lay: { perRow, artH, cells, rows, colW, pitchY, sz }, ok: sz >= GOOD_SPOT && longest <= perRow, score: sz - (longest > perRow ? 1 : 0) };
  };
  const tries = [0, 24, 48, 72].flatMap((less) => [0, 2, 4].map((more) => one(perRow + more, artH - less)));
  return (tries.find((t) => t.ok) ?? tries.reduce((b, t) => (t.score > b.score + 0.5 ? t : b))).lay;
}
export function pagePalette(slot: PageSlot, ctx: Ctx, { w = 288, h = 378, perRow: perRow0 = 8, artH: artH0 = 240 } = {}): string {
  let s = '';
  const f = FONTS[ctx.font], mode = ctx.mode;
  const bw = Math.min(ratio(slot.label, LABEL) * 5.6, w * 0.45);
  const lx = 12 + ratio('Palette', LABEL) * 7.8 + 5;
  s += T(12, 19, 'Palette', 7.8) + dots(lx - 1, 19.7, w - 12 - bw - 6, 19.7);
  s += T(lx + 1, 17.8, slot.title, fit(slot.title, w - 12 - bw - 8 - lx, 11, f), f) + T(w - 12, 19, slot.label, Math.min(5.6, (w * 0.45) / Math.max(ratio(slot.label, LABEL), 0.01)), LABEL, { anchor: 'end' });
  const boxW = w - 24, boxTop = 27;
  const lay = pageLayout(slot, w, h, perRow0, artH0, boxTop), { perRow, artH } = lay;
  // the page fits a box (w - 24) wide and artH tall, centered
  let aw = artH * slot.aspect, ah = artH;
  if (aw > boxW) { aw = boxW; ah = boxW / slot.aspect; }
  const ax = (w - aw) / 2, ay = boxTop + (artH - ah) / 2;
  const url = isBW(mode) ? slot.lineUrl : slot.fillUrl;
  if (url) s += `<image href="${esc(url)}" x="${n2(ax)}" y="${n2(ay)}" width="${n2(aw)}" height="${n2(ah)}" preserveAspectRatio="xMidYMid meet"/>`;
  else s += `<rect x="${n2(ax)}" y="${n2(ay)}" width="${n2(aw)}" height="${n2(ah)}" rx="6" fill="#faf8fd" stroke="#d6cfe3" stroke-width="1" stroke-dasharray="5 4"/>` + T(w / 2, ay + ah / 2, 'loading the page…', 9, LABEL, { anchor: 'middle', fill: '#9e94ad' });
  if (mode !== 'fill' && mode !== 'line' && url) { // the planner's pins, as little code tags on the page
    const ps = 5;
    for (const p of slot.pins) {
      if (!p.code || p.x < 0) continue; // a legend-only color (a shadow kept next to its color) has no spot on the page
      const th = ps + 1.8, px = ax + (p.x / 100) * aw, py = ay + (p.y / 100) * ah;
      if (p.dots?.length) {
        // a blend: its name, then a dot of each color (past 6 colors, one little bar instead, so the tag stays short),
        // in an edge that runs light to dark. Near the card's sides it slides inward so it isn't cut off.
        const k = p.dots.length, nw = ratio(p.code, f) * ps, dr = ps * 0.34, bar = k > 6;
        const runW = (bar ? 6 : k) * (dr * 2 + 0.8) - 0.8, tw = 1.7 + nw + 0.8 + runW + 1.9;
        const x0 = Math.max(4, Math.min(px - tw / 2, w - 4 - tw)), rx = x0 + 1.7 + nw + 0.8;
        let grad = '';
        if (mode !== 'bw' && k > 1) {
          const stops = p.dots.map((d, i) => `<stop offset="${(i / (k - 1)).toFixed(3)}" stop-color="${d}"/>`).join(''), id = 'pb' + hash(stops);
          s += `<defs><linearGradient id="${id}" x1="0" x2="1">${stops}</linearGradient></defs>`;
          grad = `url(#${id})`;
        }
        s += `<rect x="${n2(x0)}" y="${n2(py - th / 2)}" width="${n2(tw)}" height="${n2(th)}" rx="${n2(th / 2)}" fill="#fff" stroke="${mode === 'bw' ? '#000' : grad || p.dots[0]}" stroke-width="${mode === 'bw' ? 0.45 : 0.9}"/>`;
        s += T(x0 + 1.7, py + 0.1, p.code, ps, f, { extra: 'dominant-baseline="central"' });
        // in black & white the dots (or bar) are left white, to color in
        if (bar) s += `<rect x="${n2(rx)}" y="${n2(py - dr)}" width="${n2(runW)}" height="${n2(dr * 2)}" rx="${n2(dr)}" fill="${mode === 'bw' ? '#fff' : grad || p.dots[0]}" stroke="#000" stroke-width="0.3"/>`;
        else p.dots.forEach((d, i) => { s += `<circle cx="${n2(rx + dr + i * (dr * 2 + 0.8))}" cy="${n2(py)}" r="${n2(dr)}" fill="${mode === 'bw' ? '#fff' : d}" stroke="#000" stroke-width="0.3"/>`; });
        continue;
      }
      const tw = ratio(p.code, f) * ps + 3.4;
      s += `<rect x="${n2(px - tw / 2)}" y="${n2(py - th / 2)}" width="${n2(tw)}" height="${n2(th)}" rx="${n2(th / 2)}" fill="#fff" stroke="${mode === 'bw' ? '#000' : p.hex}" stroke-width="${mode === 'bw' ? 0.45 : 0.9}"/>`;
      s += T(px, py + 0.1, p.code, ps, f, { anchor: 'middle', extra: 'dominant-baseline="central"' });
    }
  }
  if (slot.foot) s += setFoot(w / 2, h - 9, slot.foot, w - 24, 'middle').svg;
  // the colors, then each blend's colors together
  const groups = slot.groups ?? [], { cells, rows, colW, pitchY } = lay, n = cells.length;
  if (!n) return s;
  const top = boxTop + artH + 8, sz = Math.max(8, lay.sz);
  const total = slot.pad ? rows * perRow : n;
  const inRow = (r: number) => { let m = Math.min(perRow, total - r * perRow); while (m > 0 && cells[r * perRow + m - 1]?.skip) m--; return m; };
  const cxOf = (j: number) => w / 2 + ((j % perRow) - (inRow(Math.floor(j / perRow)) - 1) / 2) * colW;
  const cyOf = (r: number) => top + pitchY * r + sz / 2 + 2;
  // each blend: an outline around its colors (one on each row it's on), with its name and a little gradient bar in the top edge
  const segs: { gi: number; r: number; xa: number; xb: number; first: boolean }[] = [];
  groups.forEach((_, gi) => {
    const rowsOf = new Map<number, number[]>();
    cells.forEach((c, j) => { if (c.g === gi) { const r = Math.floor(j / perRow); rowsOf.set(r, [...(rowsOf.get(r) ?? []), j]); } });
    [...rowsOf].forEach(([r, js], k) => segs.push({ gi, r, xa: cxOf(js[0]) - colW / 2 + 1.5, xb: cxOf(js[js.length - 1]) + colW / 2 - 1.5, first: k === 0 }));
  });
  for (const sg of segs) {
    const g = groups[sg.gi], { xa, xb } = sg, cy = cyOf(sg.r);
    const ya = cy - sz / 2 - 4.5, yb = cy + sz / 2 + 11;
    s += rect(xa, ya, xb - xa, yb - ya, 5, 0.6);
    // a short blend's name may run on past its outline, up to the next blend on the row (or the card's edge);
    // a name that still doesn't fit is shortened
    const room = segs.reduce((m, o) => (o.r === sg.r && o.xa > xa ? Math.min(m, o.xa) : m), w - 8) - 3 - (xa + 6);
    let name = g.name, ns = Math.min(5.6, room / Math.max(ratio(name, NAMEF), 0.01));
    if (ns < 4.2) {
      ns = 4.2;
      while (name.length > 1 && ratio(name + '…', NAMEF) * ns > room) name = name.slice(0, -1).trimEnd();
      name += '…';
    }
    const nw = ratio(name, NAMEF) * ns;
    // the gradient bar, on the blend's first row when it fits inside the outline after the name
    const barW = sg.first ? Math.min(22, xb - (xa + 6 + nw + 3) - 4) : 0, hasBar = barW >= 6;
    s += `<rect x="${n2(xa + 4)}" y="${n2(ya - ns * 0.62)}" width="${n2(nw + 4 + (hasBar ? barW + 3 : 0))}" height="${n2(ns * 1.24)}" fill="#fff"/>`;
    s += T(xa + 6, ya + 0.1, name, ns, NAMEF, { extra: 'dominant-baseline="central"' });
    if (hasBar) {
      const hexes = g.colors.map((c) => c.hex), stops = hexes.map((hx, i) => `<stop offset="${(hexes.length === 1 ? 0 : i / (hexes.length - 1)).toFixed(3)}" stop-color="${hx}"/>`).join('');
      const id = 'pg' + hash(stops);
      if (!isBW(mode)) s += `<defs><linearGradient id="${id}" x1="0" x2="1">${stops}</linearGradient></defs>`;
      s += rect(xa + 6 + nw + 3, ya - 1.7, barW, 3.4, 1.7, 0.45, isBW(mode) ? 'none' : `url(#${id})`);
    }
  }
  for (let j = 0; j < total; j++) {
    if (cells[j]?.skip) continue;
    const cx = cxOf(j), cy = cyOf(Math.floor(j / perRow)), c = cells[j]?.c;
    s += swatch(cx, cy, sz, c ?? null, j, ctx);
    if (!c) s += dots(cx - colW * 0.32, cy + sz / 2 + 8, cx + colW * 0.32, cy + sz / 2 + 8);
    else if (c.code) s += T(cx, cy + sz / 2 + 8, c.code, fit(c.code, colW - 2, 7, f), f, { anchor: 'middle' });
  }
  return s;
}

/** How many spots a blank page palette can have. */
export const PAGE_SPOTS: [number, number] = [4, 32];
/** A blank page palette: lines for the palette and the page, a box to draw the page in (or stick a printout on), and n empty spots with a line for each code. */
export function blankPage(n: number, ctx: Ctx, { w = 288, h = 378, perRow = 8, artH = 240 } = {}): string {
  let s = labelLine(12, 19, 'Palette', w * 0.62, 7.8) + labelLine(w * 0.62 + 10, 19, 'Page', w - 12, 7.8);
  s += rect(12, 27, w - 24, artH, 6, 0.8);
  const rows = Math.ceil(n / perRow), colW = (w - 24) / perRow, top = 27 + artH + 8, pitchY = (h - top - 6) / rows;
  const sz = Math.max(8, Math.min(26, pitchY - 14, colW - 6));
  for (let j = 0; j < n; j++) {
    const r = Math.floor(j / perRow), i = j % perRow, inRow = Math.min(perRow, n - r * perRow);
    const cx = w / 2 + (i - (inRow - 1) / 2) * colW, cy = top + pitchY * r + sz / 2 + 2;
    s += swatch(cx, cy, sz, null, j, ctx) + dots(cx - colW * 0.36, cy + sz / 2 + 7, cx + colW * 0.36, cy + sz / 2 + 7);
  }
  return s;
}

// ------------------------------------------------------------------ blend cards: 2 to 12 colors, light to dark
// Always one tall spot (2 × 5.25 in); past 6 colors the spots get a little smaller.
// Spots without a color stay empty, for in-between shades added by hand.
export const BLEND_MIN = 2, BLEND_MAX = 12;
export interface BlendGroup { title: string; colors: (TColor & { L: number })[]; offset: number; pal: string }
export const blendN = (g: BlendGroup) => Math.max(BLEND_MIN, Math.min(BLEND_MAX, g.colors.length));
/** A family's colors spread over n spots, lightest first. */
export function blendSpots(g: BlendGroup, n: number): (TColor | null)[] {
  const k = g.colors.length, out: (TColor | null)[] = Array(n).fill(null);
  if (k >= n) for (let i = 0; i < n; i++) out[i] = g.colors[Math.round((i * (k - 1)) / (n - 1))];
  else if (k === 1) out[0] = g.colors[0];
  else g.colors.forEach((c, i) => (out[Math.round((i * (n - 1)) / (k - 1))] = c));
  return out;
}
/** How a blend card's spots sit: up to 3 across while there's room, then 4 across and a little smaller. bottom: where the last row ends. */
function blendGrid(n: number) {
  const cols = n <= 3 ? n : n === 4 ? 2 : n <= 6 || n === 9 ? 3 : 4, small = cols === 4;
  const colW = small ? 30 : 40, sz = small ? 20 : 24, below = small ? 21 : 24, pitch = sz + below + 6, cy0 = 80 + sz / 2;
  return { cols, small, colW, sz, pitch, cy0, bottom: cy0 + (Math.ceil(n / cols) - 1) * pitch + sz / 2 + below };
}
/** The height of a compact blend card (144 wide). */
export const compactBlendH = (n: number) => blendGrid(Math.max(1, n)).bottom + 14;
/** slot.pal: a small label at the bottom (the palette, or the blend's card label); slot.foot: the set every color comes from, which takes its place.
 *  compact (coloring sessions): ends right under the colors, with just the set: no swatching box, no number line. */
export function blendCard(slot: { title: string; spots: (TColor | null)[]; pal: string; offset: number; foot?: string } | null, n: number, ctx: Ctx, compact = false): string {
  let s = '';
  const f = FONTS[ctx.font], spots = slot?.spots ?? Array<TColor | null>(n).fill(null);
  n = spots.length;
  if (slot) {
    const lx = 36 + ratio('Blend', LABEL) * 7.8 + 5;
    s += T(36, 20.6, 'Blend', 7.8) + dots(lx - 1, 21.3, 133, 21.3) + T(lx + 1, 19.4, slot.title, fit(slot.title, 133 - lx - 2, 10.5, f), f);
  } else s += labelLine(36, 20.6, 'Blend', 133, 7.8);
  const lw = ratio('Light', LABEL) * 6.6, dw = ratio('Dark', LABEL) * 6.6, ay = 39 - 6.6 * 0.33;
  s += T(12, 39, 'Light', 6.6) + T(132, 39, 'Dark', 6.6, LABEL, { anchor: 'end' });
  s += `<path d="M${n2(12 + lw + 3.5)},${n2(ay)} H${n2(132 - dw - 3.5)} M${n2(132 - dw - 6.1)},${n2(ay - 1.7)} L${n2(132 - dw - 3.5)},${n2(ay)} L${n2(132 - dw - 6.1)},${n2(ay + 1.7)}" fill="none" stroke="#000" stroke-width="0.45" stroke-linecap="round"/>`;
  // the gradient bar: each color sits where its spot is, so empty spots leave room in the blend
  const stops = spots.map((c, i) => c && `<stop offset="${(n === 1 ? 0 : i / (n - 1)).toFixed(3)}" stop-color="${c.hex}"/>`).filter(Boolean) as string[];
  if (slot && !isBW(ctx.mode) && stops.length) {
    // same colors → same id, so identical bars on one page can safely share it
    const id = 'tg' + hash(stops.join(''));
    s += `<defs><linearGradient id="${id}" x1="0" x2="1">${stops.join('')}</linearGradient></defs>` + rect(12, 45, 120, 17, 8.5, 0.8, `url(#${id})`);
  } else s += rect(12, 45, 120, 17, 8.5);
  let d = 'M46,71';
  const seg = 52 / 8;
  for (let i = 0; i < 8; i++) d += ` Q${n2(46 + seg * (i + 0.5))},${i % 2 ? 73.4 : 68.6} ${n2(46 + seg * (i + 1))},71`;
  s += `<path d="${d}" fill="none" stroke="#000" stroke-width="0.6" stroke-linecap="round"/>`;
  // the numbered spots
  const { cols, small, colW, sz, pitch, cy0, bottom } = blendGrid(n);
  spots.forEach((c, j) => {
    const r = Math.floor(j / cols), i = j % cols, inRow = Math.min(cols, n - r * cols);
    const cx = 72 + (i - (inRow - 1) / 2) * colW, cy = cy0 + r * pitch;
    s += swatch(cx, cy, sz, c, j + (slot?.offset ?? 0), ctx) + T(cx - sz / 2 - 2.3, cy - sz / 4, String(j + 1), small ? 6.2 : 7.2, NUMF, { anchor: 'end' });
    if (c) s += codeName(cx, cy + sz / 2 + 2.5, colW - 2, c, small ? 6.6 : 7.4, small ? 4.7 : 5.2, ctx, 'middle', true);
    else s += dots(cx - colW / 2 + 4, cy + sz / 2 + 10, cx + colW / 2 - 4, cy + sz / 2 + 10);
  });
  if (compact) return s + (slot?.foot ? setFoot(132, bottom + 8, slot.foot, 120).svg : '');
  const boxTop = bottom + 8;
  // the number line, and the set (or the palette) at the end of it; a set footer gets a little more room
  s += rect(12, boxTop, 120, 341 - boxTop, 3) + labelLine(12, 361, 'No.', slot?.foot ? 46 : 58, 7.4);
  if (slot?.foot) s += setFoot(132, 361, slot.foot, 80).svg;
  else if (slot) s += T(132, 361, slot.pal, Math.min(6, 66 / Math.max(ratio(slot.pal, LABEL), 0.01)), LABEL, { anchor: 'end', fill: '#555' });
  return s;
}
const BANDS: [string, (h: number) => boolean][] = [
  ['Pinks & reds', (h) => h >= 330 || h < 35], ['Peaches & browns', (h) => h < 75], ['Yellows', (h) => h < 100],
  ['Greens', (h) => h < 170], ['Blues', (h) => h < 260], ['Purples', () => true],
];
/** A palette's colors in families (pinks, greens, greys…), each sorted light to dark. */
export function blendGroups(pal: { name: string; colors: TColor[] }): BlendGroup[] {
  const groups = new Map<string, (TColor & { L: number })[]>();
  pal.colors.forEach((c) => {
    const { L, C, h } = lab(c.hex);
    const name = C < 8 ? 'Greys' : BANDS.find(([, t]) => t(h))![0];
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name)!.push({ ...c, L });
  });
  return [...groups].map(([title, list], gi) => ({ title, colors: list.sort((a, b) => b.L - a.L), offset: gi * 5, pal: pal.name }));
}

// ------------------------------------------------------------------ sheets
export const svgCard = (w: number, h: number, body: string, scale: number, cls = 'tp-paper') =>
  `<svg class="${cls}" xmlns="http://www.w3.org/2000/svg" viewBox="-3 -3 ${w + 6} ${h + 6}" width="${n2((w + 6) * scale)}">${body}</svg>`;
function cutGrid(gx: number, gy: number, cw: number, ch: number, cols: number, rows: number) {
  let s = '';
  const GW = cols * cw, GH = rows * ch;
  for (let i = 0; i <= cols; i++) {
    const x = gx + i * cw, t = Math.min(gy - 6, 9);
    s += `<line x1="${x}" y1="${gy - 3 - t}" x2="${x}" y2="${gy - 3}" stroke="#000" stroke-width="0.4"/><line x1="${x}" y1="${gy + GH + 3}" x2="${x}" y2="${gy + GH + 3 + t}" stroke="#000" stroke-width="0.4"/>`;
  }
  for (let j = 0; j <= rows; j++) {
    const y = gy + j * ch, t = Math.min(gx - 6, 14);
    s += `<line x1="${gx - 3 - t}" y1="${y}" x2="${gx - 3}" y2="${y}" stroke="#000" stroke-width="0.4"/><line x1="${gx + GW + 3}" y1="${y}" x2="${gx + GW + 3 + t}" y2="${y}" stroke="#000" stroke-width="0.4"/>`;
  }
  return s;
}
const greyBox = (x: number, y: number, w: number, h: number) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="#9e9e9e" stroke-width="0.35"/>`;
/** The sheet's 4 × 4 grid of cut squares, centered on the paper. */
export const gridOrigin = (paper: PaperKey) => { const { w, h } = PAPERS[paper]; return { pw: w, ph: h, gx: (w - 576) / 2, gy: (h - 756) / 2 }; };
export interface Placed { body: string; span: [number, number]; c: number; r: number }
/** One printed sheet: the cards where they sit, blank cards (or "free" marks) in the gaps, and cut marks.
 *  fill: what goes in the empty squares (see gapCards); null leaves them empty, with a "free" mark when showFree. */
export function sheetSVG(list: Placed[], paper: PaperKey, ctx: Ctx, fill: GapFill | null, showFree = false, cls = 'tp-paper'): string {
  const { pw, ph, gx, gy } = gridOrigin(paper);
  const g: boolean[][] = Array.from({ length: 4 }, () => Array(4).fill(false));
  let s = '';
  for (const { body, span, c, r } of list) {
    for (let i = 0; i < span[0]; i++) for (let j = 0; j < span[1]; j++) if (g[r + j]) g[r + j][c + i] = true;
    const x = gx + c * 144, y = gy + r * 189;
    s += `<g transform="translate(${x},${y})">${body}</g>` + greyBox(x, y, span[0] * 144, span[1] * 189);
  }
  if (fill) for (const { body, span, c, r } of gapCards(g.map((row) => row.map((v) => !v)), fill, ctx)) {
    const x = gx + c * 144, y = gy + r * 189;
    s += `<g transform="translate(${x},${y})">${body}</g>` + greyBox(x, y, span[0] * 144, span[1] * 189);
  } else if (showFree) for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) if (!g[r][c]) {
    const x = gx + c * 144, y = gy + r * 189;
    s += `<rect x="${x + 6}" y="${y + 6}" width="132" height="177" rx="10" fill="#faf8fd" stroke="#d6cfe3" stroke-width="1.4" stroke-dasharray="6 5"/>` + T(x + 72, y + 100, 'free', 15, LABEL, { anchor: 'middle', fill: '#bdb4cc' });
  }
  s += cutGrid(gx, gy, 144, 189, 4, 4);
  return `<svg class="${cls}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${pw} ${ph}" style="aspect-ratio:${pw}/${ph}">${s}</svg>`;
}
/** A small picture of one card. */
export function thumbSVG(body: string, span: [number, number], h = 46): string {
  const w = span[0] * 144, hh = span[1] * 189;
  return `<svg class="tp-th" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${hh}" height="${h}" width="${n2((h * w) / hh)}">${body}<rect width="${w}" height="${hh}" fill="none" stroke="#9e9e9e" stroke-width="3"/></svg>`;
}

// ------------------------------------------------------------------ pattern cards: a made pattern (or a picture of one), with its colors
/** What a made pattern needs to be drawn (the Patterns page's spec fits this). */
export interface PatSpec { motif: string; layout: string; size: number; gap: number; turn: number; bg: { hex: string } | null; cols: { hex: string }[] }
export const PATTERN_SIMPLE = ['dots', 'stripes', 'gingham', 'plaid', 'zigzag', 'waves', 'scales'];
/**
 * The pattern in a W × H box (1 unit = 1/72 in, the same as on the card); bw = outlines only, to color in.
 * Ids come from the content (prefix "tg", like the blend bars), so a copy for the printer can rename them.
 */
export function patternArt(sp: PatSpec, W: number, H: number, bw: boolean): string {
  const cols = sp.cols.filter(Boolean), N = Math.max(1, cols.length), fillOf = (i: number) => (bw ? 'none' : cols[i % N]?.hex ?? '#ddd');
  const s = Math.max(2, sp.size), g = Math.max(0, sp.gap), M = sp.motif, cx = W / 2, cy = H / 2, R = Math.hypot(W, H) / 2 + s * 2;
  const ln = (w = 0.8) => ` stroke="#000" stroke-width="${w}"`;
  const turn = (body: string) => `<g transform="rotate(${n2(sp.turn)} ${n2(cx)} ${n2(cy)})">${body}</g>`;
  let o = '';
  if (M === 'stripes') {
    for (let x = cx - R, i = 0; x < cx + R; x += s + g, i++) o += `<rect x="${n2(x)}" y="${n2(cy - R)}" width="${n2(s)}" height="${n2(2 * R)}" fill="${fillOf(i)}"${bw ? ln() : ''}/>`;
    return turn(o);
  }
  if (M === 'gingham') {
    const p = s + Math.max(g, 1), a = bw ? 1 : 0.55, fv = fillOf(0), fh = fillOf(N > 1 ? 1 : 0);
    for (let x = cx - R; x < cx + R; x += p) o += `<rect x="${n2(x)}" y="${n2(cy - R)}" width="${n2(s)}" height="${n2(2 * R)}" fill="${fv}" fill-opacity="${a}"${bw ? ln(0.6) : ''}/>`;
    for (let y = cy - R; y < cy + R; y += p) o += `<rect x="${n2(cx - R)}" y="${n2(y)}" width="${n2(2 * R)}" height="${n2(s)}" fill="${fh}" fill-opacity="${a}"${bw ? ln(0.6) : ''}/>`;
    return turn(o);
  }
  if (M === 'plaid') {
    // built like it's colored: wide bands of color 1, narrower bands of color 2 (see-through, so the
    // crossings come out darker), then thin lines of color 3 down the middle of each gap, both ways
    const nb = s * 0.6, gp = s * 0.5 + g * 1.5, P = s + nb + 2 * gp, lw = Math.max(0.8, s * 0.1), a = 0.55;
    const fa = fillOf(0), fb = fillOf(N > 1 ? 1 : 0), fl = bw ? '#000' : cols[2 % N]?.hex ?? '#555';
    const sett: [number, number, string][] = [[0, s, fa], [s + gp, nb, fb]];
    for (const dir of [0, 1]) for (let t = Math.floor((-R) / P) * P; t < R; t += P) for (const [off, w, f] of sett) {
      const p0 = (dir ? cy : cx) + t + off;
      o += dir ? `<rect x="${n2(cx - R)}" y="${n2(p0)}" width="${n2(2 * R)}" height="${n2(w)}" fill="${f}" fill-opacity="${bw ? 1 : a}"${bw ? ln(0.6) : ''}/>`
        : `<rect x="${n2(p0)}" y="${n2(cy - R)}" width="${n2(w)}" height="${n2(2 * R)}" fill="${f}" fill-opacity="${bw ? 1 : a}"${bw ? ln(0.6) : ''}/>`;
    }
    for (const dir of [0, 1]) for (let t = Math.floor((-R) / P) * P; t < R; t += P) for (const off of [s + gp / 2, s + gp + nb + gp / 2]) {
      const p0 = n2((dir ? cy : cx) + t + off);
      o += dir ? `<line x1="${n2(cx - R)}" y1="${p0}" x2="${n2(cx + R)}" y2="${p0}" stroke="${fl}" stroke-width="${n2(bw ? 0.6 : lw)}"/>`
        : `<line x1="${p0}" y1="${n2(cy - R)}" x2="${p0}" y2="${n2(cy + R)}" stroke="${fl}" stroke-width="${n2(bw ? 0.6 : lw)}"/>`;
    }
    return turn(o);
  }
  if (M === 'zigzag' || M === 'waves') {
    const amp = s * 0.45, per = s * 1.5, band = Math.max(s * 0.45, 1.5), step = M === 'zigzag' ? per / 2 : per / 12;
    const yAt = (x: number) => { const t = (((x / per) % 1) + 1) % 1; return M === 'zigzag' ? amp * (2 * (1 - Math.abs(2 * t - 1)) - 1) : amp * Math.sin(t * 2 * Math.PI); };
    const x0 = Math.floor((cx - R) / per) * per, x1 = cx + R + step;
    for (let y = cy - R, i = 0; y < cy + R; y += band + g, i++) {
      const top: string[] = [], bot: string[] = [];
      for (let x = x0; x <= x1; x += step) { top.push(`${n2(x)},${n2(y + yAt(x))}`); bot.unshift(`${n2(x)},${n2(y + band + yAt(x))}`); }
      o += `<polygon points="${top.join(' ')} ${bot.join(' ')}" fill="${fillOf(i)}" stroke-linejoin="round"${bw ? ln() : ''}/>`;
    }
    return turn(o);
  }
  if (M === 'scales') { // drawn bottom row first, so each row overlaps the one under it
    const r = s / 2, px = 2 * r + g * 0.5, rows: [number, number][] = [];
    for (let y = cy - R, i = 0; y < cy + R; y += r * 0.95, i++) rows.push([y, i]);
    rows.reverse().forEach(([y, i]) => { for (let x = cx - R + (i % 2 ? px / 2 : 0); x < cx + R; x += px) o += `<circle cx="${n2(x)}" cy="${n2(y)}" r="${n2(r)}" fill="${bw ? '#fff' : fillOf(i)}"${ln(bw ? 0.8 : 0.5)}/>`; });
    return turn(o);
  }
  // dots and my shapes: one per cell, in a grid, brick, half-drop or tossed layout
  if (M !== 'dots' && !SH.paths[M]) return '';
  const c = s + g, k = s / 24;
  const motif = (i: number) => (M === 'dots' ? `<circle cx="12" cy="12" r="11" fill="${fillOf(i)}"${bw ? ln(1.4) : ''}/>` : shapePaths(M, fillOf(i), STROKE));
  const ids = Array.from({ length: N }, (_, i) => 'tgm' + hash(M + '|' + motif(i)));
  let defs = '';
  ids.forEach((id, i) => (defs += `<g id="${id}">${motif(i)}</g>`));
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const nr = Math.ceil(H / c) + 2, nc = Math.ceil(W / c) + 2;
  for (let r = -1; r < nr; r++) for (let q = -1; q < nc; q++) {
    let x = q * c + c / 2, y = r * c + c / 2, rot = sp.turn;
    if ((sp.layout === 'brick' || sp.layout === 'tossed') && Math.abs(r) % 2) x += c / 2;
    if (sp.layout === 'halfdrop' && Math.abs(q) % 2) y += c / 2;
    if (sp.layout === 'tossed') { x += (rnd() - 0.5) * c * 0.3; y += (rnd() - 0.5) * c * 0.3; rot += (rnd() - 0.5) * 80; }
    o += `<use href="#${ids[(((r + q) % N) + N) % N]}" transform="translate(${n2(x)},${n2(y)}) rotate(${n2(rot)}) scale(${k.toFixed(4)}) translate(-12,-12)"/>`;
  }
  return `<defs>${defs}</defs>` + o;
}
/** The pattern, or the picture, in a rounded box. photo: the picture's URL (undefined while it loads).
 *  The picture fills the box (a card's box has the picture's own shape); whole: show all of it instead, on
 *  white (for square thumbnails, where a wide picture would lose its sides). */
export function patternSwatch(spec: PatSpec | null, photo: string | null | undefined, x: number, y: number, w: number, h: number, rx: number, bw: boolean, whole = false): string {
  const id = 'tgc' + hash(`${x},${y},${w},${h},${rx}`);
  let inner: string;
  if (!spec) {
    inner = photo ? `<image href="${esc(photo)}" x="${n2(x)}" y="${n2(y)}" width="${n2(w)}" height="${n2(h)}" preserveAspectRatio="xMidYMid ${whole ? 'meet' : 'slice'}"/>`
      : `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#f1edf6"/>` + T(x + w / 2, y + h / 2 + 3, photo === undefined ? 'loading…' : 'picture', 9, LABEL, { anchor: 'middle', fill: '#9a90aa' });
  } else {
    inner = (spec.bg && !bw ? `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${spec.bg.hex}"/>` : '') + `<g transform="translate(${x},${y})">${patternArt(spec, w, h, bw)}</g>`;
  }
  return `<defs><clipPath id="${id}"><rect x="${n2(x)}" y="${n2(y)}" width="${n2(w)}" height="${n2(h)}" rx="${rx}"/></clipPath></defs><g clip-path="url(#${id})"><rect x="${n2(x)}" y="${n2(y)}" width="${n2(w)}" height="${n2(h)}" fill="#fff"/>${inner}</g>` + rect(x, y, w, h, rx, 0.8);
}
/** colors: a null is an empty spot, to swatch my own marker in and write its code. blank: an empty box to draw or stick a pattern in. */
export interface PatternSlot { name: string; spec: PatSpec | null; photo?: string | null; colors: (TColor | null)[]; blank?: boolean; foot?: string }
/** How many color spots a pattern card has room for. */
export const PATTERN_SPOTS = (tall: boolean) => (tall ? 10 : 6);
/** The pattern's box on each card, in points: the small card's is wide, the tall card's is square (the picture crop matches it). */
export const PATTERN_BOX = (tall: boolean) => ({ w: 122, h: tall ? 122 : 80 });
/** Pattern card: small (1 square, up to 6 colors) or tall (2 squares, up to 10). B&W prints a made pattern as outlines to color in; a picture always prints in color. */
export function patternCard(p: PatternSlot, tall: boolean, ctx: Ctx): string {
  const f = FONTS[ctx.font], w = 144, h = tall ? 378 : 189, bw = isBW(ctx.mode) && !!p.spec;
  const cols = p.colors.slice(0, PATTERN_SPOTS(tall)), n = cols.length;
  // small card: the colors go two across, like a palette card's (swatch, then its code beside it), filled down
  // the first column and then the next. A third row takes a little of the pattern's height, and a little more
  // (with slightly smaller swatches) when there's a set footer under it.
  const rows = Math.ceil(n / 2), tight = rows > 2 && !!p.foot;
  const sh = tall ? PATTERN_BOX(true).h : rows > 2 ? (tight ? 70 : 76) : PATTERN_BOX(false).h;
  let s = '';
  if (p.name) {
    const lx = 11 + ratio('Pattern', LABEL) * 7.8 + 5;
    s += T(11, 20.6, 'Pattern', 7.8) + dots(lx - 1, 21.3, w - 11, 21.3) + T(lx + 1, 19.4, p.name, fit(p.name, w - 13 - lx, 11.5, f), f);
  } else s += labelLine(11, 20.6, 'Pattern', w - 11, 7.8);
  s += p.blank ? rect(11, 28, 122, sh, 6, 0.8) : patternSwatch(p.spec, p.photo, 11, 28, 122, sh, 6, bw);
  if (!tall) {
    const sz = tight ? 21 : 22, pitch = tight ? 24.3 : 26, colW = 61, y0 = 28 + sh + (tight ? 3.5 : 5) + sz / 2;
    cols.forEach((c, j) => {
      const x0 = 11 + Math.floor(j / rows) * colW, cy = y0 + (j % rows) * pitch, tx = x0 + sz + 5;
      s += swatch(x0 + sz / 2 + 1, cy, sz, c, j, ctx);
      s += c ? codeName(tx, cy, colW - sz - 8, c, 7.8, 5.2, ctx) : dots(tx, cy + 4.6, x0 + colW - 4, cy + 4.6);
    });
  }
  if (!tall) {
    if (p.foot) s += setFoot(w / 2, h - 8, p.foot, w - 22, 'middle').svg;
  } else {
    // two columns of 5, spread over the room under the square
    cols.forEach((c, j) => {
      const x0 = 11 + Math.floor(j / 5) * 61, cy = 28 + sh + 21 + (j % 5) * 36;
      s += swatch(x0 + 10, cy, 19, c, j, ctx);
      s += c ? codeName(x0 + 23, cy, 61 - 26, c, 8.4, 5.4, ctx) : dots(x0 + 23, cy + 4.8, x0 + 61 - 5, cy + 4.8);
    });
    s += notesRow(11, h - 11, w - 11, p.foot);
  }
  return s;
}

// ------------------------------------------------------------------ tutorial worksheets: a tutorial book's practice drawing, to color on good paper
export interface TutorialSlot {
  name: string;
  /** "Bogiki · How to Color Cozy Things · p. 12" */
  where: string;
  /** the blank practice drawing (a picture link); undefined while it loads */
  art?: string | null;
  /** no picture: an empty box in the drawing's place, to draw in */
  frame?: boolean;
  /** no drawing at all: the swatches go across the top and the test box takes the rest */
  noArt?: boolean;
  /** how many colors the tutorial uses: they get a number, the rest of the spots are grey spares */
  n: number;
  /** my marker for each number, when I've picked them: its code goes under the shape */
  mine?: (TColor | null)[];
  /** the book's own color for each number, when it prints them: a small dot beside the number (never in black & white) */
  book?: string[];
}
export const TUTORIAL_W = 288, TUTORIAL_H = 378;
const SPARE = '#a8a8a8';
/** One worksheet swatch: the shape, its number, and a line for the code (or my marker's code). Spares are grey. */
function tutorialSpot(cx: number, cy: number, j: number, p: TutorialSlot, ctx: Ctx, shape: string): string {
  const used = j < p.n, mine = used ? p.mine?.[j] : null, ink = used ? '#000' : SPARE, sz = 19.5, k = sz / 24, half = 15;
  const fill = mine && !isBW(ctx.mode) ? mine.hex : 'none', f = FONTS[ctx.font];
  let s = `<g transform="translate(${n2(cx - 12 * k)},${n2(cy - 12 * k)}) scale(${k.toFixed(4)})">${shapePaths(shape, fill, STROKE, ink)}</g>`;
  if (used) {
    s += T(cx - 17.5, cy - 6.5, String(j + 1), 5.4, NUMF);
    const dot = p.book?.[j];
    if (dot && !isBW(ctx.mode)) s += `<circle cx="${n2(cx + 14.5)}" cy="${n2(cy - 8)}" r="3" fill="${dot}" stroke="#000" stroke-width="0.5"/>`;
  }
  if (mine?.code) s += T(cx, cy + 17.5, mine.code, fit(mine.code, half * 2 + 6, 7.8, f), f, { anchor: 'middle' });
  else s += `<line x1="${n2(cx - half)}" y1="${n2(cy + 17)}" x2="${n2(cx + half)}" y2="${n2(cy + 17)}" stroke="${ink}" stroke-width="0.75" stroke-dasharray="0 2.1" stroke-linecap="round"/>`;
  return s;
}
/** Tutorial worksheet: a big spot (4 × 5.25 in). The practice drawing at about the book's own size, ten swatch
 *  spots beside it (more go in a row under it), and a box for blend and pattern tests. No color steps: those stay
 *  on the screen. One shape per card, so a sheet of worksheets isn't all flowers. */
export function tutorialCard(p: TutorialSlot | null, ctx: Ctx, seed = 0): string {
  const w = TUTORIAL_W, h = TUTORIAL_H, f = FONTS[ctx.font], art = 170, top = 37;
  const shape = ctx.assign[seed % Math.max(1, ctx.assign.length)] ?? 'flower';
  let s = '';
  if (p?.name) {
    const lx = 12 + ratio('Tutorial', LABEL) * 7.8 + 5;
    s += T(12, 19.6, 'Tutorial', 7.8) + dots(lx - 1, 20.3, w - 12, 20.3) + T(lx + 1, 18.4, p.name, fit(p.name, w - 14 - lx, 12.5, f), f);
    s += T(w - 12, 30, p.where, fit(p.where, w - 24, 5.8, LABEL), LABEL, { anchor: 'end', fill: '#555' });
  } else s += labelLine(12, 19.6, 'Tutorial', w - 12, 7.8) + labelLine(12, 30.5, 'Book', w - 12, 6.5);
  const n = p ? Math.max(0, p.n) : 0, slot: TutorialSlot = p ?? { name: '', where: '', n: 0 };
  let y: number;
  if (p?.noArt) {
    // no drawing: the swatches in rows of six across the card (two rows, three past twelve colors)
    const rows = n > 12 ? 3 : 2;
    for (let j = 0; j < rows * 6; j++) s += tutorialSpot(34 + 44 * (j % 6), top + 13 + 36 * Math.floor(j / 6), j, slot, ctx, shape);
    y = top + rows * 36 + 6;
  } else {
    // the drawing: in the book it has no frame, so none here either (a blank card gets one, to draw in, and so
    // does a tutorial with an empty box for a drawing)
    if (p?.art && !p.frame) s += `<image href="${esc(p.art)}" x="12" y="${top}" width="${art}" height="${art}" preserveAspectRatio="xMidYMid meet"/>`;
    else if (!p || p.frame) s += rect(12, top, art, art, 8, 0.8);
    // ten spots beside the drawing, two across
    for (let j = 0; j < 10; j++) s += tutorialSpot(213 + 42 * (j % 2), top + 13 + 34 * Math.floor(j / 2), j, slot, ctx, shape);
    // past ten (the longest tutorials use 14): one more row under the drawing, spares to its end
    y = top + art + 8;
    if (n > 10) {
      for (let j = 10; j < 18; j++) s += tutorialSpot(30 + 32.6 * (j - 10), y + 12, j, slot, ctx, shape);
      y += 40;
    }
  }
  s += rect(12, y, w - 24, h - 22 - y, 8, 0.8) + T(19, y + 9.5, 'Blend  ·  pattern test', 5.6, LABEL, { fill: '#555' });
  s += labelLine(12, h - 9, 'Notes', w - 12, 7);
  return s;
}

// ------------------------------------------------------------------ filling a sheet's empty squares
/** The blank card a sheet's empty squares get, and the biggest it may be, in squares: 1 small, 2 tall, 4 big (2 × 2). */
export type GapKind = 'card' | 'pattern' | 'blend' | 'page';
export type GapSize = 1 | 2 | 4;
export interface GapFill { kind: GapKind; size: GapSize }
export const DEFAULT_GAP_FILL: GapFill = { kind: 'card', size: 1 };
/** Each kind of blank card, and the sizes it comes in, each with the most spots that size holds. */
export const GAP_CARDS: Record<GapKind, { label: string; sizes: Partial<Record<GapSize, number>> }> = {
  card: { label: 'Blank palette cards', sizes: { 1: 8, 2: 16, 4: 24 } },
  pattern: { label: 'Blank pattern cards', sizes: { 1: PATTERN_SPOTS(false), 2: PATTERN_SPOTS(true) } },
  blend: { label: 'Blank blend cards', sizes: { 2: BLEND_MAX } },
  page: { label: 'Blank page palettes', sizes: { 4: PAGE_SPOTS[1] } },
};
export const GAP_SIZE_TXT: Record<GapSize, string> = { 1: 'Small', 2: 'Tall', 4: 'Big' };
/** The sizes a kind comes in, smallest first. */
export const gapSizesOf = (kind: GapKind) => ([1, 2, 4] as GapSize[]).filter((k) => GAP_CARDS[kind].sizes[k]);
/** A kind's size closest to the one asked for: the biggest it has up to that, or else its smallest. */
export function gapSizeFor(kind: GapKind, want: number): GapSize {
  const has = gapSizesOf(kind);
  return [...has].reverse().find((k) => k <= want) ?? has[0];
}
const GAP_SPAN: Record<GapSize, [number, number]> = { 1: [1, 1], 2: [1, 2], 4: [2, 2] };
function gapBody(kind: GapKind, size: GapSize, ctx: Ctx): string {
  const n = GAP_CARDS[kind].sizes[size] ?? 8;
  if (kind === 'pattern') return patternCard({ name: '', spec: null, colors: Array<null>(n).fill(null), blank: true }, size === 2, ctx);
  if (kind === 'blend') return blendCard(null, n, ctx);
  if (kind === 'page') return blankPage(n, ctx);
  return paletteCard(n, null, ctx);
}
/** Blank cards (black & white) for a sheet's empty squares (free[r][c]). The chosen kind at the biggest size
 *  allowed goes everywhere it fits, then the same kind a size smaller in what's left, down to one square; each
 *  with all the spots its size holds. A square that kind has no card small enough for gets a small blank palette card. */
export function gapCards(free: boolean[][], fill: GapFill, ctx: Ctx): Placed[] {
  const bw: Ctx = { ...ctx, mode: 'bw' }, g = free.map((row) => [...row]), out: Placed[] = [], drawn = new Map<string, string>();
  const put = (kind: GapKind, size: GapSize, c: number, r: number) => {
    const span = GAP_SPAN[size], k = kind + size;
    if (!drawn.has(k)) drawn.set(k, gapBody(kind, size, bw));
    for (let i = 0; i < span[0]; i++) for (let j = 0; j < span[1]; j++) g[r + j][c + i] = false;
    out.push({ body: drawn.get(k)!, span, c, r });
  };
  for (const size of gapSizesOf(fill.kind).filter((k) => k <= fill.size).reverse()) {
    const [w, h] = GAP_SPAN[size];
    // the top and bottom halves of the sheet first (so a column of 4 free squares takes two tall cards), then anywhere else they fit
    for (const r of h === 2 ? [0, 2, 1] : [0, 1, 2, 3]) for (const c of w === 2 ? [0, 2, 1] : [0, 1, 2, 3]) {
      let ok = r + h <= 4 && c + w <= 4;
      for (let i = 0; ok && i < w; i++) for (let j = 0; ok && j < h; j++) ok = g[r + j][c + i];
      if (ok) put(fill.kind, size, c, r);
    }
  }
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) if (g[r][c]) put('card', 1, c, r);
  return out;
}
