'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { BookOpen, ClipboardPaste, FileText, Heart, ImagePlus, Link2, ScanLine, Search, TabletSmartphone, X } from 'lucide-react';
import { addPdfBook, fetchCover, FORMATS, loadArtists, loadBookTitles, loadPublishers, openPdf, sameBook, titleFromFile, isPRH, myFormats, paperNotes as visibleNotes, setCoverFromFile, setMyBook, type Book, type BookFormat, type MyBook } from '@/lib/books';
import { currentUserId, signedUrl, supabase } from '@/lib/supabase';
import { Flower } from './Flower';
import { Sheet, useAsync, useToast } from './ui';
import { Picker } from './Picker';
import { TagInput } from './TagInput';
import { tagSuggestions } from '@/lib/tags';
import { cleanTag } from '@/lib/tagMatch';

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

/** Small square cover (most books are square); falls back to a flower in the artist's color. */
export function Cover({ book, width = 52 }: { book: Pick<Book, 'id' | 'cover_path' | 'artist'>; width?: number }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { signedUrl(book.cover_path).then(setUrl); }, [book.cover_path]);
  if (!url) {
    return (
      <span className="grid shrink-0 place-items-center rounded-lg" style={{ width, height: width, border: '2px dashed var(--ink)', background: 'var(--lav-soft)' }}>
        <Flower hex={colorFor(book.artist)} size={Math.round(width * 0.7)} face tilt={book.id} />
      </span>
    );
  }
  return <img src={url} alt="" loading="lazy" className="shrink-0 rounded-lg object-cover" style={{ width, height: width, border: '2px solid var(--ink)', boxShadow: '0 3px 0 var(--shadow)' }} />;
}

/** Papers a printed book can be made of: book papers first (Random House, standard coloring book paper, cardstock pages…). */
async function loadBookPaperChoices() {
  const { data, error } = await supabase().from('papers').select('id, name, brand, kind, notes').order('name');
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as { id: string; name: string; brand: string | null; kind: string | null; notes: string | null }[];
  const opt = (p: (typeof rows)[number], group: string) => ({ value: p.id, label: `${p.brand ? `${p.brand} ` : ''}${p.name}`, hint: p.notes ?? undefined, group });
  return [...rows.filter((p) => p.kind === 'coloring_book').map((p) => opt(p, 'Book papers')), ...rows.filter((p) => p.kind !== 'coloring_book').map((p) => opt(p, 'Other papers'))];
}
const isId = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

