'use client';
import { useMemo, useState } from 'react';
import { ExternalLink, Plus, Search } from 'lucide-react';
import { currentUserId, supabase } from '@/lib/supabase';
import { Flower } from '@/components/Flower';
import { ErrorNote, Loading, PageHead, PencilButton, Sheet, useAsync, useToast } from '@/components/ui';

interface Book { id: string; title: string; artist: string | null; series: string | null; year: number | null; isbn: string | null; page_count: number | null; paper_notes: string | null }
interface MyBook { id: string; book_id: string; status: 'owned' | 'wishlist' | 'finished'; drive_url: string | null; notes: string | null }

async function load() {
  const sb = supabase();
  const [books, mine] = await Promise.all([
    sb.from('books').select('id, title, artist, series, year, isbn, page_count, paper_notes').order('artist').order('title'),
    sb.from('my_books').select('id, book_id, status, drive_url, notes'),
  ]);
  if (books.error) throw new Error(books.error.message);
  return { books: (books.data ?? []) as Book[], mine: (mine.data ?? []) as MyBook[] };
}

const ARTIST_COLORS = ['#ff97b4', '#ffe2aa', '#8ee3e0', '#b0c571', '#cdbcff', '#f7c9a4'];
const colorFor = (s: string | null) => ARTIST_COLORS[[...(s ?? '?')].reduce((a, c) => a + c.charCodeAt(0), 0) % ARTIST_COLORS.length];

