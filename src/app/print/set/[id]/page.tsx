'use client';
// Print a whole set as swatches to fill in by hand, in different ways: cute shapes, squares, a light-to-heavy
// strip, 1·2·3 layers, or solid fading out. Every color of the set, code and name printed, across as many pages
// as it takes. Drawn as SVG in points (72 = 1 inch), so it prints sharp at the real size.
import { useParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { Printer } from 'lucide-react';
import { lineLabel, loadLineColors, loadLines, type CatalogColor } from '@/lib/data';
import { DEFAULT_SET, SH, assignShapes, esc, lab, shapePaths } from '@/lib/templates/draw';
import { Picker } from '@/components/Picker';
import { BackButton, ErrorNote, Loading, useAsync } from '@/components/ui';

type Way = 'shapes' | 'squares' | 'pressure' | 'layers' | 'fade';
type Size = 's' | 'm' | 'l';
const WAYS: [Way, string, string][] = [
  ['shapes', 'Cute shapes', 'One shape per color, like your palette cards'],
  ['squares', 'Squares', 'A plain square per color: the classic swatch chart'],
  ['pressure', 'Light → heavy', 'Press lightly, then medium, then hard: see the whole range of each color'],
  ['layers', '1 · 2 · 3 layers', 'One coat, two coats, three coats: how dark each color builds up'],
  ['fade', 'Solid → blend out', 'Solid on the left, blended out to the paper on the right'],
];
const PAPER = { letter: { w: 612, h: 792, label: 'Letter' }, a4: { w: 595, h: 842, label: 'A4' } } as const;
type PaperKey = keyof typeof PAPER;
const COLS: Record<Way, Record<Size, number>> = {
  shapes: { s: 8, m: 6, l: 5 }, squares: { s: 8, m: 6, l: 5 }, pressure: { s: 3, m: 2, l: 1 }, layers: { s: 4, m: 3, l: 2 }, fade: { s: 3, m: 2, l: 1 },
};
const M = 30, HEAD = 58, FOOT = 20;
const n2 = (v: number) => +v.toFixed(2);
const text = (x: number, y: number, s: string, size: number, o: { anchor?: string; fam?: string; w?: number; fill?: string } = {}) =>
  `<text x="${n2(x)}" y="${n2(y)}" font-family="${o.fam ?? 'Quicksand'}" font-weight="${o.w ?? 600}" font-size="${n2(size)}" text-anchor="${o.anchor ?? 'middle'}" fill="${o.fill ?? '#000'}">${esc(s)}</text>`;
/** Cut a string to fit about maxW points at this size (a rough measure, generous for round fonts). */
const fitTo = (s: string, maxW: number, size: number) => { const n = Math.max(3, Math.floor(maxW / (size * 0.52))); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; };
const box = (x: number, y: number, w: number, h: number, r = 3) =>
  `<rect x="${n2(x)}" y="${n2(y)}" width="${n2(w)}" height="${n2(h)}" rx="${r}" fill="none" stroke="#000" stroke-width="1"/>`;

interface Opts { way: Way; size: Size; names: boolean; dot: boolean; shape: string; paper: PaperKey }

/** One color's spot, in a cell at (x, y) of w × h. */
function cell(c: CatalogColor, i: number, x: number, y: number, w: number, h: number, o: Opts, shapes: string[]): string {
  const code = c.code || c.name || '?', name = o.names ? c.name ?? '' : '';
  const codeSize = Math.min(12, w * 0.16), nameSize = Math.min(8, w * 0.1);
  const dot = o.dot && c.hex ? (cx: number, cy: number) => `<circle cx="${n2(cx)}" cy="${n2(cy)}" r="2.6" fill="${c.hex}" stroke="#000" stroke-width="0.4"/>` : () => '';
  if (o.way === 'shapes' || o.way === 'squares') {
    // code on top, name at the bottom, the spot right in the middle (so a photo of the page reads its center)
    const top = codeSize + 4, bottom = name ? nameSize + 5 : 4, side = Math.min(w - 8, h - top - bottom - 4);
    const cx = x + w / 2, cy = y + top + (h - top - bottom) / 2;
    let spot = '';
    if (o.way === 'squares') spot = box(cx - side / 2, cy - side / 2, side, side, 4);
    else { const k = side / 24; spot = `<g transform="translate(${n2(cx - 12 * k)},${n2(cy - 12 * k)}) scale(${k.toFixed(4)})">${shapePaths(shapes[i % shapes.length], 'none', 1.2)}</g>`; }
    return text(cx, y + codeSize + 1, fitTo(code, w - 4, codeSize), codeSize, { fam: 'Gaegu', w: 700 }) + spot
      + (name ? text(cx, y + h - 4, fitTo(name, w - 4, nameSize), nameSize, { w: 500, fill: '#333' }) : '') + dot(cx + side / 2 - 2, cy + side / 2 - 2);
  }
  // strips: a label line on top, then the strip
  const label = name ? `${code} · ${name}` : code;
  const pad = 6, sw = w - pad * 2, sy = y + codeSize + 8, sh = h - codeSize - 8 - (o.way === 'fade' ? 6 : 16);
  let out = text(x + pad, y + codeSize + 2, fitTo(label, sw, codeSize), codeSize, { anchor: 'start', fam: 'Gaegu', w: 700 });
  if (o.way === 'layers') {
    const gap = 6, bw = (sw - gap * 2) / 3;
    for (let k = 0; k < 3; k++) {
      const bx = x + pad + k * (bw + gap);
      out += box(bx, sy, bw, sh, 4) + text(bx + bw / 2, sy + sh + 10, `${k + 1} layer${k ? 's' : ''}`, 7, { w: 500, fill: '#444' });
    }
  } else if (o.way === 'pressure') {
    out += box(x + pad, sy, sw, sh, 4);
    for (let k = 1; k < 3; k++) out += `<line x1="${n2(x + pad + (sw * k) / 3)}" y1="${n2(sy)}" x2="${n2(x + pad + (sw * k) / 3)}" y2="${n2(sy + sh)}" stroke="#000" stroke-width="0.6" stroke-dasharray="2 2"/>`;
    ['light', 'medium', 'heavy'].forEach((t, k) => { out += text(x + pad + (sw * (k + 0.5)) / 3, sy + sh + 10, t, 7, { w: 500, fill: '#444' }); });
  } else {
    // solid on the left, open on the right (no line), with a soft arrow
    out += `<path d="M${n2(x + pad + sw)} ${n2(sy)} H${n2(x + pad + 4)} Q${n2(x + pad)} ${n2(sy)} ${n2(x + pad)} ${n2(sy + 4)} V${n2(sy + sh - 4)} Q${n2(x + pad)} ${n2(sy + sh)} ${n2(x + pad + 4)} ${n2(sy + sh)} H${n2(x + pad + sw)}" fill="none" stroke="#000" stroke-width="1"/>`;
    out += `<line x1="${n2(x + pad + sw * 0.35)}" y1="${n2(sy + sh / 2)}" x2="${n2(x + pad + sw * 0.9)}" y2="${n2(sy + sh / 2)}" stroke="#bbb" stroke-width="0.8" stroke-dasharray="1 3" stroke-linecap="round"/>`;
  }
  return out + dot(x + w - pad - 3, y + codeSize - 1);
}

function layout(o: Opts) {
  const P = PAPER[o.paper], cols = COLS[o.way][o.size], cw = (P.w - M * 2) / cols;
  const want = o.way === 'shapes' || o.way === 'squares' ? cw * (o.names ? 1.28 : 1.12) : o.way === 'layers' ? Math.min(cw * 0.5, 92) : Math.min(cw * 0.16, 42) + 30;
  const avail = P.h - M * 2 - HEAD - FOOT, rows = Math.max(1, Math.floor(avail / want));
  // the rows spread over the whole page (each cell keeps its size, the space goes between rows)
  return { P, cols, rows, cw, ch: want, pitch: avail / rows, per: cols * rows };
}

function pages(colors: CatalogColor[], title: string, o: Opts): string[] {
  const L = layout(o), shapes = o.shape === 'mix' ? assignShapes(DEFAULT_SET, 'order', 1) : [o.shape];
  const n = Math.max(1, Math.ceil(colors.length / L.per)), out: string[] = [];
  for (let p = 0; p < n; p++) {
    const list = colors.slice(p * L.per, (p + 1) * L.per);
    let body = text(M, M + 22, title, 22, { anchor: 'start', fam: 'Gaegu', w: 700 });
    body += text(M, M + 38, `${WAYS.find((w) => w[0] === o.way)![1]} · ${colors.length} colors`, 9, { anchor: 'start', w: 500, fill: '#444' });
    body += text(L.P.w - M, M + 22, 'Paper ____________   Date ________', 9, { anchor: 'end', w: 500, fill: '#444' });
    const gy = M + HEAD;
    list.forEach((c, i) => {
      const r = Math.floor(i / L.cols), k = i % L.cols;
      body += cell(c, p * L.per + i, M + k * L.cw, gy + r * L.pitch + (L.pitch - L.ch) / 2, L.cw, L.ch, o, shapes);
    });
    body += text(L.P.w / 2, L.P.h - M + 4, `${title} · page ${p + 1} of ${n}`, 8, { w: 500, fill: '#666' });
    out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${L.P.w} ${L.P.h}" width="${L.P.w / 72}in" height="${L.P.h / 72}in"><rect width="${L.P.w}" height="${L.P.h}" fill="#fff"/>${body}</svg>`);
  }
  return out;
}

/** Chart order, or by color: hue families around the wheel, light to dark in each; greys, browns and blacks last. */
function byColor(list: CatalogColor[]): CatalogColor[] {
  const keyOf = (c: CatalogColor) => {
    if (!c.hex) return [3, 0, 0];
    const { L, C, h } = lab(c.hex);
    return C < 10 ? [2, 0, -L] : [1, Math.floor(((h + 15) % 360) / 30), -L];
  };
  return [...list].sort((a, b) => { const p = keyOf(a), q = keyOf(b); return p[0] - q[0] || p[1] - q[1] || p[2] - q[2]; });
}

const LS = 'cg-set-print';
export default function SetPrintPage() {
  const { id } = useParams<{ id: string }>();
  const { data, error } = useAsync(async () => {
    const [lines, colors] = await Promise.all([loadLines(), loadLineColors([id])]);
    const line = lines.find((l) => l.id === id);
    if (!line) throw new Error('Set not found');
    return { title: lineLabel(line), colors };
  }, [id]);
  const [o, setO] = useState<Opts>({ way: 'shapes', size: 'm', names: true, dot: false, shape: 'mix', paper: 'letter' });
  const [order, setOrder] = useState<'chart' | 'color'>('chart');
  const [only, setOnly] = useState<'all' | 'missing'>('all');
  // remember the last choices on this device
  useEffect(() => { try { const v = JSON.parse(localStorage.getItem(LS) ?? 'null'); if (v?.o) { setO((x) => ({ ...x, ...v.o })); setOrder(v.order ?? 'chart'); } } catch {} }, []);
  useEffect(() => { try { localStorage.setItem(LS, JSON.stringify({ o, order })); } catch {} }, [o, order]);
  const set = (p: Partial<Opts>) => setO((x) => ({ ...x, ...p }));

  const colors = useMemo(() => {
    const list = (data?.colors ?? []).filter((c) => only === 'all' || !c.hex);
    return order === 'color' ? byColor(list) : list;
  }, [data, order, only]);
  const svgs = useMemo(() => (data ? pages(colors, data.title, o) : []), [data, colors, o]);
  const L = layout(o);
  const missing = (data?.colors ?? []).filter((c) => !c.hex).length;
  const P = PAPER[o.paper];

  return (
    <div className="print-root">
      <style>{`
        @page { size: ${o.paper === 'a4' ? 'A4' : 'letter'} portrait; margin: 0; }
        .ps-page { margin: 0 auto 20px; max-width: 8.5in; box-shadow: 0 6px 0 var(--shadow); border: 3px solid var(--ink); border-radius: 6px; overflow: hidden; background: #fff; }
        .ps-page svg { display: block; width: 100%; height: auto; }
        @media print {
          .no-print { display: none !important; }
          body, .print-root { background: #fff !important; }
          .ps-page { margin: 0; max-width: none; border: 0; border-radius: 0; box-shadow: none; break-after: page; page-break-after: always; }
          .ps-page:last-child { break-after: auto; page-break-after: auto; }
          .ps-page svg { width: 100%; height: auto; max-height: 100vh; }
        }
      `}</style>
      <div className="no-print wrap !gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <BackButton fallback={`/catalog/${id}`} />
          <button className="btn primary" disabled={!svgs.length || !colors.length} onClick={() => window.print()}><Printer size={18} /> Print {svgs.length > 1 ? `${svgs.length} pages` : ''}</button>
        </div>
        {error && <ErrorNote error={error} />}
        {!data && !error && <Loading what="this set" />}
        {data && (
          <section className="card grid gap-3">
            <h1 className="text-[2rem] leading-none">{data.title}</h1>
            <div className="grid gap-1.5">
              <b>How to fill them in</b>
              <div className="flex flex-wrap gap-2">
                {WAYS.map(([w, l]) => <button key={w} className="mode" aria-pressed={o.way === w} onClick={() => set({ way: w })}>{l}</button>)}
              </div>
              <p className="sub text-sm">{WAYS.find((w) => w[0] === o.way)![2]}.</p>
            </div>
            {o.way === 'shapes' && (
              <label className="label max-w-[320px]"><span>Shape</span>
                <Picker title="Shape" value={o.shape} onChange={(v) => set({ shape: v || 'mix' })}
                  options={[{ value: 'mix', label: 'A mix (flower, puffy star, seashell…)' }, ...SH.order.map((k) => ({ value: k, label: SH.labels[k] }))]} />
              </label>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <b className="mr-1">Size</b>
              {([['s', 'Small'], ['m', 'Medium'], ['l', 'Large']] as const).map(([k, l]) => <button key={k} className="mode" aria-pressed={o.size === k} onClick={() => set({ size: k })}>{l}</button>)}
              <span className="sub text-sm">{L.per} a page</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <b className="mr-1">Order</b>
              <button className="mode" aria-pressed={order === 'chart'} onClick={() => setOrder('chart')}>Like the chart</button>
              <button className="mode" aria-pressed={order === 'color'} onClick={() => setOrder('color')}>By color</button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <b className="mr-1">Colors</b>
              <button className="mode" aria-pressed={only === 'all'} onClick={() => setOnly('all')}>The whole set ({data.colors.length})</button>
              {missing > 0 && <button className="mode" aria-pressed={only === 'missing'} onClick={() => setOnly('missing')}>Only ones with no swatch yet ({missing})</button>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <b className="mr-1">Paper</b>
              {(Object.keys(PAPER) as PaperKey[]).map((k) => <button key={k} className="mode" aria-pressed={o.paper === k} onClick={() => set({ paper: k })}>{PAPER[k].label}</button>)}
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              <label className="flex items-center gap-2"><input type="checkbox" checked={o.names} onChange={(e) => set({ names: e.target.checked })} /> Print the names</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={o.dot} onChange={(e) => set({ dot: e.target.checked })} /> A tiny dot of the chart color, to compare</label>
            </div>
            {(o.way === 'squares' || o.way === 'shapes') && (
              <p className="note text-sm">Once they&apos;re colored, you can read them back into the app: open the set, tap <b>Swatch card</b>, photograph one page and use <b>{Math.min(L.rows, Math.ceil(colors.length / L.cols))} rows × {L.cols} columns</b>, row by row.</p>
            )}
            <p className="sub text-sm">Tip: in the print dialog, set the scale to 100% (or “Fit”) and turn off headers and footers. On iPhone, tap Print, then pinch out on the preview to share it as a PDF.</p>
          </section>
        )}
        {data && !colors.length && <p className="empty">No colors to print.</p>}
      </div>
      {colors.length > 0 && svgs.map((s, i) => <div key={i} className="ps-page" style={{ aspectRatio: `${P.w} / ${P.h}` }} dangerouslySetInnerHTML={{ __html: s }} />)}
    </div>
  );
}