export function BookSheet({ book, mine, onClose, onSaved }: { book: Book | null; mine: MyBook | null; onClose: () => void; onSaved: (id: string) => void }) {
  const toast = useToast();
  const [title, setTitle] = useState(book?.title ?? '');
  const [artist, setArtist] = useState(book?.artist ?? '');
  const artists = useAsync(loadArtists);
  const publishers = useAsync(loadPublishers);
  const [series, setSeries] = useState(book?.series ?? '');
  const [year, setYear] = useState(book?.year?.toString() ?? '');
  const [pages, setPages] = useState(book?.page_count?.toString() ?? '');
  const [isbn, setIsbn] = useState(book?.isbn ?? '');
  const [paperNotes, setPaperNotes] = useState(visibleNotes(book) ?? '');
  const [paper, setPaper] = useState(book?.paper_id ?? '');
  const papers = useAsync(loadBookPaperChoices);
  const [publisher, setPublisher] = useState(book?.publisher ?? '');
  const [imprint, setImprint] = useState(book?.imprint ?? '');
  const [pubDate, setPubDate] = useState(book?.pub_date ?? '');
  const [description, setDescription] = useState(book?.description ?? '');
  const [editions, setEditions] = useState(book?.editions ?? '');
  const [sourceUrl, setSourceUrl] = useState(book?.source_url ?? '');
  const [status, setStatus] = useState<MyBook['status'] | ''>(mine?.status ?? (book ? '' : 'owned'));
  const [formats, setFormats] = useState<BookFormat[]>(mine ? myFormats(mine) : ['physical']);
  // tap to add or remove a copy; always keep at least one
  const toggleFormat = (f: BookFormat) => setFormats((cur) =>
    cur.includes(f) ? (cur.length > 1 ? cur.filter((x) => x !== f) : cur) : FORMATS.map(([x]) => x).filter((x) => x === f || cur.includes(x)));
  const [drive, setDrive] = useState(mine?.drive_url ?? '');
  const [notes, setNotes] = useState(mine?.notes ?? '');
  const [cover, setCover] = useState<Blob | null>(null);
  const [busy, setBusy] = useState(false);
  // tags live on my shelf row (update 023)
  const [tags, setTagList] = useState<string[]>([]);
  const [tagsLoaded, setTagsLoaded] = useState(!mine);
  useEffect(() => {
    if (!mine) return;
    supabase().from('my_books').select('tags').eq('id', mine.id).maybeSingle()
      .then(({ data }) => { setTagList(((data as { tags?: string[] } | null)?.tags) ?? []); setTagsLoaded(true); });
  }, [mine]);
  const tagSugg = useAsync(() => tagSuggestions());

  async function save() {
    if (!title.trim()) return toast('Title is needed');
    setBusy(true);
    try {
      // a paper typed in that isn't in the list yet becomes a new book paper everyone can pick
      let paper_id: string | null = paper.trim() || null;
      if (paper_id && !isId(paper_id)) {
        const { data, error } = await supabase().from('papers').insert({ name: paper_id, kind: 'coloring_book', created_by: await currentUserId() }).select('id').single();
        if (error) throw new Error(error.message);
        paper_id = data.id as string;
      }
      const row = {
        title: title.trim(), artist: artist.trim() || null, series: series.trim() || null, year: year ? +year : pubDate ? +pubDate.slice(0, 4) : null,
        page_count: pages ? +pages : null, isbn: isbn.trim() || null, paper_notes: paperNotes.trim() || null, paper_id,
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
        const personal = { status, format: formats[0] ?? 'physical', formats, drive_url: drive.trim() || null, notes: notes.trim() || null,
          ...(tagsLoaded ? { tags: [...new Set(tags.map(cleanTag).filter(Boolean))] } : {}) };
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

  const [pdf, setPdf] = useState<File | null>(null);
  if (pdf) return <PdfBookSheet file={pdf} onClose={onClose} onSaved={onSaved} />;

  return (
    <Sheet title={book ? 'Edit book' : 'Add a book'} onClose={onClose}>
      <div className="grid gap-3">
        {!book && (
          <label className="btn primary justify-self-start"><FileText size={18} /> Upload PDF
            <input type="file" accept="application/pdf,.pdf" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) setPdf(f); }} />
          </label>
        )}
        <label className="label"><span>Title</span><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        <div className="grid grid-cols-2 gap-2">
          <div className="label"><span>Artist</span><Picker creatable title="Artist" none="Unknown" placeholder="Coco Wyo" value={artist} onChange={setArtist} options={artists.data ?? []} /></div>
          <label className="label"><span>Series</span><input className="input" value={series} onChange={(e) => setSeries(e.target.value)} /></label>
          <label className="label"><span>Year</span><input className="input" type="number" value={year} onChange={(e) => setYear(e.target.value)} /></label>
          <label className="label"><span>Pages</span><input className="input" type="number" value={pages} onChange={(e) => setPages(e.target.value)} /></label>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="label"><span>Publisher</span>
            <Picker creatable title="Publisher" none="Unknown" placeholder="Self-published" value={publisher} onChange={setPublisher} options={publishers.data ?? []} />
          </div>
          <label className="label"><span>Imprint</span><input className="input" value={imprint} onChange={(e) => setImprint(e.target.value)} /></label>
          <label className="label"><span>Release date</span><input className="input" type="date" value={pubDate} onChange={(e) => setPubDate(e.target.value)} /></label>
          <label className="label"><span>ISBN</span><input className="input" value={isbn} onChange={(e) => setIsbn(e.target.value)} /></label>
        </div>
        <label className="label"><span>Description</span><textarea className="textarea" value={description} onChange={(e) => setDescription(e.target.value)} /></label>
        {status && <div className="label"><span>Tags</span><TagInput value={tags} onChange={setTagList} suggestions={tagSugg.data ?? []} /></div>}
        <label className="label"><span>Editions</span><textarea className="textarea" style={{ minHeight: '3rem' }} value={editions} onChange={(e) => setEditions(e.target.value)} placeholder="Spiral-bound · Self-published paperback, 40 pages" /></label>
        <label className="label"><span>Link (shop or publisher page)</span><input className="input" value={sourceUrl} onChange={(e) => setSourceUrl(e.target.value)} /></label>
        <CoverPicker current={book?.cover_path ?? null} value={cover} onChange={setCover} isbn={isbn} page={sourceUrl} />
        <div className="label"><span>Printed on (the physical book&apos;s paper)</span>
          <Picker creatable title="Printed on" none="Unknown" placeholder="Unknown" value={paper} onChange={setPaper} options={papers.data ?? []} />
        </div>
        <label className="label"><span>Paper notes (shared)</span><textarea className="textarea" value={paperNotes} onChange={(e) => setPaperNotes(e.target.value)} placeholder="Single-sided, thin; alcohol bleeds through" /></label>
        <hr style={{ border: 0, borderTop: '2.5px dashed var(--ink)' }} />
        <label className="label"><span>On my shelf?</span>
          <select className="select" value={status} onChange={(e) => setStatus(e.target.value as MyBook['status'] | '')}>
            <option value="">Not mine</option><option value="owned">On my shelf</option><option value="finished">Finished</option><option value="wishlist">Wishlist</option>
          </select>
        </label>
        {status && (
          <>
            <div className="label"><span>My copies (tap every one you have)</span>
              <div className="flex flex-wrap gap-1.5">
                {FORMATS.map(([f]) => (
                  <button key={f} type="button" className="filter" aria-pressed={formats.includes(f)} onClick={() => toggleFormat(f)}><FormatBadge format={f} /></button>
                ))}
              </div>
            </div>
            <label className="label"><span>Google Drive link to my PDF</span><input className="input" value={drive} onChange={(e) => setDrive(e.target.value)} placeholder="https://drive.google.com/file/d/…" /></label>
            <label className="label"><span>My notes</span><textarea className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
          </>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
          {book && <MergeBook book={book} />}
        </div>
      </div>
    </Sheet>
  );
}

/** A book from its PDF: just the title and the artist, then every page is added by itself. */
function PdfBookSheet({ file, onClose, onSaved }: { file: File; onClose: () => void; onSaved: (id: string) => void }) {
  const toast = useToast();
  const router = useRouter();
  const [title, setTitle] = useState(() => titleFromFile(file.name));
  const [artist, setArtist] = useState('');
  const artists = useAsync(loadArtists);
  const books = useAsync(loadBookTitles);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const cancel = useRef(false);
  const match = sameBook(books.data ?? [], title, artist);

  async function run() {
    if (!title.trim()) return toast('Title is needed');
    cancel.current = false;
    setProgress({ done: 0, total: 0 });
    // keep the screen on: a phone that goes to sleep stops the upload
    const awake = await navigator.wakeLock?.request('screen').catch(() => null);
    let doc: Awaited<ReturnType<typeof openPdf>> | null = null;
    try {
      doc = await openPdf(file);
      const { id, done, blank } = await addPdfBook(doc, title, artist, (d, total) => setProgress({ done: d, total }), () => cancel.current);
      toast(`Added ${done} page${done === 1 ? '' : 's'}${blank ? ` · ${blank} blank skipped` : ''}`);
      onSaved(id);
      router.push(`/books/${id}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Import stopped');
      setProgress(null);
    } finally {
      doc?.destroy().catch(() => {});
      awake?.release().catch(() => {});
    }
  }

  return (
    <Sheet title="Add from PDF" onClose={progress ? () => toast('Still adding pages') : onClose}>
      <div className="grid gap-3">
        <label className="label"><span>Title</span><input className="input" value={title} disabled={!!progress} onChange={(e) => setTitle(e.target.value)} /></label>
        {!progress && <div className="label"><span>Artist</span><Picker creatable title="Artist" none="Unknown" placeholder="Coco Wyo" value={artist} onChange={setArtist} options={artists.data ?? []} /></div>}
        {match && !progress && <p className="sub text-sm">Already in Books{match.artist ? ` · ${match.artist}` : ''}</p>}
        {progress ? (
          <div className="grid gap-2">
            <div className="h-4 overflow-hidden rounded-full" style={{ border: '2px solid var(--ink)', background: 'var(--field)' }}>
              <div className="h-full" style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%`, background: 'var(--accent)' }} />
            </div>
            <div className="flex items-center gap-2">
              <span className="sub text-sm">{progress.total ? `${progress.done} of ${progress.total} pages` : 'Opening…'}</span>
              <button className="btn small ghost" onClick={() => (cancel.current = true)}>Stop</button>
            </div>
          </div>
        ) : (
          <button className="btn primary justify-self-start" disabled={!title.trim()} onClick={run}>{match ? 'Add pages' : 'Add book'}</button>
        )}
      </div>
    </Sheet>
  );
}

