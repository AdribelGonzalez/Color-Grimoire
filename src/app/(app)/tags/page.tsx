'use client';
// Tags: pick a word ("coastal") and see everything tagged with it in one view:
// colors from my stash, palettes, inspiration (by category), planned pages and book pages.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { BookOpen, MapPin, Palette as PaletteIcon, Search, Sparkles, Tag } from 'lucide-react';
import { CATEGORIES, categoryLabel, loadTagIndex, withTag } from '@/lib/tags';
import { indexEntries } from '@/lib/match';
import { createProject } from '@/lib/projects';
import { Flower } from '@/components/Flower';
import { Thumb } from '@/components/Thumb';
import { Lightbox, type LightboxItem } from '@/components/Lightbox';
import { SwatchSheet } from '@/components/SwatchSheet';
import { ErrorNote, Loading, PageHead, useAsync, useToast } from '@/components/ui';
import type { StashEntry } from '@/lib/data';

export default function TagsPage() {
  const { data, error, loading, reload } = useAsync(loadTagIndex);
  const router = useRouter();
  const toast = useToast();
  const [tag, setTag] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<StashEntry | null>(null);
  const [lb, setLb] = useState<{ items: LightboxItem[]; index: number; kind: 'insp' | 'page' } | null>(null);

  useEffect(() => { const t = new URLSearchParams(window.location.search).get('t'); if (t) setTag(t.toLowerCase()); }, []);
  const pick = (t: string | null) => {
    setTag(t);
    const u = new URL(window.location.href);
    if (t) u.searchParams.set('t', t); else u.searchParams.delete('t');
    window.history.replaceState(null, '', u);
    if (t) window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const index = useMemo(() => indexEntries(data?.stash ?? []), [data]);
  const allTags = useMemo(() => (data?.counts ?? []).map((c) => c[0]), [data]);
  const hit = useMemo(() => (data && tag ? withTag(data, tag) : null), [data, tag]);
  const total = hit ? hit.colors.length + hit.palettes.length + hit.inspiration.length + hit.projects.length + hit.pages.length : 0;
  const cloud = (data?.counts ?? []).filter(([t]) => !q.trim() || t.includes(q.trim().toLowerCase()));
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
      <PageHead back={{ href: '/more', label: 'More' }} eyebrow="Tags" title={tag ? `#${tag}` : 'Tag grimoire'}
        lede={tag ? `${total} thing${total === 1 ? '' : 's'} tagged “${tag}”: colors, palettes, inspiration and pages.` : 'Pick a word and see everything you tagged with it: colors, palettes, inspiration and pages, together.'}>
        {tag && <button className="btn" onClick={() => pick(null)}><Tag size={18} /> All tags</button>}
      </PageHead>
      <main className="wrap">
        {loading && !data && <Loading what="your tags" />}
        {error && <ErrorNote error={error} />}

        {data && (
          <section className="card grid grid-cols-1 gap-3 [&>*]:min-w-0">
            {data.counts.length > 8 && (
              <label className="relative block max-w-[320px]">
                <Search size={18} className="absolute top-1/2 left-3 -translate-y-1/2 opacity-60" />
                <input type="search" className="input" style={{ paddingLeft: 36, borderRadius: 999 }} placeholder="Find a tag" value={q} onChange={(e) => setQ(e.target.value)} />
              </label>
            )}
            {data.counts.length === 0 ? (
              <p className="sub">No tags yet. Add tags to colors (tap a flower in your Stash), palettes, inspiration screenshots and pages, and they all gather here.</p>
            ) : (
              <div className={tag ? 'scroll-x' : 'flex flex-wrap gap-2'}>
                {cloud.map(([t, n]) => (
                  <button key={t} className="filter" aria-pressed={tag === t} onClick={() => pick(tag === t ? null : t)}
                    style={tag ? undefined : { fontSize: `${0.9 + 0.5 * (n / max)}rem` }}>
                    #{t} <span className="opacity-60">{n}</span>
                  </button>
                ))}
              </div>
            )}
          </section>
        )}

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

            {total === 0 && <section className="card empty"><p>Nothing tagged “{tag}” yet.</p></section>}
          </>
        )}
      </main>

      {lb && (
        <Lightbox items={lb.items} index={lb.index} onIndex={(i) => setLb({ ...lb, index: i })} onClose={() => setLb(null)}
          actions={(it) => lb.kind === 'page'
            ? <button className="btn primary" onClick={() => planPage(it.id)}><MapPin size={16} /> Plan this page</button>
            : <Link className="btn primary" href={`/palettes/new?image=${encodeURIComponent(it.path)}`}><PaletteIcon size={16} /> Make a palette</Link>}
        />
      )}
      {open && (
        <SwatchSheet key={open.key} entry={open} index={index} allTags={allTags} onClose={() => setOpen(null)} onOpen={setOpen} onSaved={() => { setOpen(null); reload(); }} />
      )}
    </>
  );
}

function Section({ icon, title, count, children }: { icon: React.ReactNode; title: string; count: number; children: React.ReactNode }) {
  return (
    <section className="card grid grid-cols-1 gap-3 [&>*]:min-w-0">
      <h2 className="flex items-center gap-2 text-[1.6rem]">{icon}{title} <span className="sub text-base font-normal">{count}</span></h2>
      {children}
    </section>
  );
}
