'use client';
// One coloring session: the page palette, inspiration photos, tutorials, and palette, blend and pattern cards, all on one
// screen to keep open while coloring. The cards are drawn exactly like the Templates cards (same shapes, font
// and print style), filled in with their colors and codes by default. Tap any card or photo to see it big.
// At the top, always in reach: a look-up bar (hex, marker code, tutorial; see SessionFind).
// Everything sits on a letter page, where I put it (see SessionBoard), and prints that way (SessionPrint).
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Brush, Check, Flag, ChevronDown, ChevronLeft, ChevronRight, MapPin, Minimize2, Plus, Printer, Search, Settings, Sparkles, Sun, SunDim, Trash2, Undo2, X } from 'lucide-react';
import { deleteSession, KINDS, loadSession, SESSIONS_UPDATE, updateSession, type ColoringSession, type SessionPatch, type SItem, type SKind } from '@/lib/sessions';
import { loadSources, type Sources } from '@/lib/templates/sources';
import { DEFAULT_STYLE, drawItem, loadSaved, type NewItem, type Style } from '@/lib/templates/sheet';
import { assignShapes, CARD_SIZES, clearMeasure, compactBlendH, FONT_LOADS, MATCH_FILL, PAGE_MODES, PATTERN_SPOTS, sizeFor, svgCard, TUTORIAL_H, TUTORIAL_W, type Ctx, type Match, type Mode } from '@/lib/templates/draw';
import { combineSets, type MSet } from '@/lib/library/markers';
import { loadPaperPresets, PRESETS } from '@/lib/paper';
import { MEDIA, mediumLabel } from '@/lib/data';
import { loadInspirations, type Inspiration } from '@/lib/inspiration';
import { Lightbox, type LightboxItem } from '@/components/Lightbox';
import { tilePic, usePictureUrls, whereOf, type Tutorial } from '@/lib/library/tutorials';
import { Thumb } from '@/components/Thumb';
import { ErrorNote, Loading, lockScroll, PageHead, Sheet, useAsync, useToast } from '@/components/ui';
import { signedUrl, supabase } from '@/lib/supabase';
import { photoUrl } from '@/lib/library/patterns';
import { categoryLabel } from '@/lib/tags';
import { CW, fitOne, inOrder, layout, PAGE_H, PAGE_W, pageOf, pagesOf, pt, RH, ROWS, tidyUp, type Box, type Boxes, type Tile } from '@/lib/sessionBoard';
import { SessionBoard, type BoardTile } from './SessionBoard';
import { graySvg } from '@/lib/grayscale';
import { notesBody, SessionPrint } from './SessionPrint';
import { SessionFind } from './SessionFind';
import { FinishedSheet } from '@/components/FinishedSheet';
import '@/components/templates/templates.css';
import './sessions.css';

const SECTIONS: { k: SKind; title: string }[] = [
  { k: 'page', title: 'Page palette' },
  { k: 'insp', title: 'Inspiration' },
  { k: 'palette', title: 'Palettes' },
  { k: 'blend', title: 'Blends' },
  { k: 'pattern', title: 'Patterns' },
  { k: 'tsteps', title: 'Tutorials' }, // its add window picks steps, worksheet or both
];
const NOTES = 'notes';
const STEPS = 'tsteps:';
/** Which side of a tutorial to open. */
type Which = 'steps' | 'sheet' | 'both';
const keyOf = (x: SItem) => `${x.t}:${x.id}`;

/** A photo on the board: the small copy, or the viewing copy when the tile is big. */
function Photo({ it, big }: { it: Inspiration; big: boolean }) {
  const [url, setUrl] = useState<string | null>(null);
  const path = big ? it.image_path : it.thumb_path ?? it.image_path;
  useEffect(() => { let on = true; signedUrl(path).then((u) => { if (on && u) setUrl(u); }).catch(() => {}); return () => { on = false; }; }, [path]);
  // eslint-disable-next-line @next/next/no-img-element
  return url ? <img className="sb-photo" src={url} alt="" draggable={false} /> : <span className="sb-photo" />;
}

/** A tutorial's color steps on the board: the whole picture, never cropped. */
function StepsPic({ path }: { path: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { let on = true; signedUrl(path).then((u) => { if (on && u) setUrl(u); }).catch(() => {}); return () => { on = false; }; }, [path]);
  // eslint-disable-next-line @next/next/no-img-element
  return url ? <img className="sb-photo sb-steps" src={url} alt="" draggable={false} /> : <span className="sb-photo sb-steps" />;
}

interface Card { key: string; t: SKind; id: string; name: string; o: NewItem; w: number; h: number }

/** The card a session item shows as (null when it's gone, e.g. the palette was deleted). */
function cardOf(x: SItem, src: Sources, mode: Mode, set: string | null): Card | null {
  const st = set ? { set } : {};
  const base = { key: `${x.t}:${x.id}`, t: x.t, id: x.id };
  if (x.t === 'page') {
    const plan = src.plan.get(x.id);
    return plan ? { ...base, name: plan.name, o: { kind: 'page', plan: x.id, mode, ...st }, w: 288, h: 378 } : null;
  }
  if (x.t === 'palette') {
    const pal = src.pal.get('p:' + x.id);
    if (!pal) return null;
    const size = sizeFor(pal.colors.length || 6);
    const [w, h] = CARD_SIZES[size];
    return { ...base, name: pal.name, o: { kind: 'card', pal: pal.key, size, mode, ...st }, w, h };
  }
  if (x.t === 'blend') {
    const b = src.blends.get(x.id);
    return b ? { ...base, name: b.name, o: { kind: 'myBlend', ref: x.id, compact: true, mode, ...st }, w: 144, h: compactBlendH(b.colors.length) } : null;
  }
  if (x.t === 'pattern') {
    const p = src.patterns.get(x.id);
    if (!p) return null;
    const tall = p.colors.length > PATTERN_SPOTS(false);
    return { ...base, name: p.name, o: { kind: 'pattern', ref: x.id, tall, mode, ...st }, w: 144, h: tall ? 378 : 189 };
  }
  if (x.t === 'tsheet') {
    const t = src.tutorials.get(x.id);
    return t ? { ...base, name: `${t.name} worksheet`, o: { kind: 'tutorial', ref: x.id, mode }, w: TUTORIAL_W, h: TUTORIAL_H } : null;
  }
  return null; // photos and tutorial steps are pictures, not cards
}

