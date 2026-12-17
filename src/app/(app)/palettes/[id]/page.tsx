'use client';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Copy, ExternalLink, Pencil, Printer, Trash2 } from 'lucide-react';
import { de00, hexToLab, level } from '@/lib/color';
import { loadStash, MEDIA, type StashEntry } from '@/lib/data';
import { indexEntries, nearest } from '@/lib/match';
import { copyPalette, groupColors, loadPalette } from '@/lib/palettes';
import { ownerNames } from '@/lib/sharing';
import { FromTag, ShareSwitch } from '@/components/Share';
import { BasketAdd } from '@/components/Basket';
import { currentUserId, removeImage, signedUrl, supabase } from '@/lib/supabase';
import { Flower } from '@/components/Flower';
import { ScreenshotView, type CardSection } from '@/components/ColorSections';
import { Legend, MatchRow } from '@/components/Matches';
import { SwatchSheet } from '@/components/SwatchSheet';
import { SetChooser, inSet, useMatchSets } from '@/components/SetChooser';
import { ErrorNote, Loading, PageHead, useAsync, useToast } from '@/components/ui';
import { InspirationBoard } from '@/components/InspirationBoard';

async function load(id: string) {
  const [palette, stash, me] = await Promise.all([loadPalette(id), loadStash(), currentUserId()]);
  const img = palette?.source_image_path ? await signedUrl(palette.source_image_path) : null;
  const mine = !palette?.user_id || palette.user_id === me;
  const owner = mine ? null : (await ownerNames([palette!.user_id!])).get(palette!.user_id!) ?? 'a friend';
  return { palette, entries: stash.entries, img, mine, owner };
}

const isLink = (s: string) => /^https?:\/\//i.test(s) || /^[\w-]+\.[a-z]{2,}\//i.test(s);

