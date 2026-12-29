'use client';
// Tutorials, inside the Patterns tab: every tutorial from my tutorial books, by book and chapter.
// A tutorial has two sides that travel together. Its color steps are for the screen: open one big and follow
// along. Its worksheet (the practice drawing, a numbered swatch for each color, a test box) is for paper: add it
// to the print sheet from here, next to my other cards. The basket takes a tutorial to a coloring session.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Printer, ShoppingBasket, X } from 'lucide-react';
import { ErrorNote, Loading, lockScroll, useAsync } from '@/components/ui';
import { basket, useBasket } from '@/lib/basket';
import { svgCard, tutorialCard, TUTORIAL_H, TUTORIAL_W, type Ctx } from '@/lib/templates/draw';
import { photoUrl } from '@/lib/library/patterns';
import { tableMissing } from '@/lib/library/markers';
import { byBook, loadTutorials, TUTORIALS_UPDATE, usePictureUrls, whereOf, type Tutorial } from '@/lib/library/tutorials';
import { addCard, useCardStyle, type Toast } from './common';

type Side = 'steps' | 'sheet' | 'both';
const SIDES: [Side, string][] = [['steps', 'Steps'], ['sheet', 'Worksheet'], ['both', 'Both']];
const colorsOf = (t: Tutorial) => `${t.swatches} ${t.swatches === 1 ? 'color' : 'colors'}`;

