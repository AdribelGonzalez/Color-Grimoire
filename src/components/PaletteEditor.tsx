'use client';
// Palette editor: left = ways to add colors (screenshot, my stash, color picker);
// right = name, tags, the palette itself, reference image and source. Two columns in landscape.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowDown, ArrowUp, Check, FolderPlus, Contrast, Crop, Dices, Hand, ImagePlus, Keyboard, Link2, Lock, LockOpen, Package, Pipette, Search, Sparkles, Trash2, Wand2, X } from 'lucide-react';
import { FAMILIES, isHex } from '@/lib/color';
import { loadStash, sortEntries, type StashEntry } from '@/lib/data';
import { compressImage, dominantColors } from '@/lib/image';
import { savePalette, type DraftColor, type Palette } from '@/lib/palettes';
import type { PaletteDraft } from '@/lib/paletteFrom';
import { generateSlots, HARMONIES, VIBES, type Harmony, type Vibe } from '@/lib/harmony';
import { indexEntries, nearest } from '@/lib/match';
import { buildCodeIndex, resolveCode, resolveName, type CodeHit, type CodeIndex } from '@/lib/codes';
import { CodePad } from './CodePad';
import { CropReader } from './CropReader';
import { SetChooser, setsOf, useMatchSets } from './SetChooser';
import { downloadImage, removeImage, signedUrl, uploadImage } from '@/lib/supabase';
import { ColorEditor } from './ColorEditor';
import { ShadingStrip } from './ShadingStrip';
import { RuleBar } from './ColorWheel';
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

