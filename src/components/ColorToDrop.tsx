'use client';
// "Color to drop" in the planner: pick which supplies to plan with (some sets, or everything),
// and a palette whose colors sit in a quick-pick box, each turned into the closest marker
// from the chosen supplies. My saved blends sit in a box too: a blend drops as a group of colors,
// and chips under it pick which of its colors the next areas use.
import { useEffect, useMemo, useState } from 'react';
import { hexToLab, isHex } from '@/lib/color';
import { mediumLabel, type StashEntry } from '@/lib/data';
import { indexEntries, nearest } from '@/lib/match';
import { loadPalettes } from '@/lib/palettes';
import { loadBlends } from '@/lib/library/blends';
import { loadPatterns } from '@/lib/library/patterns';
import { blendCss, blendHex, isUsed, toggleUse, PATTERN_SCALES, type PinBlend } from '@/lib/pinBlend';
import { patternSwatch } from '@/lib/templates/draw';
import { photoUrl } from '@/lib/library/patterns';
import { supabase } from '@/lib/supabase';
import { Search, X } from 'lucide-react';
import { Flower } from './Flower';
import { MultiPicker, Picker, type PickerOption } from './Picker';
import { setsOf } from './SetChooser';
import { useAsync, useToast } from './ui';
import dynamic from 'next/dynamic';

const QuickAdd = dynamic(() => import('./library/QuickAdd'), { ssr: false });

/** blend: a blend from my library (hex is then its lightest color in use, label its name) */
export interface DropBrush { hex: string; label: string; sub?: string; blend?: PinBlend }

/** the supply sets to plan with, remembered per page (new pages start with the last ones used) */
const SET_KEY = 'cg-drop-set';
const readSets = (projectId: string): string[] => {
  try {
    const raw = localStorage.getItem(`${SET_KEY}:${projectId}`) ?? localStorage.getItem(SET_KEY) ?? '';
    if (raw.startsWith('[')) return (JSON.parse(raw) as unknown[]).filter((x): x is string => typeof x === 'string');
    return raw ? [raw] : []; // older pages saved a single set name
  } catch { return []; }
};
const ALL_CAP = 300; // "All my supplies" can be 1000+ flowers: show this many and let search narrow it

