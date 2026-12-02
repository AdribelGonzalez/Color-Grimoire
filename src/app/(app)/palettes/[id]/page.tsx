'use client';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { ArrowLeft, Copy, ExternalLink, Pencil, Printer, Trash2 } from 'lucide-react';
import { de00, hexToLab, level } from '@/lib/color';
import { loadStash, MEDIA, type StashEntry } from '@/lib/data';
import { indexEntries, nearest } from '@/lib/match';
import { loadPalette } from '@/lib/palettes';
import { removeImage, signedUrl, supabase } from '@/lib/supabase';
import { Flower } from '@/components/Flower';
import { Legend, MatchRow } from '@/components/Matches';
import { SetChooser, useMatchSets } from '@/components/SetChooser';
import { ErrorNote, Loading, PageHead, useAsync, useToast } from '@/components/ui';

async function load(id: string) {
  const [palette, stash] = await Promise.all([loadPalette(id), loadStash()]);
  const img = palette?.source_image_path ? await signedUrl(palette.source_image_path) : null;
  return { palette, entries: stash.entries, img };
}

const isLink = (s: string) => /^https?:\/\//i.test(s) || /^[\w-]+\.[a-z]{2,}\//i.test(s);

export default function PalettePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const { data, error, loading } = useAsync(() => load(id), [id]);
  const [medium, setMedium] = useState<string | null>(null);

  const index = useMemo(() => indexEntries(data?.entries ?? []), [data]);
  const sets = useMatchSets(data?.entries);
  const media = useMemo(() => MEDIA.filter(([m]) => index.some((x) => x.e.medium === m)), [index]);

  if (loading && !data) return <main className="wrap"><Loading what="this palette" /></main>;
  if (error) return <main className="wrap"><ErrorNote error={error} /></main>;
  if (!data?.palette) return <main className="wrap"><p className="empty">Palette not found.</p></main>;
  const p = data.palette;

  const filter = (e: StashEntry) => (!medium || e.medium === medium) && sets.filter(e);
  const picks = p.palette_colors.map((c) => {
    // a color picked straight from a supply shows that supply first
    const src = c.source_key ? index.find((x) => x.e.key === c.source_key) : undefined;
    const rest = nearest(index, c.hex, src ? 2 : 3, filter, src?.e.key);
    const best = src ? [{ e: src.e, de: de00(hexToLab(c.hex), src.lab) }, ...rest] : rest;
    return { c, best, picked: !!src };
  });

  async function deletePalette() {
    if (!confirm(`Delete “${p.name}”?`)) return;
    await removeImage(p.source_image_path);
    await supabase().from('palettes').delete().eq('id', p.id);
    router.push('/palettes');
  }
  const codes = picks
    .map(({ c, best }) => `${c.label ?? c.hex}  →  ${best[0] ? `${best[0].e.code} ${best[0].e.name} (${best[0].e.brand} ${best[0].e.line})` : '—'}`)
    .join('\n');

  return (
    <>
      <PageHead back={{ href: '/palettes', label: 'Palettes' }} eyebrow="Palette" title={p.name}>
        <Link href={`/palettes/${p.id}/edit`} className="pencil" aria-label="Edit palette" title="Edit palette">
          <Pencil size={15} strokeWidth={2.6} />
        </Link>
      </PageHead>
      <main className="wrap">
        <section className="card grid gap-3 md:grid-cols-[minmax(0,1fr)_auto]">
          <div className="grid content-start gap-2">
            <div className="flex flex-wrap gap-2">
              {p.palette_colors.map((c) => <Flower key={c.id} hex={c.hex} size={64} face tilt={c.id} />)}
            </div>
            {p.tags.length > 0 && <div className="flex flex-wrap gap-1">{p.tags.map((t) => <span key={t} className="filter">#{t}</span>)}</div>}
            {p.source_url && (
              <p className="text-sm">
                Source:{' '}
                {isLink(p.source_url) ? (
                  <a href={p.source_url.startsWith('http') ? p.source_url : `https://${p.source_url}`} target="_blank" rel="noopener noreferrer">
                    {p.source_url.replace(/^https?:\/\//, '').slice(0, 60)} <ExternalLink size={12} className="inline" />
                  </a>
                ) : p.source_url}
              </p>
            )}
            {p.notes && <p className="whitespace-pre-wrap">{p.notes}</p>}
            <div className="flex flex-wrap gap-2">
              <Link href={`/palettes/${p.id}/edit`} className="btn small">Edit colors & details</Link>
              <button className="btn small" onClick={() => navigator.clipboard.writeText(codes).then(() => toast('Marker list copied'))}><Copy size={16} /> Copy marker list</button>
              <Link href={`/templates?add=palette:${p.id}`} className="btn small"><Printer size={16} /> Add to print sheet</Link>
            </div>
          </div>
          {data.img && (
            <a href={data.img} target="_blank" rel="noopener noreferrer" className="justify-self-start">
              <img src={data.img} alt={`Reference for ${p.name}`} className="max-h-64 max-w-full rounded-2xl object-contain md:max-w-[280px]" style={{ border: '2.5px solid var(--ink)' }} />
            </a>
          )}
        </section>

        <section className="card">
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
            <h2>Pull from my bag</h2>
            <span className="sub">Closest supplies in your stash</span>
          </div>
          <div className="mb-2"><SetChooser sets={sets.sets} chosen={sets.chosen} onChange={sets.setChosen} /></div>
          {media.length > 1 && (
            <div className="scroll-x mb-3">
              <button className="filter" aria-pressed={!medium} onClick={() => setMedium(null)}>Everything</button>
              {media.map(([m, l]) => <button key={m} className="filter" aria-pressed={medium === m} onClick={() => setMedium(medium === m ? null : m)}>{l}</button>)}
            </div>
          )}
          <div className="grid gap-5">
            {picks.map(({ c, best, picked }) => (
              <div key={c.id} className="grid gap-2">
                <div className="flex flex-wrap items-center gap-3">
                  <Flower hex={c.hex} size={48} tilt={c.id} />
                  <span className="chip"><b>{picked ? 'PICKED' : 'TARGET'}</b>{c.label ?? c.hex}</span>
                  {best[0] && <span className={`pill ${level(best[0].de)[1]}`}>{level(best[0].de)[2]}</span>}
                </div>
                {best.length ? (
                  <ul className="m-0 grid list-none gap-2 p-0">
                    {best.map((m) => <MatchRow key={m.e.key} target={c.hex} e={m.e} de={m.de} />)}
                  </ul>
                ) : <p className="sub">No supplies to match yet.</p>}
                {best[0] && best[0].de >= 8 && <p className="note text-sm">Nothing close in your stash: wishlist material ✨</p>}
              </div>
            ))}
          </div>
          <Legend />
        </section>
        <button className="btn small ghost justify-self-start" onClick={deletePalette}><Trash2 size={16} /> Delete palette</button>
      </main>
    </>
  );
}

