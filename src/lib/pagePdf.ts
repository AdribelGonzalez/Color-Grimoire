// A book page or planned page as a PDF, drawn to match the print view (src/app/print/[kind]/[id]).
// For the iPhone/iPad home-screen app, where the browser's own print does nothing.
import { isDark } from '@/lib/color';
import { pathOf, withLines, type PlanLine } from '@/lib/drawnLines';
import { loadLineArt, renderFills } from '@/lib/fill';
import { withTextures } from '@/lib/patternFill';
import { fillSpec, usedColors, type LegendItem, type PinBlend } from '@/lib/pinBlend';
import { drawnPdf } from '@/lib/templates/pdf';

interface Pin { hex: string; label: string; x: number; y: number; fill?: boolean; blend?: PinBlend | null }
interface Opts {
  title: string; img: string; size: 'letter' | 'a4'; pins: Pin[]; lines: PlanLine[];
  /** what's switched on in the print view */
  fills: boolean; tags: boolean; guides: boolean;
  legend: { colors: Extract<LegendItem, { kind: 'color' }>[]; blends: Extract<LegendItem, { kind: 'blend' }>[] } | null;
}
type G = CanvasRenderingContext2D;
const INK = '#2f2734', MARGIN = 24; // CSS px, 96 = 1 inch
const BODY = '"Mali", "Trebuchet MS", system-ui, sans-serif', HEAD = '"Gaegu", "Chalkboard SE", cursive';

async function picture(url: string): Promise<HTMLImageElement> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(String(r.status));
  const u = URL.createObjectURL(await r.blob());
  try { const img = new Image(); img.src = u; await img.decode(); return img; } finally { URL.revokeObjectURL(u); }
}

function pill(g: G, x: number, y: number, w: number, h: number, fill: string | CanvasGradient, line?: string, lw = 2) {
  g.beginPath(); g.roundRect(x, y, w, h, h / 2);
  g.fillStyle = fill; g.fill();
  if (line) { g.strokeStyle = line; g.lineWidth = lw; g.stroke(); }
}
function gradient(g: G, x: number, w: number, hexes: string[]): string | CanvasGradient {
  if (hexes.length < 2) return hexes[0] ?? '#fff';
  const gr = g.createLinearGradient(x, 0, x + w, 0);
  hexes.forEach((h, i) => gr.addColorStop(i / (hexes.length - 1), h));
  return gr;
}
const write = (g: G, s: string, x: number, y: number, font: string, color: string = INK) => {
  g.font = font; g.fillStyle = color; g.textAlign = 'left'; g.textBaseline = 'middle';
  g.fillText(s, x, y);
  return g.measureText(s).width;
};
const widthOf = (g: G, s: string, font: string) => { g.font = font; return g.measureText(s).width; };

/** A color tag: its bottom center sits on the spot. */
function tag(g: G, p: Pin, x: number, y: number) {
  const font = `700 11px ${BODY}`, w = widthOf(g, p.label, font) + 16, h = 22;
  pill(g, x - w / 2 + 1, y - h + 1, w - 2, h - 2, p.hex, INK);
  write(g, p.label, x - w / 2 + 8, y - h / 2, font, isDark(p.hex) ? '#fff' : INK);
}
/** A blend's tag: its name, then its markers; near an edge it hangs inward. */
function blendTag(g: G, p: Pin, b: PinBlend, x: number, y: number) {
  const bold = `700 11px ${BODY}`, semi = `600 11px ${BODY}`, h = 21, used = usedColors(b), code = (c: { code: string; name?: string | null }) => c.code || c.name || '';
  const w = 17 + widthOf(g, b.name, bold) + used.reduce((s, c) => s + 14 + widthOf(g, code(c), semi), 0);
  const left = p.x < 18 ? x - 12 : p.x > 82 ? x + 12 - w : x - w / 2, mid = y - h / 2;
  pill(g, left, y - h, w, h, gradient(g, left, w, used.map((c) => c.hex)));
  pill(g, left + 2.5, y - h + 2.5, w - 5, h - 5, '#fff');
  let at = left + 8.5;
  at += write(g, b.name, at, mid, bold);
  for (const c of used) {
    pill(g, at + 4, mid - 4, 8, 8, c.hex, INK, 1);
    at += 14 + write(g, code(c), at + 14, mid, semi);
  }
}

