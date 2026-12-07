'use client';
// Palette editor: left = ways to add colors (screenshot, my stash, color picker);
// right = name, tags, the palette itself, reference image and source. Two columns in landscape.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowDown, ArrowUp, Check, Crop, Dices, Hand, ImagePlus, Keyboard, Link2, Lock, LockOpen, Package, Pipette, Search, Sparkles, Trash2, Wand2, X } from 'lucide-react';
import { FAMILIES, isHex } from '@/lib/color';
import { loadStash, sortEntries, type StashEntry } from '@/lib/data';
import { compressImage, dominantColors } from '@/lib/image';
import { savePalette, type DraftColor, type Palette } from '@/lib/palettes';
import { generatePalette, HARMONIES, VIBES, type Harmony, type Vibe } from '@/lib/harmony';
import { indexEntries, nearest } from '@/lib/match';
import { buildCodeIndex, resolveCode, resolveName, type CodeHit } from '@/lib/codes';
import { CodePad } from './CodePad';
import { CropReader } from './CropReader';
import { SetChooser, setsOf, useMatchSets } from './SetChooser';
import { downloadImage, removeImage, signedUrl, uploadImage } from '@/lib/supabase';
import { ColorEditor } from './ColorEditor';
import { Flower } from './Flower';
import { SwatchSheet } from './SwatchSheet';
import { ImageSampler } from './ImageSampler';
import { MediumIcon } from './MediumIcon';
import { useAsync, useToast } from './ui';
import { TagInput } from './TagInput';
import { MiniSwitch } from './Share';

const PALETTE_TAGS = ['cozy', 'autumn', 'spooky', 'spring', 'pastel', 'kitchen', 'cafe', 'botanical', 'winter', 'retro'];
type Mode = 'shot' | 'codes' | 'stash' | 'gen' | 'pick';
type ShotTool = 'tap' | 'crop' | 'codes';

