'use client';
// Choosing the drawing a tutorial's worksheet prints with: one of my practice drawings (from my practice
// workbooks, or a picture I upload or paste), the drawing of a tutorial from one of my tutorial books, an empty
// box to draw in, or no drawing at all. Used when saving a tutorial, in the tutorial's big view (its usual
// drawing) and on the print sheet (for one card only).
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';
import { lockScroll } from '@/components/ui';
import { PasteButton, usePastedPictures } from '@/components/PasteImage';
import { MY_DRAWINGS, addDrawing, byBook, deleteDrawing, usePictureUrls, type ArtPick, type Drawing, type Tutorial } from '@/lib/library/tutorials';
import '@/components/templates/templates.css';
import './library.css';

/** A window over everything else (the tutorial's big view, the print sheet's own windows). Esc closes only this one. */
export function TopModal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); e.stopImmediatePropagation(); close.current(); } };
    document.addEventListener('keydown', k, true);
    const unlock = lockScroll();
    return () => { document.removeEventListener('keydown', k, true); unlock(); };
  }, []);
  return (
    <div className="tp-modal dp-modal" role="dialog" aria-modal="true" aria-label={title} onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="tp-mbox dp-box" style={wide ? undefined : { width: 'min(640px, 100%)' }}>
        <div className="tp-mhead"><h2>{title}</h2><button className="tp-x" aria-label="Close" onClick={onClose}>✕</button></div>
        <div className="dp-body">{children}</div>
      </div>
    </div>
  );
}