export function ColorToDrop({ projectId, paletteId, entries, brush, onPick, onPaletteChange, usedBlendIds = [] }: {
  projectId: string;
  /** blends already filled on this page */
  usedBlendIds?: string[];
  paletteId: string | null;
  entries: StashEntry[];
  brush: DropBrush | null;
  onPick: (b: DropBrush) => void;
  /** after the page's palette is changed here (so the rest of the page can reload it) */
  onPaletteChange?: () => void;
}) {
  const toast = useToast();
  // read straight from localStorage: the planner only renders this after its data loads in the browser
  const [picked, setPicked] = useState(() => readSets(projectId));
  const [pal, setPal] = useState(paletteId ?? '');
  useEffect(() => setPal(paletteId ?? ''), [paletteId]);
  const [q, setQ] = useState('');
  const palettes = useAsync(() => loadPalettes());
  // my blends (none if the Blends library isn't set up yet), each as a blend a pin can carry: light end
  // first (a blend saved dark to light is turned round), since a fill runs light to dark
  const blendRows = useAsync(() => loadBlends().catch(() => []));
  const blends = useMemo(() => (blendRows.data ?? []).map((b): PinBlend => {
    const colors = b.colors.filter((c) => !!c && isHex(c.hex)).map((c) => ({ code: c!.code, hex: c!.hex.toLowerCase(), name: c!.name, key: c!.key }));
    if (colors.length > 1 && hexToLab(colors[0].hex)[0] < hexToLab(colors[colors.length - 1].hex)[0]) colors.reverse();
    return { id: b.id, name: b.name, aim: null, colors };
  }).filter((b) => b.colors.length > 0), [blendRows.data]);
  // a blend just made with "+" is picked right away
  const [newBlend, setNewBlend] = useState<string | null>(null);
  useEffect(() => {
    const b = newBlend && blends.find((x) => x.id === newBlend);
    if (b) { setNewBlend(null); keep(b.id!); onPick({ hex: blendHex(b), label: b.name, blend: b }); }
  }, [newBlend, blends, onPick]);
  // the page's blends: the ones filled on it plus the ones picked for it here (kept per page in this browser)
  const pageKey = `cg-page-blends-${projectId}`;
  const [kept, setKept] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(pageKey) || '[]'); } catch { return []; } });
  const keep = (id: string) => setKept((l) => { if (l.includes(id)) return l; const n = [...l, id]; try { localStorage.setItem(pageKey, JSON.stringify(n)); } catch {} return n; });
  const unkeep = (id: string) => setKept((l) => { const n = l.filter((x) => x !== id); try { localStorage.setItem(pageKey, JSON.stringify(n)); } catch {} return n; });
  const pageBlends = useMemo(() => blends.filter((b) => kept.includes(b.id!) || usedBlendIds.includes(b.id!)), [blends, kept, usedBlendIds]);
  const [findOpen, setFindOpen] = useState(false);
  const [bq, setBq] = useState('');
  const foundBlends = useMemo(() => {
    const t = bq.trim().toLowerCase();
    return blends.filter((b) => !pageBlends.includes(b) && (!t || b.name.toLowerCase().includes(t) || b.colors.some((c) => (c.code || '').toLowerCase().startsWith(t) || (c.name || '').toLowerCase().includes(t))));
  }, [blends, pageBlends, bq]);
  // which colors of each blend I last chose, so picking a blend again keeps them
  const [uses, setUses] = useState<Record<string, number[] | undefined>>({});
  function pickBlend(b: PinBlend) {
    const use = b.id ? uses[b.id] : undefined;
    const nb = use?.every((i) => i < b.colors.length) ? { ...b, use } : b;
    onPick({ hex: blendHex(nb), label: nb.name, blend: nb });
  }
  function toggleColor(i: number) {
    if (!brush?.blend) return;
    const nb = toggleUse(brush.blend, i);
    if (nb.id) setUses((u) => ({ ...u, [nb.id!]: nb.use }));
    onPick({ ...brush, hex: blendHex(nb), blend: nb });
  }

  const sets = useMemo(() => {
    const by = new Map<string, { medium: string; n: number }>();
    for (const e of entries) {
      for (const k of setsOf(e)) {
        const s = by.get(k);
        if (s) s.n++; else by.set(k, { medium: e.medium, n: 1 });
      }
    }
    return by;
  }, [entries]);
  // remembered sets I no longer own drop out; none left means everything
  const chosenSets = useMemo(() => picked.filter((k) => sets.has(k)), [picked, sets]);
  const chosen = chosenSets.join(' + ');
  const setOptions: PickerOption[] = useMemo(
    () => [...sets].map(([k, s]) => ({ value: k, label: k, group: mediumLabel(s.medium), hint: `${s.n} colors` }))
      .sort((a, b) => (a.group ?? '').localeCompare(b.group ?? '') || a.label.localeCompare(b.label)),
    [sets],
  );
  function pickSets(v: string[]) {
    setPicked(v);
    try { const s = JSON.stringify(v); localStorage.setItem(`${SET_KEY}:${projectId}`, s); localStorage.setItem(SET_KEY, s); } catch {}
  }

  const inSet = useMemo(() => {
    if (!chosenSets.length) return entries;
    const on = new Set(chosenSets);
    return entries.filter((e) => setsOf(e).some((k) => on.has(k)));
  }, [entries, chosenSets]);
  const found = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? inSet.filter((e) => [e.code, e.altCode, e.name, e.brand, e.line, ...e.tags].some((v) => v?.toLowerCase().includes(s))) : inSet;
  }, [inSet, q]);
  const shown = chosen ? found : found.slice(0, ALL_CAP);

  // the palette's colors as markers from the chosen supplies: the exact supply a color was
  // picked from when it's in the set, otherwise the closest one
  const palette = palettes.data?.find((p) => p.id === pal) ?? null;
  const toBrushes = useMemo(() => {
    const idx = indexEntries(inSet);
    const byKey = new Map(inSet.map((e) => [e.key, e]));
    return (cols: { hex: string; label: string | null; key: string | null }[]) => {
      const out = new Map<string, DropBrush & { from: string; far: boolean }>();
      for (const c of cols) {
        if (!isHex(c.hex)) continue;
        const exact = c.key ? byKey.get(c.key) : undefined;
        const best = exact ? { e: exact, de: 0 } : nearest(idx, c.hex, 1)[0];
        const b = best
          ? { hex: best.e.hex!, label: best.e.code || best.e.name, sub: best.e.line, from: c.hex, far: best.de >= 8 }
          : { hex: c.hex, label: c.label || c.hex, from: c.hex, far: false };
        if (!out.has(b.label + b.hex)) out.set(b.label + b.hex, b);
      }
      return [...out.values()];
    };
  }, [inSet]);
  const paletteBrushes = useMemo(() => (palette ? toBrushes(palette.palette_colors.map((c) => ({ hex: c.hex, label: c.label, key: c.source_key }))) : []), [palette, toBrushes]);

  // a pattern from my library: its colors sit in a quick-pick box too (remembered per page on this device)
  const patterns = useAsync(() => loadPatterns().catch(() => []));
  const PAT_KEY = `cg-drop-pattern:${projectId}`;
  const [pat, setPat] = useState(() => { try { return localStorage.getItem(PAT_KEY) ?? ''; } catch { return ''; } });
  function pickPattern(id: string) { setPat(id); try { if (id) localStorage.setItem(PAT_KEY, id); else localStorage.removeItem(PAT_KEY); } catch {} }
  const pattern = patterns.data?.find((p) => p.id === pat) ?? null;
  const [, bump] = useState(0);
  const patPhoto = pattern && !pattern.spec ? photoUrl(pattern.image_path, () => bump((n) => n + 1)) : null;
  /** fill with the pattern itself (its colors are the legend's) */
  function pickPatternFill(scale = brush?.blend?.pattern?.scale ?? 1) {
    if (!pattern) return;
    const colors = pattern.colors.filter((c) => isHex(c.hex)).map((c) => ({ code: c.code, hex: c.hex.toLowerCase(), name: c.name, key: c.key ?? null }));
    const b: PinBlend = { id: pattern.id, name: pattern.name, aim: null, colors: colors.length ? colors : [{ code: '', hex: '#ffffff', name: '', key: null }], pattern: { spec: pattern.spec, image_path: pattern.image_path, scale } };
    onPick({ hex: blendHex(b), label: b.name, blend: b });
  }
  const patOn = !!pattern && brush?.blend?.pattern && brush.blend.id === pattern.id;
  const patternBrushes = useMemo(() => (pattern ? toBrushes(pattern.colors.map((c) => ({ hex: c.hex, label: c.code || c.name, key: c.key ?? null }))) : []), [pattern, toBrushes]);

  async function pickPalette(id: string) {
    setPal(id);
    const { error } = await supabase().from('projects').update({ palette_id: id || null }).eq('id', projectId);
    if (error) { toast(error.message); setPal(paletteId ?? ''); return; }
    onPaletteChange?.();
  }

  const isOn = (b: { hex: string | null; label: string }) => !brush?.blend && brush?.hex === b.hex && brush.label === b.label;

  return (
    <section className="card grid gap-2 !p-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[1.4rem]">Colors</h3>
        <QuickAdd pal={pal || undefined} onBlend={(b) => { blendRows.setData((l) => [b, ...(l ?? []).filter((x) => x.id !== b.id)]); setNewBlend(b.id); }} onPattern={(id) => { patterns.reload(); pickPattern(id); }} />
      </div>
      <div className="grid gap-2">
        <div className="label min-w-0"><span>Colors from</span>
          <MultiPicker title="Colors from" none="All my supplies" value={chosenSets} onChange={pickSets} options={setOptions} />
        </div>
        <div className="label min-w-0"><span>Palette</span>
          <Picker title="Palette" none="No palette" value={pal} onChange={pickPalette}
            options={(palettes.data ?? []).map((p) => ({ value: p.id, label: p.name, hint: `${p.palette_colors.length} colors` }))} />
        </div>
        {(patterns.data?.length ?? 0) > 0 && (
          <div className="label min-w-0"><span>Pattern</span>
            <Picker title="Pattern" none="No pattern" value={pat} onChange={pickPattern} threshold={0}
              options={(patterns.data ?? []).map((p) => ({ value: p.id, label: p.name, hint: p.tags.join(' ') || `${p.colors.length} colors` }))} />
          </div>
        )}
      </div>

      {[palette && { k: 'pal', name: palette.name, list: paletteBrushes }, pattern && { k: 'pat', name: pattern.name, list: patternBrushes }].map((box) => box && (
        <div key={box.k} className="grid gap-1 rounded-2xl p-2" style={{ border: '2px solid var(--ink)', background: 'var(--lav-soft)' }}>
          <span className="sub text-xs font-semibold">{box.name}{chosen ? ` · closest in ${chosen}` : ''}</span>
          <div className={box.k === 'pat' ? 'flex items-start gap-2' : ''}>
          {box.k === 'pat' && pattern && (
            <div className="grid shrink-0 justify-items-center gap-1">
              <button className="swatch-btn !p-1" aria-pressed={!!patOn} aria-label="Fill with the pattern" onClick={() => pickPatternFill()}
                style={patOn ? { borderColor: 'var(--ink)', background: 'var(--card)' } : undefined}>
                <span className="block h-[104px] w-[104px] overflow-hidden rounded-xl" style={{ lineHeight: 0, border: '2px solid var(--ink)' }}
                  dangerouslySetInnerHTML={{ __html: `<svg viewBox="0 0 120 120" width="104" height="104" xmlns="http://www.w3.org/2000/svg">${patternSwatch(pattern.spec, patPhoto, 0.5, 0.5, 119, 119, 0, false, true)}</svg>` }} />
              </button>
              {patOn && (
                <div className="flex gap-0.5">
                  {PATTERN_SCALES.map((k) => (
                    <button key={k} className="filter !px-1.5 !py-0 text-xs" aria-pressed={brush!.blend!.pattern!.scale === k} onClick={() => pickPatternFill(k)}>{k}×</button>
                  ))}
                </div>
              )}
            </div>
          )}
          {box.list.length ? (
            <div className="flex min-w-0 flex-wrap gap-0.5">
              {box.list.map((b) => (
                <button key={b.label + b.hex} className="swatch-btn relative" aria-pressed={isOn(b)}
                  title={b.far ? `The color ${b.from} isn't close to anything in ${chosen || 'your supplies'}; ${b.label} is the nearest` : b.sub}
                  style={isOn(b) ? { borderColor: 'var(--ink)', background: 'var(--card)' } : undefined}
                  onClick={() => onPick({ hex: b.hex, label: b.label, sub: b.sub })}>
                  <Flower hex={b.hex} size={38} stroke={2.5} />
                  <b className="!text-[.9rem]">{b.label}</b>
                  {b.far && <span className="absolute top-1 right-1 h-2.5 w-2.5 rounded-full" style={{ background: b.from, border: '1.5px solid var(--ink)' }} />}
                </button>
              ))}
            </div>
          ) : <p className="sub text-sm">No colors</p>}
          </div>
        </div>
      ))}

      {blends.length > 0 && (
        <div className="grid gap-1 rounded-2xl p-2" style={{ border: '2px solid var(--ink)', background: 'var(--lav-soft)' }}>
          <span className="sub text-xs font-semibold">Blends</span>
          {!pageBlends.length && <p className="sub text-sm">No blends selected</p>}
          <div className="grid max-h-[30dvh] grid-cols-2 gap-1 overflow-auto">
            {pageBlends.map((b) => {
              const on = !!b.id && brush?.blend?.id === b.id;
              return (
                <button key={b.id} className="swatch-btn relative !justify-items-stretch !gap-1 !px-1.5" aria-pressed={on}
                  title={b.colors.map((c) => c.code || c.name).join(' → ')}
                  style={on ? { borderColor: 'var(--ink)', background: 'var(--card)' } : undefined}
                  onClick={() => pickBlend(b)}>
                  <span className="block h-4 rounded-full" style={{ background: blendCss(b.colors.map((c) => c.hex)), border: '2px solid var(--ink)' }} />
                  <small className="!text-[.8rem] font-semibold" style={{ color: 'var(--ink)' }}>{b.name}</small>
                  {!usedBlendIds.includes(b.id!) && (
                    <span role="button" tabIndex={0} aria-label={`Remove ${b.name}`} className="absolute top-0.5 right-1 opacity-60"
                      onClick={(e) => { e.stopPropagation(); unkeep(b.id!); }}><X size={13} /></span>
                  )}
                </button>
              );
            })}
          </div>
          <button type="button" className="filter justify-self-start" aria-expanded={findOpen} onClick={() => setFindOpen(!findOpen)}>
            <Search size={14} /> Find a blend
          </button>
          {findOpen && (
            <div className="grid gap-1">
              <input className="input" type="search" placeholder="Blend name or code" value={bq} onChange={(e) => setBq(e.target.value)} />
              <div className="grid max-h-[30dvh] grid-cols-2 gap-1 overflow-auto">
                {foundBlends.map((b) => (
                  <button key={b.id} className="swatch-btn !justify-items-stretch !gap-1 !px-1.5" title={b.colors.map((c) => c.code || c.name).join(' → ')}
                    onClick={() => { keep(b.id!); pickBlend(b); setBq(''); setFindOpen(false); }}>
                    <span className="block h-4 rounded-full" style={{ background: blendCss(b.colors.map((c) => c.hex)), border: '2px solid var(--ink)' }} />
                    <small className="!text-[.8rem] font-semibold" style={{ color: 'var(--ink)' }}>{b.name}</small>
                  </button>
                ))}
                {!foundBlends.length && <p className="sub col-span-2 text-sm">No blends</p>}
              </div>
            </div>
          )}
          {brush?.blend && !brush.blend.pattern && (
            <div className="grid gap-1 border-t-2 pt-1.5" style={{ borderColor: 'var(--ink)' }}>
              <span className="sub text-xs"><b>{brush.blend.name}</b>: tap a color to leave it out of the next areas you fill.</span>
              <div className="flex flex-wrap gap-1">
                {brush.blend.colors.map((c, i) => (
                  <button key={i} className="filter !px-2 !py-0.5" aria-pressed={isUsed(brush.blend!, i)} onClick={() => toggleColor(i)} title={c.name}>
                    <span className="mr-1 inline-block h-3 w-3 rounded-full align-[-1px]" style={{ background: c.hex, border: '1.5px solid var(--ink)', opacity: isUsed(brush.blend!, i) ? 1 : 0.35 }} />
                    {c.code || c.name}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <input className="input" type="search" placeholder="Search code, name, tag" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="grid max-h-[50dvh] grid-cols-4 gap-1 overflow-auto">
        {shown.map((e) => (
          <button key={e.key} className="swatch-btn" aria-pressed={isOn({ hex: e.hex, label: e.code || e.name })}
            style={isOn({ hex: e.hex, label: e.code || e.name }) ? { borderColor: 'var(--ink)', background: 'var(--lav-soft)' } : undefined}
            onClick={() => onPick({ hex: e.hex!, label: e.code || e.name, sub: e.line })}>
            <Flower hex={e.hex} size={34} stroke={2.5} tilt={e.key} />
            <b className="!text-[.9rem]">{e.code}</b>
          </button>
        ))}
      </div>
      {!shown.length && <p className="sub text-sm">{q ? `Nothing matches “${q}”${chosen ? ` in ${chosen}` : ''}.` : 'No colors here yet.'}</p>}
      {shown.length < found.length && <p className="sub text-xs">Showing {shown.length} of {found.length}. Search, or pick sets above.</p>}
    </section>
  );
}
