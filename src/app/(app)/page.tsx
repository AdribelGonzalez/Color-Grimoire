'use client';
// Home: pick up where I left off, pick my next page, and see my latest palettes and inspiration.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Dices, Heart, MapPin, Paintbrush, Palette as PaletteIcon, Plus, Sparkles, Tag } from 'lucide-react';
import { loadFavoritePages, type FavoritePage } from '@/lib/books';
import { loadInspirations, type Inspiration } from '@/lib/inspiration';
import { hasPlans } from '@/lib/justColor';
import { loadPalettes, type Palette } from '@/lib/palettes';
import { createProject, PROJECT_COLS, STATUS, type Project } from '@/lib/projects';
import { loadTagIndex } from '@/lib/tags';
import { currentUserId, signedUrl, supabase } from '@/lib/supabase';
import { Thumb } from '@/components/Thumb';
import { Flower } from '@/components/Flower';
import { SearchBox } from '@/components/SearchBox';
import { ErrorNote, Loading, PageHead, Sheet, useAsync, useToast } from '@/components/ui';

type DeskProject = Project & { updated_at?: string; opened_at?: string | null };

async function loadHome() {
  const sb = supabase();
  const me = await currentUserId();
  // opened_at arrives with update 014; fall back gracefully if it hasn't been run yet
  const projects = async (): Promise<DeskProject[]> => {
    const q = (cols: string) => sb.from('projects').select(cols).eq('user_id', me).order('updated_at', { ascending: false }).limit(30);
    let r = await q(`${PROJECT_COLS}, updated_at, opened_at`);
    if (r.error) r = await q(`${PROJECT_COLS}, updated_at`);
    if (r.error) throw new Error(r.error.message);
    return (r.data ?? []) as unknown as DeskProject[];
  };
  const [proj, favs, pals, insp, prof, tagIdx, plans] = await Promise.allSettled([
    projects(),
    loadFavoritePages(),
    loadPalettes(),
    loadInspirations({ limit: 10 }),
    sb.from('profiles').select('display_name').eq('id', me).maybeSingle(),
    loadTagIndex(),
    hasPlans(),
  ]);
  const val = <T,>(r: PromiseSettledResult<T>, d: T) => (r.status === 'fulfilled' ? r.value : d);
  if (proj.status === 'rejected') throw proj.reason;
  const last = (p: DeskProject) => Math.max(Date.parse(p.opened_at ?? '') || 0, Date.parse(p.updated_at ?? '') || 0);
  const all = val(proj, []).sort((a, b) => last(b) - last(a));
  const desk = all.filter((p) => p.status !== 'finished');
  const finished = all.filter((p) => p.status === 'finished');
  const hero = desk[0] ?? null;
  let heroColors: string[] = [];
  if (hero?.palette_id) {
    const { data } = await sb.from('palette_colors').select('hex, position').eq('palette_id', hero.palette_id).order('position');
    heroColors = ((data ?? []) as { hex: string }[]).map((c) => c.hex);
  }
  return {
    hero, heroColors, desk: desk.slice(1, 7), lastFinished: finished[0] ?? null,
    favorites: val(favs, [] as FavoritePage[]),
    palettes: val(pals, [] as Palette[]).slice(0, 4),
    inspiration: val(insp, [] as Inspiration[]),
    tags: tagIdx.status === 'fulfilled' ? tagIdx.value.counts.slice(0, 14) : [],
    justColor: val(plans, false),
    name: prof.status === 'fulfilled' ? ((prof.value.data as { display_name?: string | null } | null)?.display_name ?? null) : null,
  };
}

function greeting(d: Date) {
  const h = d.getHours();
  if (h < 5) return 'Witching hour';
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  if (h < 22) return 'Good evening';
  return 'Late-night coloring';
}