async function loadAll(id: string) {
  const [one, src, style, insp, papers] = await Promise.all([
    loadSession(id),
    loadSources(),
    loadSaved().then((x) => x.saved.style).catch(() => DEFAULT_STYLE),
    loadInspirations().catch(() => [] as Inspiration[]),
    loadPaperPresets().catch(() => PRESETS),
  ]);
  return { ...one, src, style, insp, papers };
}

/** Short paper names for the phone's top bar. */
const PAPER_SHORT: Record<string, string> = { white: 'White', cream: 'Cream', tooth: 'Textured' };

/** Keep the screen from dimming while the session is open (where the browser can). */
function useWakeLock(on: boolean) {
  useEffect(() => {
    if (!on || typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null, live = true;
    const get = () => navigator.wakeLock.request('screen').then((l) => { if (live) lock = l; else l.release().catch(() => {}); }).catch(() => {});
    get();
    const vis = () => { if (document.visibilityState === 'visible') get(); };
    document.addEventListener('visibilitychange', vis);
    return () => { live = false; document.removeEventListener('visibilitychange', vis); lock?.release().catch(() => {}); };
  }, [on]);
}

export function SessionView({ id }: { id: string }) {
  const router = useRouter();
  const toast = useToast();
  const { data, error, loading } = useAsync(() => loadAll(id), [id]);
  const [s, setS] = useState<ColoringSession | null>(null);
  const [settings, setSettings] = useState(false);
  const [ending, setEnding] = useState(false);
  const [adding, setAdding] = useState<SKind | null>(null);
  const [view, setView] = useState<number | null>(null);
  const [peek, setPeek] = useState<Card | null>(null); // a card found with the look-up bar, shown big
  const [peekPic, setPeekPic] = useState<LightboxItem | null>(null); // a tutorial's steps found with the look-up bar
  const [menu, setMenu] = useState<'sets' | 'paper' | null>(null);
  const [photo, setPhoto] = useState<number | null>(null);
  const [noting, setNoting] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [bw, setBw] = useState(false); // print in black & white (remembered on this device: it's about the printer)
  const [past, setPast] = useState<Pick<ColoringSession, 'items' | 'notes' | 'prefs'>[]>([]); // how it was before each change, for Undo
  const [fontsReady, setFontsReady] = useState(false);
  const [artV, setArtV] = useState(0);
  const bump = useCallback(() => setArtV((v) => v + 1), []);
  const [awake, setAwake] = useState(false);
  const [canWake, setCanWake] = useState(false);
  const local = !!data?.local;

  useEffect(() => {
    if (!data?.s) return;
    setS(data.s);
    updateSession(data.s.id, { opened_at: new Date().toISOString() }, data.local).catch(() => {});
  }, [data]);
  // the cards' fonts must be loaded before text is measured
  useEffect(() => {
    let live = true;
    Promise.all(FONT_LOADS.map((f) => document.fonts.load(f))).catch(() => {}).finally(() => { if (live) { clearMeasure(); setFontsReady(true); } });
    return () => { live = false; };
  }, []);
  useEffect(() => {
    setCanWake('wakeLock' in navigator);
    try { setBw(localStorage.getItem('cg-session-print') === 'bw'); } catch {}
    try { setAwake(localStorage.getItem('cg-session-awake') !== 'off'); } catch { setAwake(true); }
  }, []);
  useWakeLock(awake && canWake);

  const save = useCallback((patch: SessionPatch) => {
    setS((cur) => (cur ? { ...cur, ...patch } : cur));
    updateSession(id, patch, local).catch((e) => toast(e instanceof Error ? e.message : 'Could not save'));
  }, [id, local, toast]);

  const src = data?.src ?? null;
  const style: Style = data?.style ?? DEFAULT_STYLE;
  const mode: Mode = s?.prefs.mode ?? 'both';
  // the sets I'm coloring with (as one) and the paper: cards switch to them and the look-up bar suggests from them
  const allSets = useMemo(() => src?.markers?.sets ?? [], [src]);
  const chosen = useMemo(() => allSets.filter((x) => s?.prefs.sets?.includes(x.id)), [allSets, s?.prefs.sets]);
  const set = chosen.length ? chosen.map((x) => x.id).join(',') : null;
  const using = useMemo(() => combineSets(chosen), [chosen]);
  const paper = (data?.papers ?? PRESETS).find((p) => p.id === s?.prefs.paper) ?? null;
  const ctx: Ctx = useMemo(
    () => ({ mode, font: style.font, theme: style.theme, assign: assignShapes(style.set, style.order, style.seed), badges: true, paper: paper && { paper: paper.paper, desat: paper.desat } }),
    [mode, style, paper],
  );
  const insp = useMemo(() => new Map((data?.insp ?? []).map((i) => [i.id, i])), [data]);

  // every card in the session, in section order (the big viewer steps through these)
  const cards = useMemo(() => {
    if (!src || !s) return [] as Card[];
    return KINDS.filter((k) => k !== 'insp' && k !== 'tsteps').flatMap((k) => s.items.filter((x) => x.t === k).map((x) => cardOf(x, src, mode, set)).filter((c): c is Card => !!c));
  }, [src, s, mode, set]);
  const cache = useMemo(() => new Map<string, string>(), [ctx, src, artV, fontsReady, set]); // eslint-disable-line react-hooks/exhaustive-deps
  // the big viewer draws the card large (scale 5) and lets CSS shrink it to fit the screen
  const svgOf = useCallback((c: Card, big = false) => {
    const k = c.key + (big ? ':big' : '');
    let out = cache.get(k);
    if (out == null) {
      out = svgCard(c.w, c.h, drawItem({ ...c.o, id: -1, pos: null }, src, ctx, bump), big ? 5 : 1, big ? 'tp-paper' : 'tp-paper ss-paper');
      if (ctx.paper) out = out.replace('<svg ', `<svg style="background:${ctx.paper.paper}" `); // the card on the paper too
      cache.set(k, out);
    }
    return out;
  }, [cache, src, ctx, bump]);

  // the board: everything that's still there, and where it sits
  const tiles = useMemo(() => {
    const out: Tile[] = [];
    for (const k of KINDS) for (const x of s?.items ?? []) if (x.t === k) {
      const c = cards.find((y) => y.key === keyOf(x));
      if (c) out.push({ key: c.key, w: Math.round(c.w / CW), h: Math.ceil(c.h / RH - 0.05), lock: true });
      else if (k === 'insp' && insp.has(x.id)) out.push({ key: keyOf(x), w: 6, h: 6, lock: false });
      else if (k === 'tsteps') {
        // half the page wide, as tall as the picture needs: it keeps its shape, so all the steps always show
        const t = src?.tutorials.get(x.id);
        if (t) out.push({ key: keyOf(x), w: 12, h: Math.max(3, Math.min(ROWS, Math.round((12 * CW * (t.steps_h || 3)) / (t.steps_w || 4) / RH))), lock: true });
      }
    }
    if (s?.notes) out.push({ key: NOTES, w: 12, h: 5, lock: false });
    return out;
  }, [s?.items, s?.notes, cards, insp, src]);
  const boxes = useMemo(() => {
    const saved: Boxes = new Map();
    for (const x of s?.items ?? []) if (x.at) saved.set(keyOf(x), x.at);
    if (s?.prefs.notesAt) saved.set(NOTES, s.prefs.notesAt);
    return layout(tiles, saved);
  }, [tiles, s?.items, s?.prefs.notesAt]);
  // the printed pages: true colors (no paper tint or stand-in dots), and the photos in their bigger copy.
  // Black & white: cards as outlines with their codes, notes without their tint, pictures in gray.
  const print = useMemo(() => {
    if (!printing || !src || !fontsReady) return null;
    const plain: Ctx = { ...ctx, badges: false, paper: null }, how: { mode?: Mode } = bw ? { mode: 'bw' } : {};
    let ready = true;
    const pages = Array.from({ length: pagesOf(boxes) }, () => '');
    for (const [key, b] of boxes) {
      const r = pt(b), c = cards.find((y) => y.key === key);
      let body = '';
      if (c) {
        const k = Math.min(r.w / (c.w + 6), r.h / (c.h + 6));
        body = `<g transform="translate(${(r.w - c.w * k) / 2},${(r.h - c.h * k) / 2}) scale(${k})">${drawItem({ ...c.o, ...how, id: -1, pos: null }, src, plain, bump)}</g>`;
      } else if (key === NOTES) body = notesBody(s?.notes ?? '', r.w, r.h, bw);
      else {
        const tut = key.startsWith(STEPS) ? src.tutorials.get(key.slice(STEPS.length)) : undefined;
        const it = tut ? undefined : insp.get(key.slice('insp:'.length));
        const url = tut ? photoUrl(tut.steps_path, bump) : it && photoUrl(it.image_path ?? it.thumb_path, bump);
        if (url === undefined) ready = false;
        if (url) body = `<image x="3" y="3" width="${r.w - 6}" height="${r.h - 6}" preserveAspectRatio="xMidYMid ${tut ? 'meet' : 'slice'}" href="${url}"/>`;
      }
      pages[pageOf(b.y)] += `<g transform="translate(${r.x},${r.y})">${body}</g>`;
    }
    const svgs = pages.map((p) => `<svg class="tp-paper" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${PAGE_W} ${PAGE_H}" style="aspect-ratio:${PAGE_W}/${PAGE_H}">${p}</svg>`);
    if (!bw) return { ready, svgs };
    const gray = svgs.map((x) => graySvg(x, bump));
    return { ready: ready && gray.every((g) => g.ready), svgs: gray.map((g) => g.svg) };
  }, [printing, bw, src, fontsReady, ctx, boxes, cards, insp, s?.notes, bump, artV]); // eslint-disable-line react-hooks/exhaustive-deps
  const closePrint = useCallback(() => setPrinting(false), []);

  if (error) return <><PageHead back={{ href: '/sessions', label: 'Sessions' }} eyebrow="Coloring session" title="Session" /><main className="wrap"><ErrorNote error={error} /></main></>;
  if (loading || !data || !fontsReady) return <><PageHead back={{ href: '/sessions', label: 'Sessions' }} eyebrow="Coloring session" title="Session" /><main className="wrap"><Loading what="your session" /></main></>;
  if (!data.s || !s || !src) return (
    <><PageHead back={{ href: '/sessions', label: 'Sessions' }} eyebrow="Coloring session" title="Not found" />
      <main className="wrap"><p className="note">This session isn&apos;t here. It may have been deleted{local ? ', or it was made on another device' : ''}.</p></main></>
  );

  // every picture that opens big: my inspiration photos, then the tutorials' color steps
  const stepsOf = (t: Tutorial): LightboxItem & { key: string } => ({ key: STEPS + t.id, id: t.id, path: t.steps_path, caption: `${t.name} · ${whereOf(t)}` });
  const photos: (LightboxItem & { key: string })[] = [
    ...s.items.filter((x) => x.t === 'insp').map((x) => insp.get(x.id)).filter((i): i is Inspiration => !!i).map((p) => ({ key: `insp:${p.id}`, id: p.id, path: p.image_path, caption: p.note || p.source || 'Inspiration' })),
    ...s.items.filter((x) => x.t === 'tsteps').map((x) => src.tutorials.get(x.id)).filter((t): t is Tutorial => !!t).map(stepsOf),
  ];
  // what's on the board and where: every change can be undone
  const change = (patch: SessionPatch) => { setPast((p) => [...p.slice(-29), { items: s.items, notes: s.notes, prefs: s.prefs }]); save(patch); };
  const remove = (key: string) => {
    if (key === NOTES) return change({ notes: null });
    change({ items: s.items.filter((y) => keyOf(y) !== key) });
  };
  const arrange = (to: Boxes) => change({ items: s.items.map((x) => { const at = to.get(keyOf(x)); return at ? { ...x, at } : x; }), prefs: { ...s.prefs, notesAt: to.get(NOTES) ?? s.prefs.notesAt } });
  const undo = () => {
    const back = past.at(-1);
    if (!back) return;
    setPast(past.slice(0, -1));
    save({ items: back.items, notes: back.notes, prefs: { ...s.prefs, notesAt: back.prefs.notesAt } });
  };
  const open = (key: string) => {
    if (key === NOTES) return setNoting(true);
    const i = cards.findIndex((c) => c.key === key);
    if (i >= 0) return setView(i);
    const j = photos.findIndex((p) => p.key === key);
    if (j >= 0) setPhoto(j);
  };
  const boardTiles: BoardTile[] = tiles.map((t) => {
    const b: Box | undefined = boxes.get(t.key), c = cards.find((y) => y.key === t.key);
    if (c) return { ...t, name: c.name, view: <span className="sb-card" dangerouslySetInnerHTML={{ __html: svgOf(c) }} /> };
    if (t.key === NOTES) {
      const w = (b?.w ?? t.w) * CW, h = (b?.h ?? t.h) * RH;
      return { ...t, name: 'Notes', view: <span className="sb-card sb-notes" dangerouslySetInnerHTML={{ __html: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">${notesBody(s.notes ?? '', w, h)}</svg>` }} /> };
    }
    if (t.key.startsWith(STEPS)) {
      const tut = src.tutorials.get(t.key.slice(STEPS.length))!;
      return { ...t, name: `${tut.name} steps`, view: <StepsPic path={tut.steps_path} /> };
    }
    const it = insp.get(t.key.slice('insp:'.length))!;
    return { ...t, name: it.note || 'inspiration photo', view: <Photo it={it} big={(b?.w ?? 0) > 9 || (b?.h ?? 0) > 9} /> };
  });
  // things in the session that were deleted since (not counting a library that couldn't be read this time)
  const gone = s.items.filter((x) => !tiles.some((t) => t.key === keyOf(x)) && (x.t === 'insp' ? data.insp.length > 0 : x.t === 'blend' || x.t === 'pattern' ? src.libLoaded : x.t === 'tsteps' || x.t === 'tsheet' ? src.tutLoaded : true));
  const addItems = (list: SItem[]) => {
    const fresh = list.filter((x) => !s.items.some((y) => y.t === x.t && y.id === x.id));
    const patch: SessionPatch = { items: [...s.items, ...fresh] };
    const page = fresh.find((x) => x.t === 'page');
    if (page && !s.project_id) patch.project_id = page.id;
    if (fresh.length) change(patch);
    setAdding(null);
    if (fresh.length) toast(`Added ${fresh.length}`);
  };
  const add = (k: SKind, ids: string[]) => addItems(ids.map((i) => ({ t: k, id: i })));
  /** A tutorial's steps, its worksheet, or both (the steps first, so they sit side by side). */
  const addTutorials = (ids: string[], which: Which) => addItems(ids.flatMap((i) => [...(which !== 'sheet' ? [{ t: 'tsteps' as const, id: i }] : []), ...(which !== 'steps' ? [{ t: 'tsheet' as const, id: i }] : [])]));

  return (
    <>
      <div className={printing ? 'tp-screen' : undefined}>
      <PageHead back={{ href: '/sessions', label: 'Sessions' }} eyebrow="Coloring session" title={s.name}>
        {canWake && (
          <button className="btn small" aria-pressed={awake} onClick={() => { const v = !awake; setAwake(v); try { localStorage.setItem('cg-session-awake', v ? 'on' : 'off'); } catch {} toast(v ? 'The screen stays on while this is open' : 'The screen can turn off again'); }}>
            {awake ? <Sun size={16} /> : <SunDim size={16} />} {awake ? 'Screen stays on' : 'Screen can sleep'}
          </button>
        )}
        <button className="btn small" aria-expanded={settings} onClick={() => setSettings((v) => !v)}><Settings size={16} /> Settings</button>
        {tiles.length > 0 && <button className="btn small primary" onClick={() => setPrinting(true)}><Printer size={16} /> Print</button>}
        <button className="btn small" onClick={() => setEnding(true)}><Flag size={16} /> End</button>
      </PageHead>
      {ending && <EndSession s={s} onClose={() => setEnding(false)} />}

      <main className="wrap ss-wrap">
        {local && <p className="note">Saved on this device only (run update {SESSIONS_UPDATE})</p>}

        {/* stays at the top of the screen: the look-up bar, the planned page, and what I'm coloring with */}
        <div className="ss-top">
          <SessionFind
            src={src}
            insp={data.insp}
            using={using}
            paper={paper}
            has={(t, i) => s.items.some((x) => x.t === t && x.id === i)}
            onAdd={(t, i) => add(t, [i])}
            onCard={(t, i) => {
              const tut = t === 'tsteps' ? src.tutorials.get(i) : undefined;
              if (tut) return setPeekPic(stepsOf(tut));
              const c = cardOf({ t, id: i }, src, mode, set);
              if (c) setPeek(c);
            }}
          />
          <div className="ss-toprow">
            {s.project_id && <Link className="btn small" href={`/planner/${s.project_id}`}><MapPin size={15} /> Planner</Link>}
            <div className="ss-picks">
              <Drop
                open={menu === 'sets'}
                onToggle={() => setMenu(menu === 'sets' ? null : 'sets')}
                onClose={() => setMenu(null)}
                title="What I'm coloring with"
                icon={<Brush size={15} />}
                long={chosen.length ? chosen.map((x) => x.short).join(' + ') : 'Coloring with…'}
                short={chosen.length ? (chosen.length === 1 ? '1 set' : `${chosen.length} sets`) : 'Sets'}
                on={chosen.length > 0}
              >
                <SetsMenu sets={allSets} picked={s.prefs.sets ?? []} onChange={(ids) => save({ prefs: { ...s.prefs, sets: ids } })} />
              </Drop>
              <Drop
                open={menu === 'paper'}
                onToggle={() => setMenu(menu === 'paper' ? null : 'paper')}
                onClose={() => setMenu(null)}
                title="The paper I'm coloring on"
                icon={<span className="ss-paperdot" style={{ background: paper?.paper ?? '#fff' }} />}
                long={paper ? paper.name : 'Paper'}
                short={paper ? PAPER_SHORT[paper.id] ?? paper.name : 'Paper'}
                on={!!paper}
              >
                <div className="ss-menulist">
                  <button type="button" className="ss-opt" aria-pressed={!paper} onClick={() => { save({ prefs: { ...s.prefs, paper: null } }); setMenu(null); }}>
                    <span className="ss-paperdot" style={{ background: 'conic-gradient(#f08a8a, #f5c46b, #9fd99a, #8ec9f0, #b49cf0, #f08a8a)' }} />
                    <span className="min-w-0"><b>As on the chart</b><small className="sub block">The colors as the brand shows them</small></span>
                    <span className="tp-check" aria-hidden>{!paper ? '✓' : ''}</span>
                  </button>
                  {(data.papers ?? PRESETS).map((p) => (
                    <button key={p.id} type="button" className="ss-opt" aria-pressed={paper?.id === p.id} onClick={() => { save({ prefs: { ...s.prefs, paper: p.id } }); setMenu(null); }}>
                      <span className="ss-paperdot" style={{ background: p.paper }} />
                      <span className="min-w-0"><b>{p.name}</b></span>
                      <span className="tp-check" aria-hidden>{paper?.id === p.id ? '✓' : ''}</span>
                    </button>
                  ))}
                </div>
              </Drop>
            </div>
          </div>
        </div>

        {chosen.length > 0 && (
          <p className="ss-legend">
            <span>Colors {chosen.length > 1 ? 'these sets don’t' : 'this set doesn’t'} have show your closest one, with a dot:</span>
            {(['twin', 'close', 'far'] as Match[]).map((m) => <span key={m} className="ss-legdot"><i style={{ background: MATCH_FILL[m] }} />{m === 'twin' ? 'Twin' : m === 'close' ? 'Close' : 'Stand-in'}</span>)}
          </p>
        )}

        {settings && (
          <section className="card">
            <div className="ss-settings">
            <label className="label"><span>Session name</span>
              <input className="input" defaultValue={s.name} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== s.name) save({ name: v }); }} />
            </label>
            <div className="grid gap-1.5">
              <span className="label"><span>Cards show</span></span>
              <div className="flex flex-wrap gap-1.5">
                {(['both', 'fill', 'bw'] as Mode[]).map((m) => <button key={m} className="mode tp-mode-sm" aria-pressed={mode === m} onClick={() => save({ prefs: { ...s.prefs, mode: m } })}>{PAGE_MODES[m]}</button>)}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button className="btn small ghost" onClick={async () => {
                if (!confirm(`Delete the session “${s.name}”? Your palettes, blends, patterns and photos stay where they are.`)) return;
                try { await deleteSession(s.id, local); router.push('/sessions'); } catch (e) { toast(e instanceof Error ? e.message : 'Could not delete'); }
              }}><Trash2 size={16} /> Delete session</button>
            </div>
            </div>
          </section>
        )}

        <div className="sb-tools">
          {SECTIONS.map((x) => <button key={x.k} className="btn small" onClick={() => setAdding(x.k)}><Plus size={15} /> {x.title}</button>)}
          {!s.notes && <button className="btn small" onClick={() => setNoting(true)}><Plus size={15} /> Notes</button>}
          <span className="sb-toolsend">
            <button className="btn small ghost" disabled={!tiles.length} onClick={() => { const to = tidyUp(tiles, boxes); if ([...to].some(([k, b]) => { const o = boxes.get(k); return !o || o.x !== b.x || o.y !== b.y || o.w !== b.w || o.h !== b.h; })) arrange(to); else toast('Already tidy'); }}><Sparkles size={15} /> Tidy up</button>
            <button className="btn small ghost" disabled={!tiles.length} onClick={() => { const to = fitOne(inOrder(tiles, boxes)); if (to) arrange(to); else toast('There’s too much here for one page'); }}><Minimize2 size={15} /> Fit on one page</button>
            <button className="btn small ghost" disabled={!past.length} onClick={undo}><Undo2 size={15} /> Undo</button>
          </span>
        </div>
        {gone.length > 0 && (
          <p className="note">{gone.length === 1 ? '1 thing here was deleted.' : `${gone.length} things here were deleted.`} <button className="btn small ghost" onClick={() => save({ items: s.items.filter((x) => !gone.includes(x)) })}>Clear</button></p>
        )}
        <p className="sub sb-hint"><span className="sb-mouse">Drag to move, pull the corner to resize, click to see it big.</span><span className="sb-touch">Hold a tile to move or resize it, tap to see it big.</span></p>

        <SessionBoard tiles={boardTiles} boxes={boxes} onBoxes={arrange} onOpen={open} onRemove={remove} />
      </main>

      {adding && <AddSheet kind={adding} src={src} insp={data.insp} have={new Set(s.items.filter((x) => x.t === adding).map((x) => x.id))} haveSheets={new Set(s.items.filter((x) => x.t === 'tsheet').map((x) => x.id))}
        onClose={() => setAdding(null)} onAdd={(ids, which) => (adding === 'tsteps' ? addTutorials(ids, which) : add(adding, ids))} />}
      {view !== null && cards[view] && <CardViewer cards={cards} index={view} onIndex={setView} onClose={() => setView(null)} svg={(c) => svgOf(c, true)} />}
      {peek && <CardViewer cards={[peek]} index={0} onIndex={() => {}} onClose={() => setPeek(null)} svg={(c) => svgOf(c, true)} />}
      {photo !== null && photos[photo] && (
        <Lightbox items={photos} index={photo} onIndex={setPhoto} onClose={() => setPhoto(null)} />
      )}
      {peekPic && <Lightbox items={[peekPic]} index={0} onIndex={() => {}} onClose={() => setPeekPic(null)} />}
      {noting && <NotesSheet text={s.notes ?? ''} onClose={() => setNoting(false)} onSave={(v) => { if (v !== s.notes) change({ notes: v }); setNoting(false); }} />}
      </div>
      {print && <SessionPrint name={s.name} svgs={print.svgs} ready={print.ready} bw={bw} onBw={(v) => { setBw(v); try { localStorage.setItem('cg-session-print', v ? 'bw' : 'color'); } catch {} }} onClose={closePrint} />}
    </>
  );
}

/** A button in the top bar that opens a list under the bar; tapping anywhere else closes it. */
function Drop({ open, onToggle, onClose, title, icon, long, short, on, children }: {
  open: boolean; onToggle: () => void; onClose: () => void; title: string; icon: React.ReactNode; long: string; short: string; on: boolean; children: React.ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('pointerdown', down);
    window.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', down); window.removeEventListener('keydown', key); };
  }, [open, onClose]);
  // A menu opened before the bar has reached the top of the screen can run past the bottom (or under the
  // phone's tab bar): scroll the page just enough for the bar to settle at the top, so the whole menu shows.
  useEffect(() => {
    if (!open) return;
    const m = box.current?.querySelector('.ss-menu'), top = box.current?.closest('.ss-top');
    if (!m || !(top instanceof HTMLElement)) return;
    const bar = document.querySelector('.tabbar')?.getBoundingClientRect();
    const floor = bar && bar.top > innerHeight / 2 ? bar.top : innerHeight;
    const over = m.getBoundingClientRect().bottom - (floor - 8);
    const room = top.getBoundingClientRect().top - (parseFloat(getComputedStyle(top).top) || 0);
    if (over > 0 && room > 1) window.scrollBy({ top: Math.min(over, room), behavior: 'smooth' });
  }, [open]);
  return (
    <div ref={box} className="ss-drop">
      <button type="button" className={`ss-pickbtn${on ? ' on' : ''}`} aria-expanded={open} title={`${title}: ${long}`} onClick={onToggle}>
        {icon}<span className="ss-pk-long">{long}</span><span className="ss-pk-short">{short}</span><ChevronDown size={14} aria-hidden />
      </button>
      {open && <div className="ss-menu" role="region" aria-label={title}><h3>{title}</h3>{children}</div>}
    </div>
  );
}

