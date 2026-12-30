'use client';
// Tutorials, inside the Patterns tab: every tutorial from my tutorial books, by book and chapter, and the ones I
// found online (a video, a pin, a post), by site.
// A tutorial has two sides that travel together. Its color steps are for the screen: open one big and follow
// along (one from the web opens its link from there). Its worksheet (the practice drawing, a numbered swatch for
// each color, a test box) is for paper: add it to the print sheet from here, next to my other cards. The drawing
// is a choice: the tutorial's own, a practice drawing, an empty box or none. The basket takes a tutorial to a
// coloring session.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ExternalLink, Pencil, Plus, Printer, ShoppingBasket, Trash2, X } from 'lucide-react';
import { ErrorNote, Loading, lockScroll, useAsync } from '@/components/ui';
import { basket, useBasket } from '@/lib/basket';
import { svgCard, tutorialCard, TUTORIAL_H, TUTORIAL_W, type Ctx } from '@/lib/templates/draw';
import { tutorialSlot } from '@/lib/templates/sheet';
import { tableMissing } from '@/lib/library/markers';
import {
  artName, artOf, byBook, deleteWebTutorial, loadDrawings, loadTutorials, setTutorialDrawing, tilePic, TUTORIALS_UPDATE, usePictureUrls, WEB_UPDATE, webTutorialsReady, whereOf,
  type ArtLib, type Drawing, type Tutorial,
} from '@/lib/library/tutorials';
import { addCard, useCardStyle, type Toast } from './common';
import { DrawingPicker, TopModal } from './DrawingPicker';
import { TutorialForm } from './TutorialForm';

type Side = 'steps' | 'sheet' | 'both';
const SIDES: [Side, string][] = [['steps', 'Steps'], ['sheet', 'Worksheet'], ['both', 'Both']];
const colorsOf = (t: Tutorial) => `${t.swatches} ${t.swatches === 1 ? 'color' : 'colors'}`;
/** "p. 12 · 5 colors" under a tile; one from the web says who made it instead of a page */
const underOf = (t: Tutorial) => [t.online ? t.artist : t.page != null ? `p. ${t.page}` : '', t.swatches || !t.online ? colorsOf(t) : ''].filter(Boolean).join(' · ');

