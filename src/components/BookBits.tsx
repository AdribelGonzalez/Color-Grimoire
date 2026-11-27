'use client';
import { useEffect, useState } from 'react';
import { BookOpen, Heart, ImagePlus, ScanLine, TabletSmartphone } from 'lucide-react';
import { FORMATS, isPRH, setCoverFromFile, setMyBook, type Book, type BookFormat, type MyBook } from '@/lib/books';
import { currentUserId, signedUrl, supabase } from '@/lib/supabase';
import { Flower } from './Flower';
import { Sheet, useToast } from './ui';

const ARTIST_COLORS = ['#ff97b4', '#ffe2aa', '#8ee3e0', '#b0c571', '#cdbcff', '#f7c9a4'];
export const colorFor = (s: string | null) => ARTIST_COLORS[[...(s ?? '?')].reduce((a, c) => a + c.charCodeAt(0), 0) % ARTIST_COLORS.length];

const FORMAT_ICON = { physical: BookOpen, scanned: ScanLine, digital: TabletSmartphone } as const;
const FORMAT_BG = { physical: '#ffe2aa', scanned: '#cdbcff', digital: '#8ee3e0' } as const;

export function FormatBadge({ format, withLabel = true }: { format: BookFormat; withLabel?: boolean }) {
  const Icon = FORMAT_ICON[format];
  const label = FORMATS.find((f) => f[0] === format)?.[1];
  return (
    <span className="inline-flex items-center gap-1 rounded-full px-2 text-xs font-semibold" title={label}
      style={{ background: FORMAT_BG[format], border: '1.5px solid #2f2734', color: '#2f2734', lineHeight: '20px' }}>
      <Icon size={12} strokeWidth={2.6} />{withLabel && label}
    </span>
  );
}

export function PublisherBadge({ book }: { book: Pick<Book, 'publisher'> }) {
  if (!book.publisher) return null;
  const prh = isPRH(book);
  return (
    <span className="inline-flex shrink-0 items-center rounded-full px-1.5 text-[11px] font-bold whitespace-nowrap" title={book.publisher}
      aria-label={book.publisher}
      style={{ background: prh ? '#f58220' : 'var(--lav-soft)', border: '1.5px solid var(--ink)', color: prh ? '#fff' : 'var(--ink)', lineHeight: '18px', letterSpacing: prh ? '.06em' : undefined }}>
      {prh ? 'PRH' : book.publisher === 'Self-published' ? 'Indie' : book.publisher}
    </span>
  );
}

/** One-tap "I own a physical copy" / "Wishlist" for books not on my shelf yet. */
export function ShelfButtons({ bookId, mine, onChange }: { bookId: string; mine: MyBook | null | undefined; onChange: () => void }) {
  const toast = useToast();
  const set = async (status: MyBook['status'] | null, msg: string) => {
    try { await setMyBook(bookId, status); toast(msg); onChange(); } catch (e) { toast(e instanceof Error ? e.message : 'Could not save'); }
  };
  if (mine && mine.status !== 'wishlist') return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      <button type="button" className="filter" onClick={() => set('owned', 'Added to your shelf (physical copy)')}><BookOpen size={12} className="mr-1 inline" />I own it</button>
      <button type="button" className="filter" aria-pressed={mine?.status === 'wishlist'}
        onClick={() => (mine?.status === 'wishlist' ? set(null, 'Removed from wishlist') : set('wishlist', 'Added to your wishlist'))}>
        <Heart size={12} className="mr-1 inline" />{mine?.status === 'wishlist' ? 'On wishlist' : 'Wishlist'}
      </button>
    </div>
  );
}

/** Small cover; falls back to a flower in the artist's color. */
export function Cover({ book, width = 52 }: { book: Pick<Book, 'id' | 'cover_path' | 'artist'>; width?: number }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { signedUrl(book.cover_path).then(setUrl); }, [book.cover_path]);
  const h = Math.round(width * 1.3);
  if (!url) {
    return (
      <span className="grid shrink-0 place-items-center rounded-lg" style={{ width, height: h, border: '2px dashed var(--ink)', background: 'var(--lav-soft)' }}>
        <Flower hex={colorFor(book.artist)} size={Math.round(width * 0.7)} face tilt={book.id} />
      </span>
    );
  }
  return <img src={url} alt="" loading="lazy" className="shrink-0 rounded-lg object-cover" style={{ width, height: h, border: '2px solid var(--ink)', boxShadow: '0 3px 0 var(--shadow)' }} />;
}