/** The legend, on as many sheets as it takes. */
function legendSheets(o: Opts, W: number, H: number): ((g: G) => void)[] {
  if (!o.legend) return [];
  const x0 = MARGIN + 32, top = MARGIN + 32, colW = (W - 2 * x0 - 24) / 2, bottom = H - top;
  const sheets: ((g: G) => void)[][] = [[]];
  let y = top + 56;
  const place = (h: number) => { if (y + h > bottom && y > top) { sheets.push([]); y = top; } const at = y; y += h; return at; };
  const add = (f: (g: G) => void) => sheets[sheets.length - 1].push(f);
  add((g) => write(g, `${o.title}: colors`, x0, top + 16, `700 30px ${HEAD}`));
  const marker = (g: G, x: number, at: number, label: string, hex: string) => {
    pill(g, x + 1, at + 1, 26, 26, hex, INK);
    const w = write(g, label, x + 36, at + 14, `700 18px ${BODY}`);
    write(g, hex, x + 44 + w, at + 14, `400 14px ${BODY}`, '#6d6771');
    return 44 + w + widthOf(g, hex, `400 14px ${BODY}`);
  };
  const { colors, blends } = o.legend;
  for (let i = 0; i < colors.length; i += 2) {
    const at = place(36);
    add((g) => colors.slice(i, i + 2).forEach((c, k) => marker(g, x0 + k * (colW + 24), at, c.label, c.hex)));
  }
  const m = document.createElement('canvas').getContext('2d')!;
  for (const b of blends) {
    // lay the markers out in rows first, to know the box's height
    const spots: { x: number; row: number }[] = [];
    let x = 0, row = 0;
    for (const c of b.colors) {
      const w = 44 + widthOf(m, c.code || c.name || '', `700 18px ${BODY}`) + widthOf(m, c.hex, `400 14px ${BODY}`);
      if (x && x + w > W - 2 * x0 - 28) { x = 0; row++; }
      spots.push({ x, row }); x += w + 24;
    }
    const h = 52 + (row + 1) * 36, at = place(h + 8);
    add((g) => {
      g.beginPath(); g.roundRect(x0 + 1, at + 1, W - 2 * x0 - 2, h - 2, 16); g.strokeStyle = INK; g.lineWidth = 2; g.stroke();
      pill(g, x0 + 15, at + 13, 94, 18, gradient(g, x0 + 15, 94, b.colors.map((c) => c.hex)), INK);
      const w = write(g, b.name, x0 + 122, at + 22, `700 18px ${BODY}`);
      write(g, `blend${b.count > 1 ? ` · ${b.count} areas` : ''}`, x0 + 130 + w, at + 22, `400 14px ${BODY}`, '#6d6771');
      b.colors.forEach((c, i) => marker(g, x0 + 14 + spots[i].x, at + 46 + spots[i].row * 36, c.code || c.name || '', c.hex));
    });
  }
  return sheets.map((s) => (g: G) => s.forEach((f) => f(g)));
}

export async function pagePdf(o: Opts): Promise<Blob> {
  const [wPt, hPt] = o.size === 'a4' ? [595.28, 841.89] : [612, 792];
  const W = (wPt * 96) / 72, H = (hPt * 96) / 72;
  const filled = o.fills ? o.pins.filter((p) => p.fill) : [];
  const [img, colors] = await Promise.all([
    picture(o.img),
    filled.length ? loadLineArt(o.img).then(async (raw) => {
      const art = withLines(raw, o.lines);
      return renderFills(art, await withTextures(art, filled.map((f) => fillSpec(f))));
    }) : null,
    ...[`700 18px "Mali"`, `600 18px "Mali"`, `400 14px "Mali"`, `700 30px "Gaegu"`].map((f) => document.fonts.load(f).catch(() => null)),
  ] as const);
  const k = Math.min((W - 2 * MARGIN) / img.naturalWidth, (H - 2 * MARGIN) / img.naturalHeight);
  const w = img.naturalWidth * k, h = img.naturalHeight * k, x = (W - w) / 2, y = (H - h) / 2;
  const art = (g: G) => {
    g.drawImage(img, x, y, w, h);
    if (colors) { g.globalCompositeOperation = 'multiply'; g.drawImage(colors, x, y, w, h); g.globalCompositeOperation = 'source-over'; }
    if (o.guides && o.lines.length) {
      g.save(); g.translate(x, y);
      g.strokeStyle = '#9a93a0'; g.lineWidth = 1.3; g.lineCap = g.lineJoin = 'round';
      for (const l of o.lines) g.stroke(new Path2D(pathOf(l, w / 100, h / 100)));
      g.restore();
    }
    if (o.tags) for (const p of o.pins) {
      if (p.x < 0) continue;
      const px = x + (p.x / 100) * w, py = y + (p.y / 100) * h;
      if (p.blend) blendTag(g, p, p.blend, px, py); else tag(g, p, px, py);
    }
  };
  return drawnPdf([art, ...legendSheets(o, W, H)], wPt, hPt);
}
