'use client';
// Tags: pick one or more words (a mood: "spring", "cozy") and see everything tagged with them in one view:
// colors, palettes, books, book pages, planned pages, patterns, blends, finished pages and inspiration.
import Link from 'next/link';
import { BasketAdd } from '@/components/Basket';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { Blend, BookOpen, MapPin, Palette as PaletteIcon, Search, Shapes, Sparkles, Tag, Trophy, X } from 'lucide-react';
import { CATEGORIES, categoryLabel, loadTagIndex, mergeTags, searchAll, withTags, type TagIndex } from '@/lib/tags';
import { gradCss } from '@/lib/library/markers';
import { photoUrl } from '@/lib/library/patterns';
import { patternSwatch } from '@/lib/templates/draw';
import { Cover } from '@/components/BookBits';
import { duplicateGroups } from '@/lib/tagMatch';
import { isMood } from '@/lib/tagGroups';
import { indexEntries } from '@/lib/match';
import { createProject } from '@/lib/projects';
import { Flower } from '@/components/Flower';
import { Thumb } from '@/components/Thumb';
import { Lightbox, type LightboxItem } from '@/components/Lightbox';
import { SwatchSheet } from '@/components/SwatchSheet';
import { SearchBox } from '@/components/SearchBox';
import { ErrorNote, Loading, PageHead, useAsync, useToast } from '@/components/ui';
import type { StashEntry } from '@/lib/data';

