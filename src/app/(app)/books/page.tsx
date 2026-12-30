'use client';
import Link from 'next/link';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Check, ExternalLink, ImageDown, Plus, Search, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { BOOK_COLS, bookOpenedTimes, findMissingCovers, FORMATS, isPRH, MY_BOOK_COLS, myFormats, paperNotes, type Book, type BookFormat, type MyBook } from '@/lib/books';
import { currentUserId, supabase } from '@/lib/supabase';
import { BookSheet, Cover, FormatBadge, PublisherBadge, ShelfButtons } from '@/components/BookBits';
import { ErrorNote, Loading, PageHead, PencilButton, Sheet, useAsync, useToast } from '@/components/ui';
import { deleteShelf, loadShelves, saveShelf, type BookShelfRow, type ShelfRule, type ShelfRuleBy } from '@/lib/shelves';
import { ViewToggle, useView } from '@/components/ViewToggle';

async function load() {
  const sb = supabase();
  const me = await currentUserId();
  const [books, mine, pages, projects, finished, sessions, shelves, tagRows] = await Promise.all([
    sb.from('books').select(BOOK_COLS).order('artist').order('title'),
    sb.from('my_books').select(MY_BOOK_COLS),
    sb.from('book_pages').select('book_id, created_at').eq('user_id', me),
    sb.from('projects').select('id, book_id, updated_at, opened_at').eq('user_id', me),
    sb.from('finished_pieces').select('book_id, project_id, created_at').eq('user_id', me),
    sb.from('coloring_sessions').select('project_id, updated_at, opened_at').eq('user_id', me),
    loadShelves(),
    sb.from('my_books').select('book_id, tags'),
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
  const tags = new Map<string, string[]>();
  for (const r of (tagRows.error ? [] : tagRows.data ?? []) as { book_id: string; tags: string[] | null }[]) if (r.tags?.length) tags.set(r.book_id, r.tags);
  return { books: (books.data ?? []) as Book[], mine: (mine.data ?? []) as MyBook[], pageCount, lastUsed, shelves, tags };
}

export default function BooksPage() {
  const { data, error, loading, reload } = useAsync(load, [], 'books');
  const [show, setShow] = useState<'recent' | 'mine' | 'wishlist' | 'all'>('mine');
  const [pub, setPub] = useState<'prh' | 'self' | null>(null);
  const [artist, setArtist] = useState<string | null>(null);
  const [format, setFormat] = useState<BookFormat | null>(null);
  const [q, setQ] = useState('');
  const [savedView, saveView] = useView('books', 'shelf');
  const [filtersOpen, setFiltersOpen] = useState(false);
  // /books?artist=… (tapped from a book): all their books, out of the shelves view without changing my saved view
  const [linked, setLinked] = useState(false);
  useEffect(() => {
    const a = new URLSearchParams(window.location.search).get('artist');
    if (!a) return;
    setArtist(a); setShow('all'); setFiltersOpen(true); setLinked(true);
  }, []);
  const view = linked && savedView === 'shelf' ? 'grid' : savedView;
  const setView = (v: typeof savedView) => { setLinked(false); saveView(v); };
  const [edit, setEdit] = useState<Book | 'new' | null>(null);
  const [editShelf, setEditShelf] = useState<BookShelfRow | 'new' | null>(null);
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
  const shownBy = new Map(shown.map((b) => [b.id, b]));
  const rows: { key: string; title: string; books: Book[]; own?: BookShelfRow }[] = shelves ? [
    { key: 'recent', title: 'Recent', books: byRecent(shown.filter((b) => recent.has(b.id))) },
    ...(data?.shelves ?? []).map((c) => ({ key: c.id, title: c.name, own: c, books: c.rule ? shown.filter((b) => fitsRule(b, c.rule!, data!.tags)) : c.book_ids.map((id) => shownBy.get(id)).filter((b): b is Book => !!b) })),
    { key: 'mine', title: 'My shelf', books: shown.filter((b) => { const m = mineBy.get(b.id); return !!m && m.status !== 'wishlist'; }) },
    { key: 'wishlist', title: 'Wishlist', books: shown.filter((b) => mineBy.get(b.id)?.status === 'wishlist') },
  ] : [];
  // my order for the shelves (built-in and my own), kept on this device
  const [order, setOrder] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('cg-shelf-order') || '[]'); } catch { return []; } });
  const [reorder, setReorder] = useState(false);
  const rank = (k: string) => { const i = order.indexOf(k); return i < 0 ? 1000 + rows.findIndex((r) => r.key === k) : i; };
  rows.sort((a, b) => rank(a.key) - rank(b.key));
  const moveShelf = (k: string, d: -1 | 1) => {
    const keys = rows.map((r) => r.key), i = keys.indexOf(k), j = i + d;
    if (j < 0 || j >= keys.length) return;
    [keys[i], keys[j]] = [keys[j], keys[i]];
    setOrder(keys);
    try { localStorage.setItem('cg-shelf-order', JSON.stringify(keys)); } catch {}
  };
  return (
    <>
      <PageHead eyebrow="Library" title="Coloring books"
        corner={<button className="btn small primary !whitespace-nowrap" onClick={() => setEdit('new')}><Plus size={16} /> Add book</button>}>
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
          <section className={shelves ? "grid gap-3" : "card grid gap-3"}>
            <div className="flex items-center gap-2">
              <label className="relative block min-w-0 max-w-[360px] flex-1">
                <Search size={18} className="absolute top-1/2 left-3 -translate-y-1/2 opacity-60" />
                <input type="search" className="input" style={{ paddingLeft: 36, paddingRight: q ? 38 : undefined, borderRadius: 999 }} placeholder="Find a title or artist" value={q} onChange={(e) => setQ(e.target.value)} />
                {q && <button type="button" className="absolute top-1/2 right-2 grid size-7 -translate-y-1/2 place-items-center rounded-full opacity-70" aria-label="Clear" onClick={() => setQ('')}><X size={16} /></button>}
              </label>
              {(pubs.row || formats.row || artistChoice.row) && (
                <button className="filter inline-flex !h-[34px] shrink-0 items-center gap-1 !px-3" aria-pressed={filtersOpen || active > 0} aria-label="Filters" onClick={() => setFiltersOpen(!filtersOpen)}>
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
                {rows.filter((r) => reorder || r.books.length > 0 || (!filtering && (r.key === 'mine' || r.own))).map((r, i, list) => (
                  <BookShelf key={r.key} title={r.title} books={r.books} tools={reorder ? (
                    <>
                      <button type="button" className="btn small icon" aria-label={`Move ${r.title} up`} disabled={i === 0} onClick={() => moveShelf(r.key, -1)}><ArrowUp size={16} /></button>
                      <button type="button" className="btn small icon" aria-label={`Move ${r.title} down`} disabled={i === list.length - 1} onClick={() => moveShelf(r.key, 1)}><ArrowDown size={16} /></button>
                    </>
                  ) : r.own && <PencilButton label="Edit shelf" onClick={() => setEditShelf(r.own!)} />} />
                ))}
                <div className="flex flex-wrap gap-2">
                  {data.shelves && !reorder && <button className="btn" onClick={() => setEditShelf('new')}><Plus size={18} /> New shelf</button>}
                  <button className={reorder ? 'btn primary' : 'btn'} onClick={() => setReorder(!reorder)}>{reorder ? <><Check size={18} /> Done</> : <><ArrowUpDown size={18} /> Reorder</>}</button>
                </div>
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
      {editShelf && data && (
        <ShelfSheet shelf={editShelf === 'new' ? null : editShelf} books={data.books.filter((b) => mineBy.has(b.id))} tags={data.tags} count={data.shelves?.length ?? 0}
          onClose={() => setEditShelf(null)} onSaved={() => { setEditShelf(null); reload(); }} />
      )}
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

const RULES: [ShelfRuleBy | 'pick', string][] = [['pick', 'Pick'], ['artist', 'Artist'], ['tag', 'Tag'], ['publisher', 'Publisher'], ['series', 'Series']];
function ruleValues(b: Book, by: ShelfRuleBy, tags: Map<string, string[]>): string[] {
  const v = by === 'tag' ? tags.get(b.id) ?? [] : [by === 'artist' ? b.artist : by === 'publisher' ? b.publisher : b.series];
  return v.filter((x): x is string => !!x?.trim()).map((x) => x.trim());
}
function fitsRule(b: Book, r: ShelfRule, tags: Map<string, string[]>) {
  const want = r.value.toLowerCase();
  return ruleValues(b, r.by, tags).some((x) => x.toLowerCase() === want);
}

function ShelfSheet({ shelf, books, tags, count, onClose, onSaved }: { shelf: BookShelfRow | null; books: Book[]; tags: Map<string, string[]>; count: number; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [name, setName] = useState(shelf?.name ?? '');
  const [picked, setPicked] = useState<string[]>(shelf?.book_ids ?? []);
  const [by, setBy] = useState<ShelfRuleBy | 'pick'>(shelf?.rule?.by ?? 'pick');
  const [value, setValue] = useState(shelf?.rule?.value ?? '');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const s = q.trim().toLowerCase();
  const rule: ShelfRule | null = by !== 'pick' && value ? { by, value } : null;
  // the choices for a rule: every artist / tag / publisher / series on my books, most books first
  const values = useMemo(() => {
    if (by === 'pick') return [];
    const n = new Map<string, number>();
    for (const b of books) for (const v of ruleValues(b, by, tags)) n.set(v, (n.get(v) ?? 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [books, tags, by]);
  const list = rule ? books.filter((b) => fitsRule(b, rule, tags))
    : by !== 'pick' ? [] : books.filter((b) => !s || [b.title, b.artist, b.series].some((v) => v?.toLowerCase().includes(s)));
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const pickValue = (v: string) => { if (!name.trim() || name === value) setName(v); setValue(v); };
  async function run(f: () => Promise<void>) {
    setBusy(true);
    try { await f(); onSaved(); } catch (e) { toast(e instanceof Error ? e.message : String(e)); setBusy(false); }
  }
  return (
    <Sheet title={shelf ? 'Edit shelf' : 'New shelf'} onClose={onClose}>
      <div className="grid gap-3">
        <input className="input" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} autoFocus={!shelf} />
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Fill by">
          {RULES.map(([k, label]) => (
            <button key={k} type="button" className="filter" aria-pressed={by === k} onClick={() => { setBy(k); setValue(''); }}>{label}</button>
          ))}
        </div>
        {by === 'pick' ? (
          <label className="relative block">
            <Search size={18} className="absolute top-1/2 left-3 -translate-y-1/2 opacity-60" />
            <input type="search" className="input" style={{ paddingLeft: 36, borderRadius: 999 }} placeholder="Find a book" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
        ) : (
          <div className="flex max-h-[22vh] flex-wrap gap-1.5 overflow-y-auto">
            {values.map(([v, n]) => (
              <button key={v} type="button" className="filter" aria-pressed={value === v} onClick={() => pickValue(v)}>{v} <span className="sub text-xs">{n}</span></button>
            ))}
            {!values.length && <p className="sub text-sm">None yet</p>}
          </div>
        )}
        <ul className="m-0 grid max-h-[50vh] list-none grid-cols-3 gap-2 overflow-y-auto p-0 sm:grid-cols-4">
          {list.map((b) => {
            const on = !!rule || picked.includes(b.id);
            return (
              <li key={b.id}>
                <button type="button" aria-pressed={on} disabled={!!rule} onClick={() => toggle(b.id)} className="relative grid w-full justify-items-center gap-1 rounded-xl p-1 text-center" style={{ background: on ? 'var(--lav-soft)' : 'transparent', color: 'var(--ink)', opacity: on ? 1 : 0.7 }}>
                  <Cover book={b} width={72} />
                  {on && <span className="absolute top-0 right-0 grid size-6 place-items-center rounded-full" style={{ background: 'var(--accent)', color: 'var(--on-ink)', border: '2px solid var(--ink)' }}><Check size={14} /></span>}
                  <span className="line-clamp-2 text-xs leading-tight">{b.title}</span>
                </button>
              </li>
            );
          })}
        </ul>
        <div className="flex flex-wrap gap-2">
          <button className="btn primary" disabled={busy || !name.trim() || (by !== 'pick' && !rule)}
            onClick={() => run(() => saveShelf({ id: shelf?.id, name, rule, book_ids: rule ? list.map((b) => b.id) : picked, sort_order: shelf ? undefined : count }))}>
            Save{(rule ? list.length : picked.length) ? ` (${rule ? list.length : picked.length})` : ''}
          </button>
          {shelf && <button className="btn ml-auto" disabled={busy} onClick={() => run(() => deleteShelf(shelf.id))}><Trash2 size={16} /> Delete</button>}
        </div>
      </div>
    </Sheet>
  );
}
