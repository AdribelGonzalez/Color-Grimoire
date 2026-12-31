'use client';
// Mini book: the book pages in my basket, or a whole book (?book=<id>), printed small (4 × 4 in like Cozy
// Countdown). A long book splits into several booklets, so each stays thin enough to fold and staple.
// Sheets: one side, cut apart. Book: 2-sided strips 2 pages wide that fold, nest and staple at the center
// (saddle stitch), with the pictures arranged so none lands behind another.
import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ArrowDown, ArrowUp, FileDown, Printer, X } from 'lucide-react';
import { basket, useBasket, type BItem } from '@/lib/basket';
import { loadBookPages } from '@/lib/books';
import { signedUrl, supabase } from '@/lib/supabase';
import { usePrintBlocked } from '@/lib/usePrint';
import { Thumb } from '@/components/Thumb';
import { BackButton, useToast } from '@/components/ui';

type Layout = 'sheets' | 'book';
const W = 8.5, H = 11, M = 0.25; // letter, inches; M = printer margin kept clear
const SIZES = [4, 5];
const GRAY = 0.45; // "Gray lines": the drawing's black lines print this dark (light gray, easy to color over)
const PER = [12, 24, 0]; // pictures per booklet (0 = all in one)

/** A page box on a sheet, in inches from the sheet's top left. `p` = page index, null = blank. */
interface Box { x: number; y: number; p: number | null }
interface Side { land: boolean; boxes: Box[]; cuts: { x1: number; y1: number; x2: number; y2: number }[]; folds: number[][]; back?: boolean }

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
    out.push({ land, boxes, cuts: cutLines(boxes, s, s, sw, sh), folds: [] });
  }
  return out;
}

function bookLayout(n: number, s: number): Side[] {
  // book pages: every picture is a right-hand page with a blank left page facing it, so on the
  // 2-sided sheet each picture's back is blank (alcohol markers bleed through)
  const N = Math.max(4, Math.ceil((2 * n) / 4) * 4);
  const folios = N / 4;
  const fit = (w: number, h: number) => (2 * s <= w - 2 * M ? Math.floor((h - 2 * M) / s) : 0);
  const land = fit(H, W) > fit(W, H);
  const rows = Math.max(1, land ? fit(H, W) : fit(W, H));
  const [sw, sh] = land ? [H, W] : [W, H];
  const x0 = (sw - 2 * s) / 2, y0 = (sh - rows * s) / 2;
  const pg = (i: number) => (i % 2 === 0 && i / 2 < n ? i / 2 : null);
  const out: Side[] = [];
  for (let k = 0; k * rows < folios; k++) {
    const front: Box[] = [], back: Box[] = [], spreads: Box[] = [];
    for (let r = 0; r < rows && k * rows + r < folios; r++) {
      const f = k * rows + r, y = y0 + r * s;
      spreads.push({ x: x0, y, p: 0 });
      // saddle stitch, outermost strip first: front = last·first, back = second·second-to-last
      front.push({ x: x0, y, p: pg(N - 1 - 2 * f) }, { x: x0 + s, y, p: pg(2 * f) });
      back.push({ x: x0, y, p: pg(2 * f + 1) }, { x: x0 + s, y, p: pg(N - 2 - 2 * f) });
    }
    const cuts = cutLines(spreads, 2 * s, s, sw, sh);
    const folds = spreads.map((b) => [x0 + s, b.y, b.y + s]);
    out.push({ land, boxes: front, cuts, folds }, { land, boxes: back, cuts, folds, back: true });
  }
  return out;
}

/** Several booklets one after another, `per` pictures each (0 = one booklet). */
function booksLayout(n: number, s: number, per: number): Side[] {
  const step = per > 0 ? per : Math.max(1, n);
  const out: Side[] = [];
  for (let c = 0; c < Math.max(1, n); c += step)
    for (const sd of bookLayout(Math.min(step, n - c), s)) out.push({ ...sd, boxes: sd.boxes.map((b) => ({ ...b, p: b.p == null ? null : b.p + c })) });
  return out;
}

/** Light cut guides along every box edge, out to the paper's edge. */
function cutLines(boxes: Box[], bw: number, bh: number, sw: number, sh: number) {
  const xs = new Set<number>(), ys = new Set<number>();
  for (const b of boxes) { xs.add(b.x); xs.add(b.x + bw); ys.add(b.y); ys.add(b.y + bh); }
  return [...[...xs].map((x) => ({ x1: x, y1: 0, x2: x, y2: sh })), ...[...ys].map((y) => ({ x1: 0, y1: y, x2: sw, y2: y }))];
}

