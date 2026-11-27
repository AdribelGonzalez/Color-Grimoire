'use client';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { ImagePlus, Plus } from 'lucide-react';
import { loadPalettes } from '@/lib/palettes';
import { Flower } from '@/components/Flower';
import { ErrorNote, Loading, PageHead, useAsync } from '@/components/ui';

export default function PalettesPage() {
  const { data, error, loading } = useAsync(loadPalettes);
  const [tag, setTag] = useState<string | null>(null);
  const tags = useMemo(() => [...new Set((data ?? []).flatMap((p) => p.tags))].sort(), [data]);
  const shown = (data ?? []).filter((p) => !tag || p.tags.includes(tag));
  return (
    <>
      <PageHead eyebrow="Palettes" title="Color spells" lede="Save color schemes, pull them out of screenshots, and see which of your markers match.">
        <Link href="/palettes/new" className="btn primary"><ImagePlus size={18} /> From screenshot</Link>
        <Link href="/palettes/new?mode=stash" className="btn"><Plus size={18} /> From my supplies</Link>
      </PageHead>
      <main className="wrap">
        {loading && !data && <Loading what="your palettes" />}
        {error && <ErrorNote error={error} />}
        {tags.length > 0 && (
          <div className="scroll-x">
            <button className="filter" aria-pressed={!tag} onClick={() => setTag(null)}>All</button>
            {tags.map((t) => <button key={t} className="filter" aria-pressed={tag === t} onClick={() => setTag(tag === t ? null : t)}>#{t}</button>)}
          </div>
        )}
        {data && data.length === 0 && (
          <section className="card empty">
            <div className="flex gap-1">{['#c9d8c5', '#f4c7c3', '#f7e3b5', '#b9a3c9', '#8a6f5c'].map((h) => <Flower key={h} hex={h} size={44} tilt={h} />)}</div>
            <h2>No palettes yet</h2>
            <p>Found a palette on TikTok or Pinterest? Screenshot it and pull the colors out here.</p>
            <Link href="/palettes/new" className="btn primary">Extract from a screenshot</Link>
          </section>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          {shown.map((p) => (
            <Link key={p.id} href={`/palettes/${p.id}`} className="card grid gap-2 no-underline" style={{ color: 'var(--ink)' }}>
              <h2 className="text-[1.8rem]">{p.name}</h2>
              <div className="flex flex-wrap gap-1">
                {p.palette_colors.map((c) => <Flower key={c.id} hex={c.hex} size={40} tilt={c.id} />)}
                {p.palette_colors.length === 0 && <span className="sub">No colors yet</span>}
              </div>
              {p.tags.length > 0 && <div className="flex flex-wrap gap-1">{p.tags.map((t) => <span key={t} className="filter">#{t}</span>)}</div>}
            </Link>
          ))}
        </div>
      </main>
    </>
  );
}
