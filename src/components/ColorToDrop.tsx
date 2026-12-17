'use client';
// "Colors" in the planner. At the top: which supplies to plan with (some sets, or everything); all
// that's under it follows those sets. One search finds colors (four to a row, only as many rows as it
// matches) and, under them, palettes, blends and inspiration. A palette's colors (and a pattern's) sit in
// a quick-pick box, each turned into the closest marker from the chosen sets. The page's blends sit in a
// box with their own search ("Find a blend": a marker code, a blend name or a tag) and a button to make a
// new one; with sets chosen, a blend's colors become the closest markers in those sets too. Chips under
// the picked blend choose which of its colors the next areas use.
import { useEffect, useMemo, useRef, useState } from 'react';
import { hexToLab, isHex } from '@/lib/color';
import { mediumLabel, type StashEntry } from '@/lib/data';
import { indexEntries, nearest } from '@/lib/match';
import { groupColors, loadPalettes } from '@/lib/palettes';
import { loadBlends, type Blend } from '@/lib/library/blends';
import { loadPatterns } from '@/lib/library/patterns';
import { blendCss, blendHex, isUsed, toggleUse, PATTERN_SCALES, type BlendColor, type PinBlend } from '@/lib/pinBlend';
import { patternSwatch } from '@/lib/templates/draw';
import { photoUrl } from '@/lib/library/patterns';
import { loadTagIndex, searchAll, type TagIndex } from '@/lib/tags';
import { supabase } from '@/lib/supabase';
import { Plus, Search, X } from 'lucide-react';
import { Flower } from './Flower';
import { Dots, MultiPicker, Picker, type PickerOption } from './Picker';
import { SearchBox } from './SearchBox';
import { setsOf } from './SetChooser';
import { Thumb } from './Thumb';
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
const IDLE_COLORS = 12; // 3 rows before anything is searched
const FOUND_COLORS = 24; // 6 rows of matches, then "Show all"
const BLENDS_SHOWN = 4; // 2 rows of 2, then "N more"
/** a code as typed or printed, without spaces, dots or dashes ("YR 01" = "yr01") */
const tight = (s: string | null | undefined) => (s ?? '').toLowerCase().replace(/[\s.-]/g, '');
/** a blend as a pin carries it: light end first (a blend saved dark to light is turned round), since a fill runs light to dark */
function asPinBlend(id: string, name: string, cols: ({ hex: string; code?: string | null; name?: string | null; key?: string | null } | null)[] | null | undefined): PinBlend {
  const colors: BlendColor[] = (cols ?? []).filter((c): c is NonNullable<typeof c> => !!c && isHex(c.hex))
    .map((c) => ({ code: c.code ?? '', hex: c.hex.toLowerCase(), name: c.name ?? '', key: c.key ?? null }));
  if (colors.length > 1 && hexToLab(colors[0].hex)[0] < hexToLab(colors[colors.length - 1].hex)[0]) colors.reverse();
  return { id, name, aim: null, colors };
}