/** startGen: open the generator on this main color (a marker by key, else a hex) and harmony */
export function PaletteEditor({ initial, startMode = 'shot', startImage, startGen, startDraft }: {
  initial?: Palette | null; startMode?: Mode; startImage?: { path: string; name?: string } | null;
  startGen?: { key?: string | null; hex?: string | null; harmony?: Harmony | null } | null;
  /** a new palette that starts filled in (e.g. from a planned page), unsaved */
  startDraft?: PaletteDraft | null;
}) {
  const router = useRouter();
  const toast = useToast();
  const stash = useAsync(loadStash);
  const [mode, setMode] = useState<Mode>(startMode);
  const [name, setName] = useState(initial?.name ?? startDraft?.name ?? '');
  const [tags, setTags] = useState<string[]>(initial?.tags ?? []);
  const [notes, setNotes] = useState(initial?.notes ?? startDraft?.notes ?? '');
  const [sourceUrl, setSourceUrl] = useState(initial?.source_url ?? startDraft?.source_url ?? '');
  const [colors, setColors] = useState<DraftColor[]>(
    initial?.palette_colors.map((c) => ({ hex: c.hex, label: c.label, source_key: c.source_key, section: c.section ?? null })) ?? startDraft?.colors ?? [],
  );
  // groups inside the palette: colors sit together under their group; new colors go into `group`
  const [group, setGroup] = useState<string | null>(() => initial?.palette_colors.at(-1)?.section ?? null);
  const secOf = (c: DraftColor) => c.section ?? null;  // '' while a name is being retyped (saved as no group)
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

  /** A color from a screenshot or the generator: snapped to the closest marker in the chosen sets, or kept as hex.
   *  avoid: markers already taken (keys and codes, so the same code in another set counts too): the closest
   *  one not taken wins, and a taken one only if every near one is. */
  const toDraft = (hex: string, avoid?: Set<string>): DraftColor => {
    if (snap && snapIndex.length) {
      const near = nearest(snapIndex, hex, avoid?.size ? 12 : 1);
      const best = near.find((x) => !avoid?.has(x.e.key) && !avoid?.has(x.e.code || x.e.name)) ?? near[0];
      if (best) return { hex: best.e.hex!, label: best.e.code || best.e.name, source_key: best.e.key };
    }
    return { hex, label: null, source_key: null };
  };
  const addSampled = (hex: string) => add(toDraft(hex));
  // the generator's starting main color: that marker, or the closest one to the color (once the stash is in)
  const genMain = useMemo((): DraftColor | null => {
    if (!startGen || !stash.data) return null;
    const e = startGen.key ? entryByKey.get(startGen.key) : undefined;
    if (e && isHex(e.hex)) return { hex: e.hex, label: e.code || e.name, source_key: e.key };
    return isHex(startGen.hex) ? toDraft(startGen.hex) : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startGen?.key, startGen?.hex, stash.data, snapIndex]);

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

  const inGroup = (x: DraftColor) => secOf(x) === group;
  const has = (c: DraftColor) => colors.some((x) => inGroup(x) && (c.source_key ? x.source_key === c.source_key : !x.source_key && x.hex === c.hex));
  /** put a color at the end of the group new colors go into (groups stay together) */
  const into = (cs: DraftColor[], c: DraftColor) => {
    const last = cs.findLastIndex(inGroup);
    const n = [...cs];
    n.splice(last < 0 ? n.length : last + 1, 0, { ...c, section: group });
    return n;
  };
  const add = (c: DraftColor) => setColors((cs) => (has(c) ? cs : into(cs, c)));
  const toggleSupply = (e: StashEntry) => {
    const c: DraftColor = { hex: e.hex!, label: e.code || e.name, source_key: e.key };
    setColors((cs) => (cs.some((x) => inGroup(x) && x.source_key === e.key) ? cs.filter((x) => !(inGroup(x) && x.source_key === e.key)) : into(cs, c)));
  };
  const groupNames = [...new Set(colors.map(secOf).filter((x): x is string => x !== null))];
  const newGroup = () => {
    let k = groupNames.length + 1;
    while (groupNames.includes(`Group ${k}`)) k++;
    setGroup(`Group ${k}`);
  };
  const renameGroup = (from: string, to: string) => {
    setColors((cs) => cs.map((x) => (secOf(x) === from ? { ...x, section: to } : x)));
    if (group === from) setGroup(to);
  };
  /** drop a group's heading: its colors join the group above */
  const dropGroup = (name: string) => {
    const at = colors.findIndex((x) => secOf(x) === name);
    const above = at > 0 ? secOf(colors[at - 1]) : null;
    setColors((cs) => cs.map((x) => (secOf(x) === name ? { ...x, section: above } : x)));
    if (group === name) setGroup(above);
  };
  // shading: the color whose lighter / darker strip is open (by marker, else hex)
  const [shadeOf, setShadeOf] = useState<string | null>(null);
  const idOf = (c: DraftColor) => `${secOf(c) ?? ''}|${c.source_key ?? c.hex}`;
  const isColor = (c: DraftColor) => (x: DraftColor) => secOf(x) === secOf(c) && (c.source_key ? x.source_key === c.source_key : !x.source_key && x.hex === c.hex);
  /** What to shade a color with: my colors of the same kind from the same set (all of that kind if the set is
   *  small); for a color that's only a hex, the chosen sets. */
  const shadePool = (c: DraftColor) => {
    const self = (c.source_key && entryByKey.get(c.source_key)) || null;
    if (!self) return { self, pool: snapIndex.length ? snapIndex : allIdx };
    const mine = setsOf(self), kind = allIdx.filter((x) => x.e.medium === self.medium);
    const same = kind.filter((x) => setsOf(x.e).some((k) => mine.includes(k)));
    return { self, pool: same.length >= 12 ? same : kind, prefer: (e: StashEntry) => setsOf(e).some((k) => mine.includes(k)) };
  };
  const inPalette = (e: StashEntry) => colors.some((x) => x.source_key === e.key || (!!x.label && x.label === (e.code || e.name)));
  /** Add shades right after their color, light to dark (after the ones of it already there). */
  const addShades = (parent: DraftColor, es: StashEntry[], order: string[]) => setColors((cs) => {
    const next = [...cs];
    for (const e of es) {
      if (!isHex(e.hex) || next.some((x) => secOf(x) === secOf(parent) && x.source_key === e.key)) continue;
      const p = next.findIndex(isColor(parent));
      if (p < 0) break;
      const rank = order.indexOf(e.key);
      let j = p + 1;
      while (j < next.length && order.includes(next[j].source_key ?? '') && order.indexOf(next[j].source_key!) < rank) j++;
      next.splice(j, 0, { hex: e.hex, label: e.code || e.name, source_key: e.key, section: secOf(parent) });
    }
    return next;
  });
  const move = (i: number, d: number) => setColors((cs) => {
    const j = i + d;
    if (j < 0 || j >= cs.length) return cs;
    const n = [...cs];
    // at the edge of a group, a color first steps into the next group
    if (secOf(n[i]) !== secOf(n[j])) n[i] = { ...n[i], section: secOf(n[j]) };
    else [n[i], n[j]] = [n[j], n[i]];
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
            codeIdx={codeIdx}
            startMain={genMain}
            startHarmony={startGen?.harmony ?? null}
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
          <span className="label flex items-center justify-between gap-2"><span>Colors ({colors.length})</span>
            <button type="button" className="btn small" onClick={newGroup}><FolderPlus size={14} /> Group</button></span>
          {colors.length === 0 && !group ? <p className="sub text-sm">None yet</p> : (
            <ul className="m-0 grid list-none gap-1.5 p-0">
              {[...colors.map((c, i) => ({ c, i })), ...(group && !groupNames.includes(group) ? [{ c: null, i: colors.length }] : [])].map(({ c, i }) => {
                const sec = c ? secOf(c) : group;
                const head = sec !== null && (i === 0 || !c || secOf(colors[i - 1]) !== sec);
                const heading = head ? (
                  <li key={`g:${sec}:${i}`} className="flex items-center gap-1.5 pt-1">
                    <input className="input !min-h-0 flex-1 !py-1 text-sm font-bold" value={sec} aria-label="Group name"
                      onChange={(e) => (c ? renameGroup(sec, e.target.value) : setGroup(e.target.value))} onFocus={() => setGroup(sec)} />
                    <span className="row-acts">
                      <button type="button" aria-label="Add colors here" title="Add colors here" className={group === sec ? 'row-on' : undefined} onClick={() => setGroup(sec)}><Check size={16} /></button>
                      <button type="button" aria-label="Remove group" title="Remove group (keeps its colors)" onClick={() => (c ? dropGroup(sec) : setGroup(colors.length ? secOf(colors[colors.length - 1]) : null))}><X size={16} /></button>
                    </span>
                  </li>
                ) : null;
                if (!c) return [heading, <li key="g:empty" className="sub pl-1 text-sm">None yet</li>];
                return [heading,
                <li key={(c.source_key ?? c.hex) + i} className="flex min-w-0 flex-wrap items-center gap-x-2 rounded-2xl py-0.5 pr-1 pl-1.5" style={{ border: '2px solid var(--ink)', background: 'var(--field)' }}>
                  <button type="button" className="shrink-0" aria-label={`Open ${c.label ?? c.hex}`} onClick={() => { const e = entryFor(c); if (e) setSwatch(e); }}><Flower hex={c.hex} size={28} stroke={2} tilt={c.hex} /></button>
                  <span className="grid min-w-0 flex-1 leading-tight">
                    <b className="truncate font-[family-name:var(--font-display)] text-[1rem]">{c.label ?? c.hex}</b>
                    <span className="sub truncate text-xs">
                      {c.source_key && entryByKey.get(c.source_key)?.altCode ? `old ${entryByKey.get(c.source_key)!.altCode} · ` : ''}
                      {c.source_key ? entryByKey.get(c.source_key)?.name || c.hex : c.label ? c.hex : ''}
                    </span>
                  </span>
                  <span className="row-acts">
                    <button aria-label={`Shading for ${c.label ?? c.hex}`} title="Shading: lighter and darker colors" aria-expanded={shadeOf === idOf(c)} disabled={!allIdx.length}
                      className={shadeOf === idOf(c) ? 'row-on' : undefined} onClick={() => setShadeOf(shadeOf === idOf(c) ? null : idOf(c))}><Contrast size={16} /></button>
                    <button aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={16} /></button>
                    <button aria-label="Move down" disabled={i === colors.length - 1} onClick={() => move(i, 1)}><ArrowDown size={16} /></button>
                    <button aria-label="Remove" onClick={() => setColors((cs) => cs.filter((_, j) => j !== i))}><X size={16} /></button>
                  </span>
                  {shadeOf === idOf(c) && (() => {
                    const { self, pool, prefer } = shadePool(c);
                    return <ShadingStrip key={idOf(c)} hex={c.hex} label={c.label ?? c.hex} self={self} pool={pool} prefer={prefer} has={inPalette} onAdd={(es, order) => addShades(c, es, order)} />;
                  })()}
                </li>];
              })}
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

const RULE_KEY = 'cg-gen-6030';
/** The markers these colors use, by key and by code (the same code in another set is the same marker). */
const takenBy = (cs: DraftColor[], into = new Set<string>()) => {
  for (const c of cs) { if (c.source_key) into.add(c.source_key); if (c.label) into.add(c.label); }
  return into;
};
const sameColor = (a: DraftColor, b: DraftColor) => (a.source_key || b.source_key ? a.source_key === b.source_key : a.hex === b.hex);

function Generator({ current, sets, snap, setSnap, toDraft, codeIdx, startMain, startHarmony, onApply }: {
  current: DraftColor[];
  sets: ReturnType<typeof useMatchSets>;
  snap: boolean;
  setSnap: (v: boolean) => void;
  toDraft: (hex: string, avoid?: Set<string>) => DraftColor;
  codeIdx: CodeIndex;
  startMain: DraftColor | null;
  startHarmony: Harmony | null;
  onApply: (c: DraftColor[]) => void;
}) {
  const [harmony, setHarmony] = useState<Harmony>(startHarmony ?? 'analogous');
  const [vibe, setVibe] = useState<Vibe>('muted');
  const [count, setCount] = useState(Math.max(5, current.length || 5));
  /** locked colors by their place in the palette; the first place is the main color the harmony turns around */
  const [locks, setLocks] = useState<Record<number, DraftColor>>(() => (current[0] ? { 0: current[0] } : {}) as Record<number, DraftColor>);
  // the first roll happens in the browser: a random seed on the server wouldn't match the page it sends
  const [seed, setSeed] = useState(0);
  useEffect(() => { setSeed(Math.floor(Math.random() * 1e6)); }, []);
  const [pick, setPick] = useState(current[0]?.hex ?? '#a7c4a0');
  const [typing, setTyping] = useState(false);
  const [rule, setRule] = useState(false);
  useEffect(() => { setRule(localStorage.getItem(RULE_KEY) === '1'); }, []);
  const toggleRule = () => { localStorage.setItem(RULE_KEY, rule ? '0' : '1'); setRule(!rule); };
  // opened with a main color: lock it in first place, once it's known
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !startMain) return;
    started.current = true;
    setLocks({ 0: startMain });
  }, [startMain]);

  const top = Math.max(-1, ...Object.keys(locks).map(Number));
  const n = Math.max(count, top + 1);
  const preview = useMemo(() => {
    const hexes = generateSlots({ slots: Array.from({ length: n }, (_, i) => locks[i]?.hex ?? null), harmony, vibe, seed });
    // each open place takes the closest marker not already in the palette (locked ones first, then left to right)
    const taken = takenBy(Object.values(locks));
    return hexes.map((hex, i) => {
      if (locks[i]) return locks[i];
      const d = toDraft(hex, taken);
      takenBy([d], taken);
      return d;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locks, n, harmony, vibe, seed, snap, sets.chosen]);
  const isLocked = (c: DraftColor) => Object.values(locks).some((x) => sameColor(x, c));
  /** lock or unlock the color in place i, keeping its marker */
  const toggleAt = (i: number) => setLocks((l) => {
    const next = { ...l };
    if (next[i]) delete next[i]; else next[i] = preview[i];
    return next;
  });
  /** lock a color from elsewhere into the first open place (so the first one locked is the main color) */
  const lockIn = (c: DraftColor) => setLocks((l) => {
    if (Object.values(l).some((x) => sameColor(x, c))) return l;
    let i = 0;
    while (l[i]) i++;
    return { ...l, [i]: c };
  });
  const mine = current.filter((c) => !isLocked(c)).slice(0, 12);

  return (
    <div className="grid gap-3">
      <div className="grid gap-1.5">
        <span className="sub text-xs font-semibold">Lock a color of your own</span>
        {mine.length > 0 && (
          <div className="flex flex-wrap items-center gap-1">
            {mine.map((c) => (
              <button key={c.hex + c.source_key} type="button" className="swatch-btn" onClick={() => lockIn(c)} title="Lock this color">
                <span className="relative"><Flower hex={c.hex} size={32} stroke={2} /><LockOpen size={12} className="absolute -right-1 -bottom-1" /></span>
                <small>{c.label ?? c.hex}</small>
              </button>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn small" aria-pressed={typing} onClick={() => setTyping(!typing)}><Keyboard size={14} /> Type a code</button>
          <span className="inline-flex items-center gap-1.5">
            <input type="color" value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Color to lock" style={{ width: 40, height: 34, border: '2px solid var(--ink)', borderRadius: 10, padding: 0 }} />
            <button type="button" className="btn small" onClick={() => lockIn(toDraft(pick, takenBy(Object.values(locks))))}><Lock size={14} /> {snap ? 'Lock my closest marker' : 'Lock this color'}</button>
          </span>
        </div>
        {typing && (
          <CodePad idx={codeIdx} lean addLabel="Lock" addedKeys={new Set(Object.values(locks).map((c) => c.source_key).filter(Boolean) as string[])}
            onAdd={(h) => lockIn({ hex: h.entry.hex!, label: h.entry.code || h.entry.name, source_key: h.entry.key })} />
        )}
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
      <label className="label max-w-[240px]"><span>How many colors: {n}</span>
        <input type="range" min={Math.max(2, top + 1)} max={12} value={n} onChange={(e) => setCount(+e.target.value)} />
      </label>
      <SetChooser sets={sets.sets} chosen={sets.chosen} onChange={sets.setChosen} label="Turn generated colors into markers from" />
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={snap} onChange={(e) => setSnap(e.target.checked)} /> Use my closest markers</label>
      <div className="grid gap-2 rounded-2xl p-3" style={{ border: '2.5px dashed var(--ink)', background: 'var(--lav-soft)' }}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="sub text-xs font-semibold">Tap a color to lock it: it keeps its marker code.</span>
          <MiniSwitch on={rule} onClick={toggleRule} label="60-30-10" />
        </div>
        <div className="flex flex-wrap gap-1">
          {preview.map((c, i) => (
            <button key={i} type="button" className="swatch-btn gen-slot" aria-pressed={!!locks[i]} onClick={() => toggleAt(i)}
              aria-label={`${locks[i] ? 'Unlock' : 'Lock'} ${c.label ?? c.hex}${i === 0 ? ' (main color)' : ''}`}>
              <span className="relative">
                <Flower hex={c.hex} size={52} face={i === 0} tilt={c.hex + i} />
                <span className="gen-lock">{locks[i] ? <Lock size={12} strokeWidth={2.6} /> : <LockOpen size={12} />}</span>
              </span>
              <b className="text-[.95rem]">{c.label ?? c.hex}</b>
              {i === 0 && <small>main</small>}
            </button>
          ))}
        </div>
        {rule && preview.length >= 2 && (
          <RuleBar colors={preview.slice(0, 3).map((c) => c.hex)} names={preview.slice(0, 3).map((c) => c.label)} extras={preview.slice(3).map((c) => c.hex)} />
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn" onClick={() => setSeed(Math.floor(Math.random() * 1e6))}><Dices size={18} /> Roll again</button>
        <button type="button" className="btn primary" onClick={() => onApply(preview)}>Use this palette</button>
      </div>
    </div>
  );
}