/** Pick the sets I'm coloring with, several at once (markers, acrylics, pens…), grouped by kind of supply. */
function SetsMenu({ sets, picked, onChange }: { sets: MSet[]; picked: string[]; onChange: (ids: string[]) => void }) {
  const groups = useMemo(() => {
    const g = new Map<string, MSet[]>();
    for (const x of sets) { if (!g.has(x.medium)) g.set(x.medium, []); g.get(x.medium)!.push(x); }
    const at = (m: string) => { const i = MEDIA.findIndex(([k]) => k === m); return i < 0 ? 99 : i; };
    return [...g.entries()].sort((a, b) => at(a[0]) - at(b[0]));
  }, [sets]);
  if (!sets.length) return <p className="sub">No sets yet. Mark the sets you own in <Link href="/catalog">My sets</Link>.</p>;
  const toggle = (id: string) => onChange(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);
  return (
    <div className="ss-menulist">
      {groups.map(([m, list]) => (
        <div key={m} className="ss-menugroup">
          <h4>{mediumLabel(m)}</h4>
          {list.map((x) => {
            const on = picked.includes(x.id);
            return (
              <button key={x.id} type="button" className="ss-opt" aria-pressed={on} onClick={() => toggle(x.id)}>
                <span className="min-w-0">
                  <b>{x.short}</b>
                  <small className="sub block">{[x.brand, `${x.list.length} colors`].filter(Boolean).join(' · ')}</small>
                  <span className="tp-mini mt-1">{x.list.filter((_, i) => i % Math.max(1, Math.floor(x.list.length / 12)) === 0).slice(0, 12).map((c) => <i key={c.key} style={{ background: c.hex }} />)}</span>
                </span>
                <span className="tp-check" aria-hidden>{on ? '✓' : ''}</span>
              </button>
            );
          })}
        </div>
      ))}
      {picked.length > 0 && <button type="button" className="btn small ghost justify-self-start" onClick={() => onChange([])}>Clear: the colors as planned</button>}
    </div>
  );
}

