'use client';
// Patterns: patterns I drew, saved from online or a book, or made here. A picture is cropped twice, a square for
// the tall card and a wide box for the small one (room for two shapes side by side), so either card can print;
// its main colors are found (leaving out the white paper and black lines) and matched to my closest
// markers; the colors found are kept so it can be matched again to another set. The pattern maker
// makes simple repeats (dots, stripes, gingham, plaid, zigzag, waves, scales, or my shapes) that can also
// print in black & white, as outlines to color in.
import { useRouter } from 'next/navigation';
import { Palette as PaletteIcon, Pencil } from 'lucide-react';
import { BasketAdd } from '@/components/Basket';
import { InspirationBoard } from '@/components/InspirationBoard';
import { Lightbox } from '@/components/Lightbox';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ErrorNote, Loading, PageHead, useAsync } from '@/components/ui';
import { loadBitmap } from '@/lib/image';
import { loadStash } from '@/lib/data';
import { buildCodeIndex, type CodeHit } from '@/lib/codes';
import { CodePad } from '@/components/CodePad';
import { TagInput } from '@/components/TagInput';
import { ViewToggle, useView } from '@/components/ViewToggle';
import { tagKey } from '@/lib/tagMatch';
import { PATTERN_BOX, SH, isBW, patternArt, patternCard, patternSwatch, shapePaths, type Ctx, type Mode } from '@/lib/templates/draw';
import {
  FROM, FROM_TXT, LAYOUTS, PTAGS, SIMPLE, clampCrop, copyPattern, loadFriendPatterns, cropBlob, cropCanvas, deletePattern, dims, forgetPicture, loadPatterns, matchAll, maxSide, photoColors, photoUrl,
  canKeepWide, restorePattern, savePattern, setPatternColors, wholeCrop, type Crop, type Found, type PFrom, type PSpec, type Pattern, type Pick,
} from '@/lib/library/patterns';
import { closeness, dE, labOf, loadMarkers, missingOf, plain, swapToSet, tableMissing, useColoringWith, type LColor, type Markers, type MSet } from '@/lib/library/markers';
import type { Lab } from '@/lib/color';
import type { FromFriend } from '@/lib/sharing';
import { FromTag, MineOrShared, ShareSwitch } from '@/components/Share';
import { TutorialsView } from './TutorialsView';
import { BySet, CardSvg, ColBtn, LibModal, ModeChips, NeedsUpdate, SetBadge, SetBar, Spots, SrcChips, addCard, colId, poolOf, useCardStyle, useToastBar, type Toast } from './common';

export type Maker = { kind: 'pic'; p: Pattern | null; pal?: string } | { kind: 'make'; p: Pattern | null; spec?: PSpec; name?: string; src?: string; was?: Record<string, string>; pal?: string };
const shortLink = (u: string) => { const s = u.replace(/^https?:\/\/(www\.)?/, ''); return s.length > 28 ? s.slice(0, 28) + '…' : s; };
const motifName = (k: string) => SIMPLE.find((x) => x[0] === k)?.[1] ?? SH.labels?.[k] ?? k;