/** The sheets as a PDF at true size (Print does nothing in the iPhone home-screen app). */
async function makePdf(sides: Side[], urls: (string | null)[], size: number, turned: (sd: Side) => boolean, grayLines = false): Promise<Blob> {
  const { PDFDocument, degrees, rgb } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  const cache = new Map<string, Awaited<ReturnType<typeof doc.embedPng>>>();
  async function embed(url: string) {
    if (cache.has(url)) return cache.get(url)!;
    const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
    let img;
    if (bytes[0] === 0x89 && bytes[1] === 0x50) img = await doc.embedPng(bytes);
    else if (bytes[0] === 0xff && bytes[1] === 0xd8) img = await doc.embedJpg(bytes);
    else { // anything else (webp…): through a canvas
      const bmp = await createImageBitmap(new Blob([bytes]));
      const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
      c.getContext('2d')!.drawImage(bmp, 0, 0);
      img = await doc.embedPng(await (await fetch(c.toDataURL('image/png'))).arrayBuffer());
    }
    cache.set(url, img);
    return img;
  }
  const PT = 72, gray = rgb(0.79, 0.77, 0.8), pad = 0.08 * PT;
  for (const sd of sides) {
    const [sw, sh] = sd.land ? [H, W] : [W, H];
    const page = doc.addPage([sw * PT, sh * PT]);
    const Y = (y: number) => (sh - y) * PT; // pdf y goes up
    for (const c of sd.cuts) page.drawLine({ start: { x: c.x1 * PT, y: Y(c.y1) }, end: { x: c.x2 * PT, y: Y(c.y2) }, thickness: 0.5, color: gray });
    for (const [x, y1, y2] of sd.folds) page.drawLine({ start: { x: x * PT, y: Y(y1) }, end: { x: x * PT, y: Y(y2) }, thickness: 0.5, color: gray, dashArray: [4, 4] });
    for (const b of sd.boxes) {
      const url = b.p == null ? null : urls[b.p];
      if (!url) continue;
      const img = await embed(url);
      const box = size * PT - 2 * pad;
      const k = Math.min(box / img.width, box / img.height);
      const w = img.width * k, h = img.height * k;
      page.drawImage(img, { x: b.x * PT + pad + (box - w) / 2, y: Y(b.y + size) + pad + (box - h) / 2, width: w, height: h, ...(grayLines ? { opacity: GRAY } : {}) });
    }
    if (turned(sd)) page.setRotation(degrees(180));
  }
  return new Blob([new Uint8Array(await doc.save())], { type: 'application/pdf' });
}

export default function MiniBookPage() {
  return <Suspense><MiniBook /></Suspense>;
}

