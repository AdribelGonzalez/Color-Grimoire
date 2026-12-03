'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { BookOpen, Check, Heart, ImagePlus, MapPin, Maximize2, Plus, Printer, Sparkles, Tag, Trophy, Users } from 'lucide-react';
import { compressImage } from '@/lib/image';
import { loadBookPages, loadFavoritePages, type BookPage, type FavoritePage } from '@/lib/books';
import { createProject, loadProjects, STATUS, useProjectOptions, type Project } from '@/lib/projects';
import { uploadImage } from '@/lib/supabase';
import { Thumb } from '@/components/Thumb';
import { Lightbox } from '@/components/Lightbox';
import { HeartButton } from '@/components/HeartButton';
import { InspirationBoard } from '@/components/InspirationBoard';
import { TagsSheet } from '@/components/TagsSheet';
import { colorOnFor, ProjectFields, type ProjectLinks } from '@/components/ProjectFields';
import { ErrorNote, Loading, PageHead, Sheet, useAsync, useToast } from '@/components/ui';
import { PagePhotoSheet } from '@/components/PagePhoto';

export default function PlannerPage() {
  const { data, error, loading } = useAsync(loadProjects);
  const [status, setStatus] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const sharedTab = status === 'shared';
  const favTab = status === 'favorites';
  const inspTab = status === 'inspiration';
  const [inspCount, setInspCount] = useState<number | null>(null);
  const otherTab = favTab || inspTab;
  const favs = useAsync(loadFavoritePages);
  // links from Home: /planner?tab=favorites|inspiration, /planner?new=1
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const t = q.get('tab');
    if (t && ['favorites', 'inspiration', 'shared', 'planning', 'in_progress', 'finished'].includes(t)) setStatus(t);
    if (q.get('new')) setCreating(true);
  }, []);
  const list = sharedTab ? data?.shared ?? [] : (data?.mine ?? []).filter((p) => !status || p.status === status);
  return (
    <>
      <PageHead eyebrow="Page planner" title="Works in progress" lede="Plan a page from your books or a photo, drop color pins where each marker goes, and share it with your friend.">
        <button className="btn primary" onClick={() => setCreating(true)}><Plus size={18} /> New page</button>
        <Link className="btn" href="/finished"><Trophy size={18} /> Finished pages</Link>
      </PageHead>
      <main className="wrap">
        <div className="flex flex-wrap gap-2">
          <button className="mode" aria-pressed={!status} onClick={() => setStatus(null)}>All mine</button>
          {STATUS.map(([s, l]) => <button key={s} className="mode" aria-pressed={status === s} onClick={() => setStatus(s)}>{l}</button>)}
          <button className="mode" aria-pressed={favTab} onClick={() => setStatus('favorites')}>
            <Heart size={16} className="mr-1 inline" />Favorites{favs.data?.length ? ` (${favs.data.length})` : ''}
          </button>
          <button className="mode" aria-pressed={inspTab} onClick={() => setStatus('inspiration')}>
            <Sparkles size={16} className="mr-1 inline" />Inspiration{inspCount ? ` (${inspCount})` : ''}
          </button>
          <button className="mode" aria-pressed={sharedTab} onClick={() => setStatus('shared')}>
            <Users size={16} className="mr-1 inline" />Shared with me{data?.shared.length ? ` (${data.shared.length})` : ''}
          </button>
        </div>
        {!otherTab && loading && !data && <Loading what="your pages" />}
        {error && <ErrorNote error={error} />}
        {favTab && <FavoritesGrid pages={favs.data} loading={favs.loading} reload={favs.reload} />}
        {inspTab && <InspirationBoard onCount={setInspCount} />}
        {!otherTab && data && list.length === 0 && (
          <section className="card empty">
            {sharedTab ? (
              <p>Nothing shared with you yet. When your friend turns on <b>Share</b> for a page, it shows up here.</p>
            ) : (
              <>
                <h2>No pages planned yet</h2>
                <p>Start from a page in one of your books, or snap a photo.</p>
                <button className="btn primary" onClick={() => setCreating(true)}><ImagePlus size={18} /> Plan a page</button>
              </>
            )}
          </section>
        )}
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4" hidden={otherTab}>
          {list.map((p: Project) => (
            <Link key={p.id} href={`/planner/${p.id}`} className="card grid content-start gap-2 !p-3 no-underline" style={{ color: 'var(--ink)' }}>
              <Thumb path={p.finished_image_path ?? p.image_path} />
              <h3 className="text-[1.3rem]">{p.title}</h3>
              <p className="sub text-xs">{p.books ? `${p.books.artist ?? ''} · ${p.books.title}` : p.book_name ?? ''}{p.page_number ? ` · p.${p.page_number}` : ''}</p>
              <div className="flex flex-wrap gap-1">
                <span className="filter" aria-pressed={p.status === 'finished'}>{STATUS.find((s) => s[0] === p.status)?.[1]}</span>
                {p.shared && !sharedTab && <span className="filter"><Users size={12} className="inline" /> shared</span>}
                {sharedTab && <span className="filter">from {p.owner_name}</span>}
              </div>
            </Link>
          ))}
        </div>
      </main>
      {creating && <NewProjectSheet onClose={() => setCreating(false)} />}
    </>
  );
}