export default function PalettePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const { data, error, loading, setData, reload } = useAsync(() => load(id), [id]);
  const [copying, setCopying] = useState(false);
  const [medium, setMedium] = useState<string | null>(null);
  // "set": the palette in the sets chosen above (one marker per set). "closest": twins and dupes from everything.
  const [view, setView] = useState<'set' | 'closest'>('set');
  const [openDupes, setOpenDupes] = useState<Set<string>>(new Set());
  const [card, setCard] = useState(false);
  const [swatch, setSwatch] = useState<StashEntry | null>(null);

  const index = useMemo(() => indexEntries(data?.entries ?? []), [data]);
  const sets = useMatchSets(data?.entries);
  const allTags = useMemo(() => [...new Set((data?.entries ?? []).flatMap((e) => e.tags))].sort(), [data]);
  const media = useMemo(() => MEDIA.filter(([m]) => index.some((x) => x.e.medium === m)), [index]);

  if (loading && !data) return <main className="wrap"><Loading what="this palette" /></main>;
  if (error) return <main className="wrap"><ErrorNote error={error} /></main>;
  if (!data?.palette) return <main className="wrap"><p className="empty">Palette not found.</p></main>;
  const p = data.palette;

  const mediumOk = (e: StashEntry) => !medium || e.medium === medium;
  const lab = (hex: string) => hexToLab(hex);

  // Default view: for each palette color, the closest marker in each chosen set.
  // A color picked straight from a supply keeps that supply in its own set.
  const rows = p.palette_colors.map((c) => {
    const src = c.source_key ? index.find((x) => x.e.key === c.source_key) : undefined;
    const perSet = sets.chosen.map((set) => {
      if (src && inSet(src.e, set)) return { set, m: { e: src.e, de: de00(lab(c.hex), src.lab) } };
      return { set, m: nearest(index, c.hex, 1, (e) => inSet(e, set))[0] as { e: StashEntry; de: number } | undefined };
    });
    return { c, src, perSet, section: c.section };
  });
  // groups inside the palette ("Sky", "Animals"…); a palette without groups is one unnamed group
  const groups = groupColors(rows);
  const grouped = groups.some((g) => g.name);
  const GroupHead = ({ name }: { name: string | null }) => (name ? <h3 className="sub m-0 text-xs font-bold tracking-wide uppercase">{name}</h3> : null);
  // "Closest to this color": anything in the stash, any set (twins, close matches, dupes).
  const closest = (hex: string, exclude?: string) => nearest(index, hex, 4, mediumOk, exclude);
  const toggleDupes = (id: string) => setOpenDupes((o) => { const n = new Set(o); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  // one or two sets sit side by side; three or more stack, each line tagged with its set
  const stacked = sets.chosen.length > 2;
  const cols = stacked ? '44px minmax(0, 1fr) 36px' : `44px repeat(${sets.chosen.length}, minmax(0, 1fr)) 36px`;

  const cardSections: CardSection[] = sets.chosen.map((set) => {
    const seen = new Set<string>();
    const colors = rows.flatMap(({ perSet }) => {
      const m = perSet.find((x) => x.set === set)?.m;
      if (!m?.e.hex || seen.has(m.e.key)) return [];
      seen.add(m.e.key);
      return [{ hex: m.e.hex, code: m.e.code || m.e.name, name: m.e.name || null, line: set }];
    });
    return { id: set, name: set, colors };
  }).filter((x) => x.colors.length);

  async function deletePalette() {
    if (!confirm(`Delete “${p.name}”?`)) return;
    await removeImage(p.source_image_path);
    await supabase().from('palettes').delete().eq('id', p.id);
    router.push('/palettes');
  }
  const codes = sets.chosen
    .map((set) => [set, ...groups.flatMap((g) => [...(g.name ? [`· ${g.name}`] : []), ...g.colors.map(({ c, perSet }) => {
      const m = perSet.find((x) => x.set === set)?.m;
      return `${m ? `${m.e.code} ${m.e.name}`.trim() : '—'}  (${c.label ?? c.hex})`;
    })])].join('\n'))
    .join('\n\n');

  return (
    <>
      <PageHead back={{ href: '/palettes', label: 'Palettes' }} eyebrow="Palette" title={p.name}>
        {data.mine && (
          <Link href={`/palettes/${p.id}/edit`} className="pencil" aria-label="Edit palette" title="Edit palette">
            <Pencil size={15} strokeWidth={2.6} />
          </Link>
        )}
      </PageHead>
      <main className="wrap">
        <section className="card grid gap-3 md:grid-cols-[minmax(0,1fr)_auto]">
          <div className="grid content-start gap-2">
            <div className={grouped ? 'flex flex-wrap gap-x-6 gap-y-3' : 'contents'}>
            {groups.map((g) => (
            <div key={g.name ?? ''} className="grid content-start gap-1">
            <GroupHead name={g.name} />
            <div className="flex flex-wrap gap-2">
              {g.colors.map(({ c, src, perSet }) => {
                // the marker behind this color: the one it was picked from, else my closest in the first chosen set
                const e = src?.e ?? perSet.find((x) => x.m)?.m?.e;
                const code = src?.e.code ?? c.label ?? e?.code;
                return (
                  <button key={c.id} type="button" className="grid justify-items-center gap-0.5" disabled={!e} onClick={() => e && setSwatch(e)} aria-label={code ? `Open ${code}` : undefined}>
                    <Flower hex={c.hex} size={64} face tilt={c.id} />
                    {code && <span className="text-xs font-semibold leading-none" style={{ color: 'var(--ink-soft)' }}>{code}</span>}
                  </button>
                );
              })}
            </div>
            </div>
            ))}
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
            {data.mine ? (
              <div className="flex flex-wrap gap-2">
                <ShareSwitch table="palettes" id={p.id} shared={p.shared !== false} what="this palette" onChange={(on) => setData({ ...data, palette: { ...p, shared: on } })} />
              </div>
            ) : (
              <div className="note flex flex-wrap items-center gap-2">
                <FromTag name={data.owner ?? 'a friend'} /><span className="text-sm">Shared with you, view only.</span>
                <button className="btn small primary" disabled={copying} onClick={async () => {
                  setCopying(true);
                  try { const nid = await copyPalette(p, data.owner ?? undefined); toast('Copied to your palettes'); router.push(`/palettes/${nid}`); }
                  catch (e) { toast(e instanceof Error ? e.message : 'Could not copy'); setCopying(false); }
                }}><Copy size={16} /> {copying ? 'Copying…' : 'Copy to my palettes'}</button>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              {data.mine && <Link href={`/palettes/${p.id}/edit`} className="btn small">Edit colors & details</Link>}
              <button className="btn small" onClick={() => navigator.clipboard.writeText(codes).then(() => toast('Marker list copied'))}><Copy size={16} /> Copy marker list</button>
              {cardSections.length > 0 && <button className="btn small" onClick={() => setCard(true)}><Printer size={16} /> Swatch card</button>}
              {data.mine && <BasketAdd className="btn small icon" item={{ t: 'palette', id: p.id, name: p.name, img: p.source_image_path, hexes: p.palette_colors.map((c) => c.hex) }} />}
              {data.mine && <Link href={`/patterns?picture&palette=${p.id}`} className="btn small">🧩 Add a pattern</Link>}
            </div>
          </div>
          {data.img && (
            <a href={data.img} target="_blank" rel="noopener noreferrer" className="justify-self-start">
              <img src={data.img} alt={`Reference for ${p.name}`} className="max-h-64 max-w-full rounded-2xl object-contain md:max-w-[280px]" style={{ border: '2.5px solid var(--ink)' }} />
            </a>
          )}
        </section>

        <section className="card">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2>Pull from my bag</h2>
            {cardSections.length > 0 && <button className="btn small primary" onClick={() => setCard(true)}><Printer size={15} /> Swatch card</button>}
          </div>
          <div className="mb-3 flex flex-wrap gap-2">
            <button className="mode" aria-pressed={view === 'set'} onClick={() => setView('set')}>In my sets</button>
            <button className="mode" aria-pressed={view === 'closest'} onClick={() => setView('closest')}>Closest to each color</button>
          </div>

          {view === 'set' ? (
            <>
              <div className="mb-3"><SetChooser sets={sets.sets} chosen={sets.chosen} onChange={sets.setChosen} label="Show markers from" /></div>
              {sets.chosen.length === 2 && (
                <div className="mb-1 grid gap-2 px-2" style={{ gridTemplateColumns: cols }}>
                  <span />
                  {sets.chosen.map((set) => <span key={set} className="sub truncate text-xs font-semibold">{set}</span>)}
                </div>
              )}
              <ul className="m-0 grid list-none gap-2 p-0">
                {groups.flatMap((g) => [
                  ...(g.name ? [<li key={`g:${g.name}`} className="pt-1"><GroupHead name={g.name} /></li>] : []),
                  ...g.colors.map(({ c, src, perSet }) => (
                  <li key={c.id} className="grid gap-2 rounded-[18px] p-2" style={{ border: '2.5px solid var(--ink)', background: 'var(--field)' }}>
                    <div className="grid items-center gap-2" style={{ gridTemplateColumns: cols }}>
                      <Flower hex={c.hex} size={44} tilt={c.id} />
                      <div className={stacked ? 'grid min-w-0 gap-1.5' : 'contents'}>
                      {perSet.map(({ set, m }) => (
                        <div key={set} className="flex min-w-0 items-center gap-2">
                          {m ? (
                            <button type="button" className="flex min-w-0 items-center gap-2 text-left" onClick={() => setSwatch(m.e)}>
                              <span className="inline-block h-6 w-6 shrink-0 rounded-full" style={{ background: m.e.hex ?? undefined, border: '2px solid var(--ink)' }} />
                              <span className="min-w-0 leading-tight">
                                <b className="block truncate font-[family-name:var(--font-display)] text-[1.35rem] leading-none">{m.e.code || m.e.name}</b>
                                <span className="sub block truncate text-xs">{m.e.name}{m.de >= 5 ? ` · ${level(m.de)[2]}` : ''}</span>
                              </span>
                            </button>
                          ) : <span className="sub text-xs">—</span>}
                          {stacked && <span className="sub ml-auto min-w-0 max-w-[48%] truncate text-right text-[10px]" title={set}>{set}</span>}
                        </div>
                      ))}
                      </div>
                      <button className="btn small icon" aria-label={`Closest to ${c.label ?? c.hex}`} title="Closest to this color (twins and dupes)" aria-expanded={openDupes.has(c.id)} onClick={() => toggleDupes(c.id)}>
                        {openDupes.has(c.id) ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                      </button>
                    </div>
                    {openDupes.has(c.id) && (
                      <div className="grid gap-1.5">
                        <span className="sub text-xs font-semibold">Closest</span>
                        <ul className="m-0 grid list-none gap-2 p-0">
                          {(src ? [{ e: src.e, de: de00(lab(c.hex), src.lab) }, ...closest(c.hex, src.e.key).slice(0, 3)] : closest(c.hex)).map((m) => <MatchRow key={m.e.key} target={c.hex} e={m.e} de={m.de} onOpen={setSwatch} />)}
                        </ul>
                      </div>
                    )}
                  </li>
                ))])}
              </ul>
            </>
          ) : (
            <>
              {media.length > 1 && (
                <div className="scroll-x mb-3">
                  <button className="filter" aria-pressed={!medium} onClick={() => setMedium(null)}>Everything</button>
                  {media.map(([m, l]) => <button key={m} className="filter" aria-pressed={medium === m} onClick={() => setMedium(medium === m ? null : m)}>{l}</button>)}
                </div>
              )}
              <div className="grid gap-5">
                {groups.flatMap((g) => [...(g.name ? [<GroupHead key={`g:${g.name}`} name={g.name} />] : []), ...g.colors.map(({ c, src }) => {
                  const best = src && mediumOk(src.e) ? [{ e: src.e, de: de00(lab(c.hex), src.lab) }, ...closest(c.hex, src.e.key).slice(0, 2)] : closest(c.hex).slice(0, 3);
                  return (
                    <div key={c.id} className="grid gap-2">
                      <div className="flex flex-wrap items-center gap-3">
                        <Flower hex={c.hex} size={48} tilt={c.id} />
                        <span className="chip"><b>{src ? 'PICKED' : 'TARGET'}</b>{c.label ?? c.hex}</span>
                        {best[0] && <span className={`pill ${level(best[0].de)[1]}`}>{level(best[0].de)[2]}</span>}
                      </div>
                      {best.length ? (
                        <ul className="m-0 grid list-none gap-2 p-0">
                          {best.map((m) => <MatchRow key={m.e.key} target={c.hex} e={m.e} de={m.de} onOpen={setSwatch} />)}
                        </ul>
                      ) : <p className="sub">No supplies to match yet.</p>}
                      {best[0] && best[0].de >= 8 && <p className="note text-sm">Nothing close in your stash: wishlist material ✨</p>}
                    </div>
                  );
                })])}
              </div>
              <Legend />
            </>
          )}
        </section>
        <InspirationBoard link={{ kind: 'palette', id: p.id }} readOnly={!data.mine} />
        {swatch && <SwatchSheet key={swatch.key} entry={swatch} index={index} allTags={allTags} onClose={() => setSwatch(null)} onOpen={setSwatch} onSaved={() => { setSwatch(null); reload(); }} />}
        {card && <ScreenshotView title={p.name} eyebrow="Palette swatch card" sections={cardSections} onClose={() => setCard(false)} />}
        {data.mine && <button className="btn small ghost justify-self-start" onClick={deletePalette}><Trash2 size={16} /> Delete palette</button>}
      </main>
    </>
  );
}

