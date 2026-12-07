'use client';
import Link from 'next/link';
import { useMemo, useState, type ReactNode } from 'react';
import { ExternalLink, ImageDown, Plus, Search, SlidersHorizontal } from 'lucide-react';
import { BOOK_COLS, bookOpenedTimes, findMissingCovers, FORMATS, isPRH, MY_BOOK_COLS, myFormats, paperNotes, type Book, type BookFormat, type MyBook } from '@/lib/books';
import { currentUserId, supabase } from '@/lib/supabase';
import { BookSheet, Cover, FormatBadge, PublisherBadge, ShelfButtons } from '@/components/BookBits';
import { ErrorNote, Loading, PageHead, PencilButton, useAsync, useToast } from '@/components/ui';
import { ViewToggle, useView } from '@/components/ViewToggle';

async function load() {
  const sb = supabase();
  const me = await currentUserId();
  const [books, mine, pages, projects, finished, sessions] = await Promise.all([
    sb.from('books').select(BOOK_COLS).order('artist').order('title'),
    sb.from('my_books').select(MY_BOOK_COLS),
    sb.from('book_pages').select('book_id, created_at').eq('user_id', me),
    sb.from('projects').select('id, book_id, updated_at, opened_at').eq('user_id', me),
    sb.from('finished_pieces').select('book_id, project_id, created_at').eq('user_id', me),
    sb.from('coloring_sessions').select('project_id, updated_at, opened_at').eq('user_id', me),
  ]);
  if (books.error) throw new Error(books.error.message);
  const pageCount = new Map<string, number>();
  for (const p of (pages.data ?? []) as { book_id: string | null }[]) if (p.book_id) pageCount.set(p.book_id, (pageCount.get(p.book_id) ?? 0) + 1);
  // last time I did anything with each book: opened it, added pages, planned/opened a page, colored, finished
  const lastUsed = new Map<string, number>();
  const bump = (book: string | null | undefined, ...when: (string | number | null | undefined)[]) => {
    if (!book) return;
    const t = Math.max(...when.map((w) => (typeof w === 'number' ? w : Date.parse(w ?? '') || 0)));
    if (t > (lastUsed.get(book) ?? 0)) lastUsed.set(book, t);
  };
  for (const [b, t] of Object.entries(bookOpenedTimes())) bump(b, t);
  for (const p of (pages.data ?? []) as { book_id: string | null; created_at: string }[]) bump(p.book_id, p.created_at);
  const projBook = new Map<string, string | null>();
  for (const p of (projects.data ?? []) as { id: string; book_id: string | null; updated_at: string; opened_at: string | null }[]) {
    projBook.set(p.id, p.book_id);
    bump(p.book_id, p.updated_at, p.opened_at);
  }
  for (const f of (finished.data ?? []) as { book_id: string | null; project_id: string | null; created_at: string }[]) bump(f.book_id ?? projBook.get(f.project_id ?? ''), f.created_at);
  for (const c of (sessions.data ?? []) as { project_id: string | null; updated_at: string; opened_at: string | null }[]) bump(projBook.get(c.project_id ?? ''), c.updated_at, c.opened_at);
  return { books: (books.data ?? []) as Book[], mine: (mine.data ?? []) as MyBook[], pageCount, lastUsed };
}