function NewProjectSheet({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const { data: opts, setData: setOpts } = useProjectOptions();
  const [title, setTitle] = useState('');
  const [links, setLinks] = useState<ProjectLinks>({ bookId: '', paletteId: '', paperId: '', colorOn: '' });
  const [from, setFrom] = useState<'book' | 'photo'>('book');
  const [file, setFile] = useState<File | null>(null);
  const [cleaning, setCleaning] = useState(false);
  const [ready, setReady] = useState<{ blob: Blob; url: string } | null>(null); // the page after cleanup (or the photo as it is)
  const [page, setPage] = useState<BookPage | null>(null);
  const [lb, setLb] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const pages = useAsync(() => (links.bookId ? loadBookPages(links.bookId) : Promise.resolve([] as BookPage[])), [links.bookId]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const book = opts?.books.find((b) => b.id === links.bookId);
    const name = title.trim() || (page && book ? `${book.title} p.${page.page_number ?? ''}`.trim() : '');
    if (!name) return toast('Give the page a title');
    setBusy(true);
    try {
      const image_path = from === 'book' ? page?.image_path ?? null : ready ? await uploadImage(ready.blob, 'projects', 'page') : file ? await uploadImage(await compressImage(file, 2000, 0.86), 'projects', 'page') : null;
      const id = await createProject({
        title: name, book_id: links.bookId || null, palette_id: links.paletteId || null, paper_id: links.paperId || null,
        color_on: colorOnFor(links, opts), image_path, book_page_id: from === 'book' ? page?.id ?? null : null, page_number: from === 'book' ? page?.page_number ?? null : null,
      });
      router.push(`/planner/${id}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not save');
      setBusy(false);
    }
  }

  return (
    <Sheet title="Plan a page" onClose={onClose} wide>
      <form onSubmit={save} className="grid gap-3">
        <ProjectFields opts={opts} value={links} onChange={(v) => { setLinks(v); if (v.bookId !== links.bookId) setPage(null); }} onOptions={(o) => setOpts(o)} />
        <div className="flex flex-wrap gap-2">
          <button type="button" className="mode" aria-pressed={from === 'book'} onClick={() => setFrom('book')}><BookOpen size={16} className="mr-1 inline" />Page from the book</button>
          <button type="button" className="mode" aria-pressed={from === 'photo'} onClick={() => setFrom('photo')}><ImagePlus size={16} className="mr-1 inline" />Photo / image</button>
        </div>
        {from === 'book' && (
          !links.bookId ? <p className="sub">Pick the book above to see its pages.</p> :
          pages.loading ? <p className="sub">Loading pages…</p> :
          !pages.data?.length ? (
            <p className="note">No pages imported for this book yet. Import them from its PDF in <Link href={`/books/${links.bookId}`}>Books</Link>, or use a photo.</p>
          ) : (
            <div className="grid max-h-[46dvh] grid-cols-3 gap-2 overflow-auto sm:grid-cols-5">
              {pages.data.map((p, i) => (
                <div key={p.id} className="relative grid gap-0.5 rounded-2xl p-1" style={{ border: page?.id === p.id ? '3px solid var(--lav-deep)' : '3px solid transparent' }}>
                  <button type="button" onClick={() => setLb(i)} aria-label={`View page ${p.page_number ?? ''} bigger`}>
                    <Thumb path={p.image_path} ratio="aspect-[3/4]" />
                  </button>
                  <span className="flex items-center justify-between text-xs">
                    p.{p.page_number ?? '–'}
                    <button type="button" className="filter !px-1.5 !py-0" aria-pressed={page?.id === p.id} onClick={() => setPage(p)}>{page?.id === p.id ? <Check size={12} /> : 'Pick'}</button>
                  </span>
                  <Maximize2 size={14} className="pointer-events-none absolute top-2 right-2 opacity-70" />
                  {p.favorite && <Heart size={14} fill="#ff97b4" className="pointer-events-none absolute top-2 left-2" />}
                </div>
              ))}
            </div>
          )
        )}
        {from === 'photo' && (
          <div className="flex flex-wrap items-center gap-3">
            {ready && <img src={ready.url} alt="Your page" className="h-24 w-auto rounded-lg border-2 border-[var(--ink)] bg-white" />}
            <label className="btn justify-self-start">
              <ImagePlus size={18} /> {file ? 'Choose another photo' : 'Choose or take a photo'}
              <input type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0] ?? null; e.target.value = ''; setFile(f); setReady(null); if (f) setCleaning(true); }} />
            </label>
            {file && <button type="button" className="btn small" onClick={() => setCleaning(true)}>Adjust cleanup</button>}
            <p className="sub w-full text-sm">A phone photo works like a scan: the page gets straightened, shadows removed and the paper turned white.</p>
          </div>
        )}
        {cleaning && file && (
          <PagePhotoSheet file={file} onClose={() => setCleaning(false)}
            onUse={(blob) => { setReady((r) => { if (r) URL.revokeObjectURL(r.url); return { blob, url: URL.createObjectURL(blob) }; }); setCleaning(false); }}
            onSkip={(blob) => { setReady((r) => { if (r) URL.revokeObjectURL(r.url); return { blob, url: URL.createObjectURL(blob) }; }); setCleaning(false); }} />
        )}
        <label className="label"><span>Title</span><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={page ? 'Defaults to book + page number' : 'Rainy café window'} /></label>
        <button className="btn primary" disabled={busy}>{busy ? 'Creating…' : 'Start planning'}</button>
      </form>
      {lb != null && pages.data?.[lb] && (
        <Lightbox
          items={pages.data.map((p) => ({ id: p.id, path: p.image_path, caption: p.page_number ? `Page ${p.page_number}` : 'Photo page' }))}
          index={lb}
          onIndex={setLb}
          onClose={() => setLb(null)}
          actions={(it) => (
            <button type="button" className="btn primary" onClick={() => { const pg = pages.data?.find((x) => x.id === it.id); if (pg) setPage(pg); setLb(null); }}>
              <Check size={16} /> Choose this page
            </button>
          )}
        />
      )}
    </Sheet>
  );
}

/** Pages saved with a heart, from any book: browse them big, then plan or print. */
function FavoritesGrid({ pages, loading, reload }: { pages: FavoritePage[] | null; loading: boolean; reload: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [lb, setLb] = useState<number | null>(null);
  const [tagging, setTagging] = useState<string | null>(null);
  const caption = (p: FavoritePage) => `${p.books?.title ?? 'Page'}${p.page_number ? ` · p.${p.page_number}` : ''}`;
  async function plan(p: FavoritePage) {
    try {
      const id = await createProject({ title: caption(p).replace(' · ', ' '), book_id: p.book_id, image_path: p.image_path, book_page_id: p.id, page_number: p.page_number });
      router.push(`/planner/${id}`);
    } catch (e) { toast(e instanceof Error ? e.message : 'Could not create'); }
  }
  if (loading && !pages) return <Loading what="your favorites" />;
  if (!pages?.length) {
    return (
      <section className="card empty">
        <Heart size={40} />
        <h2>No favorite pages yet</h2>
        <p>Open a book, tap a page, and hit the heart to save it for future coloring. They all collect here.</p>
        <Link href="/books" className="btn primary">Browse my books</Link>
      </section>
    );
  }
  return (
    <>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
        {pages.map((p, i) => (
          <div key={p.id} className="card grid content-start gap-2 !p-3">
            <div className="relative">
              <button type="button" className="block w-full" onClick={() => setLb(i)} aria-label={`View ${caption(p)} bigger`}>
                <Thumb path={p.image_path} ratio="aspect-[3/4]" />
              </button>
              <span className="absolute top-1.5 left-1.5"><HeartButton key={`${p.id}-${p.favorite}`} pageId={p.id} initial onChange={() => reload()} /></span>
            </div>
            <p className="text-sm font-semibold leading-tight">{caption(p)}</p>
            {p.books?.artist && <p className="sub -mt-1.5 text-xs">{p.books.artist}</p>}
            <div className="flex flex-wrap gap-1">
              <button className="btn small" onClick={() => plan(p)}><MapPin size={13} /> Plan</button>
              <a className="btn small" href={`/print/page/${p.id}`}><Printer size={13} /> Print</a>
            </div>
          </div>
        ))}
      </div>
      {lb != null && pages[lb] && (
        <Lightbox
          items={pages.map((p) => ({ id: p.id, path: p.image_path, caption: caption(p) }))}
          index={lb}
          onIndex={setLb}
          onClose={() => setLb(null)}
          actions={(it) => {
            const p = pages.find((x) => x.id === it.id)!;
            return (
              <>
                <button className="btn primary" onClick={() => plan(p)}><MapPin size={16} /> Plan this page</button>
                <a className="btn" href={`/print/page/${p.id}`}><Printer size={16} /> Print</a>
                <HeartButton key={`lb-${p.id}`} pageId={p.id} initial label onChange={() => reload()} />
                <button className="btn" onClick={() => { setLb(null); setTagging(p.id); }}><Tag size={16} /> Tags</button>
              </>
            );
          }}
        />
      )}
      {tagging && <TagsSheet table="book_pages" id={tagging} title="Tag this page" onClose={() => setTagging(null)} onSaved={() => setTagging(null)} />}
    </>
  );
}