export function TutorialsView({ toast }: { toast: Toast }) {
  const loaded = useAsync(async () => { const list = await loadTutorials(); return { list, drawings: await loadDrawings().catch(() => [] as Drawing[]), web: webTutorialsReady() }; }, []);
  const { error, loading } = loaded;
  // what's on screen follows what I add, change and delete here
  const [list, setList] = useState<Tutorial[] | null>(null);
  const [drawings, setDrawings] = useState<Drawing[]>([]);
  useEffect(() => { if (loaded.data) { setList(loaded.data.list); setDrawings(loaded.data.drawings); } }, [loaded.data]);
  const lib: ArtLib = useMemo(() => ({ tutorials: new Map((list ?? []).map((t) => [t.id, t])), drawings: new Map(drawings.map((d) => [d.id, d])) }), [list, drawings]);
  const [form, setForm] = useState<{ edit?: Tutorial } | null>(null);
  const say = useCallback((m: string) => toast(m, undefined, true), [toast]);
  const webOk = loaded.data?.web ?? true;
  const [book, setBook] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<number | null>(null);
  const books = useMemo(() => byBook(list ?? []), [list]);
  const find = q.trim().toLowerCase();
  const shown = useMemo(() => books.filter((b) => !book || b.name === book)
    .map((b) => ({ ...b, sections: b.sections.map((s) => ({ ...s, list: s.list.filter((t) => !find || `${t.name} ${s.name} ${t.artist ?? ''} ${t.tags.join(' ')}`.toLowerCase().includes(find)) })).filter((s) => s.list.length) }))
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
  const addBtn = webOk
    ? <button className="btn primary" onClick={() => setForm({})}><Plus size={16} /> Add a tutorial</button>
    : <small className="sub">Adding tutorials from the web needs a one-time update in Supabase: <code>supabase/migrations/{WEB_UPDATE}</code></small>;
  const formWin = form && (
    <TopModal title={form.edit ? 'Change this tutorial' : 'Add a tutorial'} onClose={() => setForm(null)}>
      <TutorialForm edit={form.edit} say={say} onCancel={() => setForm(null)}
        onSaved={(t) => {
          setList((l) => (form.edit ? (l ?? []).map((x) => (x.id === t.id ? t : x)) : [t, ...(l ?? [])]));
          setForm(null);
          toast(form.edit ? <>Saved <b>{t.name}</b>.</> : <>Added <b>{t.name}</b> to your tutorials 🎓</>);
        }} />
    </TopModal>
  );
  if (!list.length) {
    return (
      <section className="card grid gap-2">
        <div className="lb-empty">
          <b>No tutorials yet</b>
          <span>Tutorials come from your tutorial books (ask Claude to add a book&apos;s tutorials with your import key) and from the web: a video, a pin or a post you want to follow along with.</span>
          {addBtn}
        </div>
        {formWin}
      </section>
    );
  }

  return (
    <section className="card grid gap-2">
      <div className="lb-head">
        <div><h2>Tutorials <small className="sub">{list.length}</small></h2></div>
        <div className="flex flex-wrap items-center gap-2">
          <input className="input tu-find" type="search" placeholder="Find a tutorial" aria-label="Find a tutorial" value={q} onChange={(e) => setQ(e.target.value)} />
          {addBtn}
        </div>
      </div>
      {books.length > 1 && (
        <div className="tp-chips">
          <button className="filter" aria-pressed={!book} onClick={() => setBook(null)}>All · {list.length}</button>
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
                    <small>{underOf(t)}</small>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      ))}
      {open !== null && flat[open] && (
        <TutorialViewer list={flat} index={open} onIndex={setOpen} onClose={() => setOpen(null)} toast={toast} lib={lib} drawings={drawings} all={list} webOk={webOk}
          onEdit={(t) => setForm({ edit: t })}
          onChanged={(t) => setList((l) => (l ?? []).map((x) => (x.id === t.id ? t : x)))}
          onDeleted={(t) => { setOpen(null); setList((l) => (l ?? []).filter((x) => x.id !== t.id)); }}
          onDrawings={setDrawings} />
      )}
      {formWin}
    </section>
  );
}