/** "Merge with…": this book's pages, shelf entry, tags and plans move onto the picked book, then this duplicate goes away (update 028). */
function MergeBook({ book }: { book: Pick<Book, 'id' | 'title'> }) {
  const toast = useToast();
  const router = useRouter();
  const others = useAsync(async () => {
    const { data, error } = await supabase().from('books').select('id, title, artist').neq('id', book.id).order('title');
    if (error) throw new Error(error.message);
    const same = (t: string) => t.trim().toLowerCase() === book.title.trim().toLowerCase();
    const rows = (data ?? []) as { id: string; title: string; artist: string | null }[];
    const opt = (b: (typeof rows)[number], group: string) => ({ value: b.id, label: b.title, hint: b.artist ?? undefined, group });
    return [...rows.filter((b) => same(b.title)).map((b) => opt(b, 'Same title')), ...rows.filter((b) => !same(b.title)).map((b) => opt(b, 'Other books'))];
  });
  async function merge(keep: string) {
    const target = others.data?.find((o) => o.value === keep);
    if (!target || !confirm(`Merge into "${target.label}${target.hint ? ` · ${target.hint}` : ''}"? Pages, shelf, tags and plans move there.`)) return;
    const { error } = await supabase().rpc('merge_books', { keep, dup: book.id });
    if (error) return toast(/merge_books/.test(error.message) ? 'Run update 028 first' : error.message);
    toast('Books merged');
    router.replace(`/books/${keep}`);
  }
  return <Picker title="Merge with" placeholder="Merge with…" threshold={0} className="w-auto" value="" onChange={(v) => v && merge(v)} options={others.data ?? []} />;
}

