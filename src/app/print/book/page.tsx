'use client';
// Mini book: the book pages in my basket, printed small (4 × 4 in like Cozy Countdown).
// Always one side (alcohol markers bleed through). Sheets: cut apart. Book: each page keeps a blank strip on
// its left for the staples, so the cut pages stack in order and staple at the left edge.
import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Printer, X } from 'lucide-react';
import { basket, useBasket } from '@/lib/basket';
import { signedUrl } from '@/lib/supabase';
import { Thumb } from '@/components/Thumb';
import { BackButton } from '@/components/ui';

type Layout = 'sheets' | 'book';
const W = 8.5, H = 11, M = 0.25; // letter, inches; M = printer margin kept clear
const SIZES = [4, 5];

/** A page box on a sheet, in inches from the sheet's top left. `p` = page index, null = blank. */
interface Box { x: number; y: number; p: number | null }
interface Side { land: boolean; boxes: Box[]; cuts: { x1: number; y1: number; x2: number; y2: number }[] }
const BIND = 0.3; // inches kept blank on the left of each book page, for the staples

function sheetsLayout(n: number, s: number): Side[] {
  // the orientation that fits more pages
  const fit = (w: number, h: number) => [Math.floor((w - 2 * M) / s), Math.floor((h - 2 * M) / s)];
  const [pc, pr] = fit(W, H), [lc, lr] = fit(H, W);
  const land = lc * lr > pc * pr;
  const [cols, rows] = land ? [lc, lr] : [pc, pr];
  const [sw, sh] = land ? [H, W] : [W, H];
  const per = Math.max(1, cols * rows);
  const x0 = (sw - cols * s) / 2, y0 = (sh - rows * s) / 2;
  const out: Side[] = [];
  for (let k = 0; k * per < n; k++) {
    const boxes: Box[] = [];
    for (let i = 0; i < per && k * per + i < n; i++) boxes.push({ x: x0 + (i % cols) * s, y: y0 + Math.floor(i / cols) * s, p: k * per + i });
    out.push({ land, boxes, cuts: cutLines(boxes, s, s, sw, sh) });
  }
  return out;
}

/** Light cut guides along every box edge, out to the paper's edge. */
function cutLines(boxes: Box[], bw: number, bh: number, sw: number, sh: number) {
  const xs = new Set<number>(), ys = new Set<number>();
  for (const b of boxes) { xs.add(b.x); xs.add(b.x + bw); ys.add(b.y); ys.add(b.y + bh); }
  return [...[...xs].map((x) => ({ x1: x, y1: 0, x2: x, y2: sh })), ...[...ys].map((y) => ({ x1: 0, y1: y, x2: sw, y2: y }))];
}

export default function MiniBook() {
  const list = useBasket();
  const pages = list.filter((x) => x.t === 'bpage');
  const [layout, setLayout] = useState<Layout>('book');
  const [size, setSize] = useState(4);
  const [urls, setUrls] = useState<Record<string, string | null>>({});
  const key = pages.map((p) => p.img ?? '').join('|');
  useEffect(() => {
    let live = true;
    Promise.all(pages.map(async (p) => [p.id, await signedUrl(p.img)] as const)).then((r) => { if (live) setUrls(Object.fromEntries(r)); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const sides = sheetsLayout(pages.length, size);
  const bind = layout === 'book';
  const land = sides[0]?.land ?? false;
  const [sw, sh] = land ? [H, W] : [W, H];

  return (
    <div className="print-root">
      <style>{`
        @page { size: letter ${land ? 'landscape' : 'portrait'}; margin: 0; }
        @media print {
          .no-print { display: none !important; }
          html, body, .print-root { background: #fff !important; margin: 0 !important; padding: 0 !important; }
          .mb-sheet { width: ${sw}in !important; height: ${sh}in !important; box-shadow: none !important; border: 0 !important; border-radius: 0 !important; margin: 0 !important; break-after: page; }
          .mb-sheet:last-child { break-after: auto; }
        }
        .mb-sheet { background: #fff; margin: 0 auto 24px; width: min(100%, ${sw}in); aspect-ratio: ${sw} / ${sh}; position: relative; overflow: hidden; box-shadow: 0 6px 0 var(--shadow); border: 3px solid var(--ink); border-radius: 6px; }
        .mb-sheet svg.mb-guides { position: absolute; inset: 0; width: 100%; height: 100%; }
        .mb-box { position: absolute; display: grid; place-items: center; padding: ${(0.08 / sw) * 100}%; }
        .mb-box img { max-width: 100%; max-height: 100%; object-fit: contain; display: block; }
        .mb-list { display: grid; gap: 8px; grid-template-columns: repeat(auto-fill, minmax(116px, 1fr)); }
        .mb-list li { display: grid; gap: 4px; }
      `}</style>
      <div className="no-print wrap !gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <BackButton fallback="/books" />
          <button className="btn primary" disabled={!pages.length} onClick={() => window.print()}><Printer size={18} /> Print</button>
          <button className="mode" aria-pressed={layout === 'book'} onClick={() => setLayout('book')}>Book</button>
          <button className="mode" aria-pressed={layout === 'sheets'} onClick={() => setLayout('sheets')}>Sheets</button>
          {SIZES.map((n) => <button key={n} className="mode" aria-pressed={size === n} onClick={() => setSize(n)}>{n}×{n} in</button>)}
        </div>
        {!pages.length ? <p className="empty">No book pages in the basket</p> : (
          <ul className="mb-list m-0 list-none p-0">
            {pages.map((p, i) => (
              <li key={p.id}>
                <Thumb path={p.img ?? null} ratio="aspect-square" />
                <div className="flex gap-1">
                  <button className="btn small icon" aria-label="Earlier" disabled={i === 0} onClick={() => basket.move(p, -1)}><ArrowUp size={13} /></button>
                  <button className="btn small icon" aria-label="Later" disabled={i === pages.length - 1} onClick={() => basket.move(p, 1)}><ArrowDown size={13} /></button>
                  <button className="btn small icon ml-auto" aria-label="Take out" onClick={() => basket.remove([p])}><X size={13} /></button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {pages.length > 0 && <p className="sub text-sm">{sides.length} {sides.length === 1 ? 'sheet' : 'sheets'}</p>}
      </div>

      {pages.length > 0 && sides.map((sd, i) => (
        <div key={i} className="mb-sheet">
          <svg className="mb-guides" viewBox={`0 0 ${sw} ${sh}`} preserveAspectRatio="none" aria-hidden>
            {sd.cuts.map((c, j) => <line key={j} {...c} stroke="#c9c4cc" strokeWidth={0.008} />)}
          </svg>
          {sd.boxes.map((b, j) => {
            const pg = b.p == null ? null : pages[b.p];
            const url = pg ? urls[pg.id] : null;
            return (
              <div key={j} className="mb-box" style={{ left: `${(b.x / sw) * 100}%`, top: `${(b.y / sh) * 100}%`, width: `${(size / sw) * 100}%`, height: `${(size / sh) * 100}%`, ...(bind ? { paddingLeft: `${(BIND / sw) * 100}%` } : {}) }}>
                {url && <img src={url} alt={pg!.name} />}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