export function BookSheet({ book, mine, onClose, onSaved }: { book: Book | null; mine: MyBook | null; onClose: () => void; onSaved: (id: string) => void }) {
  const toast = useToast();
  const [title, setTitle] = useState(book?.title ?? '');
  const [artist, setArtist] = useState(book?.artist ?? '');
  const [series, setSeries] = useState(book?.series ?? '');
  const [year, setYear] = useState(book?.year?.toString() ?? '');
  const [pages, setPages] = useState(book?.page_count?.toString() ?? '');
  const [isbn, setIsbn] = useState(book?.isbn ?? '');
  const [paperNotes, setPaperNotes] = useState(book?.paper_notes ?? '');
  const [publisher, setPublisher] = useState(book?.publisher ?? '');
  const [imprint, setImprint] = useState(book?.imprint ?? '');
  const [pubDate, setPubDate] = useState(book?.pub_date ?? '');
  const [description, setDescription] = useState(book?.description ?? '');
  const [editions, setEditions] = useState(book?.editions ?? '');
  const [sourceUrl, setSourceUrl] = useState(book?.source_url ?? '');
  const [status, setStatus] = useState<MyBook['status'] | ''>(mine?.status ?? (book ? '' : 'owned'));
  const [format, setFormat] = useState<BookFormat>(mine?.format ?? 'physical');
  const [drive, setDrive] = useState(mine?.drive_url ?? '');
  const [notes, setNotes] = useState(mine?.notes ?? '');
  const [cover, setCover] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!title.trim()) return toast('Title is needed');
    setBusy(true);
    try {
      const row = {
        title: title.trim(), artist: artist.trim() || null, series: series.trim() || null, year: year ? +year : pubDate ? +pubDate.slice(0, 4) : null,
        page_count: pages ? +pages : null, isbn: isbn.trim() || null, paper_notes: paperNotes.trim() || null,
        publisher: publisher.trim() || null, imprint: imprint.trim() || null, pub_date: pubDate || null, description: description.trim() || null,
        editions: editions.trim() || null, source_url: sourceUrl.trim() || null,
      };
      let id = book?.id;
      if (book) {
        const { error } = await supabase().from('books').update(row).eq('id', book.id);
        if (error) throw new Error(error.message);
      } else {
        const { data, error } = await supabase().from('books').insert({ ...row, created_by: await currentUserId() }).select('id').single();
        if (error) throw new Error(error.message);
        id = data.id;
      }
      if (cover) await setCoverFromFile(id!, cover);
      if (!status && mine) await supabase().from('my_books').delete().eq('id', mine.id);
      else if (status) {
        const personal = { status, format, drive_url: drive.trim() || null, notes: notes.trim() || null };
        if (mine) await supabase().from('my_books').update(personal).eq('id', mine.id);
        else await supabase().from('my_books').insert({ user_id: await currentUserId(), book_id: id, ...personal });
      }
      toast('Book saved');
      onSaved(id!);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet title={book ? 'Edit book' : 'Add a book'} onClose={onClose}>
      <div className="grid gap-3">
        <p className="sub text-xs">Title, artist and cover are shared with everyone. Shelf, format, Drive link and notes are just yours.</p>
        <label className="label"><span>Title</span><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        <div className="grid grid-cols-2 gap-2">
          <label className="label"><span>Artist</span><input className="input" value={artist} onChange={(e) => setArtist(e.target.value)} placeholder="Coco Wyo" /></label>
          <label className="label"><span>Series</span><input className="input" value={series} onChange={(e) => setSeries(e.target.value)} /></label>
          <label className="label"><span>Year</span><input className="input" type="number" value={year} onChange={(e) => setYear(e.target.value)} /></label>
          <label className="label"><span>Pages</span><input className="input" type="number" value={pages} onChange={(e) => setPages(e.target.value)} /></label>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="label"><span>Publisher</span>
            <input className="input" list="publishers" value={publisher} onChange={(e) => setPublisher(e.target.value)} placeholder="Self-published" />
            <datalist id="publishers"><option value="Penguin Random House" /><option value="Self-published" /></datalist>
          </label>
          <label className="label"><span>Imprint</span><input className="input" value={imprint} onChange={(e) => setImprint(e.target.value)} /></label>
          <label className="label"><span>Release date</span><input className="input" type="date" value={pubDate} onChange={(e) => setPubDate(e.target.value)} /></label>
          <label className="label"><span>ISBN</span><input className="input" value={isbn} onChange={(e) => setIsbn(e.target.value)} /></label>
        </div>
        <label className="label"><span>Description</span><textarea className="textarea" value={description} onChange={(e) => setDescription(e.target.value)} /></label>
        <label className="label"><span>Editions</span><textarea className="textarea" style={{ minHeight: '3rem' }} value={editions} onChange={(e) => setEditions(e.target.value)} placeholder="Spiral-bound · Self-published paperback, 40 pages" /></label>
        <label className="label"><span>Link (shop or publisher page)</span><input className="input" value={sourceUrl} onChange={(e) => setSourceUrl(e.target.value)} /></label>
        <label className="btn small justify-self-start">
          <ImagePlus size={16} /> {cover ? 'Cover chosen ✓' : book?.cover_path ? 'Replace cover' : 'Add cover photo'}
          <input type="file" accept="image/*" hidden onChange={(e) => setCover(e.target.files?.[0] ?? null)} />
        </label>
        <label className="label"><span>Paper notes (shared)</span><textarea className="textarea" value={paperNotes} onChange={(e) => setPaperNotes(e.target.value)} placeholder="Single-sided, thin; alcohol bleeds through" /></label>
        <hr style={{ border: 0, borderTop: '2.5px dashed var(--ink)' }} />
        <label className="label"><span>On my shelf?</span>
          <select className="select" value={status} onChange={(e) => setStatus(e.target.value as MyBook['status'] | '')}>
            <option value="">Not mine</option><option value="owned">On my shelf</option><option value="finished">Finished</option><option value="wishlist">Wishlist</option>
          </select>
        </label>
        {status && (
          <>
            <div className="label"><span>My copy is</span>
              <div className="flex flex-wrap gap-1.5">
                {FORMATS.map(([f]) => (
                  <button key={f} type="button" className="filter" aria-pressed={format === f} onClick={() => setFormat(f)}><FormatBadge format={f} /></button>
                ))}
              </div>
            </div>
            <label className="label"><span>Google Drive link to my PDF</span><input className="input" value={drive} onChange={(e) => setDrive(e.target.value)} placeholder="https://drive.google.com/file/d/…" /></label>
            <label className="label"><span>My notes</span><textarea className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
          </>
        )}
        <button className="btn primary justify-self-start" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
      </div>
    </Sheet>
  );
}
