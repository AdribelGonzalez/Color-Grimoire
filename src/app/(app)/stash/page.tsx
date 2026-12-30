'use client';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, Palette as PaletteIcon, Pipette, Plus, Search, SlidersHorizontal, X } from 'lucide-react';
import { CodePad } from '@/components/CodePad';
import { buildCodeIndex } from '@/lib/codes';
import { FAMILIES, familyLabel, isHex, normalizeHex } from '@/lib/color';
import { loadStash, MEDIA, sortEntries, type StashEntry } from '@/lib/data';
import { indexEntries } from '@/lib/match';
import { Flower } from '@/components/Flower';
import { Legend, MatchesByMedium } from '@/components/Matches';
import { SwatchSheet } from '@/components/SwatchSheet';
import { AddSupplySheet } from '@/components/AddSupplySheet';
import { MediumIcon } from '@/components/MediumIcon';
import { setsOf } from '@/components/SetChooser';
import { ErrorNote, Loading, PageHead, useAsync } from '@/components/ui';

const NONE = new Set<string>();
type Facet = 'fam' | 'medium' | 'line' | 'tag' | 'needs';

export default function StashPage() {
  const { data, error, loading, reload } = useAsync(loadStash, [], 'stash');
  const [q, setQ] = useState('');
  const [fam, setFam] = useState<string | null>(null);
  const [medium, setMedium] = useState<string | null>(null);
  const [lineKey, setLineKey] = useState<string | null>(null);
  const [tag, setTag] = useState<string | null>(null);
  const [needs, setNeeds] = useState(false);
  const [open, setOpen] = useState<StashEntry | null>(null);
  const [adding, setAdding] = useState(false);
  const [target, setTarget] = useState('');
  // Select mode: tap colors to pick them (in the order tapped), then make a palette from them
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const tapSwatch = (e: StashEntry) => {
    if (!picking) return setOpen(e);
    if (!isHex(e.hex)) return;
    setPicked((p) => (p.includes(e.key) ? p.filter((k) => k !== e.key) : [...p, e.key]));
  };
  const byKey = useMemo(() => new Map((data?.entries ?? []).map((e) => [e.key, e])), [data]);
  // swatch book display options (remembered on this device)
  const [view, setView] = useState<{ icon: boolean; set: boolean; group: 'family' | 'set' }>({ icon: true, set: false, group: 'family' });
  useEffect(() => {
    try { const v = localStorage.getItem('cg-swatch-view'); if (v) setView((d) => ({ ...d, ...JSON.parse(v) })); } catch {}
  }, []);
  const setViewOpt = (patch: Partial<typeof view>) =>
    setView((v) => { const n = { ...v, ...patch }; try { localStorage.setItem('cg-swatch-view', JSON.stringify(n)); } catch {} return n; });
  // last picked filters (remembered on this device)
  const [filtersReady, setFiltersReady] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  useEffect(() => {
    try {
      const f = JSON.parse(localStorage.getItem('cg-swatch-filters') || '{}');
      if (typeof f.fam === 'string') setFam(f.fam);
      if (typeof f.medium === 'string') setMedium(f.medium);
      if (typeof f.lineKey === 'string') setLineKey(f.lineKey);
      if (typeof f.tag === 'string') setTag(f.tag);
      if (f.needs === true) setNeeds(true);
    } catch {}
    setFiltersReady(true);
  }, []);
  useEffect(() => {
    if (!filtersReady) return;
    try { localStorage.setItem('cg-swatch-filters', JSON.stringify({ fam, medium, lineKey, tag, needs })); } catch {}
  }, [filtersReady, fam, medium, lineKey, tag, needs]);

  const entries = useMemo(() => (data?.entries ?? []).slice().sort(sortEntries), [data]);
  const index = useMemo(() => indexEntries(entries), [entries]);
  // owned sets first, so a code lands on my own marker
  const codeIdx = useMemo(() => buildCodeIndex([...entries.filter((e) => e.status !== 'wishlist')]), [entries]);
  const allTags = useMemo(() => [...new Set(entries.flatMap((e) => e.tags))].sort(), [entries]);

  // Each filter row only offers what's in my stash and fits the other filters I've picked (pick Acrylic
  // marker and only acrylic sets, colors and tags are left). The picked chip always stays so it can be cleared.
  const { shown, fams, media, mediaRow, lines, linesRow, tags, needCount } = useMemo(() => {
    const fits = (e: StashEntry, skip?: Facet) =>
      (skip === 'fam' || !fam || e.family === fam) &&
      (skip === 'medium' || !medium || e.medium === medium) &&
      (skip === 'line' || !lineKey || setsOf(e).includes(lineKey)) &&
      (skip === 'tag' || !tag || e.tags.includes(tag)) &&
      (skip === 'needs' || !needs || !isHex(e.hex));
    const here = <T,>(skip: Facet, of: (e: StashEntry) => T[], picked: T | null) => {
      const s = new Set(entries.filter((e) => fits(e, skip)).flatMap(of));
      if (picked != null) s.add(picked);
      return s;
    };
    const s = q.trim().toLowerCase();
    const famsHere = here('fam', (e) => (e.family ? [e.family] : []), fam);
    const mediaHere = here('medium', (e) => [e.medium], medium);
    const linesHere = here('line', setsOf, lineKey);
    return {
      shown: entries.filter((e) => fits(e) && (!s || [e.code, ...e.altCodes, e.name, e.brand, ...e.allSets, e.hex, ...e.tags].some((v) => v?.toLowerCase().includes(s)))),
      fams: FAMILIES.filter(([f]) => famsHere.has(f)),
      media: MEDIA.filter(([m]) => mediaHere.has(m)),
      mediaRow: new Set(entries.map((e) => e.medium)).size > 1 || !!medium,
      lines: [...linesHere].sort(),
      linesRow: new Set(entries.flatMap(setsOf)).size > 1 || !!lineKey,
      tags: [...here('tag', (e) => e.tags, tag)].sort(),
      needCount: entries.filter((e) => fits(e, 'needs') && !isHex(e.hex)).length,
    };
  }, [entries, q, fam, medium, lineKey, tag, needs]);

  const grouped = useMemo(() => {
    const g = new Map<string, StashEntry[]>();
    // a color in several of my sets shows once: under the picked set, else its first set
    const setOf = (e: StashEntry) => (lineKey && setsOf(e).includes(lineKey) ? lineKey : setsOf(e)[0]) || 'Other';
    const keyOf = (e: StashEntry) => (view.group === 'set' ? setOf(e) : isHex(e.hex) ? e.family ?? 'unsorted' : 'needs');
    for (const e of shown) {
      const k = keyOf(e);
      if (!g.has(k)) g.set(k, []);
      g.get(k)!.push(e);
    }
    if (view.group === 'set') return [...g.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    const order = [...FAMILIES.map((f) => f[0] as string), 'unsorted', 'needs'];
    return [...g.entries()].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]));
  }, [shown, view.group, lineKey]);

  const targetHex = normalizeHex(target);
  const active = [
    fam && familyLabel(fam),
    medium && (MEDIA.find(([m]) => m === medium)?.[1] ?? medium),
    lineKey,
    tag && `#${tag}`,
    needs && 'Needs a swatch',
  ].filter(Boolean) as string[];
  const clearFilters = () => { setFam(null); setMedium(null); setLineKey(null); setTag(null); setNeeds(false); };

  return (
    <>
      <PageHead eyebrow="Supplies" title="My stash" corner={<>
        <button className="btn small" onClick={() => setAdding(true)}><Plus size={15} /> Add</button>
        <Link href="/catalog" className="btn small">Sets</Link>
      </>} />
      <main className="wrap">
        {loading && !data && <Loading />}
        {error && <ErrorNote error={error} />}

        {data && entries.length === 0 && (
          <section className="card empty">
            <Flower hex="#ffe2aa" size={90} face tilt="empty" />
            <h2>Your stash is empty</h2>
            <Link href="/catalog" className="btn primary">Choose my sets</Link>
          </section>
        )}

        {entries.length > 0 && (
          <section className="card grid gap-3">
            <h2>Look up a code</h2>
            <CodePad idx={codeIdx} lean addLabel="Open" addedKeys={NONE} onAdd={(h) => setOpen(h.entry)} />
            <details className="sw-fold" open={!!target || undefined}>
              <summary className="filter inline-flex cursor-pointer list-none items-center gap-1"><Pipette size={14} /> Match a color <ChevronDown size={14} className="sw-fold-arrow" /></summary>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <input className="input max-w-[200px]" placeholder="#c8a48f" value={target} onChange={(e) => setTarget(e.target.value)} spellCheck={false} autoCapitalize="off" style={{ fontFamily: 'var(--font-display)', fontSize: '1.2rem' }} />
                <label className="btn small">
                  <input type="color" value={targetHex ?? '#cdbcff'} onChange={(e) => setTarget(e.target.value)} style={{ width: 28, height: 24, border: 0, padding: 0, background: 'none' }} /> Pick
                </label>
                {target && <button className="btn small ghost" onClick={() => setTarget('')}>Clear</button>}
              </div>
              {targetHex && (
                <div className="mt-4 grid gap-3">
                  <div className="flex items-center gap-3"><Flower hex={targetHex} size={56} face /><span className="chip"><b>LOOKING FOR</b>{targetHex}</span></div>
                  <MatchesByMedium index={index} hex={targetHex} onOpen={setOpen} />
                  <Legend />
                </div>
              )}
            </details>
          </section>
        )}

        {entries.length > 0 && (
          <section className="card">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <h2>Swatch book</h2>
              <span className="flex items-center gap-2">
                <span className="sub">{shown.length} of {entries.length}</span>
                <button className="btn small" aria-pressed={picking} onClick={() => { setPicking(!picking); setPicked([]); }}>
                  {picking ? <><X size={15} /> Done</> : <><Check size={15} /> Select</>}
                </button>
              </span>
            </div>
            {picking && (
              <div className="sticky top-2 z-10 mb-3 flex flex-wrap items-center gap-2 rounded-2xl p-2" style={{ border: '2px solid var(--ink)', background: 'var(--lav-soft)' }}>
                {picked.length ? (
                  <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
                    {picked.map((k) => <Flower key={k} hex={byKey.get(k)?.hex ?? null} size={24} stroke={2} />)}
                    <b className="ml-1 font-[family-name:var(--font-display)]">{picked.length} picked</b>
                  </span>
                ) : <span className="sub min-w-0 flex-1 text-sm">Tap colors to pick them for a palette.</span>}
                {picked.length > 0 && <button className="btn small ghost" onClick={() => setPicked([])}>Clear</button>}
                <Link className={`btn small primary${picked.length ? '' : ' pointer-events-none opacity-50'}`} aria-disabled={!picked.length}
                  href={`/palettes/new?keys=${picked.map(encodeURIComponent).join(',')}`}><PaletteIcon size={15} /> Make a palette</Link>
              </div>
            )}
            <div className="grid gap-2.5">
              <label className="relative block max-w-[360px]">
                <Search size={18} className="absolute top-1/2 left-3 -translate-y-1/2 opacity-60" />
                <input type="search" className="input" style={{ paddingLeft: 36, borderRadius: 999 }} placeholder="Find a code, name or tag" value={q} onChange={(e) => setQ(e.target.value)} />
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <button className="filter inline-flex items-center gap-1" aria-expanded={showFilters} aria-pressed={showFilters} onClick={() => setShowFilters(!showFilters)}>
                  <SlidersHorizontal size={15} /> Filters{active.length > 0 && ` (${active.length})`}
                  <ChevronDown size={15} style={{ transform: showFilters ? 'rotate(180deg)' : undefined, transition: 'transform .15s' }} />
                </button>
                {!showFilters && active.length > 0 && (
                  <>
                    <span className="sub min-w-0 truncate text-xs">{active.join(' · ')}</span>
                    <button className="btn small ghost" onClick={clearFilters}>Clear</button>
                  </>
                )}
              </div>
              {showFilters && (<>
              <div className="scroll-x">
                <button className="filter" aria-pressed={!fam} onClick={() => setFam(null)}>All colors</button>
                {fams.map(([f, l]) => (
                  <button key={f} className="filter" aria-pressed={fam === f} onClick={() => setFam(fam === f ? null : f)}>{l}</button>
                ))}
              </div>
              {mediaRow && (
                <div className="scroll-x">
                  <button className="filter" aria-pressed={!medium} onClick={() => setMedium(null)}>All media</button>
                  {media.map(([m, l]) => <button key={m} className="filter inline-flex items-center gap-1" aria-pressed={medium === m} onClick={() => setMedium(medium === m ? null : m)}><MediumIcon medium={m} size={16} title={false} />{l}</button>)}
                </div>
              )}
              {linesRow && (
                <div className="scroll-x">
                  <button className="filter" aria-pressed={!lineKey} onClick={() => setLineKey(null)}>All sets</button>
                  {lines.map((l) => <button key={l} className="filter" aria-pressed={lineKey === l} onClick={() => setLineKey(lineKey === l ? null : l)}>{l}</button>)}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="sub text-xs">Show:</span>
                <button className="filter" aria-pressed={view.icon} onClick={() => setViewOpt({ icon: !view.icon })}>Medium icon</button>
                <button className="filter" aria-pressed={view.set} onClick={() => setViewOpt({ set: !view.set })}>Set name</button>
                <span className="sub ml-2 text-xs">Group by:</span>
                <button className="filter" aria-pressed={view.group === 'family'} onClick={() => setViewOpt({ group: 'family' })}>Color</button>
                <button className="filter" aria-pressed={view.group === 'set'} onClick={() => setViewOpt({ group: 'set' })}>Set</button>
              </div>
              {(tags.length > 0 || needCount > 0 || needs) && (
                <div className="scroll-x">
                  {(needCount > 0 || needs) && <button className="filter" aria-pressed={needs} onClick={() => setNeeds(!needs)}>Needs a swatch ({needCount})</button>}
                  {tags.map((t) => <button key={t} className="filter" aria-pressed={tag === t} onClick={() => setTag(tag === t ? null : t)}>#{t}</button>)}
                </div>
              )}
              </>)}
            </div>

            {grouped.map(([k, list]) => (
              <div key={k} className="mt-5">
                <h3 className="text-[1.45rem]">
                  {view.group === 'set' ? k : k === 'needs' ? 'Needs a swatch' : familyLabel(k)} <small className="sub font-[family-name:var(--font-body)] text-xs">{list.length}</small>
                </h3>
                <div className="swatch-grid mt-2">
                  {list.map((e) => (
                    <button key={e.key} className="swatch-btn" onClick={() => tapSwatch(e)} title={`${e.label}${e.name ? ' · ' + e.name : ''}`}
                      aria-pressed={picking ? picked.includes(e.key) : undefined} disabled={picking && !isHex(e.hex)}
                      style={picking && picked.includes(e.key) ? { background: 'var(--lav-soft)', outline: '2.5px solid var(--ink)', borderRadius: 16 } : undefined}>
                      <span className="relative">
                        {picking && picked.includes(e.key) && <span className="shade-check" style={{ top: -4, left: -4, right: 'auto', zIndex: 1, fontSize: 10, fontWeight: 800, lineHeight: 1 }}>{picked.indexOf(e.key) + 1}</span>}
                        <Flower hex={e.hex} size={46} stroke={2.5} tilt={e.key} />
                        {view.icon && <span className="absolute -right-1.5 -bottom-1"><MediumIcon medium={e.medium} size={19} /></span>}
                      </span>
                      <b>{e.code || '—'}</b>
                      {view.set && view.group !== 'set' && <small style={{ fontWeight: 600 }}>{e.line || e.brand}</small>}
                      <small>{e.name || e.brandFamily || (view.set ? '' : e.line)}</small>
                    </button>
                  ))}
                </div>
              </div>
            ))}
            {shown.length === 0 && <p className="empty">No swatches match those filters.</p>}
          </section>
        )}
      </main>

      {open && (
        <SwatchSheet
          key={open.key}
          entry={open}
          index={index}
          allTags={allTags}
          onClose={() => setOpen(null)}
          onOpen={setOpen}
          onSaved={() => { setOpen(null); reload(); }}
        />
      )}
      {adding && <AddSupplySheet allTags={allTags} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); reload(); }} />}
    </>
  );
}
