'use client';
import { Picker } from './Picker';
// Book / palette / paper pickers for a planned page, each with an inline "+ New".
import { useState } from 'react';
import { BookOpen, Plus, Printer } from 'lucide-react';
import { quickAddBook, quickAddPalette, quickAddPaper, type ProjectOptions } from '@/lib/projects';
import { useAsync, useToast } from './ui';
import { loadArtists } from '@/lib/books';

/** colorOn: '' = not chosen (it follows the book: my physical copy if I have one, else a printout) */
export interface ProjectLinks { bookId: string; paletteId: string; paperId: string; colorOn: '' | 'book' | 'print' }
type BookRow = ProjectOptions['books'][number];

/** Where this page will be colored: in my physical book, or on a printout on my own paper (null = no book). */
function modeFor(colorOn: ProjectLinks['colorOn'], book: BookRow | undefined): 'book' | 'print' | null {
  if (!book) return null;
  if (colorOn === 'print' || (colorOn === 'book' && book.physical)) return colorOn;
  return book.physical ? 'book' : 'print';
}
/** The value to save as the page's color_on. */
export function colorOnFor(links: ProjectLinks, opts: ProjectOptions | null): 'book' | 'print' | null {
  if (!opts) return links.colorOn || null; // options not loaded yet: keep what it was
  return modeFor(links.colorOn, opts.books.find((x) => x.id === links.bookId));
}

export function ProjectFields({
  opts, value, onChange, onOptions,
}: {
  opts: ProjectOptions | null;
  value: ProjectLinks;
  onChange: (v: ProjectLinks) => void;
  onOptions: (o: ProjectOptions) => void;
}) {
  const toast = useToast();
  const [adding, setAdding] = useState<null | 'book' | 'palette' | 'paper'>(null);
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const artists = useAsync(loadArtists);
  const [kind, setKind] = useState('coloring_book');
  const [busy, setBusy] = useState(false);
  const o = opts ?? { books: [], palettes: [], papers: [] };

  async function create() {
    if (!a.trim()) return toast(adding === 'book' ? 'Title is needed' : 'Name is needed');
    setBusy(true);
    try {
      if (adding === 'book') {
        const row = await quickAddBook(a, b);
        onOptions({ ...o, books: [row, ...o.books] });
        onChange({ ...value, bookId: row.id, colorOn: '' });
      } else if (adding === 'palette') {
        const row = await quickAddPalette(a);
        onOptions({ ...o, palettes: [...o.palettes, row] });
        onChange({ ...value, paletteId: row.id });
        toast('Palette created: add its colors from Palettes');
      } else if (adding === 'paper') {
        const row = await quickAddPaper(b, a, kind);
        onOptions({ ...o, papers: [...o.papers, row] });
        onChange({ ...value, paperId: row.id });
      }
      setAdding(null); setA(''); setB('');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not add');
    } finally {
      setBusy(false);
    }
  }

  const book = o.books.find((x) => x.id === value.bookId);
  const mode = modeFor(value.colorOn, book);
  // both copies on hand (physical + digital or imported sheets): let me choose; otherwise it follows the book
  const canChoose = !!book?.physical && (!!book.digital || (book.pages ?? 0) > 0);

  /**
   * The paper to use after a change. Coloring in the physical book: the book's own paper (if it's not known yet, keep my
   * pick only if it's one of the likely book papers). A printout: drop the old book's paper so I pick one from my stash.
   */
  function paperAfter(m: 'book' | 'print' | null, b: BookRow | undefined, oldBookPaperIds: string[]) {
    if (m === 'book') return b?.paper_id || (bookPapers(o.papers, b).rows.some((x) => x.id === value.paperId) ? value.paperId : '');
    return oldBookPaperIds.includes(value.paperId) ? '' : value.paperId;
  }
  function pickBook(id: string) {
    const next = o.books.find((x) => x.id === id);
    const oldOwn = mode === 'book' ? bookPapers(o.papers, book).rows.map((x) => x.id) : [];
    onChange({ ...value, bookId: id, colorOn: '', paperId: paperAfter(modeFor('', next), next, oldOwn) });
  }
  function pickMode(m: 'book' | 'print') {
    onChange({ ...value, colorOn: m, paperId: paperAfter(m, book, bookPapers(o.papers, book).rows.map((x) => x.id)) });
  }

  const row = (key: 'book' | 'palette' | 'paper', label: string, select: React.ReactNode) => (
    <div className="grid gap-1.5">
      <div className="label">
        <span>{label}</span>
        <div className="flex gap-1.5">
          {select}
          <button type="button" className="btn small shrink-0" aria-pressed={adding === key} onClick={() => { setAdding(adding === key ? null : key); setA(''); setB(''); }}>
            <Plus size={14} /> New
          </button>
        </div>
      </div>
      {adding === key && (
        <div className="grid gap-1.5 rounded-2xl p-2" style={{ border: '2px dashed var(--ink)', background: 'var(--lav-soft)' }}>
          {key === 'book' && (
            <div className="grid grid-cols-2 gap-1.5">
              <input className="input" autoFocus placeholder="Title" value={a} onChange={(e) => setA(e.target.value)} />
              <Picker creatable title="Artist" placeholder="Artist (Coco Wyo…)" value={b} onChange={setB} options={artists.data ?? []} />
            </div>
          )}
          {key === 'palette' && <input className="input" autoFocus placeholder="Palette name" value={a} onChange={(e) => setA(e.target.value)} />}
          {key === 'paper' && (
            <div className="grid grid-cols-2 gap-1.5">
              <input className="input" placeholder="Brand" value={b} onChange={(e) => setB(e.target.value)} />
              <input className="input" autoFocus placeholder="Paper name" value={a} onChange={(e) => setA(e.target.value)} />
              <select className="select col-span-2" value={kind} onChange={(e) => setKind(e.target.value)}>
                {['coloring_book', 'cardstock', 'bristol', 'mixed_media', 'watercolor', 'sketch', 'marker', 'other'].map((k) => <option key={k} value={k}>{k.replace('_', ' ')}</option>)}
              </select>
            </div>
          )}
          <button type="button" className="btn small primary justify-self-start" disabled={busy} onClick={create}>{busy ? 'Adding…' : `Add ${key}`}</button>
        </div>
      )}
    </div>
  );

  return (
    <>
      {row('book', 'Book', (
        <Picker title="Book" none="None" value={value.bookId} onChange={pickBook}
          options={bookOptions(o.books)} />
      ))}
      {canChoose && (
        <div className="label"><span>Color it in</span>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="mode" aria-pressed={mode === 'book'} onClick={() => pickMode('book')}><BookOpen size={16} className="mr-1 inline" />My physical book</button>
            <button type="button" className="mode" aria-pressed={mode === 'print'} onClick={() => pickMode('print')}><Printer size={16} className="mr-1 inline" />A printout on my paper</button>
          </div>
        </div>
      )}
      {row('palette', 'Palette', (
        <Picker title="Palette" none="None" value={value.paletteId} onChange={(v) => onChange({ ...value, paletteId: v })}
          options={o.palettes.map((x) => ({ value: x.id, label: x.name }))} />
      ))}
      {row('paper', 'Paper', (
        <Picker title="Paper" none="None" value={value.paperId} onChange={(v) => onChange({ ...value, paperId: v })}
          options={paperOptions(o.papers, mode === 'book' ? book : undefined)} />
      ))}
    </>
  );
}

