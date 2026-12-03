'use client';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { ImagePlus, Lock, Plus, Users } from 'lucide-react';
import { loadPalettes, PALETTE_COLS, sortColors, withLiveHexes, type Palette } from '@/lib/palettes';
import { loadSharedWithMe } from '@/lib/sharing';
import { FromTag, MineOrShared } from '@/components/Share';
import { Flower } from '@/components/Flower';
import { ErrorNote, Loading, PageHead, useAsync } from '@/components/ui';
import { ViewToggle, useView } from '@/components/ViewToggle';

export default function PalettesPage() {
  const mine = useAsync(loadPalettes);
  const friends = useAsync(() => loadSharedWithMe<Palette>('palettes', PALETTE_COLS, 'updated_at').then((xs) => withLiveHexes(xs.map((p) => ({ ...sortColors(p), owner_name: p.owner_name })))));
  const [whose, setWhose] = useState<'mine' | 'shared'>('mine');
  const { data, error, loading } = whose === 'mine' ? mine : friends;
  const [tag, setTag] = useState<string | null>(null);
  const [view, setView] = useView('palettes');
  const tags = useMemo(() => [...new Set((data ?? []).flatMap((p) => p.tags))].sort(), [data]);
  const shown = (data ?? []).filter((p) => !tag || p.tags.includes(tag)) as (Palette & { owner_name?: string })[];
  return (
    <>
      <PageHead eyebrow="Palettes" title="Color spells" lede="Save color schemes, pull them out of screenshots, and see which of your markers match.">
        <Link href="/palettes/new" className="btn primary"><ImagePlus size={18} /> From screenshot</Link>
        <Link href="/palettes/new?mode=stash" className="btn"><Plus size={18} /> From my supplies</Link>
      </PageHead>
      <main className="wrap">
        {(friends.data?.length ?? 0) > 0 || whose === 'shared' ? <MineOrShared value={whose} onChange={(v) => { setWhose(v); setTag(null); }} count={friends.data?.length} /> : null}
        {loading && !data && <Loading what="your palettes" />}
        {error && <ErrorNote error={error} />}
        {tags.length > 0 && (
          <div className="scroll-x">
            <button className="filter" aria-pressed={!tag} onClick={() => setTag(null)}>All</button>
            {tags.map((t) => <button key={t} className="filter" aria-pressed={tag === t} onClick={() => setTag(tag === t ? null : t)}>#{t}</button>)}
          </div>
        )}
        {whose === 'shared' && data && data.length === 0 && (
          <section className="card empty">
            <Users size={36} />
            <p>Nothing shared with you yet. When your friend turns on <b>Share with friends</b> on a palette, it shows up here.</p>
          </section>
        )}
        {whose === 'mine' && data && data.length === 0 && (
          <section className="card empty">
            <div className="flex gap-1">{['#c9d8c5', '#f4c7c3', '#f7e3b5', '#b9a3c9', '#8a6f5c'].map((h) => <Flower key={h} hex={h} size={44} tilt={h} />)}</div>
            <h2>No palettes yet</h2>
            <p>Found a palette on TikTok or Pinterest? Screenshot it and pull the colors out here.</p>
            <Link href="/palettes/new" className="btn primary">Extract from a screenshot</Link>
          </section>
        )}
        {shown.length > 0 && <div className="flex justify-end"><ViewToggle value={view} onChange={setView} /></div>}
        {view === 'grid' ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {shown.map((p) => (
              <Link key={p.id} href={`/palettes/${p.id}`} className="card grid content-start gap-1.5 no-underline" style={{ color: 'var(--ink)', padding: 10 }}>
                <b className="line-clamp-2 font-[family-name:var(--font-display)] text-[1.1rem] leading-tight">{p.name}</b>
                <div className="flex flex-wrap gap-0.5">{p.palette_colors.map((c) => <Flower key={c.id} hex={c.hex} size={24} tilt={c.id} />)}</div>
              </Link>
            ))}
          </div>
        ) : (
        <div className="grid gap-4">
          {shown.map((p) => (
            <Link key={p.id} href={`/palettes/${p.id}`} className="card grid gap-2 no-underline" style={{ color: 'var(--ink)' }}>
              <h2 className="text-[1.8rem]">{p.name}</h2>
              {(p.owner_name || p.shared === false) && <div className="flex flex-wrap gap-1">{p.owner_name ? <FromTag name={p.owner_name} /> : <span className="filter text-xs"><Lock size={11} className="mr-0.5 inline" />only me</span>}</div>}
              <div className="flex flex-wrap gap-1">
                {p.palette_colors.map((c) => <Flower key={c.id} hex={c.hex} size={40} tilt={c.id} />)}
                {p.palette_colors.length === 0 && <span className="sub">No colors yet</span>}
              </div>
              {p.tags.length > 0 && <div className="flex flex-wrap gap-1">{p.tags.map((t) => <span key={t} className="filter">#{t}</span>)}</div>}
            </Link>
          ))}
        </div>
        )}
      </main>
    </>
  );
}