function NotesSheet({ text, onClose, onSave }: { text: string; onClose: () => void; onSave: (v: string | null) => void }) {
  const [v, setV] = useState(text);
  return (
    <Sheet title="Notes" onClose={onClose}>
      <div className="grid gap-3">
        <textarea className="textarea" rows={8} aria-label="Notes" value={v} onChange={(e) => setV(e.target.value)} placeholder="Blend the sky lighter at the top, keep the bear warm…" />
        <button className="btn primary justify-self-start" onClick={() => onSave(v.trim() || null)}><Check size={18} /> Save</button>
      </div>
    </Sheet>
  );
}

/** A card, as big as the screen allows. Swipe or use the arrows to go through the session's cards. */
function CardViewer({ cards, index, onIndex, onClose, svg }: { cards: Card[]; index: number; onIndex: (i: number) => void; onClose: () => void; svg: (c: Card) => string }) {
  const c = cards[index];
  const touch = useRef<{ x: number; y: number } | null>(null);
  const go = useCallback((d: number) => onIndex((index + d + cards.length) % cards.length), [index, cards.length, onIndex]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); if (e.key === 'ArrowLeft') go(-1); if (e.key === 'ArrowRight') go(1); };
    window.addEventListener('keydown', k);
    const unlock = lockScroll();
    return () => { window.removeEventListener('keydown', k); unlock(); };
  }, [go, onClose]);
  return (
    <div className="ss-viewer" role="dialog" aria-modal="true" aria-label={c.name}
      onTouchStart={(e) => { touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }}
      onTouchEnd={(e) => {
        const t = touch.current; touch.current = null;
        if (!t) return;
        const dx = e.changedTouches[0].clientX - t.x, dy = e.changedTouches[0].clientY - t.y;
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) go(dx < 0 ? 1 : -1);
        else if (dy > 90 && Math.abs(dy) > Math.abs(dx)) onClose();
      }}>
      <div className="ss-vbar">
        <span className="ss-vname">{c.name} <small>{index + 1} / {cards.length}</small></span>
        <button className="btn small icon" onClick={onClose} aria-label="Close"><X size={18} /></button>
      </div>
      <div className={`ss-vstage${c.w > 144 ? ' wide' : ''}`} onClick={(e) => e.target === e.currentTarget && onClose()} dangerouslySetInnerHTML={{ __html: svg(c) }} />
      {cards.length > 1 && (
        <div className="ss-vnav">
          <button className="btn icon" onClick={() => go(-1)} aria-label="Previous card"><ChevronLeft size={22} /></button>
          <button className="btn icon" onClick={() => go(1)} aria-label="Next card"><ChevronRight size={22} /></button>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ adding things
interface Opt { id: string; name: string; sub?: string; dots?: string[]; pic?: string | null }

function optionsFor(kind: SKind, src: Sources, insp: Inspiration[]): Opt[] {
  const dots = (cs: ({ hex: string } | null)[]) => cs.filter((c): c is { hex: string } => !!c).map((c) => c.hex).slice(0, 14);
  switch (kind) {
    case 'page': return src.plans.map((p) => ({ id: p.id, name: p.name, sub: p.sub, pic: p.imagePath }));
    case 'insp': return insp.map((i) => ({ id: i.id, name: i.note || i.source || i.projects?.title || 'Photo', sub: categoryLabel(i.category), pic: i.thumb_path ?? i.image_path }));
    case 'palette': return src.palettes.filter((p) => p.key.startsWith('p:')).map((p) => ({ id: p.key.slice(2), name: p.name, sub: `${p.colors.length} colors`, dots: dots(p.colors) }));
    case 'blend': return [...src.blends.values()].map((b) => ({ id: b.id, name: b.name, sub: `${b.colors.filter(Boolean).length} colors`, dots: dots(b.colors) }));
    case 'pattern': return [...src.patterns.values()].map((p) => ({ id: p.id, name: p.name, sub: p.colors.length ? `${p.colors.length} colors` : undefined, dots: dots(p.colors), pic: p.image_path }));
    case 'tsteps': case 'tsheet': return [...src.tutorials.values()].map((t) => ({ id: t.id, name: t.name, sub: [t.section, whereOf(t)].filter(Boolean).join(' · '), pic: tilePic(t, src) }));
  }
}
const NONE: Record<SKind, [string, string]> = {
  page: ['No planned pages yet.', '/planner'],
  insp: ['No inspiration photos yet.', '/planner'],
  palette: ['No palettes yet.', '/palettes'],
  blend: ['No blends yet.', '/blends'],
  pattern: ['No patterns yet.', '/patterns'],
  tsteps: ['No tutorials yet.', '/patterns'],
  tsheet: ['No tutorials yet.', '/patterns'],
};

function AddSheet({ kind, src, insp, have, haveSheets, onClose, onAdd }: { kind: SKind; src: Sources; insp: Inspiration[]; have: Set<string>; haveSheets: Set<string>; onClose: () => void; onAdd: (ids: string[], which: Which) => void }) {
  const all = useMemo(() => optionsFor(kind, src, insp), [kind, src, insp]);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const list = all.filter((o) => !q.trim() || `${o.name} ${o.sub ?? ''}`.toLowerCase().includes(q.trim().toLowerCase()));
  const title = SECTIONS.find((x) => x.k === kind)!.title;
  const toggle = (i: string) => setPicked((p) => (p.includes(i) ? p.filter((x) => x !== i) : [...p, i]));
  const pics = kind === 'insp' || kind === 'page';
  // tutorials: which side to open, and their little pictures (one request for all of them)
  const tut = kind === 'tsteps';
  const [which, setWhich] = useState<Which>('steps');
  const tutPics = usePictureUrls(tut ? all.map((o) => o.pic ?? '').filter(Boolean) : []);
  const isIn = (i: string) => (!tut ? have.has(i) : which === 'steps' ? have.has(i) : which === 'sheet' ? haveSheets.has(i) : have.has(i) && haveSheets.has(i));
  return (
    <Sheet title={`Add ${title.toLowerCase()}`} onClose={onClose}>
      {!all.length ? (
        <p className="sub">{NONE[kind][0]} <Link href={NONE[kind][1]}>Go there</Link></p>
      ) : (
        <div className="grid gap-3">
          {all.length > 8 && (
            <label className="relative block">
              <Search size={16} className="absolute top-1/2 left-3 -translate-y-1/2" style={{ color: 'var(--ink-soft)' }} />
              <input className="input !pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" />
            </label>
          )}
          {tut && (
            <div className="grid gap-1.5">
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="What to open">
                {([['steps', 'Steps'], ['sheet', 'Worksheet'], ['both', 'Both']] as const).map(([v, l]) => <button key={v} type="button" className="mode tp-mode-sm" aria-pressed={which === v} onClick={() => setWhich(v)}>{l}</button>)}
              </div>
              <small className="sub">Steps are the book&apos;s color steps, to follow on the screen. The worksheet is the practice drawing with its swatches, like your printed card.</small>
            </div>
          )}
          <div className={pics ? 'ss-optgrid' : 'ss-optlist'}>
            {list.map((o) => {
              const there = isIn(o.id), on = picked.includes(o.id);
              return (
                <button key={o.id} type="button" className="ss-opt" aria-pressed={on || there} disabled={there} onClick={() => toggle(o.id)}>
                  {pics && <Thumb path={o.pic ?? null} ratio={kind === 'insp' ? 'aspect-square' : 'aspect-[4/5]'} />}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {tut ? <span className="ss-optpic ss-tutpic">{o.pic && tutPics.get(o.pic) && <img src={tutPics.get(o.pic)} alt="" loading="lazy" />}</span>
                    : !pics && o.pic && <span className="ss-optpic"><Thumb path={o.pic} ratio="aspect-square" /></span>}
                  <span className="min-w-0">
                    {!(kind === 'insp') && <b>{o.name}</b>}
                    {o.sub && <small className="sub block">{there ? kind === 'insp' ? 'Already in' : 'Already in this session' : o.sub}</small>}
                    {o.dots && o.dots.length > 0 && <span className="tp-mini mt-1">{o.dots.map((h, i) => <i key={i} style={{ background: h }} />)}</span>}
                  </span>
                  <span className="tp-check" aria-hidden>{on || there ? '✓' : ''}</span>
                </button>
              );
            })}
          </div>
          <div className="ss-addbar">
            <button className="btn primary" disabled={!picked.length} onClick={() => onAdd(picked.filter((i) => !isIn(i)), which)}><Plus size={18} /> Add {picked.length || ''}</button>
            <button className="btn ghost" onClick={onClose}>Cancel</button>
          </div>
        </div>
      )}
    </Sheet>
  );
}

/** End a session: add a photo of the finished page to my records (under its page and book), or skip. */
function EndSession({ s, onClose }: { s: ColoringSession; onClose: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const page = useAsync(async () => {
    if (!s.project_id) return null;
    const { data } = await supabase().from('projects').select('id, title, book_id').eq('id', s.project_id).maybeSingle();
    return data as { id: string; title: string; book_id: string | null } | null;
  }, [s.project_id]);
  if (page.loading) return null;
  const p = page.data;
  return (
    <FinishedSheet prompt preset={{ project_id: p?.id ?? null, book_id: p?.book_id ?? null, title: p?.title ?? s.name }}
      onClose={onClose}
      onSaved={async () => {
        if (p) await supabase().from('projects').update({ status: 'finished' }).eq('id', p.id);
        toast('Saved to your finished pages');
        onClose();
        router.push(p?.book_id ? `/books/${p.book_id}` : '/finished');
      }} />
  );
}