export default function HomePage() {
  const { data, error, loading } = useAsync(loadHome);
  const router = useRouter();
  const toast = useToast();
  const [hello, setHello] = useState({ greet: 'Welcome back' });
  const [q, setQ] = useState('');
  const [surprise, setSurprise] = useState<FavoritePage | null>(null);
  useEffect(() => {
    const d = new Date();
    setHello({ greet: greeting(d) });
  }, []);

  async function colorThis(p: FavoritePage) {
    try {
      const id = await createProject({
        title: `${p.books?.title ?? 'Page'}${p.page_number ? ` p.${p.page_number}` : ''}`,
        book_id: p.book_id, image_path: p.image_path, book_page_id: p.id, page_number: p.page_number,
      });
      router.push(`/planner/${id}`);
    } catch (e) { toast(e instanceof Error ? e.message : 'Could not start the page'); }
  }
  const pickRandom = (not?: string) => {
    const pool = (data?.favorites ?? []).filter((f) => f.id !== not);
    if (pool.length) setSurprise(pool[Math.floor(Math.random() * pool.length)]);
  };

  return (
    <>
      <PageHead
        eyebrow={`${hello.greet}${data?.name ? `, ${data.name}` : ''}`}
        title="Color Grimoire"
        corner={<Link href="/planner?new=1" className="btn small primary !whitespace-nowrap"><Plus size={16} /> New page</Link>}
      />
      {/* the search bar sits just above the menu, where a thumb reaches it */}
      <div className="home-search"><SearchBox value={q} onChange={setQ} onSubmit={() => q.trim() && router.push(`/tags?q=${encodeURIComponent(q.trim())}`)} /></div>
      <main className="wrap">
        {loading && !data && <Loading />}
        {error && <ErrorNote error={error} />}
        {data && (
          <>
            {data.justColor && <Link href="/just-color" className="btn primary w-full justify-center !text-lg"><Paintbrush size={20} /> Just color</Link>}
            {/* 1. pick up where I left off */}
            {data.hero ? (
              <>
              <section className="card grid grid-cols-[110px_minmax(0,1fr)] gap-x-4 gap-y-3 sm:grid-cols-[220px_minmax(0,1fr)] [&>*]:min-w-0">
                <Link href={`/planner/${data.hero.id}`} className="block" aria-label={`Open ${data.hero.title}`}>
                  <Thumb path={data.hero.finished_image_path ?? data.hero.image_path} ratio="aspect-[4/5]" />
                </Link>
                <div className="grid content-start gap-2">
                  <p className="eyebrow !-mb-1.5 break-words">Continue</p>
                  <h2 className="text-[clamp(1.5rem,5vw,2rem)] leading-none">{data.hero.title}</h2>
                  <p className="sub text-sm">
                    {data.hero.books ? `${data.hero.books.artist ? `${data.hero.books.artist} · ` : ''}${data.hero.books.title}` : data.hero.book_name ?? ''}
                    {data.hero.page_number ? ` · p.${data.hero.page_number}` : ''}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    <span className="filter" aria-pressed>{STATUS.find((s) => s[0] === data.hero!.status)?.[1]}</span>
                    {when(data.hero) && <span className="filter">{when(data.hero)}</span>}
                  </div>
                  {data.heroColors.length > 0 && (
                    <div className="flex flex-wrap gap-1" aria-label="Palette">
                      {data.heroColors.slice(0, 10).map((h, i) => <Flower key={`${h}${i}`} hex={h} size={30} stroke={2} />)}
                    </div>
                  )}
                  <div className="mt-1 flex gap-2">
                    <Link href={`/planner/${data.hero.id}`} className="btn primary min-w-0 !whitespace-nowrap"><MapPin size={18} /> Keep coloring</Link>
                    <Link href={`/sessions?page=${data.hero.id}`} className="btn icon" aria-label="Coloring session" title="Coloring session"><Paintbrush size={18} /></Link>
                  </div>
                </div>
              </section>
              {data.desk.length > 0 && (
                <section className="grid gap-1.5" aria-label="Also on your desk">
                  <p className="sub px-1 text-sm">Also on your desk</p>
                  <div className="bookshelf">
                    <div className="bookshelf-row !gap-4">
                      {data.desk.map((p) => (
                        <Link key={p.id} href={`/planner/${p.id}`} className="bookshelf-book w-[96px]" aria-label={p.title} title={p.title}>
                          <Thumb path={p.finished_image_path ?? p.image_path} ratio="aspect-[4/5]" />
                        </Link>
                      ))}
                    </div>
                    <div className="bookshelf-plank" />
                  </div>
                </section>
              )}
              </>
            ) : (
              <section className="card empty">
                <Flower hex="#cdbcff" size={80} face tilt="desk" />
                <h2>Your desk is clear</h2>
                <p>{data.lastFinished ? <>Last finished: <b>{data.lastFinished.title}</b>. What&apos;s next?</> : 'Pick a page below, or start one from a book or a photo.'}</p>
                <Link href="/planner?new=1" className="btn primary"><Plus size={18} /> Start a new page</Link>
              </section>
            )}

            {/* 2. my next page: saved for later */}
            <section className="card grid grid-cols-1 gap-3 [&>*]:min-w-0">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h2 className="text-[1.7rem]"><Heart size={20} className="mr-1 inline" />Your next page is waiting</h2>
                </div>
                <div className="flex flex-wrap gap-2">
                  {data.favorites.length > 1 && <button className="btn small" onClick={() => pickRandom()}><Dices size={15} /> Surprise me</button>}
                  {data.favorites.length > 0
                    ? <Link href="/planner?tab=favorites" className="btn small">All {data.favorites.length} <ArrowRight size={14} /></Link>
                    : <Link href="/books" className="btn small">Browse my books <ArrowRight size={14} /></Link>}
                </div>
              </div>
              {data.favorites.length > 0 && (
                <div className="scroll-x !gap-3">
                  {data.favorites.slice(0, 12).map((p) => (
                    <button key={p.id} type="button" className="grid w-[112px] shrink-0 gap-1 text-left" onClick={() => setSurprise(p)}>
                      <Thumb path={p.image_path} ratio="aspect-[3/4]" />
                      <span className="line-clamp-2 text-xs leading-tight font-semibold">{p.books?.title ?? 'Page'}{p.page_number ? ` · p.${p.page_number}` : ''}</span>
                    </button>
                  ))}
                </div>
              )}
            </section>

            {/* 3. latest palettes */}
            <section className="card grid grid-cols-1 gap-3 [&>*]:min-w-0">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <h2 className="text-[1.7rem]"><PaletteIcon size={20} className="mr-1 inline" />Fresh palettes</h2>
                <div className="flex gap-2">
                  <Link href="/palettes/new" className="btn small"><Plus size={14} /> Brew one</Link>
                  {data.palettes.length > 0 && <Link href="/palettes" className="btn small">All <ArrowRight size={14} /></Link>}
                </div>
              </div>
              {data.palettes.length ? (
                <div className="grid gap-2 sm:grid-cols-2">
                  {data.palettes.map((p) => (
                    <Link key={p.id} href={`/palettes/${p.id}`} className="grid gap-1.5 rounded-2xl p-2.5 no-underline" style={{ color: 'var(--ink)', border: '2.5px solid var(--ink)', background: 'var(--field)' }}>
                      <b className="font-[family-name:var(--font-display)] text-lg leading-none">{p.name}</b>
                      <div className="flex h-6 overflow-hidden rounded-full" style={{ border: '2px solid var(--ink)' }}>
                        {p.palette_colors.slice(0, 12).map((c) => <span key={c.id} className="flex-1" style={{ background: c.hex }} />)}
                      </div>
                    </Link>
                  ))}
                </div>
              ) : <p className="sub text-sm">No palettes yet</p>}
            </section>

            {/* 4. in the mood for… (tags) */}
            {data.tags.length > 0 && <MoodPrompt tags={data.tags} />}

            {/* 5. inspiration */}
            {data.inspiration.length > 0 && (
              <section className="card grid grid-cols-1 gap-3 [&>*]:min-w-0">
                <div className="flex flex-wrap items-end justify-between gap-2">
                  <h2 className="text-[1.7rem]"><Sparkles size={20} className="mr-1 inline" />Inspiration</h2>
                  <Link href="/inspiration" className="btn small">Board <ArrowRight size={14} /></Link>
                </div>
                <div className="scroll-x !gap-3">
                  {data.inspiration.map((it) => (
                    <Link key={it.id} href={it.project_id ? `/planner/${it.project_id}` : '/inspiration'} className="w-[92px] shrink-0">
                      <Thumb path={it.thumb_path ?? it.image_path} ratio="aspect-[3/4]" />
                    </Link>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </main>
      {surprise && (
        <NextPageSheet
          page={surprise}
          canShuffle={(data?.favorites.length ?? 0) > 1}
          onShuffle={() => pickRandom(surprise.id)}
          onColor={() => colorThis(surprise)}
          onClose={() => setSurprise(null)}
        />
      )}
    </>
  );
}

function when(p: DeskProject) {
  const t = Math.max(Date.parse(p.opened_at ?? '') || 0, Date.parse(p.updated_at ?? '') || 0);
  if (!t) return null;
  const days = Math.floor((Date.now() - t) / 86_400_000);
  return days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : days < 7 ? `${days} days ago` : days < 30 ? `${Math.floor(days / 7)} wk ago` : null;
}

/** A saved page, big: start coloring it, or shuffle for another. */
function NextPageSheet({ page, canShuffle, onShuffle, onColor, onClose }: { page: FavoritePage; canShuffle: boolean; onShuffle: () => void; onColor: () => Promise<void>; onClose: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setUrl(null); signedUrl(page.image_path).then(setUrl); }, [page.image_path]);
  const title = useMemo(() => `${page.books?.title ?? 'Page'}${page.page_number ? ` · p.${page.page_number}` : ''}`, [page]);
  return (
    <Sheet title={title} onClose={onClose}>
      <div className="grid gap-3">
        <div className="grid min-h-[200px] place-items-center rounded-2xl p-2" style={{ border: '2.5px solid var(--ink)', background: '#fff' }}>
          {url ? <img src={url} alt={title} className="max-h-[55vh] w-auto object-contain" /> : <span className="sub">Loading…</span>}
        </div>
        {page.books?.artist && <p className="sub -mt-1 text-sm">{page.books.artist}</p>}
        <div className="flex flex-wrap gap-2">
          <button className="btn primary" disabled={busy} onClick={async () => { setBusy(true); await onColor(); setBusy(false); }}><MapPin size={18} /> {busy ? 'Setting up…' : "Let's color this"}</button>
          {canShuffle && <button className="btn" onClick={onShuffle}><Dices size={18} /> Another one</button>}
        </div>
      </div>
    </Sheet>
  );
}

/** Pick one or more moods (tags) and open everything carrying them. */
function MoodPrompt({ tags }: { tags: [string, number][] }) {
  const [sel, setSel] = useState<string[]>([]);
  const href = sel.length ? `/tags?${sel.map((t) => `t=${encodeURIComponent(t)}`).join('&')}` : '/tags';
  return (
    <section className="card grid grid-cols-1 gap-2 [&>*]:min-w-0">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h2 className="text-[1.7rem]"><Tag size={20} className="mr-1 inline" />In the mood for…</h2>
        <Link href={href} className={`btn small${sel.length ? ' primary' : ''}`}>{sel.length ? 'Show' : 'All moods'} <ArrowRight size={14} /></Link>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {tags.map(([t]) => (
          <button key={t} type="button" className="filter" aria-pressed={sel.includes(t)} onClick={() => setSel(sel.includes(t) ? sel.filter((x) => x !== t) : [...sel, t])}>#{t}</button>
        ))}
      </div>
    </section>
  );
}
