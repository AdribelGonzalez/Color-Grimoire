'use client';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { ExternalLink, ImageDown, Plus, Search } from 'lucide-react';
import { BOOK_COLS, findMissingCovers, FORMATS, isPRH, MY_BOOK_COLS, myFormats, paperNotes, type Book, type BookFormat, type MyBook } from '@/lib/books';
import { supabase } from '@/lib/supabase';
import { BookSheet, Cover, FormatBadge, PublisherBadge, ShelfButtons } from '@/components/BookBits';
import { ErrorNote, Loading, PageHead, PencilButton, useAsync, useToast } from '@/components/ui';
import { ViewToggle, useView } from '@/components/ViewToggle';

async function load() {
  const sb = supabase();
  const [books, mine, pages] = await Promise.all([
    sb.from('books').select(BOOK_COLS).order('artist').order('title'),
    sb.from('my_books').select(MY_BOOK_COLS),
    sb.from('book_pages').select('book_id'),
  ]);
  if (books.error) throw new Error(books.error.message);
  const pageCount = new Map<string, number>();
  for (const p of (pages.data ?? []) as { book_id: string | null }[]) if (p.book_id) pageCount.set(p.book_id, (pageCount.get(p.book_id) ?? 0) + 1);
  return { books: (books.data ?? []) as Book[], mine: (mine.data ?? []) as MyBook[], pageCount };
}

export default function BooksPage() {
  const { data, error, loading, reload } = useAsync(load);
  const [show, setShow] = useState<'mine' | 'wishlist' | 'all'>('mine');
  const [pub, setPub] = useState<'prh' | 'self' | null>(null);
  const [artist, setArtist] = useState<string | null>(null);
  const [format, setFormat] = useState<BookFormat | null>(null);
  const [q, setQ] = useState('');
  const [view, setView] = useView('books');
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
  const artists = useMemo(() => [...new Set((data?.books ?? []).map((b) => b.artist ?? 'Unknown'))].sort(), [data]);
  const shown = (data?.books ?? []).filter((b) => {
    const s = q.trim().toLowerCase();
    const m = mineBy.get(b.id);
    const shelf = show === 'all' || (show === 'mine' ? m && m.status !== 'wishlist' : m?.status === 'wishlist');
    const pubOk = !pub || (pub === 'prh' ? isPRH(b) : !isPRH(b));
    return shelf && pubOk && (!format || (!!m && myFormats(m).includes(format))) && (!artist || (b.artist ?? 'Unknown') === artist) &&
      (!s || [b.title, b.artist, b.series].some((v) => v?.toLowerCase().includes(s)));
  });
  return (
    <>
      <PageHead eyebrow="Library" title="Coloring books" lede="Your books with their pages, ready to plan and print. Titles and covers are shared; your Drive links and pages stay private.">
        <button className="btn primary" onClick={() => setEdit('new')}><Plus size={18} /> Add book</button>
        {(missing.length > 0 || covers) && (
          <button className="btn" disabled={!!covers} onClick={fillCovers}>
            <ImageDown size={18} /> {covers ? `Finding covers ${covers.done} / ${covers.total}…` : `Find ${missing.length} missing cover${missing.length > 1 ? 's' : ''}`}
          </button>
        )}
      </PageHead>
      <main className="wrap">
        <div className="flex flex-wrap gap-2">
          <button className="mode" aria-pressed={show === 'mine'} onClick={() => setShow('mine')}>My shelf</button>
          <button className="mode" aria-pressed={show === 'wishlist'} onClick={() => setShow('wishlist')}>Wishlist{data ? ` (${data.mine.filter((m) => m.status === 'wishlist').length})` : ''}</button>
          <button className="mode" aria-pressed={show === 'all'} onClick={() => setShow('all')}>All books</button>
        </div>
        {loading && !data && <Loading what="your library" />}
        {error && <ErrorNote error={error} />}
        {data && (
          <section className="card grid gap-3">
            <div className="flex items-center gap-2">
              <label className="relative block min-w-0 max-w-[360px] flex-1">
                <Search size={18} className="absolute top-1/2 left-3 -translate-y-1/2 opacity-60" />
                <input type="search" className="input" style={{ paddingLeft: 36, borderRadius: 999 }} placeholder="Find a title or artist" value={q} onChange={(e) => setQ(e.target.value)} />
              </label>
              <span className="ml-auto"><ViewToggle value={view} onChange={setView} /></span>
            </div>
            <div className="scroll-x">
              <button className="filter" aria-pressed={!pub} onClick={() => setPub(null)}>All publishers</button>
              <button className="filter" aria-pressed={pub === 'prh'} onClick={() => setPub(pub === 'prh' ? null : 'prh')}>Penguin Random House</button>
              <button className="filter" aria-pressed={pub === 'self'} onClick={() => setPub(pub === 'self' ? null : 'self')}>Self-published & others</button>
            </div>
            <div className="scroll-x">
              <button className="filter" aria-pressed={!format} onClick={() => setFormat(null)}>All formats</button>
              {FORMATS.map(([f]) => <button key={f} className="filter" aria-pressed={format === f} onClick={() => setFormat(format === f ? null : f)}><FormatBadge format={f} /></button>)}
            </div>
            <div className="scroll-x">
              <button className="filter" aria-pressed={!artist} onClick={() => setArtist(null)}>All artists</button>
              {artists.map((a) => <button key={a} className="filter" aria-pressed={artist === a} onClick={() => setArtist(artist === a ? null : a)}>{a}</button>)}
            </div>
            {shown.length === 0 && <p className="empty">No books here yet.</p>}
            {view === 'grid' ? (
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