export function PaletteEditor({ initial, startMode = 'shot', startImage }: { initial?: Palette | null; startMode?: Mode; startImage?: { path: string; name?: string } | null }) {
  const router = useRouter();
  const toast = useToast();
  const stash = useAsync(loadStash);
  const [mode, setMode] = useState<Mode>(startMode);
  const [name, setName] = useState(initial?.name ?? '');
  const [tags, setTags] = useState<string[]>(initial?.tags ?? []);
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [sourceUrl, setSourceUrl] = useState(initial?.source_url ?? '');
  const [colors, setColors] = useState<DraftColor[]>(
    initial?.palette_colors.map((c) => ({ hex: c.hex, label: c.label, source_key: c.source_key })) ?? [],
  );
  // reference image: keep existing path, or a new file, or removed
  const [refPath, setRefPath] = useState<string | null>(initial?.source_image_path ?? null);
  const [refFile, setRefFile] = useState<File | null>(null);
  const [refPreview, setRefPreview] = useState<string | null>(null);
  // screenshot being sampled (not uploaded unless used as reference)
  const [shotFile, setShotFile] = useState<File | null>(null);
  const [shotSrc, setShotSrc] = useState<string | null>(null);
  const [pickHex, setPickHex] = useState<string | null>('#cdbcff');
  const [busy, setBusy] = useState(false);
  const pixels = useRef<ImageData | null>(null);
  const sets = useMatchSets(stash.data?.entries);
  const [snap, setSnap] = useState(true);
  const [shotTool, setShotTool] = useState<ShotTool>('codes');
  const [ai, setAi] = useState<{ busy: boolean; unknown: string[]; setup?: boolean; error?: string } | null>(null);
  const snapIndex = useMemo(() => indexEntries((stash.data?.entries ?? []).filter(sets.filter)), [stash.data, sets.filter]);
  // codes resolve within the chosen sets, preferred set first (old codes differ between Honolulu and Oahu)
  const codeIdx = useMemo(() => {
    const order = (e: StashEntry) => Math.min(999, ...setsOf(e).map((k) => sets.chosen.indexOf(k)).filter((i) => i >= 0));
    return buildCodeIndex((stash.data?.entries ?? []).filter(sets.filter).sort((a, b) => order(a) - order(b)));
  }, [stash.data, sets.chosen, sets.filter]);
  const entryByKey = useMemo(() => new Map((stash.data?.entries ?? []).map((e) => [e.key, e])), [stash.data]);
  const allIdx = useMemo(() => indexEntries(stash.data?.entries ?? []), [stash.data]);
  const allTags = useMemo(() => [...new Set((stash.data?.entries ?? []).flatMap((e) => e.tags))].sort(), [stash.data]);
  const [swatch, setSwatch] = useState<StashEntry | null>(null);
  /** The marker behind a palette color: the one it came from, else the closest one. */
  const entryFor = (c: DraftColor) => (c.source_key && entryByKey.get(c.source_key)) || (allIdx.length ? nearest(allIdx, c.hex, 1)[0]?.e : undefined);
  const addHit = (h: CodeHit) => add({ hex: h.entry.hex!, label: h.entry.code || h.entry.name, source_key: h.entry.key });

  /** A color from a screenshot or the generator: snapped to the closest marker in the chosen sets, or kept as hex. */
  const toDraft = (hex: string): DraftColor => {
    if (snap && snapIndex.length) {
      const best = nearest(snapIndex, hex, 1)[0];
      if (best) return { hex: best.e.hex!, label: best.e.code || best.e.name, source_key: best.e.key };
    }
    return { hex, label: null, source_key: null };
  };
  const addSampled = (hex: string) => add(toDraft(hex));

  async function readWithClaude() {
    if (!shotFile) return;
    setAi({ busy: true, unknown: [] });
    try {
      const blob = await compressImage(shotFile, 1600, 0.85);
      const image = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result as string); r.onerror = rej; r.readAsDataURL(blob); });
      const resp = await fetch('/api/read-codes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ image }) });
      const data = await resp.json().catch(() => ({}));
      if (resp.status === 501) return setAi({ busy: false, unknown: [], setup: true });
      if (!resp.ok) return setAi({ busy: false, unknown: [], error: data.error ?? 'Could not read the image' });
      const items = (data.items ?? []) as { code: string; paired_code: string | null; name: string | null }[];
      const unknown: string[] = [];
      let n = 0;
      for (const it of items) {
        const hit = (it.code && resolveCode(codeIdx, it.code)) || (it.paired_code && resolveCode(codeIdx, it.paired_code)) || (it.name && resolveName(codeIdx, it.name)) || null;
        if (hit) { addHit(hit); n++; } else unknown.push([it.code, it.paired_code, it.name].filter(Boolean).join(' / '));
      }
      setAi({ busy: false, unknown });
      toast(n ? `Claude found ${n} marker${n > 1 ? 's' : ''}` : 'Claude found no codes from the chosen sets');
    } catch (e) {
      setAi({ busy: false, unknown: [], error: e instanceof Error ? e.message : 'Could not read the image' });
    }
  }

  // opened from an inspiration screenshot: load it into the screenshot tools and keep it as the reference
  useEffect(() => {
    if (!startImage?.path) return;
    let live = true;
    downloadImage(startImage.path).then((b) => {
      if (!live) return;
      const f = new File([b], 'inspiration.' + (b.type === 'image/webp' ? 'webp' : 'jpg'), { type: b.type });
      setShotFile(f); setShotSrc(URL.createObjectURL(f)); setRefFile(f);
      if (startImage.name) setName((n) => n || startImage.name!);
    }).catch(() => toast('Could not load the inspiration image'));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startImage?.path]);

  useEffect(() => {
    if (refFile) { const u = URL.createObjectURL(refFile); setRefPreview(u); return () => URL.revokeObjectURL(u); }
    if (refPath) { signedUrl(refPath).then(setRefPreview); return; }
    setRefPreview(null);
  }, [refFile, refPath]);

  const has = (c: DraftColor) => colors.some((x) => (c.source_key ? x.source_key === c.source_key : !x.source_key && x.hex === c.hex));
  const add = (c: DraftColor) => setColors((cs) => (has(c) ? cs : [...cs, c]));
  const toggleSupply = (e: StashEntry) => {
    const c: DraftColor = { hex: e.hex!, label: e.code || e.name, source_key: e.key };
    setColors((cs) => (cs.some((x) => x.source_key === e.key) ? cs.filter((x) => x.source_key !== e.key) : [...cs, c]));
  };
  const move = (i: number, d: number) => setColors((cs) => {
    const j = i + d;
    if (j < 0 || j >= cs.length) return cs;
    const n = [...cs];
    [n[i], n[j]] = [n[j], n[i]];
    return n;
  });

  async function save() {
    if (!name.trim()) return toast('Give your palette a name');
    if (!colors.length) return toast('Add at least one color');
    setBusy(true);
    try {
      let path = refPath;
      if (refFile) path = await uploadImage(await compressImage(refFile, 1200, 0.75), 'palettes', 'reference');
      const id = await savePalette(initial?.id ?? null, {
        name: name.trim(), tags, notes: notes.trim() || null, source_url: sourceUrl.trim() || null, source_image_path: path,
      }, colors);
      if (initial?.source_image_path && initial.source_image_path !== path) await removeImage(initial.source_image_path);
      toast('Palette saved');
      router.push(`/palettes/${id}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save');
      setBusy(false);
    }
  }

  return (
    <div className="editor-cols">
      {/* ---------- left: add colors ---------- */}
      <section className="card grid min-w-0 gap-3">
        <div className="scroll-x">
          {([['shot', ImagePlus, 'Screenshot'], ['codes', Keyboard, 'Codes'], ['stash', Package, 'Supplies'], ['gen', Dices, 'Generator'], ['pick', Pipette, 'Picker']] as const).map(([m, Icon, label]) => (
            <button key={m} className="filter inline-flex items-center gap-1 !py-1" aria-pressed={mode === m} onClick={() => setMode(m)}><Icon size={14} />{label}</button>
          ))}
        </div>

        {(mode === 'shot' || mode === 'codes') && (
          <SetChooser sets={sets.sets} chosen={sets.chosen} onChange={sets.setChosen} label="Codes come from" />
        )}

        {mode === 'codes' && <CodePad idx={codeIdx} onAdd={addHit} addedKeys={new Set(colors.map((c) => c.source_key).filter(Boolean) as string[])} />}

        {mode === 'shot' && (
          <>
            <div className="flex flex-wrap gap-2">
              <label className={shotSrc ? 'btn small' : 'btn primary'}>
                <ImagePlus size={shotSrc ? 15 : 18} /> {shotSrc ? 'Change' : 'Choose screenshot'}
                <input type="file" accept="image/*" hidden onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  setShotFile(f);
                  setShotSrc(URL.createObjectURL(f));
                  setAi(null);
                }} />
              </label>
              {shotSrc && (
                <button className="btn small" disabled={ai?.busy} onClick={readWithClaude}><Sparkles size={15} /> {ai?.busy ? 'Reading…' : 'Read with Claude'}</button>
              )}
              {shotFile && shotFile !== refFile && (
                <button className="btn small" onClick={() => { setRefFile(shotFile); toast('Set as reference image'); }}><ImagePlus size={15} /> Reference</button>
              )}
            </div>
            {ai?.setup && (
              <p className="note text-sm">Missing <code>ANTHROPIC_API_KEY</code> in Vercel.</p>
            )}
            {ai?.error && <p className="note text-sm" style={{ borderColor: 'var(--warn)' }}>{ai.error}</p>}
            {ai && !ai.busy && ai.unknown.length > 0 && (
              <p className="note text-sm">Read but not in the chosen sets: {ai.unknown.join(', ')}. Pick another set above, or type them below.</p>
            )}
            {shotSrc && (
              <>
                <div className="flex flex-wrap gap-1.5">
                  <button className="filter" aria-pressed={shotTool === 'codes'} onClick={() => setShotTool('codes')}><Keyboard size={13} className="mr-1 inline" />Type</button>
                  <button className="filter" aria-pressed={shotTool === 'tap'} onClick={() => setShotTool('tap')}><Hand size={13} className="mr-1 inline" />Tap</button>
                  <button className="filter" aria-pressed={shotTool === 'crop'} onClick={() => setShotTool('crop')}><Crop size={13} className="mr-1 inline" />Area</button>
                </div>
                {shotTool === 'crop' ? (
                  <CropReader src={shotSrc} idx={codeIdx} mode="auto" onAdd={addHit} />
                ) : (
                  <>
                    {shotTool === 'tap' && (
                      <div className="flex flex-wrap items-center gap-2">
                        <MiniSwitch on={snap} onClick={() => setSnap(!snap)} label="Closest marker" />
                        <button className="btn small ml-auto" onClick={() => {
                          if (!pixels.current) return toast('Image still loading');
                          dominantColors(pixels.current.data, 5).forEach(addSampled);
                        }}><Wand2 size={15} /> Auto 5</button>
                      </div>
                    )}
                    <ImageSampler src={shotSrc} maxHeight={shotTool === 'codes' ? '42dvh' : '60dvh'} onSample={shotTool === 'tap' ? addSampled : () => toast('Switch to “Tap colors” to sample')} onReady={(d) => (pixels.current = d)} />
                    {shotTool === 'codes' && <CodePad idx={codeIdx} onAdd={addHit} addedKeys={new Set(colors.map((c) => c.source_key).filter(Boolean) as string[])} />}
                  </>
                )}
              </>
            )}
          </>
        )}

        {mode === 'stash' && (
          <SupplyPicker entries={stash.data?.entries ?? null} selected={new Set(colors.map((c) => c.source_key).filter(Boolean) as string[])} onToggle={toggleSupply} />
        )}

        {mode === 'gen' && (
          <Generator
            current={colors}
            sets={sets}
            snap={snap}
            setSnap={setSnap}
            toDraft={toDraft}
            onApply={(next) => setColors(next)}
          />
        )}

        {mode === 'pick' && (
          <>
            <ColorEditor value={pickHex} onChange={setPickHex} />
            <button className="btn justify-self-start" onClick={() => isHex(pickHex) && add({ hex: pickHex, label: null, source_key: null })}>Add this color</button>
          </>
        )}
      </section>

      {/* ---------- right: the palette ---------- */}
      <aside className="card editor-side grid min-w-0 content-start gap-3">
        <label className="label"><span>Name</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Matcha & Strawberry" /></label>
        <div className="label"><span>Tags</span><TagInput value={tags} onChange={setTags} suggestions={PALETTE_TAGS} /></div>

        <div className="grid gap-1.5">
          <span className="label"><span>Colors ({colors.length})</span></span>
          {colors.length === 0 ? <p className="sub text-sm">None yet</p> : (
            <ul className="m-0 grid list-none gap-1.5 p-0">
              {colors.map((c, i) => (
                <li key={(c.source_key ?? c.hex) + i} className="flex min-w-0 items-center gap-2 rounded-2xl py-0.5 pr-1 pl-1.5" style={{ border: '2px solid var(--ink)', background: 'var(--field)' }}>
                  <button type="button" className="shrink-0" aria-label={`Open ${c.label ?? c.hex}`} onClick={() => { const e = entryFor(c); if (e) setSwatch(e); }}><Flower hex={c.hex} size={28} stroke={2} tilt={c.hex} /></button>
                  <span className="grid min-w-0 flex-1 leading-tight">
                    <b className="truncate font-[family-name:var(--font-display)] text-[1rem]">{c.label ?? c.hex}</b>
                    <span className="sub truncate text-xs">
                      {c.source_key && entryByKey.get(c.source_key)?.altCode ? `old ${entryByKey.get(c.source_key)!.altCode} · ` : ''}
                      {c.source_key ? entryByKey.get(c.source_key)?.name || c.hex : c.label ? c.hex : ''}
                    </span>
                  </span>
                  <span className="row-acts">
                    <button aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={16} /></button>
                    <button aria-label="Move down" disabled={i === colors.length - 1} onClick={() => move(i, 1)}><ArrowDown size={16} /></button>
                    <button aria-label="Remove" onClick={() => setColors((cs) => cs.filter((_, j) => j !== i))}><X size={16} /></button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="grid gap-1.5">
          <span className="label"><span>Reference image</span></span>
          {refPreview ? (
            <div className="relative">
              <img src={refPreview} alt="Palette reference" className="max-h-56 w-full rounded-2xl object-contain" style={{ border: '2.5px solid var(--ink)', background: 'var(--lav-soft)' }} />
              <button className="btn small icon absolute top-2 right-2" aria-label="Remove reference image" onClick={() => { setRefFile(null); setRefPath(null); }}><Trash2 size={14} /></button>
            </div>
          ) : null}
          <label className="btn small justify-self-start">
            <ImagePlus size={16} /> {refPreview ? 'Replace image' : 'Add image'}
            <input type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) setRefFile(f); }} />
          </label>
        </div>
        <label className="label"><span><Link2 size={14} className="mr-1 inline" />Source</span>
          <input className="input" value={sourceUrl} onChange={(e) => setSourceUrl(e.target.value)} placeholder="Link or credit" />
        </label>
        <label className="label"><span>Notes</span><textarea className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
        <button className="btn primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : initial ? 'Save changes' : 'Save palette'}</button>
      </aside>
      {swatch && <SwatchSheet key={swatch.key} entry={swatch} index={allIdx} allTags={allTags} onClose={() => setSwatch(null)} onOpen={setSwatch} onSaved={() => { setSwatch(null); stash.reload(); }} />}
    </div>
  );
}

function SupplyPicker({ entries, selected, onToggle }: { entries: StashEntry[] | null; selected: Set<string>; onToggle: (e: StashEntry) => void }) {
  const [q, setQ] = useState('');
  const [line, setLine] = useState<string | null>(null);
  const [fam, setFam] = useState<string | null>(null);
  const usable = useMemo(() => (entries ?? []).filter((e) => isHex(e.hex)).sort(sortEntries), [entries]);
  const lines = useMemo(() => [...new Set(usable.map((e) => `${e.brand} ${e.line}`.trim()))].sort(), [usable]);
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return usable.filter((e) =>
      (!line || `${e.brand} ${e.line}`.trim() === line) && (!fam || e.family === fam) &&
      (!s || [e.code, e.altCode, e.name, e.brandFamily, ...e.tags].some((v) => v?.toLowerCase().includes(s))));
  }, [usable, q, line, fam]);
  if (!entries) return <p className="sub">Opening your stash…</p>;
  return (
    <div className="grid gap-2">
      <label className="relative block">
        <Search size={18} className="absolute top-1/2 left-3 -translate-y-1/2 opacity-60" />
        <input type="search" className="input" style={{ paddingLeft: 36, borderRadius: 999 }} placeholder="Code, name or tag" value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      <div className="scroll-x">
        <button className="filter" aria-pressed={!line} onClick={() => setLine(null)}>All sets</button>
        {lines.map((l) => <button key={l} className="filter" aria-pressed={line === l} onClick={() => setLine(line === l ? null : l)}>{l}</button>)}
      </div>
      <div className="scroll-x">
        <button className="filter" aria-pressed={!fam} onClick={() => setFam(null)}>All colors</button>
        {FAMILIES.filter(([f]) => usable.some((e) => e.family === f)).map(([f, l]) => <button key={f} className="filter" aria-pressed={fam === f} onClick={() => setFam(fam === f ? null : f)}>{l}</button>)}
      </div>
      {shown.length > 300 && <p className="sub text-xs">300 of {shown.length}</p>}
      <div className="swatch-grid max-h-[62dvh] overflow-auto pr-1">
        {shown.slice(0, 300).map((e) => {
          const on = selected.has(e.key);
          return (
            <button key={e.key} className="swatch-btn" onClick={() => onToggle(e)} aria-pressed={on} style={on ? { borderColor: 'var(--ink)', background: 'var(--lav-soft)' } : undefined}>
              <span className="relative">
                <Flower hex={e.hex} size={42} stroke={2.5} tilt={e.key} />
                <span className="absolute -right-1.5 -bottom-1"><MediumIcon medium={e.medium} size={17} /></span>
                {on && <span className="absolute -top-1 -left-1 grid h-5 w-5 place-items-center rounded-full" style={{ background: 'var(--accent)', border: '2px solid #2f2734', color: '#2f2734' }}><Check size={12} strokeWidth={3} /></span>}
              </span>
              <b>{e.code || '—'}</b>
              <small>{e.altCode ? `old ${e.altCode}` : e.line}</small>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Generator({ current, sets, snap, setSnap, toDraft, onApply }: {
  current: DraftColor[];
  sets: ReturnType<typeof useMatchSets>;
  snap: boolean;
  setSnap: (v: boolean) => void;
  toDraft: (hex: string) => DraftColor;
  onApply: (c: DraftColor[]) => void;
}) {
  const [harmony, setHarmony] = useState<Harmony>('analogous');
  const [vibe, setVibe] = useState<Vibe>('muted');
  const [count, setCount] = useState(Math.max(5, current.length || 5));
  const [locked, setLocked] = useState<string[]>(() => current.slice(0, 1).map((c) => c.hex));
  const [seed, setSeed] = useState(() => Math.floor(Math.random() * 1e6));
  const [base, setBase] = useState<string | null>(current[0]?.hex ?? '#a7c4a0');
  const preview = useMemo(
    () => generatePalette({ locked, count, harmony, vibe, seed }).map((hex, i) => (i < locked.length ? { hex, label: null, source_key: null } : toDraft(hex))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [locked, count, harmony, vibe, seed, snap, sets.chosen],
  );
  const lockedDrafts = (hexes: string[]) => hexes.map((h) => current.find((c) => c.hex === h) ?? { hex: h, label: null, source_key: null });
  const toggleLock = (hex: string) => setLocked((l) => (l.includes(hex) ? l.filter((x) => x !== hex) : [...l, hex]));
  return (
    <div className="grid gap-3">
      <div className="grid gap-1.5">
        <span className="sub text-xs font-semibold">Locked</span>
        <div className="flex flex-wrap items-center gap-2">
          {locked.map((h) => (
            <button key={h} type="button" className="swatch-btn" onClick={() => toggleLock(h)} title="Unlock">
              <span className="relative"><Flower hex={h} size={40} stroke={2.5} /><Lock size={14} className="absolute -right-1 -bottom-1" /></span>
              <small>{h}</small>
            </button>
          ))}
          {current.filter((c) => !locked.includes(c.hex)).slice(0, 8).map((c) => (
            <button key={c.hex + c.source_key} type="button" className="swatch-btn opacity-60" onClick={() => toggleLock(c.hex)} title="Lock this color">
              <span className="relative"><Flower hex={c.hex} size={32} stroke={2} /><LockOpen size={12} className="absolute -right-1 -bottom-1" /></span>
              <small>{c.label ?? c.hex}</small>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input type="color" value={base ?? '#a7c4a0'} onChange={(e) => setBase(e.target.value)} aria-label="Color to lock" style={{ width: 40, height: 34, border: '2px solid var(--ink)', borderRadius: 10, padding: 0 }} />
          <button type="button" className="btn small" onClick={() => base && !locked.includes(base) && setLocked([...locked, base])}><Lock size={14} /> Lock this color</button>
        </div>
      </div>
      <div className="grid gap-1">
        <span className="sub text-xs font-semibold">Harmony</span>
        <div className="flex flex-wrap gap-1.5">
          {(Object.keys(HARMONIES) as Harmony[]).map((h) => <button key={h} type="button" className="filter" aria-pressed={harmony === h} onClick={() => setHarmony(h)}>{HARMONIES[h].label}</button>)}
        </div>
      </div>
      <div className="grid gap-1">
        <span className="sub text-xs font-semibold">Vibe</span>
        <div className="flex flex-wrap gap-1.5">
          {(Object.keys(VIBES) as Vibe[]).map((v) => <button key={v} type="button" className="filter" aria-pressed={vibe === v} onClick={() => setVibe(v)}>{VIBES[v].label}</button>)}
        </div>
      </div>
      <label className="label max-w-[240px]"><span>How many colors: {count}</span>
        <input type="range" min={Math.max(2, locked.length)} max={12} value={count} onChange={(e) => setCount(+e.target.value)} />
      </label>
      <SetChooser sets={sets.sets} chosen={sets.chosen} onChange={sets.setChosen} label="Turn generated colors into markers from" />
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={snap} onChange={(e) => setSnap(e.target.checked)} /> Use my closest markers</label>
      <div className="flex flex-wrap gap-2 rounded-2xl p-3" style={{ border: '2.5px dashed var(--ink)', background: 'var(--lav-soft)' }}>
        {preview.map((c, i) => (
          <div key={i} className="grid justify-items-center gap-0.5">
            <span className="relative">
              <Flower hex={c.hex} size={52} face={i === 0} tilt={c.hex + i} />
              {i < locked.length && <Lock size={14} className="absolute -right-1 -bottom-1" />}
            </span>
            <small className="text-xs">{c.label ?? c.hex}</small>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn" onClick={() => setSeed(Math.floor(Math.random() * 1e6))}><Dices size={18} /> Roll again</button>
        <button type="button" className="btn primary" onClick={() => onApply([...lockedDrafts(locked), ...preview.slice(locked.length)])}>Use this palette</button>
      </div>
    </div>
  );
}