export function TutorialsView({ toast }: { toast: Toast }) {
  const { data: list, error, loading } = useAsync(loadTutorials, []);
  const [book, setBook] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<number | null>(null);
  const books = useMemo(() => byBook(list ?? []), [list]);
  const find = q.trim().toLowerCase();
  const shown = useMemo(() => books.filter((b) => !book || b.name === book)
    .map((b) => ({ ...b, sections: b.sections.map((s) => ({ ...s, list: s.list.filter((t) => !find || `${t.name} ${s.name}`.toLowerCase().includes(find)) })).filter((s) => s.list.length) }))
    .filter((b) => b.sections.length), [books, book, find]);
  // the big viewer steps through what's on screen, in the same order
  const flat = useMemo(() => shown.flatMap((b) => b.sections.flatMap((s) => s.list)), [shown]);
  const pics = usePictureUrls(useMemo(() => flat.map((t) => t.steps_path), [flat]));

  if (error) {
    return (
      <section className="card grid gap-2">
        {tableMissing(error) ? (
          <div className="lb-empty">
            <b>Almost ready</b>
            <span>Tutorials need a one-time update in Supabase before they can show: <code>supabase/migrations/{TUTORIALS_UPDATE}</code>. Once it&apos;s run, your tutorial books can be added.</span>
          </div>
        ) : <ErrorNote error={error} />}
      </section>
    );
  }
  if (loading || !list) return <section className="card"><Loading what="your tutorials" /></section>;
  if (!list.length) {
    return (
      <section className="card grid gap-2">
        <div className="lb-empty">
          <b>No tutorials yet</b>
          <span>Tutorials come from your tutorial books: each one keeps the book&apos;s color steps for the screen and its practice drawing for a worksheet to print. Ask Claude to add a book&apos;s tutorials with your import key.</span>
        </div>
      </section>
    );
  }

  return (
    <section className="card grid gap-2">
      <div className="lb-head">
        <div><h2>Tutorials <small className="sub">{list.length}</small></h2></div>
        <input className="input tu-find" type="search" placeholder="Find a tutorial" aria-label="Find a tutorial" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {books.length > 1 && (
        <div className="tp-chips">
          <button className="filter" aria-pressed={!book} onClick={() => setBook(null)}>All books · {list.length}</button>
          {books.map((b) => <button key={b.name} className="filter" aria-pressed={book === b.name} onClick={() => setBook(b.name)}>{b.name} · {b.count}</button>)}
        </div>
      )}
      {!shown.length && <p className="sub">Nothing matches “{q}”.</p>}
      {shown.map((b) => (
        <div key={b.name} className="grid gap-2">
          {(!book || books.length === 1) && <h3 className="tu-book">{b.name}</h3>}
          {b.sections.map((s) => (
            <div key={s.name} className="grid gap-1.5">
              {s.name && <h4 className="tu-sec">{s.name} <span className="sub">{s.list.length}</span></h4>}
              <div className="tu-grid">
                {s.list.map((t) => (
                  <button key={t.id} type="button" className="tu-tile" onClick={() => setOpen(flat.indexOf(t))}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <span className="tu-pic">{pics.get(t.steps_path) && <img src={pics.get(t.steps_path)} alt="" loading="lazy" />}</span>
                    <b>{t.name}</b>
                    <small>{t.page != null ? `p. ${t.page} · ` : ''}{colorsOf(t)}</small>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      ))}
      {open !== null && flat[open] && <TutorialViewer list={flat} index={open} onIndex={setOpen} onClose={() => setOpen(null)} toast={toast} />}
    </section>
  );
}

/** One tutorial, as big as the screen allows: its steps, its worksheet, or both. Swipe or use the arrows for the next one. */
function TutorialViewer({ list, index, onIndex, onClose, toast }: { list: Tutorial[]; index: number; onIndex: (i: number) => void; onClose: () => void; toast: Toast }) {
  const t = list[index];
  const [side, setSide] = useState<Side>('steps');
  const { ctx, mode } = useCardStyle();
  const [, setArt] = useState(0);
  const bump = useCallback(() => setArt((v) => v + 1), []);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const go = useCallback((d: number) => onIndex((index + d + list.length) % list.length), [index, list.length, onIndex]);
  // this one's steps, and its neighbours' so the next swipe is instant
  const near = useMemo(() => [0, 1, -1].map((d) => list[(index + d + list.length) % list.length].steps_path), [list, index]);
  const urls = usePictureUrls(near);
  const steps = urls.get(t.steps_path);
  useEffect(() => { near.slice(1).forEach((p) => { const u = urls.get(p); if (u) { const im = new Image(); im.src = u; } }); }, [near, urls]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); if (e.key === 'ArrowLeft') go(-1); if (e.key === 'ArrowRight') go(1); };
    window.addEventListener('keydown', k);
    const unlock = lockScroll();
    return () => { window.removeEventListener('keydown', k); unlock(); };
  }, [go, onClose]);
  const inBasket = useBasket().some((x) => x.t === 'tsteps' && x.id === t.id);

  // on screen the worksheet shows the book's colors beside the numbers (when the book prints them); it prints in my own print style
  const sheet = side === 'steps' ? '' : svgCard(TUTORIAL_W, TUTORIAL_H, tutorialCard(
    { name: t.name, where: whereOf(t), art: photoUrl(t.drawing_path, bump), n: t.swatches, mine: t.my_colors, book: t.colors },
    { ...ctx, mode: 'both' } as Ctx, t.position), 3);

  return (
    <div className="tu-view" role="dialog" aria-modal="true" aria-label={t.name}
      onTouchStart={(e) => { touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }}
      onTouchEnd={(e) => {
        const s = touch.current; touch.current = null;
        if (!s) return;
        const dx = e.changedTouches[0].clientX - s.x, dy = e.changedTouches[0].clientY - s.y;
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) go(dx < 0 ? 1 : -1);
        else if (dy > 90 && Math.abs(dy) > Math.abs(dx)) onClose();
      }}>
      <div className="tu-vbar">
        <span className="tu-vname">{t.name} <small>{whereOf(t)} · {colorsOf(t)} · {index + 1} / {list.length}</small></span>
        <button className="btn small icon" onClick={onClose} aria-label="Close"><X size={18} /></button>
      </div>
      <div className={`tu-stage ${side}`} onClick={(e) => e.target === e.currentTarget && onClose()}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {side !== 'sheet' && (steps ? <img className="tu-steps" src={steps} alt={`${t.name}: the color steps`} draggable={false} /> : <span className="tu-wait">Loading…</span>)}
        {side !== 'steps' && <div className="tu-sheet" dangerouslySetInnerHTML={{ __html: sheet }} />}
      </div>
      <div className="tu-vfoot">
        {list.length > 1 && <button className="btn icon" onClick={() => go(-1)} aria-label="Previous tutorial"><ChevronLeft size={22} /></button>}
        <div className="tu-sides" role="group" aria-label="What to show">
          {SIDES.map(([v, l]) => <button key={v} type="button" className="mode tp-mode-sm" aria-pressed={side === v} onClick={() => setSide(v)}>{l}</button>)}
        </div>
        <button className="btn" onClick={() => addCard({ kind: 'tutorial', ref: t.id, mode }, `${t.name} worksheet`, toast)}><Printer size={16} /> Print the worksheet</button>
        <button className="btn" aria-pressed={inBasket}
          onClick={() => toast(basket.toggle({ t: 'tsteps', id: t.id, name: t.name, img: t.drawing_path, hexes: t.colors }) ? <>In your basket 🧺. Open the basket to start a coloring session with it, or add it to one.</> : 'Taken out of the basket.')}>
          <ShoppingBasket size={16} /> {inBasket ? 'In the basket' : 'For a session'}
        </button>
        {list.length > 1 && <button className="btn icon" onClick={() => go(1)} aria-label="Next tutorial"><ChevronRight size={22} /></button>}
      </div>
    </div>
  );
}
