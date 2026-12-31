'use client';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { BookOpen, Camera, ExternalLink, FileText, MapPin, Printer, Tag, Trophy, X } from 'lucide-react';
import {
  BOOK_COLS, importPdfPages, markBookOpened, MY_BOOK_COLS, myFormats, paperNotes, importPhotoPages, loadBookPages, openPdf, parseRange, renderPdfPage, setCoverFromCanvas,
  type Book, type BookPage, type MyBook,
} from '@/lib/books';
import { createProject } from '@/lib/projects';
import { currentUserId, removeImage, supabase } from '@/lib/supabase';
import { ownerNames } from '@/lib/sharing';
import { BookSheet, Cover, FormatBadge, PublisherBadge, ShelfButtons } from '@/components/BookBits';
import { Thumb } from '@/components/Thumb';
import { autoClean, PagePhotoSheet } from '@/components/PagePhoto';
import { Lightbox } from '@/components/Lightbox';
import { TagsButton, TagsSheet } from '@/components/TagsSheet';
import { HeartButton } from '@/components/HeartButton';
import { BasketAdd } from '@/components/Basket';
import { ErrorNote, Loading, PageHead, PencilButton, Sheet, useAsync, useToast } from '@/components/ui';
import { TagInput } from '@/components/TagInput';
import { setTags, tagSuggestions } from '@/lib/tags';
import { loadBefores, loadColoredPages, loadFinished } from '@/lib/finished';
import Link from 'next/link';

async function load(id: string) {
  const sb = supabase();
  const [{ data: book, error }, { data: mine }, pages, me] = await Promise.all([
    sb.from('books').select(BOOK_COLS).eq('id', id).maybeSingle(),
    sb.from('my_books').select(MY_BOOK_COLS).eq('book_id', id).maybeSingle(),
    loadBookPages(id),
    currentUserId(),
  ]);
  // my friend's pages she shared in this book (added from her planner): shown with her name, read-only
  const owners = await ownerNames(pages.filter((p) => p.user_id && p.user_id !== me).map((p) => p.user_id!));
  if (error) throw new Error(error.message);
  // the paper the printed book is made of, for "Printed on"
  const paperId = (book as Book | null)?.paper_id;
  const { data: paper } = paperId ? await sb.from('papers').select('name, brand').eq('id', paperId).maybeSingle() : { data: null };
  const paperName = paper ? `${paper.brand ? `${paper.brand} ` : ''}${paper.name}` : null;
  // tags (update 023); a missing column just means no tags yet
  const { data: t } = mine ? await sb.from('my_books').select('tags').eq('id', (mine as MyBook).id).maybeSingle() : { data: null };
  const bookTags = ((t as { tags?: string[] } | null)?.tags ?? []) as string[];
  const { data: pt } = await sb.from('book_pages').select('id, tags').eq('book_id', id);
  const pageTags = new Map(((pt ?? []) as { id: string; tags: string[] | null }[]).map((r) => [r.id, r.tags ?? []]));
  return { book: book as Book | null, mine: (mine as MyBook | null) ?? null, pages, paperName, bookTags, pageTags, me, owners };
}