function MiniBook() {
  const list = useBasket();
  const bookId = useSearchParams().get('book');
  // a whole book: its pages, in page order, kept here (not in the basket)
  const [own, setOwn] = useState<BItem[] | null>(null);
  useEffect(() => {
    if (!bookId) return;
    (async () => {
      const [{ data: b }, ps] = await Promise.all([supabase().from('books').select('title').eq('id', bookId).maybeSingle(), loadBookPages(bookId)]);
      const title = (b as { title?: string } | null)?.title ?? 'Page';
      setOwn(ps.map((p) => ({ t: 'bpage', id: p.id, name: `${title}${p.page_number ? ` p.${p.page_number}` : ''}`, img: p.image_path })));
    })().catch(() => setOwn([]));
  }, [bookId]);
  const pages = bookId ? own ?? [] : list.filter((x) => x.t === 'bpage');
  const move = (p: BItem, d: -1 | 1) => {
    if (!own) return basket.move(p, d);
    const i = own.indexOf(p), j = i + d, next = [...own];
    [next[i], next[j]] = [next[j], next[i]];
    setOwn(next);
  };
  const remove = (p: BItem) => (own ? setOwn(own.filter((x) => x !== p)) : basket.remove([p]));
  const [per, setPer] = useState(12);
  const [gray, setGray] = useState(false);
  const [layout, setLayout] = useState<Layout>('book');
  const [size, setSize] = useState(4);
  const [short, setShort] = useState(false);
  const [busy, setBusy] = useState(false);
  const noPrint = usePrintBlocked();
  const toast = useToast();
  const [urls, setUrls] = useState<Record<string, string | null>>({});
  const key = pages.map((p) => p.img ?? '').join('|');
  useEffect(() => {
    let live = true;
    Promise.all(pages.map(async (p) => [p.id, await signedUrl(p.img)] as const)).then((r) => { if (live) setUrls(Object.fromEntries(r)); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const split = layout === 'book' && pages.length > 12;
  const sides = layout === 'book' ? booksLayout(pages.length, size, split ? per : 0) : sheetsLayout(pages.length, size);
  const land = sides[0]?.land ?? false;
  const [sw, sh] = land ? [H, W] : [W, H];
  // the back of a 2-sided sheet turns 180° when the paper flips the other way than the strips' fold
  const turned = (sd: Side) => !!sd.back && (land ? !short : short);

  async function pdf() {
    setBusy(true);
    try {
      const blob = await makePdf(sides, pages.map((p) => urls[p.id] ?? null), size, turned, gray);
      const file = new File([blob], `mini-book-${size}in.pdf`, { type: 'application/pdf' });
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] }).catch(() => {});
      else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = file.name; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
      }
    } catch (e) { toast(e instanceof Error ? e.message : 'Could not make the PDF'); }
    setBusy(false);
  }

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
        .mb-list { display: grid; gap: 8px; grid-template-columns: repeat(auto-fill, minmax(132px, 1fr)); }
        .mb-list li { display: grid; gap: 4px; }
      `}</style>
      <div className="no-print wrap !gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <BackButton fallback="/books" />
          <button className="btn primary" disabled={!pages.length || busy} onClick={pdf}><FileDown size={18} /> {busy ? '…' : 'PDF'}</button>
          {!noPrint && <button className="btn icon" disabled={!pages.length} aria-label="Print" onClick={() => window.print()}><Printer size={18} /></button>}
          <button className="mode" aria-pressed={layout === 'book'} onClick={() => setLayout('book')}>Book</button>
          <button className="mode" aria-pressed={layout === 'sheets'} onClick={() => setLayout('sheets')}>Sheets</button>
          {layout === 'book' && <button className="mode" aria-pressed={short} onClick={() => setShort(!short)}>Flip short edge</button>}
          {split && PER.map((n) => <button key={n} className="mode" aria-pressed={per === n} onClick={() => setPer(n)}>{n ? `${n} per book` : 'All in one'}</button>)}
          <button className="mode" aria-pressed={gray} onClick={() => setGray(!gray)}>Gray lines</button>
          {SIZES.map((n) => <button key={n} className="mode" aria-pressed={size === n} onClick={() => setSize(n)}>{n}×{n} in</button>)}
        </div>
        {!pages.length ? <p className="empty">{bookId ? (own ? 'No pages' : '…') : 'No book pages in the basket'}</p> : (
          <ul className="mb-list m-0 list-none p-0">
            {pages.map((p, i) => (
              <li key={p.id}>
                <Thumb path={p.img ?? null} ratio="aspect-square" />
                <div className="flex gap-1">
                  <button className="btn small icon" aria-label="Earlier" disabled={i === 0} onClick={() => move(p, -1)}><ArrowUp size={13} /></button>
                  <button className="btn small icon" aria-label="Later" disabled={i === pages.length - 1} onClick={() => move(p, 1)}><ArrowDown size={13} /></button>
                  <button className="btn small icon ml-auto" aria-label="Take out" onClick={() => remove(p)}><X size={13} /></button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {pages.length > 0 && <p className="sub text-sm">{layout === 'book' ? `${split && per ? `${Math.ceil(pages.length / per)} books · ` : ''}${sides.length / 2} ${sides.length === 2 ? 'sheet' : 'sheets'} · 2-sided` : `${sides.length} ${sides.length === 1 ? 'sheet' : 'sheets'}`}</p>}
      </div>

      {pages.length > 0 && sides.map((sd, i) => (
        <div key={i} className="mb-sheet" style={turned(sd) ? { rotate: '180deg' } : undefined}>
          <svg className="mb-guides" viewBox={`0 0 ${sw} ${sh}`} preserveAspectRatio="none" aria-hidden>
            {sd.cuts.map((c, j) => <line key={j} {...c} stroke="#c9c4cc" strokeWidth={0.008} />)}
            {sd.folds.map(([x, y1, y2], j) => <line key={'f' + j} x1={x} x2={x} y1={y1} y2={y2} stroke="#c9c4cc" strokeWidth={0.008} strokeDasharray="0.06 0.06" />)}
          </svg>
          {sd.boxes.map((b, j) => {
            const pg = b.p == null ? null : pages[b.p];
            const url = pg ? urls[pg.id] : null;
            return (
              <div key={j} className="mb-box" style={{ left: `${(b.x / sw) * 100}%`, top: `${(b.y / sh) * 100}%`, width: `${(size / sw) * 100}%`, height: `${(size / sh) * 100}%` }}>
                {url && <img src={url} alt={pg!.name} style={gray ? { opacity: GRAY } : undefined} />}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