/** Books with imported sheets go on top (their pages are ready to pick), then my shelf, my wishlist, everything else. */
function bookOptions(books: BookRow[]) {
  const sheets = (x: BookRow) => x.pages ?? 0;
  const hint = (x: BookRow) =>
    [x.artist, sheets(x) ? `${sheets(x)} sheet${sheets(x) === 1 ? '' : 's'}` : null].filter(Boolean).join(' · ') || undefined;
  const ready = books.filter((x) => sheets(x) > 0);
  const rest = books.filter((x) => !sheets(x));
  return [
    ...ready.map((x) => ({ value: x.id, label: x.title, hint: hint(x), group: 'With imported sheets' })),
    ...([['owned', 'My shelf'], ['wishlist', 'My wishlist'], [null, 'All other books']] as const).flatMap(([k, label]) =>
      rest.filter((x) => (x.shelf ?? null) === k).map((x) => ({ value: x.id, label: x.title, hint: hint(x), group: label }))),
  ];
}

type PaperRow = ProjectOptions['papers'][number];
const paperLabel = (x: PaperRow) => `${x.brand ? `${x.brand} ` : ''}${x.name}`;

/**
 * The paper a physical book is made of: the one set on the book ("Printed on"); if that's unknown, a best guess —
 * a paper whose brand or name matches the book's publisher, imprint or artist ("Random House" for a Penguin Random
 * House book), else the plain unbranded coloring book paper.
 */
function bookPapers(papers: PaperRow[], book: BookRow | undefined): { rows: PaperRow[]; exact: boolean } {
  if (!book?.physical) return { rows: [], exact: false };
  const set = book.paper_id ? papers.filter((p) => p.id === book.paper_id) : [];
  if (set.length) return { rows: set, exact: true };
  const low = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();
  const who = [low(book.publisher), low(book.imprint), low(book.artist)].filter((s) => s.length >= 3);
  const artist = low(book.artist);
  const matched = papers.filter((p) => {
    const brand = low(p.brand);
    return (brand.length >= 3 && who.some((w) => w.includes(brand) || brand.includes(w)))
      || (artist.length >= 3 && low(p.name).includes(artist));
  });
  return { rows: matched.length ? matched : papers.filter((p) => p.kind === 'coloring_book' && !low(p.brand)), exact: false };
}

/** Coloring in the physical book: its paper first. Then the papers in my stash, then everything else. */
function paperOptions(papers: PaperRow[], physicalBook: BookRow | undefined) {
  const own = bookPapers(papers, physicalBook);
  const ownIds = new Set(own.rows.map((x) => x.id));
  const rest = papers.filter((x) => !ownIds.has(x.id));
  const hint = own.exact ? `The paper in your copy of ${physicalBook?.title}` : 'Best guess: set the real one on the book (Printed on)';
  return [
    ...own.rows.map((x) => ({ value: x.id, label: paperLabel(x), hint, group: "This book's paper" })),
    ...rest.filter((x) => x.mine).map((x) => ({ value: x.id, label: paperLabel(x), group: 'In my stash' })),
    ...rest.filter((x) => !x.mine).map((x) => ({ value: x.id, label: paperLabel(x), group: 'Other papers' })),
  ];
}