export function PatternsView() {
  const router = useRouter();
  const markers = useAsync(() => loadMarkers(), []);
  const [list, setList] = useState<Pattern[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [cw, setCw] = useColoringWith();
  const [f, setF] = useState<'all' | PFrom>('all');
  const [ft, setFt] = useState<string[]>([]);
  const [menu, setMenu] = useState(false);
  const [view, setView] = useView('patterns');
  const [maker, setMaker] = useState<Maker | null>(null);
  const [big, setBig] = useState<string | null>(null);
  const [, setArtV] = useState(0);
  const bump = useCallback(() => setArtV((v) => v + 1), []);
  const { ctx, mode } = useCardStyle();
  const { node: toastNode, show: toast } = useToastBar();
  const [whose, setWhose] = useState<'mine' | 'shared'>('mine');
  // my patterns, or the tutorials from my tutorial books (/patterns#tutorials opens them)
  const [tab, setTab] = useState<'patterns' | 'tutorials'>('patterns');
  useEffect(() => { if (location.hash === '#tutorials') setTab('tutorials'); }, []);
  const pickTab = (t: 'patterns' | 'tutorials') => { setTab(t); try { history.replaceState(null, '', t === 'tutorials' ? '#tutorials' : location.pathname + location.search); } catch {} };
  const [friends, setFriends] = useState<FromFriend<Pattern>[]>([]);

  useEffect(() => { loadPatterns().then(setList).catch((e) => setErr(e instanceof Error ? e.message : String(e))); }, []);
  useEffect(() => { loadFriendPatterns().then(setFriends).catch(() => {}); }, []);
  async function copy(p: FromFriend<Pattern>) {
    try { const np = await copyPattern(p); setList((l) => [np, ...(l ?? [])]); toast(<>Copied <b>{p.name}</b> to your pattern library ✓</>); }
    catch (e) { toast(e instanceof Error ? e.message : 'Could not copy it', undefined, true); }
  }
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.has('picture')) setMaker({ kind: 'pic', p: null, pal: q.get('palette') || undefined });
    else if (q.has('make')) setMaker({ kind: 'make', p: null, pal: q.get('palette') || undefined });
    if (q.get('tag')) setFt([q.get('tag')!]);
    if (q.size) history.replaceState(null, '', window.location.pathname);
  }, []);

  const m = markers.data;
  const set = m?.sets.find((s) => s.id === cw.id) ?? null;
  const missingTable = !!err && tableMissing(err);

  function saved(p: Pattern, add: boolean, tall = false) {
    setList((l) => [p, ...(l ?? []).filter((x) => x.id !== p.id)]);
    setMaker(null);
    if (f !== 'all' && f !== p.source) setF('all');
    if (add) addCard({ kind: 'pattern', ref: p.id, tall, mode, ...(set ? { set: set.id } : {}) }, p.name, toast);
    else toast(<>Saved <b>{p.name}</b> to your pattern library ✓</>);
  }
  async function remove(p: Pattern) {
    try {
      await deletePattern(p.id);
      setList((l) => (l ?? []).filter((x) => x.id !== p.id));
      setMaker(null);
      // the picture stays a little while, in case of Undo
      let undone = false;
      const t = setTimeout(() => { if (!undone) { forgetPicture(p.image_path); forgetPicture(p.wide_path ?? null); } }, 12000);
      toast(<>Deleted <b>{p.name}</b></>, {
        label: 'Undo', fn: () => { undone = true; clearTimeout(t); restorePattern(p).then(() => setList((l) => [p, ...(l ?? [])])).catch((e) => toast(String(e.message ?? e), undefined, true)); },
      });
    } catch (e) { toast(e instanceof Error ? e.message : 'Could not delete it', undefined, true); }
  }
  async function matchTo(p: Pattern, s: MSet) {
    const before = p.colors;
    // typed-in colors (after the ones found in the picture) stay as they are
    const colors = [...matchAll(p.found, true, s.list).filter((c): c is Pick => !!c).map(plain), ...p.colors.slice(p.found.length)];
    try {
      await setPatternColors(p.id, colors);
      setList((l) => (l ?? []).map((x) => (x.id === p.id ? { ...x, colors } : x)));
      toast(<><b>{p.name}</b> now uses your closest {s.short} markers: {colors.map((c) => c.code).join(', ')}.</>, {
        label: 'Undo', fn: () => { setPatternColors(p.id, before).then(() => setList((l) => (l ?? []).map((x) => (x.id === p.id ? { ...x, colors: before } : x)))); },
      });
    } catch (e) { toast(e instanceof Error ? e.message : 'Could not change it', undefined, true); }
  }
  // opens the palette maker filled in with the pattern's colors; nothing is saved until I press Save there
  const toPalette = (p: Pattern) => router.push(`/palettes/new?pattern=${p.id}`);

  const tagList = [...new Map((list ?? []).flatMap((p) => p.tags).map((t) => [tagKey(t), t] as [string, string])).values()].sort((a, b) => a.localeCompare(b));
  const hasTags = (p: Pattern) => ft.every((t) => p.tags.some((x) => tagKey(x) === tagKey(t)));
  const shown = (list ?? []).filter((p) => (f === 'all' || p.source === f) && hasTags(p));
  const edit = (p: Pattern) => setMaker(p.spec ? { kind: 'make', p } : { kind: 'pic', p });
  // the big viewer goes through the patterns in the order they're listed (BySet puts the ones I can make first)
  const canMake = (p: Pattern) => !set || !missingOf(p.colors, set).length;
  const viewing: Pattern[] = whose === 'shared' ? friends : [...shown.filter(canMake), ...(cw.hide ? [] : shown.filter((p) => !canMake(p)))];
  const bigAt = viewing.findIndex((p) => p.id === big);
  const active = (f !== 'all' ? 1 : 0) + ft.length + (set ? 1 : 0);
  const cnt = (k: string) => (list ?? []).filter((p) => k === 'all' || p.source === k).length;

  return (
    <>
      <PageHead eyebrow="Your library" title="Patterns" />
      <main className="wrap">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Patterns or tutorials">
          <button type="button" className="mode" aria-pressed={tab === 'patterns'} onClick={() => pickTab('patterns')}>🧵 My patterns</button>
          <button type="button" className="mode" aria-pressed={tab === 'tutorials'} onClick={() => pickTab('tutorials')}>🎓 Tutorials</button>
        </div>
        {tab === 'tutorials' ? <TutorialsView toast={toast} /> : (
        <section className="card grid gap-2">
          <div className="lb-head">
            <div><h2>Pattern library</h2></div>
            <div className="tp-opts">
              <button className="btn primary" disabled={!m || missingTable} onClick={() => setMaker({ kind: 'pic', p: null })}>📷 Add a picture</button>
              <button className="btn primary" disabled={!m || missingTable} onClick={() => setMaker({ kind: 'make', p: null })}>✏️ Make a pattern</button>
            </div>
          </div>
          {markers.error && <ErrorNote error={markers.error} />}
          {(friends.length > 0 || whose === 'shared') && <MineOrShared value={whose} onChange={setWhose} count={friends.length} />}
          {whose === 'shared' ? (
            !friends.length ? <p className="sub">Nothing shared yet</p> : (
              <div className="lb-grid one">
                {friends.map((p) => <PatternTile key={p.id} p={p} set={set} photo={photoUrl(p.image_path, bump)} friend={p.owner_name} onView={() => setBig(p.id)} onCopy={() => copy(p)} onPalette={() => toPalette(p)} />)}
              </div>
            )
          ) : missingTable ? <NeedsUpdate what="Patterns" /> : err ? <ErrorNote error={err} /> : !list || !m ? <Loading what="your patterns" /> : (
            <>
              <div className="lb-filter">
                <button className="filter" aria-pressed={menu} aria-expanded={menu} onClick={() => setMenu(!menu)}>☰ Filter{active ? ` · ${active}` : ''}</button>
                {active > 0 && <button className="share-txt" onClick={() => { setF('all'); setFt([]); setCw({ id: 'all' }); }}>Clear</button>}
                <span style={{ marginLeft: 'auto' }}><ViewToggle value={view} onChange={setView} /></span>
              </div>
              {menu && (
                <div className="lb-fmenu">
                  <h4>Supplies</h4>
                  <SetBar sets={m.sets} cw={cw} setCw={setCw} bare />
                  <h4>Type</h4>
                  <div className="tp-chips">
                    {([['all', 'All'], ['drew', 'My drawings'], ['online', 'From online'], ['book', 'From books'], ['made', 'Made here']] as const).map(([k, l]) => (
                      <button key={k} className="filter" aria-pressed={f === k} onClick={() => setF(k)}>{l} · {cnt(k)}</button>
                    ))}
                  </div>
                  {tagList.length > 0 && <>
                    <h4>Tags</h4>
                    <div className="tp-chips">
                      {tagList.map((t) => { const on = ft.some((x) => tagKey(x) === tagKey(t)); return <button key={t} className="filter" aria-pressed={on} onClick={() => setFt(on ? ft.filter((x) => tagKey(x) !== tagKey(t)) : [...ft, t])}>{t}</button>; })}
                    </div>
                  </>}
                </div>
              )}
              {!list.length ? (
                <div className="lb-empty">
                  <b>No patterns yet</b>
                </div>
              ) : !shown.length ? <p className="sub">Nothing matches.</p> : (
                <div className={`lb-grid ${view === 'grid' ? 'two' : 'one'}`}>
                  <BySet list={shown} colsOf={(p) => p.colors} set={set} hide={cw.hide} onShow={() => setCw({ hide: false })} what="patterns"
                    tile={(p) => <PatternTile key={p.id} p={p} set={set} photo={photoUrl(p.image_path, bump)} onShared={(on) => setList((l) => (l ?? []).map((x) => (x.id === p.id ? { ...x, shared: on } : x)))}
                      onTap={view === 'grid' ? () => setBig(p.id) : undefined} onView={() => setBig(p.id)} onEdit={() => edit(p)} onPalette={() => toPalette(p)}
                      
                      onSwap={() => {
                        if (!set) return;
                        if (!p.spec) return matchTo(p, set);
                        const s = swapToSet([p.spec.bg, ...p.spec.cols], set);
                        setMaker({ kind: 'make', p: null, spec: { ...p.spec, bg: s.cols[0], cols: s.cols.slice(1).filter((c): c is LColor => !!c) }, name: `${p.name} (${set.short})`, src: 's:' + set.id, was: s.was });
                      }} />} />
                </div>
              )}
            </>
          )}
        </section>
        )}
      </main>
      {bigAt >= 0 && (
        <Lightbox
          items={viewing.map((p) => ({ id: p.id, path: p.image_path ?? '', caption: p.name, art: swatchSvg(p, photoUrl(p.image_path, bump)) }))}
          index={bigAt}
          onIndex={(i) => setBig(viewing[i].id)}
          onClose={() => setBig(null)}
          under={() => <div className="lb-under"><Spots cols={viewing[bigAt].colors} /></div>}
          actions={whose === 'shared' ? undefined : () => <button className="btn icon" aria-label="Edit" title="Edit" onClick={() => { setBig(null); edit(viewing[bigAt]); }}><Pencil size={18} /></button>}
        />
      )}
      {maker && m && maker.kind === 'pic' && <PictureImport p={maker.p} pal={maker.pal} m={m} set={set} ctx={ctx} toast={toast} onClose={() => setMaker(null)} onSaved={saved} onDelete={remove} />}
      {maker && m && maker.kind === 'make' && <PatternMaker start={maker} m={m} set={set} ctx={ctx} toast={toast} onClose={() => setMaker(null)} onSaved={saved} onDelete={remove} />}
      {toastNode}
    </>
  );
}