export default function BooksPage() {
  const { data, error, loading, reload } = useAsync(load);
  const [show, setShow] = useState<'mine' | 'all'>('mine');
  const [artist, setArtist] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<Book | 'new' | null>(null);
  const mineBy = useMemo(() => new Map((data?.mine ?? []).map((m) => [m.book_id, m])), [data]);
  const artists = useMemo(() => [...new Set((data?.books ?? []).map((b) => b.artist ?? 'Unknown'))].sort(), [data]);
  const shown = (data?.books ?? []).filter((b) => {
    const s = q.trim().toLowerCase();
    return (show === 'all' || mineBy.has(b.id)) && (!artist || (b.artist ?? 'Unknown') === artist) && (!s || [b.title, b.artist, b.series].some((v) => v?.toLowerCase().includes(s)));
  });
  return (
    <>
      <PageHead eyebrow="Library" title="Coloring books" lede="Your books, linked to your scanned PDFs in Drive. Titles are shared, but your Drive links stay private.">
        <button className="btn primary" onClick={() => setEdit('new')}><Plus size={18} /> Add book</button>
      </PageHead>
      <main className="wrap">
        <div className="flex flex-wrap gap-2">
          <button className="mode" aria-pressed={show === 'mine'} onClick={() => setShow('mine')}>My shelf</button>
          <button className="mode" aria-pressed={show === 'all'} onClick={() => setShow('all')}>All books</button>
        </div>
        {loading && !data && <Loading what="your library" />}
        {error && <ErrorNote error={error} />}
        {data && (
          <section className="card grid gap-3">
            <label className="relative block max-w-[360px]">
              <Search size={18} className="absolute top-1/2 left-3 -translate-y-1/2 opacity-60" />
              <input type="search" className="input" style={{ paddingLeft: 36, borderRadius: 999 }} placeholder="Find a title or artist" value={q} onChange={(e) => setQ(e.target.value)} />
            </label>
            <div className="scroll-x">
              <button className="filter" aria-pressed={!artist} onClick={() => setArtist(null)}>All artists</button>
              {artists.map((a) => <button key={a} className="filter" aria-pressed={artist === a} onClick={() => setArtist(artist === a ? null : a)}>{a}</button>)}
            </div>
            {shown.length === 0 && <p className="empty">No books here yet.</p>}
            <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2 lg:grid-cols-3">
              {shown.map((b) => {
                const m = mineBy.get(b.id);
                return (
                  <li key={b.id} className="grid grid-cols-[48px_minmax(0,1fr)_auto] items-start gap-3 rounded-[18px] p-3" style={{ border: '2.5px solid var(--ink)', background: 'var(--field)' }}>
                    <Flower hex={colorFor(b.artist)} size={48} face tilt={b.id} />
                    <div className="min-w-0">
                      <b className="block font-[family-name:var(--font-display)] text-[1.35rem] leading-tight">{b.title}</b>
                      <span className="sub text-sm">{[b.artist, b.series].filter(Boolean).join(' · ') || 'Artist unknown'}</span>
                      {b.paper_notes && <p className="text-xs" style={{ color: 'var(--warn)' }}>{b.paper_notes}</p>}
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {m && <span className="filter" aria-pressed={m.status === 'finished'}>{m.status === 'finished' ? 'Finished ✓' : m.status === 'wishlist' ? 'Wishlist' : 'On my shelf'}</span>}
                        {m?.drive_url && <a className="filter no-underline" style={{ color: 'var(--ink)' }} href={m.drive_url} target="_blank" rel="noopener noreferrer">PDF <ExternalLink size={12} className="inline" /></a>}
                      </div>
                    </div>
                    <PencilButton label="Edit book" onClick={() => setEdit(b)} />
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </main>
      {edit && <BookSheet book={edit === 'new' ? null : edit} mine={edit !== 'new' ? mineBy.get(edit.id) ?? null : null} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
    </>
  );
}

function BookSheet({ book, mine, onClose, onSaved }: { book: Book | null; mine: MyBook | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [title, setTitle] = useState(book?.title ?? '');
  const [artist, setArtist] = useState(book?.artist ?? '');
  const [series, setSeries] = useState(book?.series ?? '');
  const [year, setYear] = useState(book?.year?.toString() ?? '');
  const [pages, setPages] = useState(book?.page_count?.toString() ?? '');
  const [isbn, setIsbn] = useState(book?.isbn ?? '');
  const [paperNotes, setPaperNotes] = useState(book?.paper_notes ?? '');
  const [status, setStatus] = useState<MyBook['status'] | ''>(mine?.status ?? (book ? '' : 'owned'));
  const [drive, setDrive] = useState(mine?.drive_url ?? '');
  const [notes, setNotes] = useState(mine?.notes ?? '');
  async function save() {
    try {
      if (!title.trim()) return toast('Title is needed');
      const row = { title: title.trim(), artist: artist.trim() || null, series: series.trim() || null, year: year ? +year : null, page_count: pages ? +pages : null, isbn: isbn.trim() || null, paper_notes: paperNotes.trim() || null };
      let id = book?.id;
      if (book) {
        const { error } = await supabase().from('books').update(row).eq('id', book.id);
        if (error) throw new Error(error.message);
      } else {
        const { data, error } = await supabase().from('books').insert({ ...row, created_by: await currentUserId() }).select('id').single();
        if (error) throw new Error(error.message);
        id = data.id;
      }
      if (!status && mine) await supabase().from('my_books').delete().eq('id', mine.id);
      else if (status) {
        const personal = { status, drive_url: drive.trim() || null, notes: notes.trim() || null };
        if (mine) await supabase().from('my_books').update(personal).eq('id', mine.id);
        else await supabase().from('my_books').insert({ user_id: await currentUserId(), book_id: id, ...personal });
      }
      toast('Book saved');
      onSaved();
    } catch (e) { toast(e instanceof Error ? e.message : 'Could not save'); }
  }
  return (
    <Sheet title={book ? 'Edit book' : 'Add a book'} onClose={onClose}>
      <div className="grid gap-3">
        <p className="sub text-xs">Book details are shared with everyone. Shelf status, Drive link and notes are just yours.</p>
        <label className="label"><span>Title</span><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        <div className="grid grid-cols-2 gap-2">
          <label className="label"><span>Artist</span><input className="input" value={artist} onChange={(e) => setArtist(e.target.value)} placeholder="Coco Wyo" /></label>
          <label className="label"><span>Series</span><input className="input" value={series} onChange={(e) => setSeries(e.target.value)} /></label>
          <label className="label"><span>Year</span><input className="input" type="number" value={year} onChange={(e) => setYear(e.target.value)} /></label>
          <label className="label"><span>Pages</span><input className="input" type="number" value={pages} onChange={(e) => setPages(e.target.value)} /></label>
        </div>
        <label className="label"><span>ISBN</span><input className="input" value={isbn} onChange={(e) => setIsbn(e.target.value)} /></label>
        <label className="label"><span>Paper notes (shared)</span><textarea className="textarea" value={paperNotes} onChange={(e) => setPaperNotes(e.target.value)} placeholder="Single-sided, thin; alcohol bleeds through" /></label>
        <hr style={{ border: 0, borderTop: '2.5px dashed var(--ink)' }} />
        <label className="label"><span>On my shelf?</span>
          <select className="select" value={status} onChange={(e) => setStatus(e.target.value as MyBook['status'] | '')}>
            <option value="">Not mine</option><option value="owned">On my shelf</option><option value="finished">Finished</option><option value="wishlist">Wishlist</option>
          </select>
        </label>
        {status && (
          <>
            <label className="label"><span>Google Drive link to my PDF</span><input className="input" value={drive} onChange={(e) => setDrive(e.target.value)} placeholder="https://drive.google.com/file/d/…" /></label>
            <label className="label"><span>My notes</span><textarea className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
          </>
        )}
        <button className="btn primary justify-self-start" onClick={save}>Save</button>
      </div>
    </Sheet>
  );
}