type Tab = 'practice' | 'books';
export function DrawingPicker({ tutorial, value, usual, drawings, tutorials, onPick, onAdded, onDeleted, onClose, say }: {
  /** the tutorial the worksheet is for, when it's saved already: offers its own drawing */
  tutorial?: Tutorial | null;
  /** what's chosen now ('own', 'box', 'none', 't:…', 'd:…'); null = nothing of its own (see usual) */
  value: ArtPick | null;
  /** on a print card: offers "the tutorial's usual drawing" (picks null), with this name for it */
  usual?: string;
  drawings: Drawing[];
  tutorials: Tutorial[];
  onPick: (v: ArtPick | null) => void;
  onAdded: (d: Drawing) => void;
  onDeleted: (d: Drawing) => void;
  onClose: () => void;
  say: (msg: string) => void;
}) {
  const bookTuts = useMemo(() => tutorials.filter((t) => t.drawing_path && t.id !== tutorial?.id), [tutorials, tutorial]);
  const [tab, setTab] = useState<Tab>(value?.startsWith('t:') || !drawings.length && bookTuts.length ? 'books' : 'practice');
  const [group, setGroup] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const find = q.trim().toLowerCase();
  const pick = (v: ArtPick | null) => { onPick(v); onClose(); };

  // practice drawings by what they're good for; the ones I uploaded first
  const dGroups = useMemo(() => {
    const names: string[] = [];
    for (const d of [...drawings.filter((x) => x.book === MY_DRAWINGS), ...drawings]) { const s = d.section || d.book; if (!names.includes(s)) names.push(s); }
    return names;
  }, [drawings]);
  const tBooks = useMemo(() => byBook(bookTuts), [bookTuts]);
  const groups = tab === 'practice' ? dGroups : tBooks.map((b) => b.name);
  useEffect(() => setGroup(null), [tab]);

  const dShown = drawings.filter((d) => (!group || (d.section || d.book) === group) && (!find || `${d.name} ${d.section ?? ''} ${d.tags.join(' ')}`.toLowerCase().includes(find)));
  const tShown = tBooks.filter((b) => !group || b.name === group).flatMap((b) => b.sections.flatMap((s) => s.list.filter((t) => !find || `${t.name} ${s.name}`.toLowerCase().includes(find))));
  const urls = usePictureUrls(tab === 'practice' ? dShown.map((d) => d.path) : tShown.slice(0, 300).map((t) => t.drawing_path!));

  async function add(files: File[]) {
    const f = files[0];
    if (!f || busy) return;
    setBusy(true);
    try {
      const d = await addDrawing(f, tutorial?.name ? `${tutorial.name} drawing` : 'My drawing');
      onAdded(d);
      pick('d:' + d.id);
    } catch (e) { say(e instanceof Error ? e.message : 'Could not save that picture'); }
    setBusy(false);
  }
  usePastedPictures(add);
  async function remove(d: Drawing) {
    if (!confirm(`Delete “${d.name}” from your drawings? Worksheets that use it go back to an empty box.`)) return;
    try { await deleteDrawing(d); onDeleted(d); } catch (e) { say(e instanceof Error ? e.message : 'Could not delete it'); }
  }

  const on = (v: ArtPick | null) => (value ?? null) === v;
  const tile = (key: string, v: ArtPick, name: string, sub: string, path: string, extra?: ReactNode) => (
    <div key={key} className="dp-cell">
      <button type="button" className="tu-tile dp-tile" aria-pressed={on(v)} onClick={() => pick(v)}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <span className="tu-pic dp-pic">{urls.get(path) && <img src={urls.get(path)} alt="" loading="lazy" />}</span>
        <b>{name}</b>
        {sub && <small>{sub}</small>}
      </button>
      {extra}
    </div>
  );

  return (
    <TopModal title="Worksheet drawing" onClose={onClose} wide>
      <div className="dp-quick">
        {usual !== undefined && <button type="button" className="dp-opt" aria-pressed={on(null)} onClick={() => pick(null)}><b>The tutorial&apos;s usual</b><small>{usual}</small></button>}
        {tutorial?.drawing_path && <button type="button" className="dp-opt" aria-pressed={on('own')} onClick={() => pick('own')}><b>Its own drawing</b><small>from the tutorial book</small></button>}
        <button type="button" className="dp-opt" aria-pressed={on('box')} onClick={() => pick('box')}><b>An empty box</b><small>to draw it myself</small></button>
        <button type="button" className="dp-opt" aria-pressed={on('none')} onClick={() => pick('none')}><b>No drawing</b><small>more room for swatches and tests</small></button>
      </div>

      <div className="dp-own">
        <b>My own picture</b>
        <label className="btn small">
          <ImagePlus size={15} /> {busy ? 'Saving…' : 'Upload'}
          <input type="file" accept="image/*" hidden disabled={busy} onChange={(e) => { const fs = [...(e.target.files ?? [])]; e.target.value = ''; add(fs); }} />
        </label>
        <PasteButton onFiles={add} say={say} label="Paste" />
        <small className="sub">or press Ctrl+V. It joins your practice drawings, to use again.</small>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Which drawings">
          <button type="button" className="mode tp-mode-sm" aria-pressed={tab === 'practice'} onClick={() => setTab('practice')}>Practice drawings · {drawings.length}</button>
          <button type="button" className="mode tp-mode-sm" aria-pressed={tab === 'books'} onClick={() => setTab('books')}>From my tutorial books · {bookTuts.length}</button>
        </div>
        <input className="input tu-find" type="search" placeholder="Find a drawing" aria-label="Find a drawing" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {groups.length > 1 && (
        <div className="tp-chips">
          <button className="filter" aria-pressed={!group} onClick={() => setGroup(null)}>All</button>
          {groups.map((g) => <button key={g} className="filter" aria-pressed={group === g} onClick={() => setGroup(g)}>{g}</button>)}
        </div>
      )}

      {tab === 'practice' ? (
        !drawings.length ? <p className="sub">No practice drawings yet. Upload or paste one above, or ask Claude to add the ones from your practice workbooks with your import key.</p>
          : !dShown.length ? <p className="sub">Nothing matches “{q}”.</p>
          : <div className="tu-grid dp-grid">{dShown.map((d) => tile(d.id, 'd:' + d.id, d.name, group ? '' : d.section ?? '', d.path,
            d.book === MY_DRAWINGS ? <button type="button" className="tp-x dp-del" aria-label={`Delete ${d.name}`} onClick={() => remove(d)}><Trash2 size={13} /></button> : null))}</div>
      ) : (
        !bookTuts.length ? <p className="sub">No tutorial book drawings yet.</p>
          : !tShown.length ? <p className="sub">Nothing matches “{q}”.</p>
          : <>
            <div className="tu-grid dp-grid">{tShown.slice(0, 300).map((t) => tile(t.id, 't:' + t.id, t.name, t.section ?? '', t.drawing_path!))}</div>
            {tShown.length > 300 && <p className="sub">Showing the first 300. Pick a book or type a name to narrow it down.</p>}
          </>
      )}
    </TopModal>
  );
}
