'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { BookOpen, Check, Heart, ImagePlus, MapPin, Maximize2, Plus, Printer, Tag, Trophy, Users } from 'lucide-react';
import { compressPage } from '@/lib/image';
import { addPlannedPage, loadBookPages, loadFavoritePages, type BookPage, type FavoritePage } from '@/lib/books';
import { createProject, loadProjects, STATUS, useProjectOptions, type Project } from '@/lib/projects';
import { uploadImage } from '@/lib/supabase';
import { Thumb } from '@/components/Thumb';
import { Lightbox } from '@/components/Lightbox';
import { HeartButton } from '@/components/HeartButton';
import { TagsSheet } from '@/components/TagsSheet';
import { colorOnFor, ProjectFields, type ProjectLinks } from '@/components/ProjectFields';
import { ErrorNote, Loading, PageHead, Sheet, useAsync, useToast } from '@/components/ui';
import { FilterBar, FilterGroup, ListHead } from '@/components/FilterBar';
import { useView } from '@/components/ViewToggle';
import { BasketAdd } from '@/components/Basket';
import { PagePhotoSheet } from '@/components/PagePhoto';

type Tab = 'pages' | 'favorites';
type Status = 'planning' | 'in_progress' | 'finished';

export default function PlannerPage() {
  const { data, error, loading } = useAsync(loadProjects, [], 'planner');
  const [tab, setTab] = useState<Tab>('pages');
  const [status, setStatus] = useState<Status | null>(null);
  const [shared, setShared] = useState(false);
  const [menu, setMenu] = useState(false);
  const [view, setView] = useView('planner', 'grid');
  const [creating, setCreating] = useState(false);
  const favs = useAsync(loadFavoritePages, [], 'favorites');
  const router = useRouter();
  // links from Home: /planner?tab=favorites|shared|planning|in_progress|finished, /planner?new=1
  // (Inspiration has its own tab now: old links to ?tab=inspiration go there)
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const t = q.get('tab');
    if (t === 'inspiration') return router.replace('/inspiration');
    if (t === 'favorites') setTab(t);
    else if (t === 'shared') setShared(true);
    else if (t === 'planning' || t === 'in_progress' || t === 'finished') setStatus(t);
    if (q.get('new')) setCreating(true);
  }, []);
  const list = (shared ? data?.shared ?? [] : data?.mine ?? []).filter((p) => !status || p.status === status);
  const active = (status ? 1 : 0) + (shared ? 1 : 0);
  return (
    <>
      <PageHead eyebrow="Planner" title="Pages"
        corner={<Link className="btn small icon" href="/finished" aria-label="Finished pages" title="Finished pages"><Trophy size={16} /></Link>}
        below={
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="View">
            <button role="tab" className="mode" aria-selected={tab === 'pages'} onClick={() => setTab('pages')}><MapPin size={15} className="mr-1 inline" />Pages</button>
            <button role="tab" className="mode" aria-selected={tab === 'favorites'} onClick={() => setTab('favorites')}><Heart size={15} className="mr-1 inline" />Favorites{favs.data?.length ? ` · ${favs.data.length}` : ''}</button>
          </div>
        } />
      <main className="wrap">
        {tab === 'favorites' && <FavoritesGrid pages={favs.data} loading={favs.loading} reload={favs.reload} />}
        {tab === 'pages' && (
          <section className="card grid gap-0">
            <ListHead title="My pages">
              <button className="btn primary" onClick={() => setCreating(true)}><Plus size={18} /> New page</button>
            </ListHead>
            <FilterBar active={active} open={menu} onToggle={() => setMenu(!menu)} onClear={() => { setStatus(null); setShared(false); }} view={view} onView={setView}>
              <FilterGroup title="Status">
                {STATUS.map(([s, l]) => <button key={s} className="filter" aria-pressed={status === s} onClick={() => setStatus(status === s ? null : s as Status)}>{l} · {(shared ? data?.shared ?? [] : data?.mine ?? []).filter((p) => p.status === s).length}</button>)}
              </FilterGroup>
              {(data?.shared.length ?? 0) > 0 && (
                <FilterGroup title="Whose">
                  <button className="filter" aria-pressed={!shared} onClick={() => setShared(false)}>Mine</button>
                  <button className="filter" aria-pressed={shared} onClick={() => setShared(true)}><Users size={12} className="mr-1 inline" />Shared with me · {data!.shared.length}</button>
                </FilterGroup>
              )}
            </FilterBar>
            {loading && !data && <Loading what="your pages" />}
            {error && <ErrorNote error={error} />}
            {data && list.length === 0 && <p className="empty">{shared ? 'Nothing shared yet' : active ? 'Nothing matches.' : 'No pages yet'}</p>}
            <div className={view === 'list' ? 'grid gap-3 sm:grid-cols-2' : 'grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4'}>
              {list.map((p: Project) => view === 'list' ? (
                <Link key={p.id} href={`/planner/${p.id}`} className="grid grid-cols-[96px_minmax(0,1fr)] gap-3 rounded-2xl p-2 no-underline" style={{ color: 'var(--ink)', border: '2.5px solid var(--ink)', background: 'var(--field)' }}>
                  <Thumb path={p.finished_image_path ?? p.image_path} />
                  <div className="grid content-start gap-1">
                    <h3 className="text-[1.3rem]">{p.title}</h3>
                    <p className="sub text-xs">{p.books ? `${p.books.artist ?? ''} · ${p.books.title}` : p.book_name ?? ''}{p.page_number ? ` · p.${p.page_number}` : ''}</p>
                    <p className="sub text-xs">{STATUS.find((s) => s[0] === p.status)?.[1]}{shared ? ` · from ${p.owner_name}` : ''}</p>
                    {!shared && <span className="mt-1"><BasketAdd item={{ t: 'page', id: p.id, name: p.title, img: p.image_path }} /></span>}
                  </div>
                </Link>
              ) : (
                <Link key={p.id} href={`/planner/${p.id}`} className="pic-card no-underline" style={{ color: 'var(--ink)' }}>
                  <div className="pic">
                    <Thumb path={p.finished_image_path ?? p.image_path} />
                    {p.status !== 'planning' && <span className="pic-badge">{STATUS.find((s) => s[0] === p.status)?.[1]}</span>}
                    {!shared && <span className="pic-corner"><BasketAdd item={{ t: 'page', id: p.id, name: p.title, img: p.image_path }} /></span>}
                  </div>
                  <b className="line-clamp-2 font-[family-name:var(--font-display)] text-[1.1rem] leading-tight">{p.title}</b>
                  {shared && <span className="sub text-xs">from {p.owner_name}</span>}
                </Link>
              ))}
            </div>
          </section>
        )}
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
  // a photo of a book's page goes into the book too; its page number there (optional)
  const [pageNo, setPageNo] = useState('');
  const [lb, setLb] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const pages = useAsync(() => (links.bookId ? loadBookPages(links.bookId) : Promise.resolve([] as BookPage[])), [links.bookId]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const book = opts?.books.find((b) => b.id === links.bookId);
    const num = /^\d+$/.test(pageNo.trim()) ? Number(pageNo.trim()) : null;
    const name = title.trim()
      || (from === 'book' && page && book ? `${book.title} p.${page.page_number ?? ''}`.trim() : '')
      || (from === 'photo' && book && num != null ? `${book.title} p.${num}` : '');
    if (!name) return toast('Give the page a title');
    setBusy(true);
    try {
      let image_path: string | null = null, book_page_id: string | null = null, page_number: number | null = null;
      if (from === 'book') {
        image_path = page?.image_path ?? null; book_page_id = page?.id ?? null; page_number = page?.page_number ?? null;
      } else {
        const blob = ready ? ready.blob : file ? await compressPage(file) : null;
        if (blob && book) {
          // into the book's pages as well (shared, so my friend sees it in the book); the planned page uses that picture
          const bp = await addPlannedPage(book.id, blob, num, title.trim() || null);
          image_path = bp.image_path; book_page_id = bp.id; page_number = num;
        } else if (blob) image_path = await uploadImage(blob, 'projects', 'page');
      }
      const id = await createProject({
        title: name, book_id: links.bookId || null, palette_id: links.paletteId || null, paper_id: links.paperId || null,
        color_on: colorOnFor(links, opts), image_path, book_page_id, page_number,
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
            <p className="note">No pages yet. <Link href={`/books/${links.bookId}`}>Import</Link></p>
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
          </div>
        )}
        {from === 'photo' && links.bookId && (
          <div className="grid gap-1.5">
            <label className="label"><span>Page number in the book <span className="sub">(optional)</span></span>
              <input className="input" inputMode="numeric" value={pageNo} onChange={(e) => setPageNo(e.target.value.replace(/\D/g, ''))} placeholder="24" style={{ maxWidth: 140 }} />
            </label>
            <p className="sub text-sm">The page goes into this book&apos;s pages too, so it&apos;s in the book for your friend as well.</p>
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
        <Link href="/books" className="btn primary">Browse my books</Link>
      </section>
    );
  }
  return (
    <>
      <section className="card grid gap-3">
      <ListHead title="Favorites">
        <Link href="/books" className="btn small"><BookOpen size={15} /> Books</Link>
      </ListHead>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
        {pages.map((p, i) => (
          <div key={p.id} className="pic-card">
            <div className="pic">
              <button type="button" onClick={() => setLb(i)} aria-label={`View ${caption(p)} bigger`}>
                <Thumb path={p.image_path} ratio="aspect-[3/4]" />
              </button>
              <span className="pic-corner"><HeartButton key={`${p.id}-${p.favorite}`} pageId={p.id} initial onChange={() => reload()} /></span>
            </div>
            <p className="text-sm font-semibold leading-tight">{caption(p)}{p.books?.artist && <span className="sub block text-xs font-normal">{p.books.artist}</span>}</p>
            <div className="pic-acts">
              <button className="btn small icon plus-badge" aria-label="Plan this page" title="Plan this page" onClick={() => plan(p)}><MapPin size={15} /><i aria-hidden>+</i></button>
              <a className="btn small icon" href={`/print/page/${p.id}`} aria-label="Print" title="Print"><Printer size={15} /></a>
              <button className="btn small icon" aria-label="Tags" title="Tags" onClick={() => setTagging(p.id)}><Tag size={15} /></button>
            </div>
          </div>
        ))}
      </div>
      </section>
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