export default function BooksPage() {
  const { data, error, loading, reload } = useAsync(load);
  const [show, setShow] = useState<'recent' | 'mine' | 'wishlist' | 'all'>('mine');
  const [pub, setPub] = useState<'prh' | 'self' | null>(null);
  const [artist, setArtist] = useState<string | null>(null);
  const [format, setFormat] = useState<BookFormat | null>(null);
  const [q, setQ] = useState('');
  const [view, setView] = useView('books', 'shelf');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [edit, setEdit] = useState<Book | 'new' | null>(null);
  const toast = useToast();
  const [covers, setCovers] = useState<{ done: number; total: number } | null>(null);
  const missing = (data?.books ?? []).filter((b) => !b.cover_path && (b.isbn || b.source_url));
  async function fillCovers() {
    setCovers({ done: 0, total: missing.length });
    const r = await findMissingCovers(missing, (done) => setCovers({ done, total: missing.length }));
    setCovers(null);
    toast(r.found ? `Found ${r.found} of ${r.tried} covers` : 'No covers found: add them from a link in each book');
    reload();
  }
  const mineBy = useMemo(() => new Map((data?.mine ?? []).map((m) => [m.book_id, m])), [data]);
  const artistOf = (b: Book) => b.artist ?? 'Unknown';
  const pubOf = (b: Book): 'prh' | 'self' => (isPRH(b) ? 'prh' : 'self');
  const formatsOf = (b: Book) => { const m = mineBy.get(b.id); return m ? myFormats(m) : []; };
  // the books on the shelf I'm looking at (My shelf, Wishlist or All books)
  const recent = useMemo(() => {
    const m = data?.lastUsed ?? new Map<string, number>();
    return new Map([...m].sort((a, b) => b[1] - a[1]).slice(0, 24).map(([id], i) => [id, i]));
  }, [data]);
  const shelves = view === 'shelf';
  const shelf = (data?.books ?? []).filter((b) => {
    const m = mineBy.get(b.id);
    if (shelves) return !!m || recent.has(b.id);
    if (show === 'recent') return recent.has(b.id);
    return show === 'all' || (show === 'mine' ? !!m && m.status !== 'wishlist' : m?.status === 'wishlist');
  });
  const fits = (b: Book, skip?: 'pub' | 'format' | 'artist') =>
    (skip === 'pub' || !pub || pubOf(b) === pub) && (skip === 'format' || !format || formatsOf(b).includes(format)) && (skip === 'artist' || !artist || artistOf(b) === artist);
  const s = q.trim().toLowerCase();
  const shown = shelf.filter((b) => fits(b) && (!s || [b.title, b.artist, b.series].some((v) => v?.toLowerCase().includes(s))));
  if (show === 'recent') shown.sort((a, b) => recent.get(a.id)! - recent.get(b.id)!);
  // Filter chips: only what's on this shelf and fits the other filters I've picked (the picked one always
  // stays, so it can be cleared). A row with a single choice on this shelf filters nothing, so it hides.
  const choices = <T,>(of: (b: Book) => T[], skip: 'pub' | 'format' | 'artist', picked: T | null) => {
    const all = new Set(shelf.flatMap(of)), here = new Set(shelf.filter((b) => fits(b, skip)).flatMap(of));
    if (picked != null) here.add(picked);
    return { here, row: all.size > 1 || picked != null };
  };
  const pubs = choices((b) => [pubOf(b)], 'pub', pub);
  const formats = choices(formatsOf, 'format', format);
  const artistChoice = choices((b) => [artistOf(b)], 'artist', artist);
  const artists = [...artistChoice.here].sort((a, b) => a.localeCompare(b));
  const active = [pub, format, artist].filter((v) => v != null).length;
  const filtering = active > 0 || !!s;
  const byRecent = (list: Book[]) => [...list].sort((a, b) => recent.get(a.id)! - recent.get(b.id)!);
  const rows: { key: string; title: string; books: Book[] }[] = shelves ? [
    { key: 'recent', title: 'Recent', books: byRecent(shown.filter((b) => recent.has(b.id))) },
    { key: 'mine', title: 'My shelf', books: shown.filter((b) => { const m = mineBy.get(b.id); return !!m && m.status !== 'wishlist'; }) },
    { key: 'wishlist', title: 'Wishlist', books: shown.filter((b) => mineBy.get(b.id)?.status === 'wishlist') },
  ] : [];
  return (
    <>
      <PageHead eyebrow="Library" title="Coloring books">
        <button className="btn primary" onClick={() => setEdit('new')}><Plus size={18} /> Add book</button>
        {(missing.length > 0 || covers) && (
          <button className="btn" disabled={!!covers} onClick={fillCovers}>
            <ImageDown size={18} /> {covers ? `Finding covers ${covers.done} / ${covers.total}…` : `Find ${missing.length} missing cover${missing.length > 1 ? 's' : ''}`}
          </button>
        )}
      </PageHead>
      <main className="wrap">
        {!shelves && <div className="flex flex-wrap gap-2">
          <button className="mode" aria-pressed={show === 'recent'} onClick={() => setShow('recent')}>Recent</button>
          <button className="mode" aria-pressed={show === 'mine'} onClick={() => setShow('mine')}>My shelf</button>
          <button className="mode" aria-pressed={show === 'wishlist'} onClick={() => setShow('wishlist')}>Wishlist{data ? ` (${data.mine.filter((m) => m.status === 'wishlist').length})` : ''}</button>
          <button className="mode" aria-pressed={show === 'all'} onClick={() => setShow('all')}>All books</button>
        </div>}
        {loading && !data && <Loading what="your library" />}
        {error && <ErrorNote error={error} />}
        {data && (
          <section className="card grid gap-3">
            <div className="flex items-center gap-2">
              <label className="relative block min-w-0 max-w-[360px] flex-1">
                <Search size={18} className="absolute top-1/2 left-3 -translate-y-1/2 opacity-60" />
                <input type="search" className="input" style={{ paddingLeft: 36, borderRadius: 999 }} placeholder="Find a title or artist" value={q} onChange={(e) => setQ(e.target.value)} />
              </label>
              {(pubs.row || formats.row || artistChoice.row) && (
                <button className="filter inline-flex items-center gap-1" aria-pressed={filtersOpen || active > 0} aria-label="Filters" onClick={() => setFiltersOpen(!filtersOpen)}>
                  <SlidersHorizontal size={15} />{active > 0 && <b>{active}</b>}
                </button>
              )}
              <span className="ml-auto"><ViewToggle value={view} onChange={setView} shelf /></span>
            </div>
            {filtersOpen && pubs.row && (
              <div className="scroll-x">
                <button className="filter" aria-pressed={!pub} onClick={() => setPub(null)}>All publishers</button>
                {pubs.here.has('prh') && <button className="filter" aria-pressed={pub === 'prh'} onClick={() => setPub(pub === 'prh' ? null : 'prh')}>Penguin Random House</button>}
                {pubs.here.has('self') && <button className="filter" aria-pressed={pub === 'self'} onClick={() => setPub(pub === 'self' ? null : 'self')}>Self-published & others</button>}
              </div>
            )}
            {filtersOpen && formats.row && (
              <div className="scroll-x">
                <button className="filter" aria-pressed={!format} onClick={() => setFormat(null)}>All formats</button>
                {FORMATS.filter(([f]) => formats.here.has(f)).map(([f]) => <button key={f} className="filter" aria-pressed={format === f} onClick={() => setFormat(format === f ? null : f)}><FormatBadge format={f} /></button>)}
              </div>
            )}
            {filtersOpen && artistChoice.row && (
              <div className="scroll-x">
                <button className="filter" aria-pressed={!artist} onClick={() => setArtist(null)}>All artists</button>
                {artists.map((a) => <button key={a} className="filter" aria-pressed={artist === a} onClick={() => setArtist(artist === a ? null : a)}>{a}</button>)}
              </div>
            )}
            {shown.length === 0 && !shelves && <p className="empty">No books here yet.</p>}
            {shelves ? (
              <div className="grid gap-5">
                {rows.filter((r) => r.books.length > 0 || (!filtering && r.key === 'mine')).map((r) => (
                  <BookShelf key={r.key} title={r.title} books={r.books} />
                ))}
              </div>
            ) : view === 'grid' ? (
              <ul className="m-0 grid list-none grid-cols-2 gap-3 p-0 sm:grid-cols-4 lg:grid-cols-6">
                {shown.map((b) => (
                  <li key={b.id} className="min-w-0">
                    <Link href={`/books/${b.id}`} className="grid justify-items-center gap-1 text-center no-underline" style={{ color: 'var(--ink)' }}>
                      <Cover book={b} width={120} />
                      <b className="line-clamp-2 text-sm leading-tight">{b.title}</b>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
            <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2 lg:grid-cols-3">
              {shown.map((b) => {
                const m = mineBy.get(b.id);
                const n = data.pageCount.get(b.id) ?? 0;
                return (
                  <li key={b.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3 rounded-[18px] p-3" style={{ border: '2.5px solid var(--ink)', background: 'var(--field)' }}>
                    <Link href={`/books/${b.id}`} aria-label={`Open ${b.title}`}><Cover book={b} /></Link>
                    <Link href={`/books/${b.id}`} className="min-w-0 no-underline" style={{ color: 'var(--ink)' }}>
                      <b className="block font-[family-name:var(--font-display)] text-[1.35rem] leading-tight">{b.title}</b>
                      <span className="sub text-sm">{[b.artist, b.series].filter(Boolean).join(' · ') || 'Artist unknown'}</span>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        {m && m.status !== 'wishlist' && myFormats(m).map((f) => <FormatBadge key={f} format={f} />)}
                        <PublisherBadge book={b} />
                        {m?.status === 'finished' && <span className="filter" aria-pressed>Finished ✓</span>}
                        {m?.status === 'wishlist' && <span className="filter">Wishlist</span>}
                        {n > 0 && <span className="sub text-xs">{n} page{n > 1 ? 's' : ''}</span>}
                      </div>
                      {paperNotes(b) && <p className="text-xs" style={{ color: 'var(--warn)' }}>{paperNotes(b)}</p>}
                      {b.pub_date && b.pub_date > new Date().toISOString().slice(0, 10) && <p className="text-xs font-semibold">Coming {new Date(b.pub_date + 'T12:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</p>}
                    </Link>
                    <div className="col-span-3 -mt-1"><ShelfButtons bookId={b.id} mine={m} onChange={reload} /></div>
                    <div className="col-start-3 row-start-1 grid justify-items-end gap-1.5">
                      <PencilButton label="Edit book" onClick={() => setEdit(b)} />
                      {m?.drive_url && <a className="filter no-underline" style={{ color: 'var(--ink)' }} href={m.drive_url} target="_blank" rel="noopener noreferrer">PDF <ExternalLink size={11} className="inline" /></a>}
                    </div>
                  </li>
                );
              })}
            </ul>
            )}
          </section>
        )}
      </main>
      {edit && <BookSheet book={edit === 'new' ? null : edit} mine={edit !== 'new' ? mineBy.get(edit.id) ?? null : null} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
    </>
  );
}

function BookShelf({ title, books, tools }: { title: string; books: Book[]; tools?: ReactNode }) {
  return (
    <section className="bookshelf">
      <div className="flex items-center gap-2 px-1">
        <h2 className="font-[family-name:var(--font-display)] text-[1.5rem] leading-none">{title}</h2>
        <span className="sub text-sm">{books.length}</span>
        {tools && <span className="ml-auto flex gap-1.5">{tools}</span>}
      </div>
      <div className="bookshelf-row">
        {books.length === 0 && <span className="sub py-6 text-sm">Empty</span>}
        {books.map((b) => (
          <Link key={b.id} href={`/books/${b.id}`} title={b.title} aria-label={b.title} className="bookshelf-book">
            <Cover book={b} width={84} />
          </Link>
        ))}
      </div>
      <div className="bookshelf-plank" />
    </section>
  );
}