/** Cover: a photo, a pasted image, a link (to the picture or to the book's shop/publisher page), or "find it for me". */
function CoverPicker({ current, value, onChange, isbn, page }: { current: string | null; value: Blob | null; onChange: (b: Blob | null) => void; isbn: string; page: string }) {
  const toast = useToast();
  const [preview, setPreview] = useState<string | null>(null);
  const [link, setLink] = useState('');
  const [linkOpen, setLinkOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    if (value) { const u = URL.createObjectURL(value); setPreview(u); return () => URL.revokeObjectURL(u); }
    if (current) { signedUrl(current).then(setPreview); return; }
    setPreview(null);
  }, [value, current]);

  async function run(label: string, get: () => Promise<Blob>) {
    setBusy(label);
    try { onChange(await get()); setLinkOpen(false); setLink(''); } catch (e) { toast(e instanceof Error ? e.message : 'Could not get the cover'); } finally { setBusy(null); }
  }
  async function paste() {
    try {
      // a copied picture (long-press → Copy on iPhone), or a copied link
      const cb = navigator.clipboard as Clipboard | undefined;
      if (cb && typeof cb.read === 'function') {
        for (const item of await cb.read()) {
          const t = item.types.find((x) => x.startsWith('image/'));
          if (t) return onChange(await item.getType(t));
          if (item.types.includes('text/plain')) {
            const text = (await (await item.getType('text/plain')).text()).trim();
            if (/^https?:\/\//i.test(text)) return run('paste', () => fetchCover({ url: text }));
          }
        }
      } else {
        const text = ((await cb?.readText()) ?? '').trim();
        if (/^https?:\/\//i.test(text)) return run('paste', () => fetchCover({ url: text }));
      }
      toast('Nothing to paste: copy the cover picture or its link first');
    } catch { toast('Paste was blocked: use "From a link" instead'); }
  }
  const canFind = !!(isbn.trim() || page.trim());
  return (
    <div className="label">
      <span>Cover</span>
      <div className="flex items-start gap-3">
        <div className="grid size-24 shrink-0 place-items-center overflow-hidden rounded-lg" style={{ border: '2px solid var(--ink)', background: 'var(--lav-soft)' }}>
          {preview ? <img src={preview} alt="Cover preview" className="h-full w-full object-cover" /> : <ImagePlus size={22} className="opacity-50" />}
        </div>
        <div className="grid flex-1 gap-1.5">
          <div className="flex flex-wrap gap-1.5">
            {canFind && <button type="button" className="btn small" disabled={!!busy} onClick={() => run('find', () => fetchCover({ isbn, page }))}><Search size={14} /> {busy === 'find' ? 'Looking…' : 'Find it for me'}</button>}
            <button type="button" className="btn small" disabled={!!busy} onClick={() => setLinkOpen((o) => !o)}><Link2 size={14} /> From a link</button>
            <button type="button" className="btn small" disabled={!!busy} onClick={paste}><ClipboardPaste size={14} /> {busy === 'paste' ? 'Getting…' : 'Paste'}</button>
            <label className="btn small"><ImagePlus size={14} /> Photo
              <input type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onChange(f); }} />
            </label>
            {value && <button type="button" className="btn small icon" aria-label="Undo cover change" onClick={() => onChange(null)}><X size={14} /></button>}
          </div>
          {linkOpen && (
            <form className="flex gap-1.5" onSubmit={(e) => { e.preventDefault(); if (link.trim()) run('link', () => fetchCover({ url: link.trim() })); }}>
              <input className="input flex-1" type="url" inputMode="url" autoFocus value={link} onChange={(e) => setLink(e.target.value)} placeholder="Link to the cover or the book's page" />
              <button className="btn small primary" disabled={!!busy || !link.trim()}>{busy === 'link' ? 'Getting…' : 'Get'}</button>
            </form>
          )}
          {value && <p className="sub text-xs">New cover ready</p>}
        </div>
      </div>
    </div>
  );
}