/** One tutorial, as big as the screen allows: its steps, its worksheet, or both. Swipe or use the arrows for the next one. */
function TutorialViewer({ list, index, onIndex, onClose, toast, lib, drawings, all, webOk, onEdit, onChanged, onDeleted, onDrawings }: {
  list: Tutorial[]; index: number; onIndex: (i: number) => void; onClose: () => void; toast: Toast;
  lib: ArtLib; drawings: Drawing[]; all: Tutorial[]; webOk: boolean;
  onEdit: (t: Tutorial) => void; onChanged: (t: Tutorial) => void; onDeleted: (t: Tutorial) => void; onDrawings: (fn: (d: Drawing[]) => Drawing[]) => void;
}) {
  const t = list[index];
  const [side, setSide] = useState<Side>('steps');
  const [picking, setPicking] = useState(false);
  const say = (m: string) => toast(m, undefined, true);
  const art = artOf(t, null, lib);
  async function pickDrawing(v: string | null) {
    try { await setTutorialDrawing(t.id, v); onChanged({ ...t, drawing: v && v !== 'own' ? v : null }); } catch (e) { say(e instanceof Error ? e.message : 'Could not change the drawing'); }
  }
  async function remove() {
    if (!confirm(`Delete “${t.name}” from your tutorials? Its picture is deleted too.`)) return;
    try { await deleteWebTutorial(t); onDeleted(t); toast('Deleted.'); } catch (e) { say(e instanceof Error ? e.message : 'Could not delete it'); }
  }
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
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.('input, textarea, select, .dp-modal')) return; // typing in a window on top of this one
      if (e.key === 'Escape') onClose(); if (e.key === 'ArrowLeft') go(-1); if (e.key === 'ArrowRight') go(1);
    };
    window.addEventListener('keydown', k);
    const unlock = lockScroll();
    return () => { window.removeEventListener('keydown', k); unlock(); };
  }, [go, onClose]);
  const inBasket = useBasket().some((x) => x.t === 'tsteps' && x.id === t.id);

  // on screen the worksheet shows the book's colors beside the numbers (when the book prints them); it prints in my own print style
  const sheet = side === 'steps' ? '' : svgCard(TUTORIAL_W, TUTORIAL_H, tutorialCard(tutorialSlot(t, null, lib, bump), { ...ctx, mode: 'both' } as Ctx, t.position), 3);

  return (
    <>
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
        <span className="flex flex-none items-center gap-1.5">
          {t.online && <button className="btn small icon" onClick={() => onEdit(t)} aria-label="Change this tutorial" title="Change"><Pencil size={16} /></button>}
          {t.online && <button className="btn small icon" onClick={remove} aria-label="Delete this tutorial" title="Delete"><Trash2 size={16} /></button>}
          <button className="btn small icon" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </span>
      </div>
      <div className={`tu-stage ${side}`} onClick={(e) => e.target === e.currentTarget && onClose()}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {side !== 'sheet' && (steps ? <img className="tu-steps" src={steps} alt={t.online ? t.name : `${t.name}: the color steps`} draggable={false} /> : <span className="tu-wait">Loading…</span>)}
        {side !== 'steps' && <div className="tu-sheet" dangerouslySetInnerHTML={{ __html: sheet }} />}
      </div>
      <div className="tu-vfoot">
        {list.length > 1 && <button className="btn icon" onClick={() => go(-1)} aria-label="Previous tutorial"><ChevronLeft size={22} /></button>}
        {t.link && <a className="btn primary" href={t.link} target="_blank" rel="noopener noreferrer"><ExternalLink size={16} /> Watch the tutorial</a>}
        <div className="tu-sides" role="group" aria-label="What to show">
          {SIDES.map(([v, l]) => <button key={v} type="button" className="mode tp-mode-sm" aria-pressed={side === v} onClick={() => setSide(v)}>{v === 'steps' && t.online ? 'Picture' : l}</button>)}
        </div>
        {webOk && <button className="btn" onClick={() => setPicking(true)} title="The drawing its worksheet prints with"><Pencil size={16} /> Drawing: {artName(art)}</button>}
        <button className="btn" onClick={() => addCard({ kind: 'tutorial', ref: t.id, mode }, `${t.name} worksheet`, toast)}><Printer size={16} /> Print the worksheet</button>
        <button className="btn" aria-pressed={inBasket}
          onClick={() => toast(basket.toggle({ t: 'tsteps', id: t.id, name: t.name, img: tilePic(t, lib), hexes: t.colors }) ? <>In your basket 🧺. Open the basket to start a coloring session with it, or add it to one.</> : 'Taken out of the basket.')}>
          <ShoppingBasket size={16} /> {inBasket ? 'In the basket' : 'For a session'}
        </button>
        {list.length > 1 && <button className="btn icon" onClick={() => go(1)} aria-label="Next tutorial"><ChevronRight size={22} /></button>}
      </div>
    </div>
      {picking && (
        <DrawingPicker tutorial={t} value={t.drawing ?? (t.drawing_path ? 'own' : 'box')} drawings={drawings} tutorials={all}
          onPick={(v) => { pickDrawing(v); if (side === 'steps') setSide('both'); }}
          onAdded={(d) => onDrawings((x) => [d, ...x])} onDeleted={(d) => onDrawings((x) => x.filter((y) => y.id !== d.id))}
          onClose={() => setPicking(false)} say={say} />
      )}
    </>
  );
}
