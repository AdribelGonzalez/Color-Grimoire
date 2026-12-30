'use client';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { cachedCompanion, canMake, COMPANION_BRANDS, loadCompanion, loadPencils, matchesSearch, type CompanionBrand } from '@/lib/companion';
import { signedUrls } from '@/lib/supabase';
import { SearchBox } from '@/components/SearchBox';
import { ErrorNote, Loading, PageHead, useAsync } from '@/components/ui';

const STEP = 30;
interface Look { q: string; theme: string | null; collection: string | null; make: CompanionBrand | null; count: number }
const FRESH: Look = { q: '', theme: null, collection: null, make: null, count: STEP };
// what I was looking at, so Back from a palette lands on the same spot
let last = FRESH;

function Pick({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" className="plain-pick" aria-pressed={on} onClick={onClick}>{children}</button>;
}

export default function CompanionPage() {
  const { data, error } = useAsync(loadCompanion, [], 'companion');
  const pencils = useAsync(loadPencils);
  const all = data ?? cachedCompanion();
  const [look, setLook] = useState(last);
  const [menu, setMenu] = useState(false);
  const [urls, setUrls] = useState<Map<string, string>>(new Map());
  const more = useRef<HTMLDivElement>(null);
  useEffect(() => { last = look; }, [look]);
  const change = (p: Partial<Look>) => setLook((l) => ({ ...l, count: STEP, ...p }));

  const themes = useMemo(() => [...new Set((all ?? []).flatMap((p) => p.keywords))].sort(), [all]);
  const collections = useMemo(() => [...new Set((all ?? []).flatMap((p) => p.collection ?? []))], [all]);
  const makeable = COMPANION_BRANDS.filter((b) => pencils.data?.[b.id].have);
  const found = useMemo(() => (all ?? []).filter((p) =>
    (!look.theme || p.keywords.includes(look.theme)) &&
    (!look.collection || p.collection === look.collection) &&
    (!look.make || !pencils.data || canMake(p, look.make, pencils.data[look.make])) &&
    matchesSearch(p, look.q)), [all, look.q, look.theme, look.collection, look.make, pencils.data]);
  const shown = useMemo(() => found.slice(0, look.count), [found, look.count]);
  const active = [look.theme, look.collection, look.make].filter(Boolean).length;

  useEffect(() => {
    let live = true;
    signedUrls(shown.flatMap((p) => p.image_path ?? [])).then((m) => live && setUrls((old) => new Map([...old, ...m]))).catch(() => {});
    return () => { live = false; };
  }, [shown]);
  useEffect(() => {
    const el = more.current;
    if (!el) return;
    const o = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) setLook((l) => ({ ...l, count: l.count + STEP })); }, { rootMargin: '600px' });
    o.observe(el);
    return () => o.disconnect();
  }, [found, look.count]);

  return (
    <>
      <PageHead eyebrow="Only me" title="Color Catalog" />
      <main className="wrap !gap-4">
        <SearchBox value={look.q} onChange={(q) => change({ q })} placeholder="Number, theme, color, pencil…" />
        <div className="flex items-center gap-5">
          <button type="button" className="plain-pick inline-flex items-center gap-1.5" aria-expanded={menu} onClick={() => setMenu(!menu)}><SlidersHorizontal size={16} /> Filter{active ? ` · ${active}` : ''}</button>
          {active > 0 && <button type="button" className="share-txt" onClick={() => change({ theme: null, collection: null, make: null })}>Clear</button>}
          {all && <span className="sub ml-auto text-sm">{found.length}</span>}
        </div>
        {menu && (
          <div className="grid gap-4">
            {makeable.length > 0 && <div><h3 className="text-[1.2rem]">I have every pencil</h3><div className="flex flex-wrap gap-x-5">{makeable.map((b) => <Pick key={b.id} on={look.make === b.id} onClick={() => change({ make: look.make === b.id ? null : b.id })}>{b.label}</Pick>)}</div></div>}
            {themes.length > 0 && <div><h3 className="text-[1.2rem]">Theme</h3><div className="flex flex-wrap gap-x-5">{themes.map((t) => <Pick key={t} on={look.theme === t} onClick={() => change({ theme: look.theme === t ? null : t })}>{t}</Pick>)}</div></div>}
            {collections.length > 0 && <div><h3 className="text-[1.2rem]">Collection</h3><div className="flex flex-wrap gap-x-5">{collections.map((t) => <Pick key={t} on={look.collection === t} onClick={() => change({ collection: look.collection === t ? null : t })}>{t}</Pick>)}</div></div>}
          </div>
        )}
        {error && <ErrorNote error={error} />}
        {!all && !error && <Loading what="your catalog" />}
        {all && !found.length && <p className="empty">Nothing here</p>}
        <div className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-4">
          {shown.map((p) => {
            const url = p.image_path && urls.get(p.image_path);
            return (
              <Link key={p.n} href={`/companion/${p.n}`} className="grid content-start gap-1 no-underline" style={{ color: 'var(--ink)' }}>
                <span className="block aspect-square overflow-hidden rounded-xl">
                  {url ? <img src={url} alt="" loading="lazy" className="h-full w-full object-cover" />
                    : <span className="flex h-full">{p.hexes.map((h, i) => <span key={i} className="flex-1" style={{ background: h }} />)}</span>}
                </span>
                <b className="font-[family-name:var(--font-display)] text-[1.25rem] leading-none">{p.n}</b>
              </Link>
            );
          })}
        </div>
        {shown.length < found.length && <div ref={more} className="h-8" />}
      </main>
    </>
  );
}