export default function TagsPage() {
  const { data, error, loading, reload } = useAsync(loadTagIndex, [], 'tags');
  const router = useRouter();
  const toast = useToast();
  const [sel, setSel] = useState<string[]>([]);
  const [mode, setMode] = useState<'any' | 'all'>('any');
  const [, setArt] = useState(0);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<StashEntry | null>(null);
  const [lb, setLb] = useState<{ items: LightboxItem[]; index: number; kind: 'insp' | 'page' } | null>(null);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const t = q.getAll('t').flatMap((x) => x.split(',')).map((x) => x.trim().toLowerCase()).filter(Boolean);
    if (t.length) setSel([...new Set(t)]);
    if (q.get('m') === 'all') setMode('all');
    if (q.get('q')) setQ(q.get('q')!);
  }, []);
  const typeQ = (v: string) => {
    setQ(v);
    const u = new URL(window.location.href);
    if (v.trim()) u.searchParams.set('q', v); else u.searchParams.delete('q');
    window.history.replaceState(null, '', u);
  };
  const save = (next: string[], m = mode) => {
    setSel(next);
    setMode(m);
    const u = new URL(window.location.href);
    u.searchParams.delete('t');
    u.searchParams.delete('m');
    for (const t of next) u.searchParams.append('t', t);
    if (m === 'all' && next.length > 1) u.searchParams.set('m', 'all');
    window.history.replaceState(null, '', u);
  };
  const toggle = (t: string) => save(sel.includes(t) ? sel.filter((x) => x !== t) : [...sel, t]);
  const tag = sel.length ? sel[0] : null;

  const index = useMemo(() => indexEntries(data?.stash ?? []), [data]);
  const allTags = useMemo(() => (data?.counts ?? []).map((c) => c[0]), [data]);
  const query = q.trim();
  const hit = useMemo(() => {
    if (!data) return null;
    if (query) {
      const r = searchAll(data, query);
      if (!sel.length) return r;
      const t = withTags(data, sel, mode);
      const ids = (a: { id?: string; key?: string }[]) => new Set(a.map((x) => x.id ?? x.key));
      const both = <T extends { id?: string; key?: string }>(a: T[], b: { id?: string; key?: string }[]) => { const s = ids(b); return a.filter((x) => s.has(x.id ?? x.key)); };
      return { colors: both(r.colors, t.colors), palettes: both(r.palettes, t.palettes), inspiration: both(r.inspiration, t.inspiration), projects: both(r.projects, t.projects),
        pages: both(r.pages, t.pages), books: both(r.books, t.books), patterns: both(r.patterns, t.patterns), blends: both(r.blends, t.blends), finished: both(r.finished, t.finished) };
    }
    return sel.length ? withTags(data, sel, mode) : null;
  }, [data, sel, mode, query]);
  const total = hit ? Object.values(hit).reduce((n, l) => n + l.length, 0) : 0;
  const cloud = (data?.counts ?? []).filter(([t]) => !query || sel.includes(t) || t.includes(query.toLowerCase().replace(/^#/, '')));
  const max = Math.max(1, ...(data?.counts ?? []).map((c) => c[1]));

  async function planPage(id: string) {
    const p = hit?.pages.find((x) => x.id === id);
    if (!p) return;
    try {
      const pid = await createProject({ title: `${p.books?.title ?? 'Page'}${p.page_number ? ` p.${p.page_number}` : ''}`, book_id: p.book_id, image_path: p.image_path, book_page_id: p.id, page_number: p.page_number });
      router.push(`/planner/${pid}`);
    } catch (e) { toast(e instanceof Error ? e.message : 'Could not start the page'); }
  }

  return (
    <>
      <PageHead eyebrow={hit ? `${total} result${total === 1 ? '' : 's'}` : 'Search'} title={query ? query : sel.length ? sel.map((t) => `#${t}`).join(' ') : 'Find anything'}>
        {(tag || query) ? <button className="btn" onClick={() => { save([]); typeQ(''); }}><X size={18} /> Clear</button>
          : <Link className="btn small" href="/tags/auto"><Sparkles size={16} /> Auto-tag</Link>}
      </PageHead>
      <main className="wrap">
        {loading && !data && <Loading what="your tags" />}
        {error && <ErrorNote error={error} />}

        {data && (
          <section className="card grid grid-cols-1 gap-3 [&>*]:min-w-0">
            <SearchBox value={q} onChange={typeQ} autoFocus={!sel.length} />
            {data.counts.length === 0 ? (
              <p className="sub">No tags yet.</p>
            ) : (
              tag || query ? (
                <div className="scroll-x">
                  {[...cloud.filter(([t]) => sel.includes(t)), ...cloud.filter(([t]) => isMood(t) && !sel.includes(t)), ...cloud.filter(([t]) => !isMood(t) && !sel.includes(t))].map(([t, n]) => (
                    <button key={t} className="filter" aria-pressed={sel.includes(t)} onClick={() => toggle(t)}>
                      #{t} <span className="opacity-60">{n}</span>
                    </button>
                  ))}
                </div>
              ) : (
                ([['Moods', cloud.filter(([t]) => isMood(t))], ['Details', cloud.filter(([t]) => !isMood(t))]] as const).map(([label, list]) => list.length > 0 && (
                  <div key={label} className="grid gap-2">
                    <h3 className="sub text-sm font-semibold">{label}</h3>
                    <div className="flex flex-wrap gap-2">
                      {list.map(([t, n]) => (
                        <button key={t} className="filter" aria-pressed={sel.includes(t)} onClick={() => toggle(t)}
                          style={{ fontSize: `${0.9 + 0.5 * (n / max)}rem` }}>
                          #{t} <span className="opacity-60">{n}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                ))
              )
            )}
            {sel.length > 1 && (
              <div className="flex gap-2">
                <button className="mode" aria-pressed={mode === 'any'} onClick={() => save(sel, 'any')}>Any</button>
                <button className="mode" aria-pressed={mode === 'all'} onClick={() => save(sel, 'all')}>All</button>
              </div>
            )}
          </section>
        )}

        {data && !tag && !query && <Duplicates data={data} onMerged={reload} />}

        {hit && (
          <>
            {hit.colors.length > 0 && (
              <Section icon={<Sparkles size={20} />} title="Colors" count={hit.colors.length}>
                <div className="flex flex-wrap gap-3">
                  {hit.colors.map((e) => (
                    <button key={e.key} type="button" className="grid w-[64px] justify-items-center gap-0.5 text-center" onClick={() => setOpen(e)} aria-label={`${e.code ?? ''} ${e.name ?? ''}`}>
                      <Flower hex={e.hex} size={50} title={e.name ?? undefined} />
                      <b className="font-[family-name:var(--font-display)] text-sm leading-none">{e.code || e.name}</b>
                      <span className="sub line-clamp-1 text-[0.65rem] leading-tight">{e.line}</span>
                    </button>
                  ))}
                </div>
              </Section>
            )}

            {hit.palettes.length > 0 && (
              <Section icon={<PaletteIcon size={20} />} title="Palettes" count={hit.palettes.length}>
                <div className="grid gap-2 sm:grid-cols-2">
                  {hit.palettes.map((p) => (
                    <Link key={p.id} href={`/palettes/${p.id}`} className="grid gap-1.5 rounded-2xl p-2.5 no-underline" style={{ color: 'var(--ink)', border: '2.5px solid var(--ink)' }}>
                      <b className="font-[family-name:var(--font-display)] text-lg leading-none">{p.name}</b>
                      <div className="flex h-6 overflow-hidden rounded-full" style={{ border: '2px solid var(--ink)' }}>
                        {p.palette_colors.slice(0, 12).map((c) => <span key={c.id} className="flex-1" style={{ background: c.hex }} />)}
                      </div>
                    </Link>
                  ))}
                </div>
              </Section>
            )}

            {hit.books.length > 0 && (
              <Section icon={<BookOpen size={20} />} title="Books" count={hit.books.length}>
                <div className="scroll-x !gap-3">
                  {hit.books.filter((b) => b.books).map((b) => (
                    <Link key={b.id} href={`/books/${b.book_id}`} className="grid w-[96px] shrink-0 gap-1 no-underline" style={{ color: 'var(--ink)' }}>
                      <Cover book={b.books!} width={96} />
                      <span className="line-clamp-2 text-xs leading-tight font-semibold">{b.books!.title}</span>
                    </Link>
                  ))}
                </div>
              </Section>
            )}

            {hit.patterns.length > 0 && (
              <Section icon={<Shapes size={20} />} title="Patterns" count={hit.patterns.length}>
                <div className="scroll-x !gap-3">
                  {hit.patterns.map((p) => (
                    <Link key={p.id} href={`/patterns?tag=${encodeURIComponent(p.tags.find((t) => sel.includes(t.toLowerCase())) ?? sel[0])}`} className="grid w-[96px] shrink-0 gap-1 no-underline" style={{ color: 'var(--ink)' }}>
                      <div className="overflow-hidden rounded-xl" style={{ border: '2px solid var(--ink)' }}
                        dangerouslySetInnerHTML={{ __html: `<svg viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg" style="display:block;width:100%">${patternSwatch(p.spec, photoUrl(p.image_path, () => setArt((v) => v + 1)), 0.5, 0.5, 119, 119, 9, false, true)}</svg>` }} />
                      <span className="line-clamp-2 text-xs leading-tight font-semibold">{p.name}</span>
                    </Link>
                  ))}
                </div>
              </Section>
            )}

            {hit.blends.length > 0 && (
              <Section icon={<Blend size={20} />} title="Blends" count={hit.blends.length}>
                <div className="grid gap-2 sm:grid-cols-2">
                  {hit.blends.map((b) => (
                    <Link key={b.id} href="/blends" className="grid gap-1.5 rounded-2xl p-2.5 no-underline" style={{ color: 'var(--ink)', border: '2.5px solid var(--ink)' }}>
                      <b className="font-[family-name:var(--font-display)] text-lg leading-none">{b.name}</b>
                      <div className="h-6 rounded-full" style={{ border: '2px solid var(--ink)', background: gradCss((b.colors ?? []).map((c) => (c ? { key: null, code: '', name: '', hex: c.hex } : null))) }} />
                    </Link>
                  ))}
                </div>
              </Section>
            )}

            {hit.finished.length > 0 && (
              <Section icon={<Trophy size={20} />} title="Finished pages" count={hit.finished.length}>
                <div className="scroll-x !gap-3">
                  {hit.finished.map((f, i) => (
                    <button key={f.id} type="button" className="grid w-[104px] shrink-0 gap-1 text-left"
                      onClick={() => setLb({ kind: 'insp', index: i, items: hit.finished.map((x) => ({ id: x.id, path: x.image_path, caption: x.title || 'Finished piece' })) })}>
                      <Thumb path={f.thumb_path ?? f.image_path} ratio="aspect-[4/5]" />
                      {f.title && <span className="line-clamp-2 text-xs leading-tight font-semibold">{f.title}</span>}
                    </button>
                  ))}
                </div>
              </Section>
            )}

            {hit.inspiration.length > 0 && (
              <Section icon={<Sparkles size={20} />} title="Inspiration" count={hit.inspiration.length}>
                {CATEGORIES.map(([c]) => {
                  const list = hit.inspiration.filter((it) => (it.category ?? 'finished_page') === c);
                  if (!list.length) return null;
                  return (
                    <div key={c} className="grid gap-1.5">
                      <p className="sub text-sm font-semibold">{categoryLabel(c)}</p>
                      <div className="scroll-x !gap-3">
                        {list.map((it) => (
                          <button key={it.id} type="button" className="w-[96px] shrink-0" aria-label={`View ${it.note ?? categoryLabel(c)}`}
                            onClick={() => setLb({ kind: 'insp', index: hit.inspiration.indexOf(it), items: hit.inspiration.map((x) => ({ id: x.id, path: x.image_path, caption: x.note || categoryLabel(x.category) })) })}>
                            <Thumb path={it.thumb_path ?? it.image_path} ratio="aspect-[3/4]" />
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </Section>
            )}

            {hit.projects.length > 0 && (
              <Section icon={<MapPin size={20} />} title="Planned pages" count={hit.projects.length}>
                <div className="scroll-x !gap-3">
                  {hit.projects.map((p) => (
                    <Link key={p.id} href={`/planner/${p.id}`} className="grid w-[104px] shrink-0 gap-1 no-underline" style={{ color: 'var(--ink)' }}>
                      <Thumb path={p.finished_image_path ?? p.image_path} ratio="aspect-[4/5]" />
                      <span className="line-clamp-2 text-xs leading-tight font-semibold">{p.title}</span>
                    </Link>
                  ))}
                </div>
              </Section>
            )}

            {hit.pages.length > 0 && (
              <Section icon={<BookOpen size={20} />} title="Book pages" count={hit.pages.length}>
                <div className="scroll-x !gap-3">
                  {hit.pages.map((p, i) => (
                    <button key={p.id} type="button" className="grid w-[104px] shrink-0 gap-1 text-left"
                      onClick={() => setLb({ kind: 'page', index: i, items: hit.pages.map((x) => ({ id: x.id, path: x.image_path, caption: `${x.books?.title ?? 'Page'}${x.page_number ? ` · p.${x.page_number}` : ''}` })) })}>
                      <Thumb path={p.image_path} ratio="aspect-[3/4]" />
                      <span className="line-clamp-2 text-xs leading-tight font-semibold">{p.books?.title ?? 'Page'}{p.page_number ? ` · p.${p.page_number}` : ''}</span>
                    </button>
                  ))}
                </div>
              </Section>
            )}

            {total === 0 && <section className="card empty"><p>Nothing found</p></section>}
          </>
        )}
      </main>

      {lb && (
        <Lightbox items={lb.items} index={lb.index} onIndex={(i) => setLb({ ...lb, index: i })} onClose={() => setLb(null)}
          actions={(it) => lb.kind === 'page'
            ? <><button className="btn primary" onClick={() => planPage(it.id)}><MapPin size={16} /> Plan this page</button><BasketAdd className="btn icon" item={{ t: 'bpage', id: it.id, name: it.caption, img: it.path }} /></>
            : <Link className="btn primary" href={`/palettes/new?image=${encodeURIComponent(it.path)}`}><PaletteIcon size={16} /> Make a palette</Link>}
        />
      )}
      {open && (
        <SwatchSheet key={open.key} entry={open} index={index} allTags={allTags} onClose={() => setOpen(null)} onOpen={setOpen} onSaved={() => { setOpen(null); reload(); }} />
      )}
    </>
  );
}

/** A result row scrolls sideways; past VIEW_ALL items it gets "View all", which wraps it into a grid. */
const VIEW_ALL = 12;
function Section({ icon, title, count, children }: { icon: React.ReactNode; title: string; count: number; children: React.ReactNode }) {
  const [all, setAll] = useState(false);
  return (
    <section className="card grid grid-cols-1 gap-3 [&>*]:min-w-0" data-all={all || undefined}>
      <h2 className="flex items-center gap-2 text-[1.6rem]">{icon}{title} <span className="sub text-base font-normal">{count}</span>
        {count > VIEW_ALL && <button type="button" className="link-btn ml-auto" onClick={() => setAll(!all)}>{all ? 'Show less' : 'View all'}</button>}
      </h2>
      {children}
    </section>
  );
}

/** Tags that look like the same word spelled differently ("cozy" / "cosy" / "Cozy "), with a one-tap merge. */
function Duplicates({ data, onMerged }: { data: TagIndex; onMerged: () => void }) {
  const toast = useToast();
  const KEY = 'cg.notDuplicateTags';
  const [hidden, setHidden] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; } });
  const [pick, setPick] = useState<{ id: string; to: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const gid = (g: [string, number][]) => g.map((x) => x[0]).sort().join('|');
  const groups = useMemo(() => duplicateGroups(data.counts), [data]).filter((g) => !hidden.includes(gid(g)));
  if (!groups.length) return null;

  const notSame = (id: string) => {
    const next = [...hidden, id];
    setHidden(next);
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* private mode: just hide for now */ }
  };
  async function merge(g: [string, number][], to: string) {
    setBusy(true);
    try {
      const n = await mergeTags(data, g.map((x) => x[0]), to);
      toast(`Merged into #${to} (${n} thing${n === 1 ? '' : 's'} updated)`);
      setPick(null);
      onMerged();
    } catch (e) { toast(e instanceof Error ? e.message : 'Could not merge'); }
    setBusy(false);
  }

  return (
    <section className="card grid grid-cols-1 gap-3 [&>*]:min-w-0">
      <h2 className="flex items-center gap-2 text-[1.6rem]"><Tag size={20} />Possible duplicates <span className="sub text-base font-normal">{groups.length}</span></h2>
      {groups.map((g) => {
        const id = gid(g);
        const to = pick?.id === id ? pick.to : null;
        const others = g.filter((x) => x[0] !== to);
        return (
          <div key={id} className="grid gap-2 rounded-2xl p-2.5" style={{ border: '2px dashed var(--ink)' }}>
            <div className="flex flex-wrap items-center gap-1.5">
              {g.map(([t, n]) => (
                <button key={t} type="button" className="filter" aria-pressed={to === t} disabled={busy} onClick={() => setPick(to === t ? null : { id, to: t })}>
                  Keep #{t} <span className="opacity-60">{n}</span>
                </button>
              ))}
              {!to && <button type="button" className="filter opacity-70" onClick={() => notSame(id)}>Not the same</button>}
            </div>
            {to && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm">{others.map((x) => `#${x[0]}`).join(', ')} → <b>#{to}</b> on {others.reduce((s, x) => s + x[1], 0)} thing{others.reduce((s, x) => s + x[1], 0) === 1 ? '' : 's'}</span>
                <button className="btn primary" disabled={busy} onClick={() => merge(g, to)}>{busy ? 'Merging…' : 'Merge'}</button>
                <button className="btn" disabled={busy} onClick={() => setPick(null)}>Cancel</button>
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}