const swatchSvg = (p: Pattern, photo: string | null | undefined) => `<svg viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg">${patternSwatch(p.spec, photo, 0.5, 0.5, 119, 119, 9, false, true)}</svg>`;

function PatternTile({ p, set, photo, onTap, onView, onEdit, onPalette, onSwap, onShared, friend, onCopy }: {
  p: Pattern; set: MSet | null; photo: string | null | undefined; onTap?: () => void; onView?: () => void; onEdit?: () => void; onPalette?: () => void; onAdd?: () => void; onSwap?: () => void;
  onShared?: (on: boolean) => void; friend?: string; onCopy?: () => void;
}) {
  const miss = set ? missingOf(p.colors, set).length : 0;
  return (
    <div className={`lb-tile${miss ? ' dim' : ''}`} onClick={onTap}>
      <button className="lb-thumb" aria-label={`View ${p.name}`} onClick={onView} dangerouslySetInnerHTML={{ __html: swatchSvg(p, photo) }} />
      <b>{p.name}</b>
      <small>{FROM_TXT[p.source]}{p.link ? ` · 🔗 ${shortLink(p.link)}` : ''}{p.tags.length ? ' · ' + p.tags.join(', ') : ''}</small>
      <Spots cols={p.colors} />
      <SetBadge cols={p.colors} set={set} />
      {friend ? (
        <div className="tp-opts"><FromTag name={friend} /><button className="btn primary small" onClick={onCopy}>Copy to mine</button>{onPalette && <button className="btn small icon plus-badge" aria-label="Make a palette" title="Make a palette" onClick={onPalette}><PaletteIcon size={15} /><i aria-hidden>+</i></button>}</div>
      ) : (
        <div className="tp-opts">
          <button className="btn small icon" aria-label="Edit" title="Edit" onClick={onEdit}><Pencil size={15} /></button>
          <button className="btn small icon plus-badge" aria-label="Make a palette" title="Make a palette" onClick={onPalette}><PaletteIcon size={15} /><i aria-hidden>+</i></button>
          <BasketAdd item={{ t: 'pattern', id: p.id, name: p.name, img: p.image_path, hexes: p.colors.map((c) => c.hex) }} />
          {miss > 0 && set && (p.found.length || p.spec) && <button className="btn small" onClick={onSwap}>🔁 {p.spec ? `${set.short} version` : `Match to ${set.short}`}</button>}
          {onShared && <ShareSwitch table="patterns" id={p.id} shared={p.shared !== false} what="this pattern" onChange={onShared} />}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ a picture: crop to the pattern, find its colors, match them to my markers
type Img = HTMLImageElement | ImageBitmap;
type FoundL = Found & { lab: Lab };
/** One of the picture's two crops: the picture it's cut from, the box, and whether it changed (so it gets saved again). */
interface Cut { img: Img; view: string; crop: Crop; fresh: boolean }
/** The crop box's shape (width ÷ height) for the small or the tall card: the same as the card's pattern box. */
const arOf = (tall: boolean) => { const b = PATTERN_BOX(tall); return b.w / b.h; };
const boxAt = (c: Crop, W: number, H: number): React.CSSProperties => ({ left: `${((c.cx - (c.side * c.ar) / 2) / W) * 100}%`, top: `${((c.cy - c.side / 2) / H) * 100}%`, width: `${((c.side * c.ar) / W) * 100}%`, height: `${(c.side / H) * 100}%` });
export function PictureImport({ p, pal, m, set, ctx, toast, onClose, onSaved, onDelete }: {
  p: Pattern | null; pal?: string; m: Markers; set: MSet | null; ctx: Ctx; toast: Toast; onClose: () => void; onSaved: (p: Pattern, add: boolean, tall: boolean) => void; onDelete: (p: Pattern) => void;
}) {
  // two crops, both kept so the Templates page can print either card: a square for the tall card and a wide box
  // for the small one (room for two shapes side by side). tall: the box being set, and the card shown.
  const [cuts, setCuts] = useState<{ sq: Cut; wide: Cut } | null>(null);
  const [tall, setTall] = useState(true);
  const [shots, setShots] = useState<{ sq: string | null; wide: string | null }>({ sq: null, wide: null });
  const which = tall ? 'sq' : 'wide';
  const cut = cuts?.[which] ?? null, other = cuts?.[tall ? 'wide' : 'sq'] ?? null;
  const img = cut?.img ?? null, crop = cut?.crop ?? null;
  const setCrop = (c: Crop) => setCuts((x) => (x ? { ...x, [which]: { ...x[which], crop: c, fresh: true } } : x));
  const [k, setK] = useState(5);
  const [opt, setOpt] = useState({ white: true, black: true, snap: true });
  const [found, setFound] = useState<FoundL[]>([]);
  const [picks, setPicks] = useState<(Pick | null)[]>([]);
  const [off, setOff] = useState<Set<number>>(new Set());
  const [name, setName] = useState(p?.name ?? '');
  const [from, setFrom] = useState<Exclude<PFrom, 'made'>>(p && p.source !== 'made' ? p.source : 'drew');
  const [link, setLink] = useState(p?.link ?? '');
  const [tags, setTags] = useState<Set<string>>(new Set(p?.tags ?? []));
  const [renaming, setRenaming] = useState<number | null>(null);
  const [mode, setMode] = useState<Mode>('both');
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const skip = useRef(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; cx: number; cy: number; k: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const pool = set?.list ?? m.pool;
  const match = (fl: Found[], snap: boolean) => matchAll(fl, snap, pool);
  // the colors: all of one of my palettes, or the ones found in the picture (plus any typed in by code)
  const palCols = (id: string) => poolOf(m, 'p:' + id).filter((c, i, a) => a.findIndex((x) => colId(x) === colId(c)) === i).map(plain);
  const startPal = pal && m.palettes.some((x) => x.id === pal) ? pal : '';
  const [palId, setPalId] = useState(startPal);
  const [byPal, setByPal] = useState(!!startPal || (!!p && !p.found.length && p.colors.length > 0));
  const palName = m.palettes.find((x) => x.id === palId)?.name ?? '';
  const [typed, setTyped] = useState<LColor[]>(() => (startPal ? palCols(startPal) : []));
  function pickPalette(id: string) {
    if (!id) { setByPal(false); setPalId(''); setTyped([]); return; }
    if (id === '_') return;
    setPalId(id); setByPal(true); setTyped(palCols(id)); setFound([]); setPicks([]); setOff(new Set());
  }
  const [typing, setTyping] = useState(false);
  const stash = useAsync(() => loadStash(), []);
  const codeIdx = useMemo(() => {
    const all = (stash.data?.entries ?? []).filter((e) => e.hex);
    const inSet = set ? all.filter((e) => set.keys.has(e.key)) : [];
    // the set I'm coloring with first, then everything else I have
    return buildCodeIndex([...inSet, ...all.filter((e) => !inSet.includes(e))]);
  }, [stash.data, set]);
  const addTyped = (h: CodeHit) => setTyped((t) => (t.some((c) => c.key === h.entry.key) ? t : [...t, { key: h.entry.key, code: h.entry.code || h.entry.name || '', hex: h.entry.hex!, name: h.entry.name || '' }]));

  // a new picture: both boxes on it, in the middle
  async function open(blob: Blob, fileName = '') {
    try {
      const bm = await loadBitmap(blob), view = URL.createObjectURL(blob);
      setCuts({ sq: { img: bm, view, crop: wholeCrop(bm, 0.7, 1), fresh: true }, wide: { img: bm, view, crop: wholeCrop(bm, 0.7, arOf(false)), fresh: true } });
      if (!name.trim() && fileName) setName(fileName);
    } catch { toast("That file didn't open as a picture. Try a JPG, PNG or HEIC photo.", undefined, true); }
  }
  // editing: each saved crop in its own box (an older pattern only has the square: its wide box starts on the middle of it)
  async function openSaved(sq: Blob, wide: Blob | null) {
    try {
      const a = await loadBitmap(sq), av = URL.createObjectURL(sq);
      const b = wide ? await loadBitmap(wide) : a, bv = wide ? URL.createObjectURL(wide) : av;
      const [aw, ah] = dims(a);
      setCuts({ sq: { img: a, view: av, crop: wholeCrop(a, 1, 1), fresh: Math.abs(aw / ah - 1) > 0.02 }, wide: { img: b, view: bv, crop: wholeCrop(b, 1, arOf(false)), fresh: false } });
    } catch { toast("The saved picture couldn't be loaded.", undefined, true); }
  }
  useEffect(() => {
    if (!p?.image_path) return;
    const go = () => {
      const u = photoUrl(p.image_path, go), w = p.wide_path ? photoUrl(p.wide_path, go) : null;
      if (u === undefined || w === undefined) return;
      if (!u) return toast("The saved picture couldn't be loaded.", undefined, true);
      skip.current = true; // keep the saved colors until something changes
      const fl = p.found.map((f) => ({ ...f, lab: labOf(f) }));
      setFound(fl);
      setPicks(p.colors.length >= fl.length ? p.colors.slice(0, fl.length).map((c, i) => ({ ...c, exact: !c.key, d: dE(fl[i].lab, labOf(c)) })) : match(fl, true));
      if (p.colors.length > fl.length) setTyped(p.colors.slice(fl.length));
      setShots({ sq: u, wide: w || u });
      const blob = (x: string) => fetch(x).then((r) => r.blob());
      Promise.all([blob(u), w ? blob(w) : null]).then(([a, b]) => openSaved(a, b)).catch(() => toast("The saved picture couldn't be loaded.", undefined, true));
    };
    go();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // find the colors again whenever a box or the options change: the colors in both boxes together
  useEffect(() => {
    if (!cuts || dragging) return;
    if (skip.current) { skip.current = false; return; }
    const h = setTimeout(() => {
      const a = cropCanvas(cuts.sq.img, cuts.sq.crop, 480), b = cropCanvas(cuts.wide.img, cuts.wide.crop, 480);
      setShots({ sq: a.toDataURL('image/jpeg', 0.85), wide: b.toDataURL('image/jpeg', 0.85) });
      if (byPal) return;
      const both = document.createElement('canvas'), bw = Math.round((240 * b.width) / b.height);
      both.width = 240 + bw; both.height = 240;
      const g = both.getContext('2d')!;
      g.drawImage(a, 0, 0, 240, 240); g.drawImage(b, 240, 0, bw, 240);
      const fl = photoColors(both, k, opt.white, opt.black);
      setFound(fl);
      setPicks(match(fl, opt.snap));
      setOff(new Set());
    }, 150);
    return () => clearTimeout(h);
  }, [cuts, k, opt, dragging, byPal]); // eslint-disable-line react-hooks/exhaustive-deps

  // paste a picture (Ctrl + V)
  useEffect(() => {
    const fn = (e: ClipboardEvent) => {
      const file = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith('image/'));
      if (file) { e.preventDefault(); open(file, name.trim() ? '' : 'Pasted picture'); }
    };
    document.addEventListener('paste', fn);
    return () => document.removeEventListener('paste', fn);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const kept = picks.map((c, i) => ({ c, i })).filter((x): x is { c: Pick; i: number } => !!x.c && !off.has(x.i));
  const finalName = name.trim() || 'Untitled pattern';
  const cardColors: LColor[] = [...kept.map((x) => x.c), ...typed];

  async function save(add: boolean) {
    if (!cuts || busy) return;
    setBusy(true);
    try {
      const pic = (c: Cut) => (c.fresh ? cropBlob(cropCanvas(c.img, c.crop, 640)) : null);
      const out = await savePattern({
        id: p?.id ?? null, name: finalName, source: from, link: from === 'online' || from === 'book' ? link.trim() || null : null, tags: [...tags],
        image_path: p?.image_path ?? null, wide_path: p?.wide_path ?? null,
        found: kept.map((x) => ({ hex: found[x.i].hex, share: +found[x.i].share.toFixed(3) })), colors: [...kept.map((x) => plain(x.c)), ...typed.map(plain)], spec: null,
      }, await pic(cuts.sq), await pic(cuts.wide));
      onSaved(out, add, tall);
    } catch (e) { toast(e instanceof Error ? e.message : 'Could not save it', undefined, true); setBusy(false); }
  }

  // the crop box: drag it, or tap where it should go
  const [W, H] = img ? dims(img) : [1, 1];
  const scaleOf = () => W / Math.max(1, wrapRef.current?.querySelector('img')?.clientWidth ?? W);
  const onDown = (e: React.PointerEvent) => {
    if (!img || !crop) return;
    const k2 = scaleOf();
    let c = crop;
    if (!(e.target as HTMLElement).closest('.lb-cbox')) {
      const r = wrapRef.current!.querySelector('img')!.getBoundingClientRect();
      c = clampCrop(img, { ...crop, cx: (e.clientX - r.left) * k2, cy: (e.clientY - r.top) * k2 });
      setCrop(c);
    }
    drag.current = { x: e.clientX, y: e.clientY, cx: c.cx, cy: c.cy, k: k2 };
    setDragging(true);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    e.preventDefault();
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || !img || !crop) return;
    setCrop(clampCrop(img, { ...crop, cx: d.cx + (e.clientX - d.x) * d.k, cy: d.cy + (e.clientY - d.y) * d.k }));
  };
  const onUp = () => { if (drag.current) { drag.current = null; setDragging(false); } };
  const pct = img && crop ? Math.round((crop.side / maxSide(img, crop.ar)) * 100) : 70;

  const main = !cuts ? (
    <>
      <div className={`lb-drop${over ? ' over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); const file = [...e.dataTransfer.files].find((x) => x.type.startsWith('image/')); if (file) open(file, file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ')); }}>
        <span className="big">📷</span>
        <b style={{ fontFamily: 'var(--font-display)', fontSize: '1.6rem' }}>{p ? 'Loading your picture…' : 'Drop a picture here'}</b>
        {!p && <>
          <label className="btn primary">Take or choose a photo<input type="file" accept="image/*" hidden onChange={(e) => { const file = e.target.files?.[0]; if (file) open(file, file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ')); }} /></label>
        </>}
      </div>
    </>
  ) : (
    <>
      <h3>1. Crop</h3>
      <p className="sub">Each card size gets its own box, so this pattern can print on either one.</p>
      <div className="tp-chips">
        <button className="filter" aria-pressed={tall} onClick={() => setTall(true)}>Tall card · square</button>
        <button className="filter" aria-pressed={!tall} onClick={() => setTall(false)}>Small card · wide box</button>
      </div>
      {!tall && !canKeepWide() && <p className="sub">Until your friend runs update 034, only the square is saved, and the small card shows the middle of it.</p>}
      <div className="lb-croparea">
        <div className="lb-cropwrap" ref={wrapRef} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {cut && <img src={cut.view} alt="Your picture" draggable={false} />}
          {crop && <div className="lb-cbox" style={boxAt(crop, W, H)} />}
          {/* the other card's box, when it's on the same picture */}
          {other && other.img === img && <div className="lb-cbox ghost" style={boxAt(other.crop, W, H)} title={tall ? 'The small card’s box' : 'The tall card’s box'} />}
        </div>
      </div>
      <label className="lb-rng"><span>{tall ? 'Square size' : 'Box size'}</span>
        <input type="range" min={15} max={100} value={pct} onChange={(e) => { if (img && crop) setCrop(clampCrop(img, { ...crop, side: (+e.target.value / 100) * maxSide(img, crop.ar) })); }} />
        <span>{pct}%</span></label>
      {!p && <div className="lb-row"><button className="btn small" onClick={() => { setCuts(null); setFound([]); setPicks([]); setShots({ sq: null, wide: null }); }}>Use a different picture</button></div>}
      <h3>2. Colors</h3>
      {m.palettes.length > 0 && (
        <label className="lb-field">Palette
          <select value={byPal ? palId || '_' : ''} onChange={(e) => pickPalette(e.target.value)}>
            <option value="">None, find them in the picture</option>
            {byPal && !palId && <option value="_">Saved colors</option>}
            {m.palettes.map((x) => <option key={x.id} value={x.id}>{x.name} · {x.colors.length}</option>)}
          </select>
        </label>
      )}
      {!byPal && <>
      <div className="tp-chips"><span className="sub">Find up to:</span>
        {[3, 4, 5, 6, 7, 8].map((n) => <button key={n} className="filter" aria-pressed={k === n} onClick={() => setK(n)}>{n}</button>)}
        <span className="sub">found {found.length}</span></div>
      <div className="lb-row" style={{ fontSize: '.85rem' }}>
        <label><input type="checkbox" checked={opt.white} onChange={(e) => setOpt({ ...opt, white: e.target.checked })} /> Leave out white</label>
        <label><input type="checkbox" checked={opt.black} onChange={(e) => setOpt({ ...opt, black: e.target.checked })} /> Leave out black lines</label>
        <label><input type="checkbox" checked={opt.snap} onChange={(e) => setOpt({ ...opt, snap: e.target.checked })} /> Use my markers{set ? <> in <b>{set.short}</b></> : ''}</label>
      </div>
      </>}
      <div className="lb-picols">
        {byPal ? null : found.length ? found.map((f, i) => {
          const c = picks[i], isOff = off.has(i);
          if (!c) return null;
          return (
            <div key={i} className={`lb-pirow${isOff ? ' off' : ''}`}>
              <i style={{ background: f.hex }} title="In the picture" /><span>→</span><i style={{ background: c.hex }} title={c.exact ? 'Exact color' : 'Your marker'} />
              <span>
                <b>{c.exact ? 'Exact' : c.code}</b>{' '}
                {renaming === i
                  ? <input autoFocus defaultValue={c.name} aria-label="Color name" onBlur={(e) => { const v = e.target.value.trim(); setPicks(picks.map((x, j) => (j === i && x ? { ...x, name: v || x.name } : x))); setRenaming(null); }} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
                  : <>{c.exact ? c.hex : c.name} <button className="lb-rename" title="Rename this color" onClick={() => setRenaming(i)}>✎</button></>}
                <span className="near">about {Math.max(1, Math.round(f.share * 100))}% of the colored part{c.exact ? '' : ' · ' + closeness(c.d)}</span>
              </span>
              <button className="tp-x" title={isOff ? 'Put it back' : 'Leave this color out'} onClick={() => { const s = new Set(off); if (isOff) s.delete(i); else s.add(i); setOff(s); }}>{isOff ? '↺' : '✕'}</button>
            </div>
          );
        }) : <p className="sub">No colors found.</p>}
        {typed.map((c, i) => (
          <div key={i} className="lb-pirow one">
            <i style={{ background: c.hex }} />
            <span className="lb-pitxt"><b>{c.code || c.hex}</b> {c.name}</span>
            <button className="tp-x" title="Take it out" onClick={() => setTyped(typed.filter((x) => x !== c))}>✕</button>
          </div>
        ))}
      </div>
      <div className="lb-row">
        <button className="btn small" aria-pressed={typing} onClick={() => setTyping(!typing)}>{typing ? 'Done typing' : '⌨️ Type marker codes'}</button>
      </div>
      {typing && (stash.data ? <CodePad idx={codeIdx} onAdd={addTyped} addedKeys={new Set(typed.map((c) => c.key ?? ''))} /> : <Loading what="your markers" />)}
      <h3>3. Details</h3>
      <label className="lb-field">Name<input value={name} placeholder="Give it a name" onChange={(e) => setName(e.target.value)} /></label>
      <div className="tp-chips"><span className="sub">From:</span>
        {FROM.map(([v, l]) => <button key={v} className="filter" aria-pressed={from === v} onClick={() => setFrom(v)}>{l}</button>)}</div>
      {(from === 'online' || from === 'book') && (
        <label className="lb-field">{from === 'online' ? 'Link' : 'Book and page'}
          <input value={link} placeholder={from === 'online' ? 'Paste the link' : 'Book, page'} onChange={(e) => setLink(e.target.value)} /></label>
      )}
      <div className="lb-field">Tags<TagInput value={[...tags]} onChange={(v) => setTags(new Set(v))} suggestions={PTAGS} /></div>
      {p?.id && <div className="mt-4"><InspirationBoard link={{ kind: 'pattern', id: p.id }} /></div>}
    </>
  );

  return (
    <LibModal
      title={p ? 'Edit pattern' : 'Add a picture of a pattern'} onClose={onClose} main={main}
      side={img ? <>
        <b>Your {tall ? 'tall' : 'small'} card</b>
        <ModeChips mode={mode} setMode={setMode} />
        <CardSvg w={144} h={tall ? 378 : 189} body={patternCard({ name: finalName, spec: null, photo: tall ? shots.sq : shots.wide, colors: cardColors }, tall, { ...ctx, mode })} scale={tall ? 1.05 : 1.6} />
      </> : byPal && palName ? <><b>Palette</b><span className="sub">{palName}</span><Spots cols={typed} /></> : null}
      foot={<>
        <span>{p ? <button className="btn small lb-del" onClick={() => onDelete(p)}>🗑 Delete this pattern</button> : <span />}</span>
        <div className="tp-opts">
          <button className="btn" onClick={onClose}>Cancel</button>
          {img && <button className="btn" disabled={busy} onClick={() => save(false)}>Save</button>}
          {img && <button className="btn primary" disabled={busy} onClick={() => save(true)}>Save + add to basket</button>}
        </div>
      </>}
    />
  );
}

// ------------------------------------------------------------------ the pattern maker
const RANGES: ['size' | 'gap' | 'turn', string, number, number][] = [['size', 'Size', 6, 40], ['gap', 'Space', 0, 24], ['turn', 'Turn', 0, 90]];
export function PatternMaker({ start, m, set, ctx, toast, onClose, onSaved, onDelete }: {
  start: Extract<Maker, { kind: 'make' }>; m: Markers; set: MSet | null; ctx: Ctx; toast: Toast;
  onClose: () => void; onSaved: (p: Pattern, add: boolean, tall: boolean) => void; onDelete: (p: Pattern) => void;
}) {
  const p = start.p;
  const startPal = start.pal && m.palettes.some((x) => x.id === start.pal) ? start.pal : null;
  const [src, setSrc] = useState(start.src ?? (startPal ? 'p:' + startPal : set ? 's:' + set.id : 'all'));
  const [spec, setSpec] = useState<PSpec>(() => {
    if (start.spec) return start.spec;
    if (p?.spec) return { ...p.spec, cols: [...p.spec.cols] };
    const pool = poolOf(m, src);
    if (startPal && pool.length) return { motif: 'dots', layout: 'brick', size: 14, gap: 9, turn: 0, bg: null, cols: pool.slice(0, 3).map(plain) };
    return { motif: 'dots', layout: 'brick', size: 14, gap: 9, turn: 0, bg: null, cols: [pool[Math.floor(pool.length * 0.15)], pool[Math.floor(pool.length * 0.55)]].filter(Boolean).map(plain) };
  });
  const [slot, setSlot] = useState(0);
  const [name, setName] = useState(start.name ?? p?.name ?? '');
  const [tags, setTags] = useState<Set<string>>(new Set(p?.tags ?? []));
  const [tall, setTall] = useState(false);
  const [mode, setMode] = useState<Mode>('both');
  const [was] = useState<Record<string, string>>(start.was ?? {});
  const [busy, setBusy] = useState(false);
  const up = (x: Partial<PSpec>) => setSpec((s) => ({ ...s, ...x }));
  // pull in a saved palette: all its colors come with the pattern, the first ones fill the spots,
  // and the colors to pick from become that palette
  const palCols = (id: string) => poolOf(m, 'p:' + id).filter((c, i, a) => a.findIndex((x) => colId(x) === colId(c)) === i).map(plain);
  const [pal, setPal] = useState<string | null>(startPal);
  const [extra, setExtra] = useState<LColor[]>(() => {
    if (startPal && !start.spec && !p?.spec) return palCols(startPal);
    const drawn = p?.spec ? [p.spec.bg, ...p.spec.cols].filter((c): c is LColor => !!c).map(colId) : [];
    return (p?.colors ?? []).filter((c) => !drawn.includes(colId(c)));
  });
  function pullPalette(id: string) {
    const cols = palCols(id);
    if (!cols.length) return;
    up({ cols: cols.slice(0, 3) });
    setExtra(cols);
    setSrc('p:' + id);
    setSlot(0);
    setPal(id);
  }

  const cellish = !SIMPLE.some(([k]) => k === spec.motif) || spec.motif === 'dots';
  const auto = `${spec.cols[0]?.name || spec.cols[0]?.code || 'Plain'} ${motifName(spec.motif).toLowerCase()}`;
  const finalName = name.trim() || auto;
  const colors = [...spec.cols, ...(spec.bg ? [spec.bg] : []), ...extra].filter((c, i, a) => a.findIndex((x) => colId(x) === colId(c)) === i);
  const bw = isBW(mode), c0 = spec.cols[0]?.hex ?? '#fff', pool = poolOf(m, src);
  const mini = (k: string) => SIMPLE.some(([x]) => x === k)
    ? `<svg viewBox="0 0 34 34" width="32" height="32"><rect width="34" height="34" fill="${spec.bg?.hex ?? '#fff'}"/>${patternArt({ ...spec, motif: k, size: k === 'dots' ? 8 : k === 'scales' ? 11 : 5, gap: k === 'dots' ? 4 : 3, layout: 'brick', turn: 0 }, 34, 34, false)}</svg>`
    : `<svg viewBox="-1 -1 26 26" width="28" height="28">${shapePaths(k, c0)}</svg>`;
  const slotBtn = (i: number, c: LColor | null, label: string) => (
    <button key={i} className={`lb-slot${i === -1 && !c ? ' paper' : ''}`} aria-pressed={slot === i} onClick={() => setSlot(i)}>
      <i style={c ? { background: c.hex } : undefined} />
      <span><b>{label}</b><br />{c ? `${c.code} ${c.name}` : 'paper white'}{c && was[colId(c)] && <> <span className="lb-was">for {was[colId(c)]}</span></>}</span>
    </button>
  );

  async function save(add: boolean) {
    if (busy) return;
    setBusy(true);
    try {
      const out = await savePattern({ id: p?.id ?? null, name: finalName, source: 'made', link: null, tags: [...tags], image_path: null, found: [], colors: colors.map(plain), spec: { ...spec, bg: spec.bg && plain(spec.bg), cols: spec.cols.map(plain) } });
      onSaved(out, add, tall);
    } catch (e) { toast(e instanceof Error ? e.message : 'Could not save it', undefined, true); setBusy(false); }
  }

  return (
    <LibModal
      title={p ? 'Edit pattern' : 'Make a pattern'} onClose={onClose}
      main={<>
        <label className="lb-field">Name<input value={name} placeholder={auto} onChange={(e) => setName(e.target.value)} /></label>
        <h3>Pattern</h3>
        <div className="lb-motifs">{SIMPLE.map(([k, l]) => <button key={k} className="lb-motif" aria-pressed={spec.motif === k} onClick={() => up({ motif: k, ...(k === 'gingham' || k === 'scales' ? { gap: Math.min(spec.gap, k === 'scales' ? 2 : 24) } : {}), ...(k === 'plaid' && spec.motif !== 'plaid' && !spec.turn ? { turn: 45 } : {}) })}><span dangerouslySetInnerHTML={{ __html: mini(k) }} />{l}</button>)}</div>
        <h3>Or one of your shapes</h3>
        <div className="lb-motifs">{SH.order.map((k) => <button key={k} className="lb-motif" aria-pressed={spec.motif === k} title={motifName(k)} onClick={() => up({ motif: k })}><span dangerouslySetInnerHTML={{ __html: mini(k) }} />{motifName(k)}</button>)}</div>
        {cellish && <div className="tp-chips"><span className="sub">Layout:</span>{LAYOUTS.map(([k, l]) => <button key={k} className="filter" aria-pressed={spec.layout === k} onClick={() => up({ layout: k })}>{l}</button>)}</div>}
        <div>{RANGES.map(([k, l, a, b]) => (
          <label key={k} className="lb-rng"><span>{k === 'turn' && !cellish ? 'Direction' : l}</span>
            <input type="range" min={a} max={b} value={spec[k]} onChange={(e) => up({ [k]: +e.target.value })} /><span>{spec[k]}{k === 'turn' ? '°' : ''}</span></label>
        ))}</div>
        <h3>Colors</h3>
        {m.palettes.length > 0 && (
          <div className="lb-row">
            <label className="text-sm">🎨 Palette{' '}
              <select value={pal ?? ''} onChange={(e) => { if (e.target.value) pullPalette(e.target.value); else { setPal(null); setExtra([]); } }}>
                <option value="">Pick a palette…</option>
                {m.palettes.map((x) => <option key={x.id} value={x.id}>{x.name} · {x.colors.length}</option>)}
              </select>
            </label>
          </div>
        )}
        <div className="lb-slots">
          {slotBtn(-1, spec.bg, 'Background')}
          {spec.cols.map((c, i) => slotBtn(i, c, `Color ${i + 1}`))}
          {spec.cols.length < 3 && <button className="btn small" onClick={() => { const n = pool.find((c) => !spec.cols.some((x) => colId(x) === colId(c))) ?? m.pool[0]; if (n) { up({ cols: [...spec.cols, plain(n)] }); setSlot(spec.cols.length); } }}>＋ Color</button>}
          {spec.cols.length > 1 && <button className="btn small" onClick={() => { up({ cols: spec.cols.slice(0, -1) }); setSlot(Math.min(slot, spec.cols.length - 2)); }}>− Color</button>}
          {slot === -1 && spec.bg && <button className="btn small" onClick={() => up({ bg: null })}>Back to paper white</button>}
        </div>
        <SrcChips m={m} cur={src} onPick={setSrc} />
        <div className="lb-colgrid">
          {pool.map((c) => <ColBtn key={colId(c)} c={c} on={slot === -1 ? spec.bg ? colId(spec.bg) === colId(c) : false : spec.cols[slot] ? colId(spec.cols[slot]) === colId(c) : false}
            onClick={() => (slot === -1 ? up({ bg: plain(c) }) : up({ cols: spec.cols.map((x, i) => (i === slot ? plain(c) : x)) }))} />)}
        </div>
        <div className="lb-field">Tags<TagInput value={[...tags]} onChange={(v) => setTags(new Set(v))} suggestions={PTAGS} /></div>
        {p?.id && <div className="mt-4"><InspirationBoard link={{ kind: 'pattern', id: p.id }} /></div>}
      </>}
      side={<>
        <b>Your pattern</b>
        <span style={{ display: 'block', width: '100%', lineHeight: 0 }} dangerouslySetInnerHTML={{ __html: `<svg class="lb-big" viewBox="0 0 216 216" xmlns="http://www.w3.org/2000/svg">${spec.bg && !bw ? `<rect width="216" height="216" fill="${spec.bg.hex}"/>` : ''}${patternArt(spec, 216, 216, bw)}</svg>` }} />
        <ModeChips mode={mode} setMode={setMode} />
        <div className="tp-chips" style={{ justifyContent: 'center' }}>
          <button className="filter" aria-pressed={!tall} onClick={() => setTall(false)}>Small card</button>
          <button className="filter" aria-pressed={tall} onClick={() => setTall(true)}>Tall card</button>
        </div>
        <CardSvg w={144} h={tall ? 378 : 189} body={patternCard({ name: finalName, spec, colors }, tall, { ...ctx, mode })} scale={tall ? 1.05 : 1.45} />
      </>}
      foot={<>
        <span>{p ? <button className="btn small lb-del" onClick={() => onDelete(p)}>🗑 Delete this pattern</button> : <span />}</span>
        <div className="tp-opts">
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn" disabled={busy || !spec.cols.length} onClick={() => save(false)}>Save</button>
          <button className="btn primary" disabled={busy || !spec.cols.length} onClick={() => save(true)}>Save + add to basket</button>
        </div>
      </>}
    />
  );
}