export function ColorToDrop({ projectId, paletteId, entries, brush, onPick, onPaletteChange, onInspiration, usedBlendIds = [] }: {
  projectId: string;
  /** blends already filled on this page */
  usedBlendIds?: string[];
  paletteId: string | null;
  entries: StashEntry[];
  brush: DropBrush | null;
  onPick: (b: DropBrush) => void;
  /** after the page's palette is changed here (so the rest of the page can reload it) */
  onPaletteChange?: () => void;
  /** inspiration found by the search, tapped: add it to this page */
  onInspiration?: (id: string) => void;
}) {
  const toast = useToast();
  // read straight from localStorage: the planner only renders this after its data loads in the browser
  const [picked, setPicked] = useState(() => readSets(projectId));
  const [pal, setPal] = useState(paletteId ?? '');
  useEffect(() => setPal(paletteId ?? ''), [paletteId]);
  const palettes = useAsync(() => loadPalettes());

  /* ---------- the supplies to plan with ---------- */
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

  // a color turned into a marker from the chosen supplies: the exact supply it was picked from when
  // it's in them, otherwise the closest one
  const closest = useMemo(() => {
    const idx = indexEntries(inSet);
    const byKey = new Map(inSet.map((e) => [e.key, e]));
    return (hex: string, key: string | null) => {
      const exact = key ? byKey.get(key) : undefined;
      if (exact?.hex) return { e: exact, de: 0 };
      return nearest(idx, hex, 1)[0] ?? null;
    };
  }, [inSet]);

  /* ---------- the search: colors, then palettes, blends and inspiration ---------- */
  const [q, setQ] = useState('');
  const [allColors, setAllColors] = useState(false);
  const [idx, setIdx] = useState<TagIndex | null>(null);
  const [idxLoading, setIdxLoading] = useState(false);
  function typeQ(v: string) {
    setQ(v);
    setAllColors(false);
    if (!idx && !idxLoading && v.trim()) { setIdxLoading(true); loadTagIndex().then(setIdx).catch(() => {}).finally(() => setIdxLoading(false)); }
  }
  // exact code first, then codes starting with it, then names, tags, families…
  const found = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return inSet;
    const qt = tight(s);
    const words = s.split(/\s+/).map((w) => w.replace(/^#/, '')).filter(Boolean);
    const exact: StashEntry[] = [], start: StashEntry[] = [], rest: StashEntry[] = [];
    for (const e of inSet) {
      const codes = [e.code, e.altCode, ...(e.altCodes ?? [])].map(tight).filter(Boolean);
      if (qt && codes.includes(qt)) exact.push(e);
      else if (qt && codes.some((c) => c.startsWith(qt))) start.push(e);
      else if (words.every((w) => [e.code, e.altCode, e.name, e.brand, e.line, e.family, ...e.tags].some((v) => v?.toLowerCase().includes(w)))) rest.push(e);
    }
    return [...exact, ...start, ...rest];
  }, [inSet, q]);
  const colorCap = allColors ? (chosen || q.trim() ? found.length : ALL_CAP) : q.trim() ? FOUND_COLORS : IDLE_COLORS;
  const shown = found.slice(0, colorCap);
  const hit = useMemo(() => (idx && q.trim() ? searchAll(idx, q) : null), [idx, q]);
  const alsoBlends = hit?.blends.slice(0, 6) ?? [];
  const alsoPalettes = hit?.palettes.slice(0, 6) ?? [];
  const alsoInspiration = (onInspiration && hit?.inspiration.slice(0, 8)) || [];

  /* ---------- palette and pattern ---------- */
  const palette = palettes.data?.find((p) => p.id === pal) ?? null;
  const toBrushes = useMemo(() => (cols: { hex: string; label: string | null; key: string | null }[]) => {
    const out = new Map<string, DropBrush & { from: string; far: boolean }>();
    for (const c of cols) {
      if (!isHex(c.hex)) continue;
      const best = closest(c.hex, c.key);
      const b = best
        ? { hex: best.e.hex!, label: best.e.code || best.e.name, sub: best.e.line, from: c.hex, far: best.de >= 8 }
        : { hex: c.hex, label: c.label || c.hex, from: c.hex, far: false };
      if (!out.has(b.label + b.hex)) out.set(b.label + b.hex, b);
    }
    return [...out.values()];
  }, [closest]);
  const paletteBrushes = useMemo(() => (palette ? toBrushes(palette.palette_colors.map((c) => ({ hex: c.hex, label: c.label, key: c.source_key }))) : []), [palette, toBrushes]);
  async function pickPalette(id: string) {
    setPal(id);
    const { error } = await supabase().from('projects').update({ palette_id: id || null }).eq('id', projectId);
    if (error) { toast(error.message); setPal(paletteId ?? ''); return false; }
    onPaletteChange?.();
    return true;
  }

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

  /* ---------- blends ---------- */
  // my blends (none if the Blends library isn't set up yet), each as a blend a pin can carry
  const blendRows = useAsync(() => loadBlends().catch(() => []));
  const blends = useMemo(() => (blendRows.data ?? []).map((b) => asPinBlend(b.id, b.name, b.colors)).filter((b) => b.colors.length > 0), [blendRows.data]);
  const tagsOf = useMemo(() => new Map((blendRows.data ?? []).map((b) => [b.id, b.tags ?? []])), [blendRows.data]);
  // with sets chosen, a blend's colors become the closest markers in them (two landing on the same one count once)
  const inSets = useMemo(() => (b: PinBlend): PinBlend => {
    if (!chosenSets.length) return b;
    const seen = new Set<string>();
    const colors: BlendColor[] = [];
    for (const c of b.colors) {
      const best = closest(c.hex, c.key);
      const n = best ? { code: best.e.code, hex: best.e.hex!.toLowerCase(), name: best.e.name, key: best.e.key } : c;
      if (seen.has(n.code + n.hex)) continue;
      seen.add(n.code + n.hex);
      colors.push(n);
    }
    return { ...b, colors };
  }, [chosenSets.length, closest]);
  // the page's blends: the ones picked for it here (kept per page in this browser, the last picked last)
  // and the ones filled on it; shown last picked first
  const pageKey = `cg-page-blends-${projectId}`;
  const [kept, setKept] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(pageKey) || '[]'); } catch { return []; } });
  const saveKept = (n: string[]) => { try { localStorage.setItem(pageKey, JSON.stringify(n)); } catch {} return n; };
  const keep = (id: string) => setKept((l) => saveKept([...l.filter((x) => x !== id), id]));
  const unkeep = (id: string) => setKept((l) => saveKept(l.filter((x) => x !== id)));
  const pageBlends = useMemo(() => {
    const byId = new Map(blends.map((b) => [b.id!, b]));
    const ids = [...new Set([...[...kept].reverse(), ...usedBlendIds])];
    return ids.flatMap((id) => { const b = byId.get(id); return b ? [inSets(b)] : []; });
  }, [blends, kept, usedBlendIds, inSets]);
  // which colors of each blend I last chose, so picking a blend again keeps them
  const [uses, setUses] = useState<Record<string, number[] | undefined>>({});
  function pickBlend(b: PinBlend) {
    const use = b.id ? uses[b.id] : undefined;
    const nb = use?.every((i) => i < b.colors.length) ? { ...b, use } : b;
    onPick({ hex: blendHex(nb), label: nb.name, blend: nb });
  }
  /** a blend from outside the page's box (search, "Also found", just made): it joins the page's blends and is picked */
  function addBlend(b: PinBlend) { keep(b.id!); pickBlend(inSets(b)); }
  function toggleColor(i: number) {
    if (!brush?.blend) return;
    const nb = toggleUse(brush.blend, i);
    if (nb.id) setUses((u) => ({ ...u, [nb.id!]: nb.use }));
    onPick({ ...brush, hex: blendHex(nb), blend: nb });
  }
  // a blend just made with "+" or "New blend" is picked right away
  const [newBlend, setNewBlend] = useState<string | null>(null);
  useEffect(() => {
    const b = newBlend && blends.find((x) => x.id === newBlend);
    if (b) { setNewBlend(null); addBlend(b); }
  }, [newBlend, blends]);
  const madeBlend = (b: Blend) => {
    blendRows.setData((l) => [b, ...(l ?? []).filter((x) => x.id !== b.id)]);
    setNewBlend(b.id);
  };

  // "Find a blend": a marker code (as saved, or the closest one in the chosen sets), a blend name, a tag
  const [bq, setBq] = useState('');
  const [allBlends, setAllBlends] = useState(false);
  const blendHits = useMemo(() => {
    const s = bq.trim().toLowerCase().replace(/^#/, '');
    if (!s) return null;
    const t = tight(s);
    const out: { b: PinBlend; why: string; rank: number }[] = [];
    for (const raw of blends) {
      const b = inSets(raw);
      const cols = [...raw.colors, ...b.colors];
      const exact = t && cols.find((c) => tight(c.code) === t);
      const start = t.length >= 2 && cols.find((c) => tight(c.code).startsWith(t));
      const named = cols.find((c) => s.length >= 3 && c.name.toLowerCase().includes(s));
      const name = raw.name.toLowerCase();
      const tag = (tagsOf.get(raw.id!) ?? []).find((g) => g.toLowerCase().includes(s));
      const r = exact ? { why: `has ${exact.code}`, rank: 0 }
        : name.startsWith(s) ? { why: '', rank: 0 }
        : name.includes(s) ? { why: '', rank: 1 }
        : start ? { why: `has ${start.code}`, rank: 1 }
        : tag ? { why: `tag: ${tag}`, rank: 2 }
        : named ? { why: `has ${named.code || named.name}`, rank: 2 }
        : null;
      if (r) out.push({ b, ...r });
    }
    return out.sort((x, y) => x.rank - y.rank);
  }, [bq, blends, inSets, tagsOf]);
  const pageIds = new Set(pageBlends.map((b) => b.id));
  const blendList = blendHits ?? pageBlends.map((b) => ({ b, why: '' }));
  const blendShown = allBlends ? blendList : blendList.slice(0, BLENDS_SHOWN);
  const blendMore = blendList.length - BLENDS_SHOWN;

  const isOn = (b: { hex: string | null; label: string }) => !brush?.blend && brush?.hex === b.hex && brush.label === b.label;

  // long press a blend card: show its codes (a second long press hides them)
  const [codesOf, setCodesOf] = useState<string | null>(null);
  const held = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const press = (id: string) => ({
    onPointerDown: () => { held.current = false; clearTimeout(timer.current); timer.current = setTimeout(() => { held.current = true; setCodesOf((c) => (c === id ? null : id)); }, 450); },
    onPointerUp: () => clearTimeout(timer.current),
    onPointerLeave: () => clearTimeout(timer.current),
    onPointerCancel: () => clearTimeout(timer.current),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  });

  return (
    <section className="card grid gap-2 !p-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[1.4rem]">Colors</h3>
        <QuickAdd pal={pal || undefined} onBlend={madeBlend} onPattern={(id) => { patterns.reload(); pickPattern(id); }} />
      </div>
      <div className="label min-w-0"><span>Colors from</span>
        <MultiPicker title="Colors from" none="All my supplies" value={chosenSets} onChange={pickSets} options={setOptions} />
      </div>

      {/* the search, with its colors right under it */}
      <div className="grid gap-2 rounded-2xl p-3" style={{ border: '2px solid var(--ink)' }}>
        <SearchBox value={q} onChange={typeQ} placeholder="Code, name, mood or tag…" />
        {q.trim() && found.length > 0 && <span className="sub text-xs">{found.length} in {chosen || 'your supplies'}</span>}
        {shown.length > 0 && (
          <div className="grid grid-cols-4 gap-1">
            {shown.map((e) => (
              <button key={e.key} className="swatch-btn" aria-pressed={isOn({ hex: e.hex, label: e.code || e.name })} title={e.name}
                style={isOn({ hex: e.hex, label: e.code || e.name }) ? { borderColor: 'var(--ink)', background: 'var(--lav-soft)' } : undefined}
                onClick={() => onPick({ hex: e.hex!, label: e.code || e.name, sub: e.line })}>
                <Flower hex={e.hex} size={34} stroke={2.5} tilt={e.key} />
                <b className="!text-[.9rem]">{e.code || e.name}</b>
              </button>
            ))}
          </div>
        )}
        {!found.length && <p className="sub text-sm">{q.trim() ? `No colors match “${q.trim()}”${chosen ? ` in ${chosen}` : ''}.` : 'No colors here yet.'}</p>}
        {found.length > (q.trim() ? FOUND_COLORS : IDLE_COLORS) && (
          <button type="button" className="sub justify-self-center text-sm underline" onClick={() => setAllColors(!allColors)}>
            {allColors ? 'Show fewer' : `Show all ${found.length}`}
          </button>
        )}
        {allColors && shown.length < found.length && <p className="sub text-xs">Showing {shown.length} of {found.length}. Search, or pick sets above.</p>}
        {q.trim() && idxLoading && !idx && <p className="sub text-xs">Looking for palettes and blends…</p>}
        {(alsoBlends.length > 0 || alsoPalettes.length > 0 || alsoInspiration.length > 0) && (
          <div className="flex flex-wrap items-center gap-1">
            <span className="sub text-xs">Also found:</span>
            {alsoBlends.map((tb) => {
              const b = blends.find((x) => x.id === tb.id) ?? asPinBlend(tb.id, tb.name, tb.colors);
              return b.colors.length ? (
                <button key={'b' + tb.id} type="button" className="filter flex items-center gap-1" onClick={() => addBlend(b)} title="Use this blend">
                  <span className="inline-block h-3 w-6 rounded-full" style={{ background: blendCss(b.colors.map((c) => c.hex)), border: '1.5px solid var(--ink)' }} />
                  {tb.name}
                </button>
              ) : null;
            })}
            {alsoPalettes.map((p) => (
              <button key={'p' + p.id} type="button" className="filter flex items-center gap-1" aria-pressed={pal === p.id} title="Use as this page's palette"
                onClick={async () => { if (await pickPalette(p.id)) toast('Palette set'); }}>
                <span className="flex h-3 w-6 overflow-hidden rounded-full" style={{ border: '1.5px solid var(--ink)' }}>{p.palette_colors.slice(0, 6).map((c) => <i key={c.id} className="flex-1" style={{ background: c.hex }} />)}</span>
                {p.name}
              </button>
            ))}
            {alsoInspiration.map((it) => (
              <button key={'i' + it.id} type="button" className="w-[40px]" onClick={() => onInspiration?.(it.id)} aria-label="Add to this page" title="Add to this page's inspiration">
                <Thumb path={it.thumb_path ?? it.image_path} ratio="aspect-[3/4]" />
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="grid gap-2">
        <div className="label min-w-0"><span>Palette</span>
          <Picker title="Palette" none="No palette" value={pal} onChange={pickPalette}
            options={(palettes.data ?? []).map((p) => ({ value: p.id, label: p.name, dots: uniq(groupColors(p.palette_colors).flatMap((g) => g.colors.map((c) => c.hex))) }))} />
        </div>
        {(patterns.data?.length ?? 0) > 0 && (
          <div className="label min-w-0"><span>Pattern</span>
            <Picker title="Pattern" none="No pattern" value={pat} onChange={pickPattern} threshold={0}
              options={(patterns.data ?? []).map((p) => ({ value: p.id, label: p.name, hint: p.tags.join(' ') || undefined, dots: uniq(p.colors.map((c) => c.hex)) }))} />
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

      {/* the page's blends, with their own search */}
      <div className="grid gap-2 rounded-2xl p-3" style={{ border: '2px solid var(--ink)', background: 'var(--lav-soft)' }}>
        <div className="flex items-center justify-between gap-2">
          <b className="font-[family-name:var(--font-display)] text-lg leading-none">Blends</b>
          <QuickAdd pal={pal || undefined} onBlend={madeBlend} blendOnly={<><Plus size={14} /> New blend</>} />
        </div>
        {blends.length > 0 && (
          <div className="relative">
            <Search size={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 opacity-60" />
            <input className="input !pl-9 placeholder:text-[.85rem]" type="search" enterKeyHint="search" autoCapitalize="none" autoCorrect="off" spellCheck={false}
              placeholder="Find a blend: code, name, tag" aria-label="Find a blend by marker code, blend name or tag"
              value={bq} onChange={(e) => { setBq(e.target.value); setAllBlends(false); }} />
          </div>
        )}
        {blendShown.length > 0 && (
          <div className="grid grid-cols-2 gap-1">
            {blendShown.map(({ b, why }, i) => {
              const on = !!b.id && brush?.blend?.id === b.id && !brush.blend.pattern;
              const note = [why, blendHits && pageIds.has(b.id) ? 'on page' : ''].filter(Boolean).join(' · ');
              return (
                <button key={b.id} className="swatch-btn relative !justify-items-stretch !gap-1 !px-1.5 select-none [-webkit-touch-callout:none]" aria-pressed={on}
                  title={b.colors.map((c) => c.code || c.name).join(' → ')}
                  style={on ? { borderColor: 'var(--ink)', background: 'var(--card)' } : blendHits ? { background: 'var(--card)' } : undefined}
                  {...press(b.id!)}
                  onClick={() => {
                    if (held.current) { held.current = false; return; }
                    if (blendHits) addBlend(b);
                    // one from under "N more" moves to the front, and the list folds back with it there
                    else if (i >= BLENDS_SHOWN) { keep(b.id!); setAllBlends(false); pickBlend(b); }
                    else pickBlend(b);
                  }}>
                  <span className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                    <small className="min-w-0 !text-[.8rem] font-semibold" style={{ color: 'var(--ink)' }}>{b.name}</small>
                    <Dots hexes={b.colors.map((c) => c.hex)} size={11} />
                  </span>
                  <span className="block h-1.5 rounded-full" style={{ background: blendCss(b.colors.map((c) => c.hex)), border: '1px solid var(--ink)' }} />
                  {codesOf === b.id && <small className="!text-[.72rem]" style={{ color: 'var(--ink)' }}>{b.colors.map((c) => c.code || c.name).join(' · ')}</small>}
                  {note && <small>{note}</small>}
                  {!blendHits && !usedBlendIds.includes(b.id!) && (
                    <span role="button" tabIndex={0} aria-label={`Take ${b.name} off this page`} className="absolute top-0.5 right-1 opacity-60"
                      onClick={(e) => { e.stopPropagation(); unkeep(b.id!); }}><X size={13} /></span>
                  )}
                </button>
              );
            })}
          </div>
        )}
        {!blendShown.length && (
          <p className="sub text-sm">
            {blendHits ? `No blends match “${bq.trim()}”.` : blends.length ? 'None on this page yet. Find one above, or make a new one.' : 'No blends yet. Make one with “New blend”.'}
          </p>
        )}
        {blendMore > 0 && (
          <button type="button" className="sub justify-self-center text-sm underline" onClick={() => setAllBlends(!allBlends)}>
            {allBlends ? 'Show fewer' : `${blendMore} more ${blendHits ? (blendMore === 1 ? 'match' : 'matches') : 'on this page'}`}
          </button>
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
    </section>
  );
}

/** each color once, in order */
const uniq = (hexes: string[]) => [...new Set(hexes.map((h) => h.toLowerCase()))];