export default function BookPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const { data, error, loading, reload } = useAsync(() => load(id), [id], `book:${id}`);
  const [editing, setEditing] = useState(false);
  const colored = useAsync(() => loadColoredPages(id), [id]);
  const [adding, setAdding] = useState<null | 'pdf' | 'photo'>(null);
  const [lb, setLb] = useState<number | null>(null);
  const [tagging, setTagging] = useState<string | null>(null);
  const [tagBook, setTagBook] = useState(false);
  useEffect(() => { markBookOpened(id); }, [id]);

  if (loading && !data) return <main className="wrap"><Loading what="this book" /></main>;
  if (error) return <main className="wrap"><ErrorNote error={error} /></main>;
  if (!data?.book) return <main className="wrap"><p className="empty">Book not found.</p></main>;
  const { book, mine, pages, paperName, bookTags, pageTags, me, owners } = data;
  const theirs = (p: BookPage) => !!p.user_id && p.user_id !== me;

  async function plan(p: BookPage) {
    try {
      const pid = await createProject({ title: `${book!.title}${p.page_number ? ` p.${p.page_number}` : ''}`, book_id: book!.id, image_path: p.image_path, book_page_id: p.id, page_number: p.page_number });
      router.push(`/planner/${pid}`);
    } catch (e) { toast(e instanceof Error ? e.message : 'Could not create'); }
  }
  async function removePage(p: BookPage) {
    const { count } = await supabase().from('projects').select('id', { count: 'exact', head: true }).eq('book_page_id', p.id);
    if (!confirm(count ? `Delete this page? ${count} planned page(s) use it and will keep their pins but lose the image.` : 'Delete this page?')) return;
    await removeImage(p.image_path);
    await supabase().from('book_pages').delete().eq('id', p.id);
    reload();
  }

  return (
    <>
      <PageHead back={{ href: '/books', label: 'Books' }} eyebrow={book.artist ? <><Link href={`/books?artist=${encodeURIComponent(book.artist)}`} className="no-underline" style={{ color: 'inherit' }}>{book.artist}</Link>{book.series ? ` · ${book.series}` : ''}</> : book.series || 'Coloring book'} title={book.title}>
        <PencilButton label="Edit book" onClick={() => setEditing(true)} />
      </PageHead>
      <main className="wrap">
        <section className="card flex flex-wrap items-start gap-4">
          <Cover book={book} width={96} />
          <div className="grid min-w-0 flex-1 gap-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {mine && mine.status !== 'wishlist' ? myFormats(mine).map((f) => <FormatBadge key={f} format={f} />) : <span className="sub">{mine ? 'On your wishlist' : 'Not on your shelf'}</span>}
              <PublisherBadge book={book} />
              {mine?.status === 'finished' && <span className="filter" aria-pressed>Finished ✓</span>}
              <span className="sub text-sm">{pages.length} page{pages.length === 1 ? '' : 's'} added</span>
              {pages.length > 0 && <Link className="btn small" href={`/print/book?book=${book.id}`}><BookOpen size={14} /> Mini book</Link>}
            </div>
            {book.description && <ReadMore text={book.description} />}
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-sm">
              {book.imprint && <><dt className="sub">Imprint</dt><dd>{book.imprint}</dd></>}
              {book.pub_date && <><dt className="sub">Released</dt><dd>{new Date(book.pub_date + 'T12:00').toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })}</dd></>}
              {book.isbn && <><dt className="sub">ISBN</dt><dd className="tabular-nums">{book.isbn}</dd></>}
              {book.page_count && <><dt className="sub">Pages</dt><dd>{book.page_count}</dd></>}
              {paperName && <><dt className="sub">Printed on</dt><dd>{paperName}</dd></>}
              {book.editions && <><dt className="sub">Editions</dt><dd>{book.editions}</dd></>}
            </dl>
            {paperNotes(book) && <p className="text-sm" style={{ color: 'var(--warn)' }}>{paperNotes(book)}</p>}
            <ShelfButtons bookId={book.id} mine={mine} onChange={reload} />
            {mine && <div><TagsButton tags={bookTags} onClick={() => setTagBook(true)} /></div>}
            {mine?.notes && <p className="text-sm">{mine.notes}</p>}
            <div className="flex flex-wrap gap-2">
              {mine?.drive_url && <a className="btn small" href={mine.drive_url} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} /> Open PDF in Drive</a>}
              {book.source_url && <a className="btn small" href={book.source_url} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} /> Where to buy</a>}
              <button className="btn small primary" aria-pressed={adding === 'pdf'} onClick={() => setAdding(adding === 'pdf' ? null : 'pdf')}><FileText size={14} /> Import pages from PDF</button>
              <button className="btn small" aria-pressed={adding === 'photo'} onClick={() => setAdding(adding === 'photo' ? null : 'photo')}><Camera size={14} /> Add pages from photos</button>
            </div>
          </div>
        </section>

        {adding === 'pdf' && <PdfImporter book={book} existing={pages} onDone={() => { setAdding(null); reload(); }} />}
        {adding === 'photo' && <PhotoImporter bookId={book.id} nextPage={Math.max(0, ...pages.map((p) => p.page_number ?? 0)) + 1} onDone={() => { setAdding(null); reload(); }} />}

        <BookFinished bookId={book.id} />

        <section className="card">
          <h2 className="mb-3">Pages</h2>
          {pages.length === 0 ? (
            <p className="empty">No pages yet. Import them from the book&apos;s PDF{mine?.drive_url ? ' (download it from Drive first, or pick it from the Google Drive app in the file picker)' : ''}, or add photos of the pages.</p>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
              {pages.map((p) => (
                <div key={p.id} className="grid content-start gap-1">
                  <div className="relative">
                    <button type="button" className="block w-full" onClick={() => setLb(pages.indexOf(p))} aria-label={`View page ${p.page_number ?? ''} bigger`}>
                      <Thumb path={p.image_path} ratio="aspect-[3/4]" />
                    </button>
                    {!theirs(p) && <button className="btn small icon absolute top-1.5 right-1.5" aria-label="Delete page" onClick={() => removePage(p)}><X size={13} /></button>}
                    {!theirs(p) && <span className="absolute top-1.5 left-1.5"><HeartButton key={`${p.id}-${p.favorite}`} pageId={p.id} initial={p.favorite} onChange={() => reload()} /></span>}
                  </div>
                  <span className="text-sm font-semibold">{p.page_number ? `Page ${p.page_number}` : 'Photo'}{p.source === 'photo' && p.page_number ? ' · photo' : ''}</span>
                  {colored.data?.has(p.id) && <span className="sub -mt-1 flex items-center gap-1 text-xs"><Trophy size={11} /> Colored</span>}
                  {theirs(p) && <span className="sub -mt-1 text-xs">From {owners.get(p.user_id!) ?? 'a friend'}</span>}
                  {(pageTags.get(p.id) ?? []).length > 0 && <button type="button" className="share-txt" onClick={() => setTagging(p.id)}>{pageTags.get(p.id)!.map((t) => `#${t}`).join(' ')}</button>}
                  <div className="flex flex-wrap gap-1.5">
                    <button className="btn small icon plus-badge" aria-label="Plan this page" title="Plan this page" onClick={() => plan(p)}><MapPin size={15} /><i aria-hidden>+</i></button>
                    <a className="btn small icon" href={`/print/page/${p.id}`} aria-label="Print" title="Print"><Printer size={15} /></a>
                    <BasketAdd item={{ t: 'bpage', id: p.id, name: `${book.title}${p.page_number ? ` p.${p.page_number}` : ''}`, img: p.image_path }} />
                    {!theirs(p) && <button className="btn small icon" aria-label="Tags" title="Tags" onClick={() => setTagging(p.id)}><Tag size={15} /></button>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
      {lb != null && pages[lb] && (
        <Lightbox
          items={pages.map((p) => ({ id: p.id, path: p.image_path, caption: p.page_number ? `Page ${p.page_number}` : 'Photo page' }))}
          index={lb}
          onIndex={setLb}
          onClose={() => setLb(null)}
          actions={(it) => (
            <>
              <button className="btn primary" onClick={() => { const pg = pages.find((x) => x.id === it.id); if (pg) plan(pg); }}><MapPin size={16} /> Plan this page</button>
              {(() => { const pg = pages.find((x) => x.id === it.id); return pg ? <HeartButton key={`lb-${pg.id}-${pg.favorite}`} pageId={pg.id} initial={pg.favorite} onChange={() => reload()} label /> : null; })()}
              <a className="btn" href={`/print/page/${it.id}`}><Printer size={16} /> Print</a>
              <BasketAdd className="btn icon" item={{ t: 'bpage', id: it.id, name: `${book.title}${it.caption.startsWith('Page') ? ` p.${it.caption.slice(5)}` : ''}`, img: it.path }} />
              <button className="btn" onClick={() => { setLb(null); setTagging(it.id); }}><Tag size={16} /> Tags</button>
            </>
          )}
        />
      )}
      {tagging && <TagsSheet table="book_pages" id={tagging} title="Tag this page" onClose={() => setTagging(null)} onSaved={() => { setTagging(null); reload(); }} />}
      {tagBook && mine && <TagsSheet table="my_books" id={mine.id} title="Tag this book" onClose={() => setTagBook(false)} onSaved={() => { setTagBook(false); reload(); }} />}
      {editing && <BookSheet book={book} mine={mine} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); reload(); }} />}
    </>
  );
}

type Pdf = Awaited<ReturnType<typeof openPdf>>;

function PdfImporter({ book, existing, onDone }: { book: Book; existing: BookPage[]; onDone: () => void }) {
  const toast = useToast();
  const [pdf, setPdf] = useState<Pdf | null>(null);
  const [opening, setOpening] = useState(false);
  const [thumbs, setThumbs] = useState<Record<number, string>>({});
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [range, setRange] = useState('');
  const [cover, setCover] = useState(!book.cover_path);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const cancel = useRef(false);
  const have = new Set(existing.filter((p) => p.source === 'pdf').map((p) => p.page_number));

  async function open(file: File) {
    setOpening(true);
    try {
      const doc = await openPdf(file);
      setPdf(doc);
      const all = Array.from({ length: doc.numPages }, (_, i) => i + 1);
      const fresh = all.filter((n) => !have.has(n));
      setPicked(new Set(fresh));
      setRange(fresh.length === all.length ? `1-${doc.numPages}` : '');
      // small previews, one at a time so the iPad stays responsive
      for (const n of all) {
        const c = await renderPdfPage(doc, n, 150);
        const url = c.toDataURL('image/jpeg', 0.7);
        setThumbs((t) => ({ ...t, [n]: url }));
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not open that PDF');
    } finally {
      setOpening(false);
    }
  }

  async function run() {
    if (!pdf) return;
    const pages = [...picked].sort((a, b) => a - b);
    if (!pages.length) return toast('Pick some pages');
    cancel.current = false;
    setProgress({ done: 0, total: pages.length });
    try {
      if (cover) setCoverFromCanvas(book.id, await renderPdfPage(pdf, 1, 360)).catch(() => {});
      const { done, blank } = await importPdfPages(pdf, book.id, pages, (d) => setProgress({ done: d, total: pages.length }), () => cancel.current);
      toast(`Added ${done} page${done === 1 ? '' : 's'}${blank ? ` · ${blank} blank skipped` : ''}`);
      onDone();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Import stopped');
      setProgress(null);
    }
  }

  const toggle = (n: number) => setPicked((s) => { const x = new Set(s); if (x.has(n)) x.delete(n); else x.add(n); return x; });

  return (
    <section className="card grid gap-3">
      <h2>Import from PDF</h2>
      {!pdf && (
        <label className="btn primary justify-self-start">
          <FileText size={18} /> {opening ? 'Opening…' : 'Choose the PDF'}
          <input type="file" accept="application/pdf" hidden disabled={opening} onChange={(e) => { const f = e.target.files?.[0]; if (f) open(f); }} />
        </label>
      )}
      {pdf && (
        <>
          <div className="flex flex-wrap items-end gap-2">
            <label className="label max-w-[260px] flex-1"><span>Pages ({pdf.numPages} in the PDF)</span>
              <input className="input" value={range} placeholder="e.g. 3-40, 45" onChange={(e) => { setRange(e.target.value); setPicked(new Set(parseRange(e.target.value, pdf.numPages))); }} />
            </label>
            <button className="btn small" onClick={() => { setPicked(new Set(Array.from({ length: pdf.numPages }, (_, i) => i + 1))); setRange(`1-${pdf.numPages}`); }}>All</button>
            <button className="btn small" onClick={() => { setPicked(new Set()); setRange(''); }}>None</button>
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={cover} onChange={(e) => setCover(e.target.checked)} /> Use page 1 as the book cover</label>
          <div className="grid max-h-[55dvh] grid-cols-3 gap-2 overflow-auto sm:grid-cols-5 lg:grid-cols-8">
            {Array.from({ length: pdf.numPages }, (_, i) => i + 1).map((n) => (
              <button key={n} type="button" onClick={() => toggle(n)} className="grid gap-0.5 rounded-xl p-1 text-xs"
                style={{ border: picked.has(n) ? '3px solid var(--lav-deep)' : '3px solid transparent', opacity: picked.has(n) ? 1 : 0.55 }}>
                <span className="grid aspect-[3/4] place-items-center overflow-hidden rounded-lg bg-white" style={{ border: '1.5px solid var(--ink)' }}>
                  {thumbs[n] ? <img src={thumbs[n]} alt="" className="h-full w-full object-contain" /> : <span className="sub">…</span>}
                </span>
                <span>{n}{have.has(n) ? ' ✓' : ''}</span>
              </button>
            ))}
          </div>
          {progress ? (
            <div className="grid gap-2">
              <div className="h-4 overflow-hidden rounded-full" style={{ border: '2px solid var(--ink)', background: 'var(--field)' }}>
                <div className="h-full" style={{ width: `${(progress.done / progress.total) * 100}%`, background: 'var(--accent)' }} />
              </div>
              <div className="flex items-center gap-2">
                <span className="sub text-sm">{progress.done} of {progress.total} pages done</span>
                <button className="btn small ghost" onClick={() => (cancel.current = true)}>Stop</button>
              </div>
            </div>
          ) : (
            <button className="btn primary justify-self-start" disabled={!picked.size} onClick={run}>Import {picked.size} page{picked.size === 1 ? '' : 's'}</button>
          )}
        </>
      )}
    </section>
  );
}

type Shot = { file: File; url: string; tags: string[] };

function PhotoImporter({ bookId, nextPage, onDone }: { bookId: string; nextPage: number; onDone: () => void }) {
  const toast = useToast();
  const [shots, setShots] = useState<Shot[]>([]);
  const [allTags, setAllTags] = useState<string[]>([]);
  const [tagging, setTagging] = useState<number | null>(null);
  const [start, setStart] = useState(String(nextPage));
  const [clean, setClean] = useState(true);
  const [review, setReview] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  // a photo that needs a look: the sheet resolves with the page, null to stop, or 'skip'
  const [ask, setAsk] = useState<{ i: number; step: string; done: (b: Blob | null | 'skip') => void } | null>(null);
  const sugg = useAsync(() => tagSuggestions());
  const stop = useRef(false);
  const tagsRef = useRef<string[][]>([]);
  tagsRef.current = shots.map((x) => x.tags);
  const setShotTags = (i: number, t: string[]) => setShots((all) => all.map((x, j) => (j === i ? { ...x, tags: t } : x)));
  const urls = useRef<string[]>([]);
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);

  function pick(list: File[]) {
    urls.current.forEach((u) => URL.revokeObjectURL(u));
    const next = list.map((file) => ({ file, url: URL.createObjectURL(file), tags: [] }));
    urls.current = next.map((x) => x.url);
    setShots(next);
  }

  async function run() {
    stop.current = false;
    const first = start ? +start : null;
    let saved = 0;
    try {
      for (let i = 0; i < shots.length && !stop.current; i++) {
        const f = shots[i].file, step = `${i + 1} of ${shots.length}`;
        setStatus(`${step}…`);
        let blob: Blob | null | 'skip' = f;
        if (clean) {
          blob = review ? null : await autoClean(f).catch(() => null);
          if (!blob) blob = await new Promise<Blob | null | 'skip'>((done) => setAsk({ i, step, done }));
          setAsk(null);
          if (blob === 'skip') continue;
          if (!blob) break;
        }
        const [id] = await importPhotoPages(bookId, [blob as Blob], first != null ? first + saved : null, () => {}, clean);
        const t = [...allTags, ...(tagsRef.current[i] ?? [])];
        if (t.length && id) await setTags('book_pages', id, t).catch(() => toast('Could not save tags'));
        saved++;
      }
      toast(`Added ${saved} page${saved === 1 ? '' : 's'}`);
      onDone();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Upload failed');
      setStatus(null);
      if (saved) onDone();
    }
  }
  return (
    <section className="card grid gap-3">
      <h2>Add pages from photos</h2>
      <label className="btn primary justify-self-start">
        <Camera size={18} /> {shots.length ? `${shots.length} image${shots.length > 1 ? 's' : ''} chosen` : 'Choose photos'}
        <input type="file" accept="image/*" multiple hidden onChange={(e) => pick([...(e.target.files ?? [])])} />
      </label>
      {shots.length > 0 && status == null && (
        <div className="flex flex-wrap gap-2">
          {shots.map((x, i) => (
            <div key={x.url} className="relative">
              <button type="button" className="block" aria-label={`Tag photo ${i + 1}`} onClick={() => setTagging(i)}>
                <img src={x.url} alt={`Photo ${i + 1}`} className="h-20 w-16 rounded-md object-cover" />
              </button>
              <span className="pointer-events-none absolute top-0.5 left-1 text-xs font-bold text-white" style={{ textShadow: '0 1px 2px #000' }}>{i + 1}</span>
              <button type="button" className="btn small mt-1 w-16 justify-center truncate px-1 text-xs" onClick={() => setTagging(i)}><Tag size={11} />{x.tags.length ? x.tags.map((t) => `#${t}`).join(' ') : 'Tags'}</button>
              <button className="btn small icon absolute -top-1.5 -right-1.5" aria-label={`Remove photo ${i + 1}`} onClick={() => setShots(shots.filter((_, j) => j !== i))}><X size={12} /></button>
            </div>
          ))}
        </div>
      )}
      {shots.length > 0 && status == null && (
        <div className="grid gap-1"><span className="text-sm font-semibold">Tags for all</span><TagInput value={allTags} onChange={setAllTags} suggestions={sugg.data ?? []} /></div>
      )}
      <label className="flex items-center gap-2 text-sm font-semibold">
        <input type="checkbox" checked={clean} onChange={(e) => setClean(e.target.checked)} />
        Straighten and clean
      </label>
      {clean && (
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" checked={review} onChange={(e) => setReview(e.target.checked)} />
          Check each page
        </label>
      )}
      <label className="label max-w-[200px]"><span>Number them from page</span><input className="input" type="number" min={1} value={start} onChange={(e) => setStart(e.target.value)} placeholder="leave empty for no number" /></label>
      {status != null ? (
        <div className="flex items-center gap-3"><p className="sub">{status}</p><button className="btn small" onClick={() => { stop.current = true; }}>Stop</button></div>
      ) : (
        <button className="btn primary justify-self-start" disabled={!shots.length} onClick={run}>{clean && shots.length ? 'Clean up and add' : 'Add'} {shots.length || ''} page{shots.length === 1 ? '' : 's'}</button>
      )}
      {tagging != null && shots[tagging] && (
        <Sheet title={`Photo ${tagging + 1}`} onClose={() => setTagging(null)}>
          <div className="grid gap-3">
            <img src={shots[tagging].url} alt="" className="max-h-[40dvh] justify-self-center rounded-md object-contain" />
            <TagInput value={shots[tagging].tags} onChange={(t) => setShotTags(tagging, t)} suggestions={sugg.data ?? []} />
            <button className="btn primary justify-self-start" onClick={() => setTagging(null)}>Done</button>
          </div>
        </Sheet>
      )}
      {ask && shots[ask.i] && (
        <PagePhotoSheet key={ask.step} file={shots[ask.i].file} step={shots.length > 1 ? ask.step : undefined}
          tags={shots[ask.i].tags} onTags={(t) => setShotTags(ask.i, t)} tagSuggestions={sugg.data ?? []}
          onUse={ask.done} onSkip={ask.done} onLeaveOut={() => ask.done('skip')} onClose={() => ask.done(null)} />
      )}
    </section>
  );
}

/** This book's finished pages: photos from my records, newest first. */
function BookFinished({ bookId }: { bookId: string }) {
  const list = useAsync(() => loadFinished({ bookId }).catch(() => []), [bookId]);
  const [lb, setLb] = useState<number | null>(null);
  const items = list.data ?? [];
  const befores = useAsync(() => loadBefores(list.data ?? []), [list.data]);
  if (!items.length) return null;
  return (
    <section className="card grid gap-3">
      <h2>Finished <span className="sub text-base font-normal">{items.length}</span></h2>
      <div className="scroll-x !gap-3">
        {items.map((f, i) => (
          <button key={f.id} type="button" className="grid w-[120px] shrink-0 gap-1 text-left" onClick={() => setLb(i)}>
            <Thumb path={f.thumb_path ?? f.image_path} ratio="aspect-[4/5]" />
            {(f.title || f.projects?.title) && <span className="line-clamp-2 text-xs leading-tight font-semibold">{f.title || f.projects?.title}</span>}
          </button>
        ))}
      </div>
      {lb != null && items[lb] && (
        <Lightbox items={items.map((f) => ({ id: f.id, path: f.image_path, caption: f.title || f.projects?.title || 'Finished', before: befores.data?.get(f.id) }))} index={lb} onIndex={setLb} onClose={() => setLb(null)}
          actions={(it) => { const f = items.find((x) => x.id === it.id); return f?.project_id ? <Link className="btn" href={`/planner/${f.project_id}`}><MapPin size={16} /> Open the plan</Link> : null; }} />
      )}
    </section>
  );
}

/** A long description: four lines, then "Read more". */
function ReadMore({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const long = text.length > 220;
  return (
    <div className="max-w-[62ch]">
      <p className={open || !long ? '' : 'line-clamp-4'}>{text}</p>
      {long && <button type="button" className="link-btn !px-0" onClick={() => setOpen(!open)}>{open ? 'Read less' : 'Read more'}</button>}
    </div>
  );
}
