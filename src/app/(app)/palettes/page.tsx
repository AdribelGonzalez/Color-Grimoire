'use client';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Lock, Plus, Users } from 'lucide-react';
import { loadPalettes, PALETTE_COLS, sortColors, withLiveHexes, type Palette } from '@/lib/palettes';
import { loadSharedWithMe } from '@/lib/sharing';
import { FromTag } from '@/components/Share';
import { FilterBar, FilterGroup, ListHead } from '@/components/FilterBar';
import { Flower } from '@/components/Flower';
import { ErrorNote, Loading, PageHead, useAsync } from '@/components/ui';
import { BasketAdd } from '@/components/Basket';
import { useView } from '@/components/ViewToggle';

export default function PalettesPage() {
  const mine = useAsync(() => loadPalettes(), [], 'palettes');
  const friends = useAsync(() => loadSharedWithMe<Palette>('palettes', PALETTE_COLS, 'updated_at').then((xs) => withLiveHexes(xs.map((p) => ({ ...sortColors(p), owner_name: p.owner_name })))), [], 'palettes-friend');
  const [whose, setWhose] = useState<'mine' | 'shared'>('mine');
  const { data, error, loading } = whose === 'mine' ? mine : friends;
  const [tag, setTag] = useState<string | null>(null);
  const [view, setView] = useView('palettes');
  const tags = useMemo(() => [...new Set((data ?? []).flatMap((p) => p.tags))].sort(), [data]);
  const shown = (data ?? []).filter((p) => !tag || p.tags.includes(tag)) as (Palette & { owner_name?: string })[];
  const [menu, setMenu] = useState(false);
  const active = (tag ? 1 : 0) + (whose === 'shared' ? 1 : 0);
  return (
    <>
      <PageHead eyebrow="Your library" title="Palettes" />
      <main className="wrap">
        <section className="card grid gap-0">
        <ListHead title="My palettes">
          <Link href="/palettes/new" className="btn primary"><Plus size={18} /> New palette</Link>
        </ListHead>
        <FilterBar active={active} open={menu} onToggle={() => setMenu(!menu)} onClear={() => { setTag(null); setWhose('mine'); }} view={view} onView={setView}>
          {((friends.data?.length ?? 0) > 0 || whose === 'shared') && (
            <FilterGroup title="Whose">
              <button className="filter" aria-pressed={whose === 'mine'} onClick={() => { setWhose('mine'); setTag(null); }}>Mine</button>
              <button className="filter" aria-pressed={whose === 'shared'} onClick={() => { setWhose('shared'); setTag(null); }}><Users size={12} className="mr-1 inline" />Shared with me · {friends.data?.length ?? 0}</button>
            </FilterGroup>
          )}
          {tags.length > 0 && (
            <FilterGroup title="Tags">
              {tags.map((t) => <button key={t} className="filter" aria-pressed={tag === t} onClick={() => setTag(tag === t ? null : t)}>#{t}</button>)}
            </FilterGroup>
          )}
        </FilterBar>
        {loading && !data && <Loading what="your palettes" />}
        {error && <ErrorNote error={error} />}
        {whose === 'shared' && data && data.length === 0 && <p className="empty">Nothing shared yet</p>}
        {whose === 'mine' && data && data.length === 0 && (
          <div className="empty">
            <div className="flex gap-1">{['#c9d8c5', '#f4c7c3', '#f7e3b5', '#b9a3c9', '#8a6f5c'].map((h) => <Flower key={h} hex={h} size={44} tilt={h} />)}</div>
            <p>No palettes yet</p>
          </div>
        )}
        {view === 'grid' ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {shown.map((p) => (
              <Link key={p.id} href={`/palettes/${p.id}`} className="tile grid content-start gap-1.5 no-underline" style={{ color: 'var(--ink)', padding: 10 }}>
                <b className="line-clamp-2 font-[family-name:var(--font-display)] text-[1.1rem] leading-tight">{p.name}</b>
                <div className="flex flex-wrap gap-0.5">{p.palette_colors.map((c) => <Flower key={c.id} hex={c.hex} size={24} tilt={c.id} />)}</div>
              </Link>
            ))}
          </div>
        ) : (
        <div className="grid gap-3">
          {shown.map((p) => (
            <Link key={p.id} href={`/palettes/${p.id}`} className="tile grid gap-2 no-underline" style={{ color: 'var(--ink)' }}>
              <div className="flex items-start justify-between gap-2"><h2 className="text-[1.5rem]">{p.name}</h2>{!p.owner_name && <BasketAdd item={{ t: 'palette', id: p.id, name: p.name, img: p.source_image_path, hexes: p.palette_colors.map((c) => c.hex) }} />}</div>
              {(p.owner_name || p.shared === false) && <div className="flex flex-wrap gap-1">{p.owner_name ? <FromTag name={p.owner_name} /> : <span className="sub text-xs"><Lock size={11} className="mr-0.5 inline" />only me</span>}</div>}
              <div className="flex flex-wrap gap-1">
                {p.palette_colors.map((c) => <Flower key={c.id} hex={c.hex} size={40} tilt={c.id} />)}
                {p.palette_colors.length === 0 && <span className="sub">No colors yet</span>}
              </div>
              {p.tags.length > 0 && <p className="sub text-xs">{p.tags.map((t) => `#${t}`).join(' ')}</p>}
            </Link>
          ))}
        </div>
        )}
        </section>
      </main>
    </>
  );
}
