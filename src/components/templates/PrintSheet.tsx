'use client';
// The print sheet in the Templates tab: new cards go into a basket; from there I drag them onto the sheet
// (or let it put them all on, as tight as they go), move and swap them, then preview and print.
// From Carla's approved mockup: tap or drag to move, swap same-size cards, and every note is friendly (never an error).
import Link from 'next/link';
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import {
  BLEND_MAX, BLEND_MIN, CARD_SIZES, GAP_CARDS, GAP_SIZE_TXT, MODES, PAGE_MODES, MODE_TXT, cardMode, PAGE_SPOTS, PAPERS, PATTERN_SPOTS, SIZES, blendGroups, esc, gapSizeFor, gapSizesOf, inchOf, sheetSVG, sizeFor, thumbSVG,
  type Ctx, type GapFill, type GapKind, type GapSize, type Mode, type PaperKey,
} from '@/lib/templates/draw';
import type { Sources, TPalette, TPlan } from '@/lib/templates/sources';
import { bySetFirst, missingOf, useColoringWith } from '@/lib/library/markers';
import type { Blend } from '@/lib/library/blends';
import { artName, artOf, byBook, tilePic, usePictureUrls, type Tutorial } from '@/lib/library/tutorials';
import { DrawingPicker } from '@/components/library/DrawingPicker';
import { signedUrl } from '@/lib/supabase';
import { printBlocked, sheetsPdf } from '@/lib/templates/pdf';
import {
  KIND, SPOT, allFree, asL, cloneSheet, firstFree, gridOf, infoOf, nearSpot, onSheet, pack, placeAll as packBasket, placed, sheetsOf, spanOf, takesSet, tidy, waiting,
  type Item, type NewItem, type Pos, type SheetState,
} from '@/lib/templates/sheet';

export type PickTab = 'palettes' | 'plans' | 'blends' | 'patterns' | 'tutorials' | 'blank';
/** Tabs whose cards come from a library, not from a palette or page picked on the left. */
const isLib = (t: PickTab) => t === 'blends' || t === 'patterns' || t === 'tutorials';
type ToastT = { html: string; action?: { label: string; fn: () => void }; kind?: 'oops'; at: number } | null;
type Room = { list: number[]; ok: number[]; added: number[] } | null;
type PickerT = { tab: PickTab; src: string | null; target: Pos | null } | null;
type PreviewT = { items: Item[] | null; fill: boolean } | null;

export interface SheetEnv {
  sheet: SheetState;
  setSheet: (s: SheetState) => void;
  src: Sources | null;
  ctx: Ctx;
  paper: PaperKey;
  fillGaps: boolean;
  setFillGaps: (v: boolean) => void;
  /** which blank card fills the empty squares, and how big it may be */
  gapFill: GapFill;
  setGapFill: (v: GapFill) => void;
  /** the card's drawing (cached) */
  body: (it: Item) => string;
  /** what the picker opens on by default */
  samplePal: string | null;
  builderRef: RefObject<HTMLElement | null>;
}

const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const H = ({ html, as: Tag = 'span' }: { html: string; as?: 'span' | 'p' | 'div' }) => <Tag dangerouslySetInnerHTML={{ __html: html }} />;

// ------------------------------------------------------------------ all the print sheet's moves
export function usePrintSheet(env: SheetEnv) {
  const { sheet, setSheet, src } = env;
  const [sel, setSel] = useState<number | null>(null);
  /** the card being dragged: it lights up where it fits, without picking it up (so nothing moves under the pointer) */
  const [dragId, setDragId] = useState<number | null>(null);
  const [making, setMaking] = useState<number[]>([]);
  const [room, setRoom] = useState<Room>(null);
  const [picker, setPicker] = useState<PickerT>(null);
  const [preview, setPreview] = useState<PreviewT>(null);
  const [toastS, setToastS] = useState<ToastT>(null);

  const info = (it: Item) => infoOf(it, src);
  const byId = (st: SheetState, id: number | null) => (id == null ? undefined : st.items.find((t) => t.id === id));
  const names = (list: Item[]) => {
    const t = list.map((x) => `<b>${esc(info(x).label)}</b>`);
    return t.length <= 2 ? t.join(' and ') : t.slice(0, -1).join(', ') + ' and ' + t.at(-1);
  };
  const toast = (html: string, action?: { label: string; fn: () => void }, kind?: 'oops') => setToastS({ html, action, kind, at: Date.now() });
  const hideToast = () => setToastS(null);
  const undoTo = (prev: SheetState) => () => { setSheet(prev); setSel(null); setMaking([]); };
  const scrollToBuilder = () => setTimeout(() => env.builderRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30);

  /** Something left a sheet: cards I'm making room for move in when they fit. Mutates next. */
  function afterFree(next: SheetState, mk: number[]) {
    if (!mk.length) return { mk, msg: null as string | null };
    const m = mk.map((id) => byId(next, id)).filter((t): t is Item => !!t && !t.pos);
    const now = m.filter((t) => (t.pos = firstFree(next, t)));
    const left = m.filter((t) => !t.pos);
    const msg = now.length
      ? left.length ? `${names(now)} found a spot. Still making room for ${names(left)}.` : `Done! ${names(now)} ${now.length === 1 ? 'is' : 'are'} on ${sheetsOf(now)} now 🎉`
      : null;
    return { mk: left.map((t) => t.id), msg };
  }

  /** 3 = the preview; anything else scrolls back up to the sheet. */
  function goStep(n: 1 | 2 | 3, scroll = false) {
    if (n === 3) return setPreview({ items: null, fill: env.fillGaps });
    if (scroll) scrollToBuilder();
  }

  /** New cards go into the basket. With a target (I tapped an empty square), the first one goes there if it fits. */
  function addCards(newItems: NewItem[], target: Pos | null = null, outside = false) {
    const next = cloneSheet(sheet);
    const items: Item[] = newItems.map((o) => ({ ...o, id: next.next++, pos: null }));
    next.items.push(...items);
    const here = target && items[0] ? nearSpot(next, items[0], target) : null;
    if (here) items[0].pos = here;
    setSheet(next);
    const one = items.length === 1, what = one ? `the <b>${esc(info(items[0]).label)}</b>` : plural(items.length, 'card');
    toast(here ? `Added ${what}${one ? '' : `: the first one`} in the square you tapped${one ? '' : ', the rest are in your basket 🧺'} ✓`
      : `Added ${what} to your basket 🧺${target ? ` (${one ? "it didn't" : "the first one didn't"} fit in the square you tapped)` : ''}. Drag ${one ? 'it' : 'them'} onto the sheet, or tap <b>✨ Put ${one ? 'it' : 'them all'} on the sheet</b>.`,
      outside ? { label: 'See the basket ↑', fn: () => goStep(1, true) } : undefined);
  }

  function addSheet(ids: number[] = []) {
    const next = cloneSheet(sheet);
    next.sheets++;
    const put = ids.map((id) => byId(next, id)).filter((t): t is Item => !!t && !t.pos).filter((t) => (t.pos = firstFree(next, t)));
    setSheet(next);
    setMaking((mk) => mk.filter((id) => !byId(next, id)?.pos));
    toast(put.length ? `Started Sheet ${next.sheets}. ${names(put)} ${put.length === 1 ? 'has' : 'have'} a spot now (${sheetsOf(put)}).` : `Added Sheet ${next.sheets}`);
  }

  function roomAction(a: 'new' | 'make' | 'wait' | 'cancel') {
    const r = room;
    setRoom(null);
    if (!r) return;
    const list = r.list.map((id) => byId(sheet, id)).filter((t): t is Item => !!t);
    if (a === 'cancel') { // as if I never picked them: everything from this add comes back off
      if (r.added.length) { setSheet({ ...sheet, items: sheet.items.filter((t) => !r.added.includes(t.id)) }); toast('OK, nothing was added. Your sheet is just as it was.'); }
      return;
    }
    if (a === 'new') return addSheet(r.list);
    if (a === 'make') { setMaking(r.list); setSel(null); return goStep(2, true); }
    toast(`${names(list)} ${list.length === 1 ? 'stays' : 'stay'} in your basket`);
  }

  function removeSheet(s: number) {
    const prev = sheet, next = cloneSheet(sheet);
    const on = next.items.filter((t) => t.pos?.s === s);
    on.forEach((t) => (t.pos = null));
    next.items.forEach((t) => { if (t.pos && t.pos.s > s) t.pos.s--; });
    next.sheets = Math.max(1, next.sheets - 1);
    setSel(null);
    setSheet(next);
    toast(on.length ? `Removed Sheet ${s + 1}. Its ${plural(on.length, 'card')} went back to your basket 🧺` : `Removed Sheet ${s + 1}.`, { label: 'Undo', fn: undoTo(prev) });
  }

  function removeItem(id: number) {
    const t = byId(sheet, id);
    if (!t) return;
    const prev = sheet, next = cloneSheet(sheet);
    next.items = next.items.filter((x) => x.id !== id);
    if (sel === id) setSel(null);
    const mk0 = making.filter((x) => x !== id);
    const { mk, msg } = afterFree(next, mk0);
    setMaking(mk);
    setSheet(next);
    if (!mk0.length) toast(`Removed <b>${esc(info(t).label)}</b>.`, { label: 'Undo', fn: undoTo(prev) });
    else if (msg) toast(msg);
  }

  /** A free square was tapped (with the picked-up card) or had a card dropped on it (id). */
  function onFree(s: number, c: number, r: number, id: number | null = sel) {
    const it = byId(sheet, id);
    if (!it) return setPicker({ tab: 'palettes', src: null, target: { s, c, r } });
    const spot = nearSpot(sheet, it, { s, c, r });
    if (spot) {
      const next = cloneSheet(sheet);
      byId(next, it.id)!.pos = spot;
      setSel(null);
      setMaking((mk) => mk.filter((x) => x !== it.id));
      return setSheet(next);
    }
    const sp = spanOf(it);
    let anyGreen = false;
    for (let ss = 0; ss < sheet.sheets && !anyGreen; ss++) {
      const g = gridOf(sheet.items, ss);
      for (let rr = 0; rr < 4 && !anyGreen; rr++) for (let cc = 0; cc < 4 && !anyGreen; cc++) if (g[rr][cc] == null && nearSpot(sheet, it, { s: ss, c: cc, r: rr })) anyGreen = true;
    }
    const lb = esc(info(it).label);
    toast(anyGreen ? `Too small. <b>${lb}</b> needs ${SPOT(sp)}.`
      : `<b>${lb}</b> needs ${SPOT(sp)}, and there isn't one free right now. Swap it with a card the same size (pink outline), take a card off the sheet, or add a sheet.`, undefined, 'oops');
  }

  /** A card on the sheet was tapped, or had another card dropped on it (from): same size, they swap. */
  function onHit(id: number, from: number | null = sel, dropped = false) {
    const s0 = byId(sheet, from), t = byId(sheet, id);
    if (!t) return;
    if (!s0 || s0.id === id) return dropped ? undefined : setSel(s0?.id === id ? null : id);
    if (spanOf(s0).join() === spanOf(t).join()) {
      const next = cloneSheet(sheet), a = byId(next, s0.id)!, b = byId(next, id)!;
      [a.pos, b.pos] = [b.pos, a.pos];
      setSel(null);
      setSheet(next);
      if (!b.pos) toast(`Swapped. <b>${esc(info(t).label)}</b> went back to your basket 🧺`);
      return;
    }
    toast(`<b>${esc(info(s0).label)}</b> (${KIND(spanOf(s0))}) and <b>${esc(info(t).label)}</b> (${KIND(spanOf(t))}) are different sizes, so they can't swap. Move one to a free spot first.`,
      { label: `Pick up the ${KIND(spanOf(t))} one instead`, fn: () => setSel(id) }, 'oops');
  }

  const act = {
    add: () => setPicker({ tab: 'palettes', src: null, target: null }),
    newSheet: () => addSheet(),
    /** every card in the basket onto the sheets, as tight as they go, adding sheets as needed */
    placeAll: () => {
      const prev = sheet, next = cloneSheet(sheet), before = next.sheets;
      const put = packBasket(next);
      if (!put.length) return;
      setSel(null); setMaking([]);
      setSheet(next);
      const more = next.sheets - before;
      toast(`Put ${put.length === 1 ? `the <b>${esc(info(put[0]).label)}</b>` : plural(put.length, 'card')} on ${sheetsOf(put)} ✓${more ? ` I started ${more === 1 ? 'a new sheet' : more + ' new sheets'} for ${put.length === 1 ? 'it' : 'them'}.` : ''}`, { label: 'Undo', fn: undoTo(prev) });
    },
    /** pack the cards on the sheets as tight as they go (the basket stays as it is) */
    tidy: () => {
      const prev = sheet, next = cloneSheet(sheet), all = next.items;
      next.items = all.filter((t) => t.pos);
      tidy(next);
      next.items = all;
      setSel(null);
      setSheet(next);
      toast(`Tidied up ✨`, { label: 'Undo', fn: undoTo(prev) });
    },
    clear: () => {
      const prev = sheet;
      setSheet({ sheets: 1, items: [], next: sheet.next });
      setSel(null); setMaking([]);
      toast('Cleared the print sheet and the basket.', { label: 'Undo', fn: undoTo(prev) });
    },
    /** a card from the sheet back into the basket */
    toBasket: (id: number) => {
      const t = byId(sheet, id);
      if (!t?.pos) return;
      const next = cloneSheet(sheet);
      byId(next, t.id)!.pos = null;
      setSel(null);
      const { mk, msg } = afterFree(next, making);
      setMaking(mk);
      setSheet(next);
      if (!making.length) toast(`<b>${esc(info(t).label)}</b> is back in your basket 🧺`);
      else if (msg) toast(msg);
    },
    takeoff: () => { if (sel != null) act.toBasket(sel); },
    placeSel: () => {
      const t = byId(sheet, sel);
      if (!t) return;
      const spot = firstFree(sheet, t);
      if (!spot) { hideToast(); return setRoom({ list: [t.id], ok: [], added: [] }); }
      const next = cloneSheet(sheet);
      byId(next, t.id)!.pos = spot;
      setSel(null);
      setSheet(next);
      toast(`<b>${esc(info(t).label)}</b> went on Sheet ${spot.s + 1}.`);
    },
    setMode: (m: Mode) => {
      const next = cloneSheet(sheet), t = byId(next, sel);
      if (t) { t.mode = m; setSheet(next); }
    },
    /** the set a card's colors switch to; null = as planned */
    setSet: (id: string | null) => {
      const next = cloneSheet(sheet), t = byId(next, sel);
      if (!t) return;
      if (id) t.set = id; else delete t.set;
      setSheet(next);
    },
    /** the drawing a tutorial worksheet prints with, for this card only; null = the tutorial's usual one */
    setArt: (v: string | null) => {
      const next = cloneSheet(sheet), t = byId(next, sel);
      if (!t) return;
      if (v) t.art = v; else delete t.art;
      setSheet(next);
    },
    blendN: (id: number, dv: number) => {
      const next = cloneSheet(sheet), t = byId(next, id);
      if (t?.n) { const [lo, hi] = nRange(t); t.n = Math.max(lo, Math.min(hi, t.n + dv)); setSheet(next); }
    },
    only: (id: number) => { const t = byId(sheet, id); if (t) setPreview({ items: [t], fill: false }); },
  };

  // a note goes away by itself after a while
  useEffect(() => {
    if (!toastS) return;
    const h = setTimeout(() => setToastS(null), toastS.action ? 9000 : 6000);
    return () => clearTimeout(h);
  }, [toastS]);

  // Esc closes the top-most thing; Enter/Space work on card tiles
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (room) return roomAction('cancel');
        if (picker) return setPicker(null);
        if (preview) return setPreview(null);
        if (sel != null) setSel(null);
        return;
      }
      const el = e.target as HTMLElement | null;
      if ((e.key === 'Enter' || e.key === ' ') && el?.matches?.('[role="button"]')) { e.preventDefault(); el.click(); }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });

  return {
    env, sel, setSel, dragId, setDragId, making, setMaking, room, picker, setPicker, preview, setPreview, toastS, hideToast, toast,
    info, names, byId, goStep, addCards, addSheet, roomAction, removeSheet, removeItem, onFree, onHit, act,
  };
}
export type SheetApi = ReturnType<typeof usePrintSheet>;

/** "Fill empty squares", and with what: a kind of blank card and the biggest size to use. The biggest size goes
 *  everywhere it fits, smaller ones of the same card fill what's left; each with all the spots its size holds. */
function GapFillPick({ env }: { env: SheetEnv }) {
  const { kind, size } = env.gapFill, sizes = gapSizesOf(kind), off = !env.fillGaps;
  const spots = (k: GapKind, s: GapSize) => GAP_CARDS[k].sizes[s];
  const note = sizes[0] > 1 ? 'Squares too small for it get a small blank palette card.' : size === 4 ? 'Squares left over get tall, then small ones.' : size === 2 ? 'Squares left over get small ones.' : null;
  return (
    <div className="tp-gapfill">
      <label className="flex items-center gap-2 text-[.9rem]"><input type="checkbox" checked={env.fillGaps} onChange={(e) => env.setFillGaps(e.target.checked)} /> Fill empty squares with</label>
      <div className="tp-gaprow">
        <select className="select" aria-label="Which blank card fills the empty squares" disabled={off} value={kind}
          onChange={(e) => { const k = e.target.value as GapKind; env.setGapFill({ kind: k, size: gapSizeFor(k, size) }); }}>
          {(Object.keys(GAP_CARDS) as GapKind[]).map((k) => <option key={k} value={k}>{GAP_CARDS[k].label}</option>)}
        </select>
        {sizes.length > 1 ? (
          <select className="select" aria-label="How big" disabled={off} value={size} onChange={(e) => env.setGapFill({ kind, size: gapSizeFor(kind, +e.target.value) })}>
            {sizes.map((s) => <option key={s} value={s}>{GAP_SIZE_TXT[s]} · {spots(kind, s)} spots</option>)}
          </select>
        ) : <span className="sub text-xs">{GAP_SIZE_TXT[size]} · {spots(kind, size)} spots</span>}
      </div>
      {!off && note && <p className="sub m-0 text-xs">{note}</p>}
    </div>
  );
}

// ------------------------------------------------------------------ drawing helpers
function sheetHTML(api: SheetApi, st: SheetState, s: number, fill: GapFill | null, showFree: boolean, cls?: string) {
  const { env } = api;
  return sheetSVG(onSheet(st, s).map((it) => ({ body: env.body(it), span: spanOf(it), c: it.pos!.c, r: it.pos!.r })), env.paper, env.ctx, fill, showFree, cls);
}
/** The whole print sheet as arranged (empty sheets left out), or just a few cards packed onto fresh sheets. */
function renderSheets(api: SheetApi, items: Item[] | null, fill: boolean) {
  const st = items ? pack(items) : api.env.sheet;
  const used = [...Array(st.sheets).keys()].filter((s) => onSheet(st, s).length);
  return (used.length ? used : [0]).map((s) => sheetHTML(api, st, s, fill ? api.env.gapFill : null, false));
}
/** How many spots a card's − / ＋ can go between: blend cards 2 to 12, a blank pattern card as many as fit. */
const nRange = (it: Pick<Item, 'kind' | 'tall'>): [number, number] =>
  it.kind === 'blankPattern' ? [1, PATTERN_SPOTS(!!it.tall)] : it.kind === 'blankPage' ? PAGE_SPOTS : [BLEND_MIN, BLEND_MAX];
const Thumb = ({ api, it, h = 46 }: { api: SheetApi; it: Item; h?: number }) => <H html={thumbSVG(api.env.body(it), spanOf(it), h)} />;

function BlendStep({ api, it }: { api: SheetApi; it: Item }) {
  if (!it.n) return null;
  const pal = it.pal ? api.env.src?.pal.get(it.pal) : undefined;
  const g = it.family ? (pal ? blendGroups(pal).find((x) => x.title === it.family) : undefined) : undefined;
  const empty = g ? it.n - g.colors.length : 0, [lo, hi] = nRange(it);
  return (
    <span className="tp-bnstep">
      <button className="tp-x" aria-label="Fewer colors" disabled={it.n <= lo} onClick={() => api.act.blendN(it.id, -1)}>−</button>
      <span className="bnn">{it.n}</span> {it.n === 1 ? 'color' : 'colors'}
      <button className="tp-x" aria-label="More colors" disabled={it.n >= hi} onClick={() => api.act.blendN(it.id, 1)}>＋</button>
      {empty > 0 && <span className="bnx">· {empty} empty, for shades you add</span>}
    </span>
  );
}

// ------------------------------------------------------------------ the builder: the basket and the sheets, in one view
export function PrintSheet({ api, paperToggle, savedNote }: { api: SheetApi; paperToggle: ReactNode; savedNote: ReactNode }) {
  const { env, sel, making } = api;
  const st = env.sheet;
  const { w: pw, h: ph, label: paperLabel } = PAPERS[env.paper], gx = (pw - 576) / 2, gy = (ph - 756) / 2;
  const P = (v: number, t: number) => ((v / t) * 100).toFixed(3) + '%';
  const box = (c: number, r: number, w: number, h: number) => ({ left: P(gx + c * 144, pw), top: P(gy + r * 189, ph), width: P(w * 144, pw), height: P(h * 189, ph) });
  const selIt = api.byId(st, sel);
  // what's moving: the card being dragged, or else the one picked up
  const moving = api.byId(st, api.dragId) ?? selIt;
  const bask = waiting(st), pl = placed(st);
  const drag = (id: number) => (e: React.DragEvent) => { api.setDragId(id); e.dataTransfer.setData('text/plain', String(id)); e.dataTransfer.effectAllowed = 'move'; };
  const dragEnd = () => api.setDragId(null);
  const dropped = (e: React.DragEvent) => { e.preventDefault(); api.setDragId(null); const id = Number(e.dataTransfer.getData('text/plain')); return Number.isFinite(id) && api.byId(st, id) ? id : null; };
  const allow = (e: React.DragEvent) => e.preventDefault();
  const mk = making.map((id) => api.byId(st, id)).filter((t): t is Item => !!t);
  // a card dragged off the sheet and dropped on the basket goes back in it
  const [over, setOver] = useState(false);
  const dropOnBasket = (e: React.DragEvent) => {
    setOver(false);
    const id = dropped(e);
    if (id != null && api.byId(st, id)?.pos) api.act.toBasket(id);
  };
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  // a tutorial worksheet's drawing, for the picked card only
  const [artPick, setArtPick] = useState(false);
  const [, redraw] = useState(0);
  const selTut = selIt?.kind === 'tutorial' && selIt.ref ? env.src?.tutorials.get(selIt.ref) : undefined;

  return (
    <section className="card" id="print-sheet" ref={env.builderRef} style={{ scrollMarginTop: 12 }}>
      <div className="flex flex-wrap items-end justify-between gap-2.5">
        <div><h2>Print sheet</h2>{savedNote}</div>
        <div className="tp-opts">{paperToggle}</div>
      </div>
      <nav className="tp-steps" aria-label="Print sheet steps">
        <button className="tp-stepbtn" aria-current="step" onClick={() => api.setSel(null)}><i>1</i>Fill your sheet</button><span className="arrow">→</span>
        <button className="tp-stepbtn" onClick={() => api.goStep(3)}><i>2</i>Preview &amp; print</button>
      </nav>

      {mk.length > 0 && (
        <div className="tp-banner make">
          <span className="tp-big">✋</span>
          <H as="p" html={`Making room for ${api.names(mk)}`} />
          <button className="btn small" onClick={() => api.setMaking([])}>Stop</button>
        </div>
      )}
      {selIt && (
        <div className="tp-selbar">
          <Thumb api={api} it={selIt} h={44} />
          <div className="who"><b>{api.info(selIt).label}</b><span>{api.info(selIt).what} · {selIt.pos ? `on Sheet ${selIt.pos.s + 1}` : 'in your basket'}</span></div>
          <div className="tp-opts">{(Object.entries(selIt.kind === 'page' ? PAGE_MODES : MODES) as [Mode, string][]).map(([v, l]) => <button key={v} className="mode tp-mode-sm" aria-pressed={(selIt.kind === 'page' ? selIt.mode : cardMode(selIt.mode)) === v} onClick={() => api.act.setMode(v)}>{l}</button>)}</div>
          {selIt.n ? <div className="tp-opts"><BlendStep api={api} it={selIt} /></div> : null}
          {takesSet(selIt.kind) && !!env.src?.markers?.sets.length && (
            <label className="tp-setpick">🖍️ Markers
              <select className="select" value={selIt.set ?? ''} onChange={(e) => api.act.setSet(e.target.value || null)}>
                <option value="">As planned</option>
                {env.src.markers.sets.map((x) => <option key={x.id} value={x.id}>{x.short}</option>)}
              </select>
            </label>
          )}
          {selTut && env.src && <button className="btn small" onClick={() => setArtPick(true)}>✏️ Drawing: {artName(artOf(selTut, selIt.art, env.src))}</button>}
          <div className="tp-opts">
            {selIt.pos ? <button className="btn small" onClick={api.act.takeoff}>🧺 Back to the basket</button> : <button className="btn small" onClick={api.act.placeSel}>Put it in the first free spot</button>}
            <button className="btn small" onClick={() => api.act.only(selIt.id)}>👀 Just this</button>
            <button className="btn small" onClick={() => api.removeItem(selIt.id)}>🗑 Remove</button>
            <button className="btn primary small" onClick={() => api.setSel(null)}>Done</button>
          </div>
        </div>
      )}

      {artPick && selIt && selTut && env.src && (
        <DrawingPicker tutorial={selTut} value={selIt.art ?? null} usual={artName(artOf(selTut, null, env.src))}
          drawings={[...env.src.drawings.values()]} tutorials={[...env.src.tutorials.values()]}
          onPick={(v) => api.act.setArt(v)}
          onAdded={(d) => { env.src!.drawings.set(d.id, d); redraw((n) => n + 1); }} onDeleted={(d) => { env.src!.drawings.delete(d.id); redraw((n) => n + 1); }}
          onClose={() => setArtPick(false)} say={(m) => api.toast(esc(m))} />
      )}

      <div className="tp-onestep">
        <aside className={`tp-basket${over ? ' over' : ''}`} onDragOver={allow} onDragEnter={() => setOver(true)}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }} onDrop={dropOnBasket}>
          <button className="btn primary" style={{ fontSize: '1.35rem' }} onClick={api.act.add}>＋ Add cards</button>
          <h3>🧺 Basket{bask.length ? ` · ${bask.length}` : ''}</h3>
          {bask.length ? (
            <>
              <button className="btn primary" onClick={api.act.placeAll}>✨ Put {bask.length === 1 ? 'it' : `all ${bask.length}`} on the sheet</button>
              {bask.map((it) => {
                const inf = api.info(it);
                return (
                  <div key={it.id} className={`tp-item tp-bitem${it.id === sel ? ' sel' : ''}`} role="button" tabIndex={0} draggable onDragStart={drag(it.id)} onDragEnd={dragEnd}
                    aria-label={`${inf.title}, ${inf.what}`} onClick={() => api.setSel(sel === it.id ? null : it.id)}>
                    <div className="tp-thumb"><Thumb api={api} it={it} h={54} /></div>
                    <div>
                      <b>{inf.title}</b>
                      <span><span className="tp-pill">{MODE_TXT[it.kind === 'page' ? it.mode : cardMode(it.mode)]}</span>{inf.what} · needs {SPOT(spanOf(it))}</span>
                      {it.n ? <span onClick={stop}><BlendStep api={api} it={it} /></span> : null}
                      <span className="acts" onClick={stop}>
                        <button className="tp-x eye" title="Preview and print just this one" onClick={() => api.act.only(it.id)}>just this</button>
                        <button className="tp-x" aria-label={`Remove ${inf.title}`} onClick={() => api.removeItem(it.id)}>✕</button>
                      </span>
                    </div>
                  </div>
                );
              })}
            </>
          ) : <p className="sub">{over ? 'Drop here' : 'Empty'}</p>}
          <p className="sub tp-bstats">{plural(pl.length, 'card')} on {plural(st.sheets, 'sheet')} of {paperLabel} · {plural(allFree(st), 'free square')}</p>
          <GapFillPick env={env} />
          <div className="tp-shelfbtns">
            {pl.length > 1 && <button className="btn small" onClick={api.act.tidy}>✨ Tidy up the sheets</button>}
            <button className="btn small" onClick={() => api.addSheet()}>📄 Add a sheet</button>
            {st.items.length > 0 && <button className="btn small" onClick={api.act.clear}>Clear everything</button>}
            <button className="btn primary" onClick={() => api.goStep(3)}>👀 Preview &amp; print</button>
          </div>
        </aside>
        <div className="tp-arrsheets">
          {[...Array(st.sheets).keys()].map((s) => {
            const g = gridOf(st.items, s);
            const used = 16 - g.flat().filter((v) => v == null).length;
            return (
              <div key={s} className="tp-sheetblock">
                <div className="tp-sheethead">Sheet {s + 1}<span>{used} of 16 squares used</span>{st.sheets > 1 && <button className="tp-x eye" onClick={() => api.removeSheet(s)}>Remove sheet</button>}</div>
                <div className="tp-sheetbox">
                  <div dangerouslySetInnerHTML={{ __html: sheetHTML(api, st, s, null, false) }} />
                  {g.flatMap((row, r) => row.map((v, c) => v == null && (
                    <button key={`f${r}-${c}`} className={`tp-free${moving && nearSpot(st, moving, { s, c, r }) ? ' ok' : ''}`} style={box(c, r, 1, 1)}
                      aria-label={`Free square on Sheet ${s + 1}`} onClick={() => api.onFree(s, c, r)} onDragOver={allow} onDrop={(e) => { const id = dropped(e); if (id != null) api.onFree(s, c, r, id); }}>＋</button>
                  )))}
                  {onSheet(st, s).map((it) => {
                    const sp = spanOf(it);
                    const swap = !!moving && it.id !== moving.id && sp.join() === spanOf(moving).join();
                    return (
                      <div key={it.id} className={`tp-hit${it.id === sel || it.id === api.dragId ? ' sel' : ''}${swap ? ' swap' : ''}`} role="button" tabIndex={0} draggable
                        style={box(it.pos!.c, it.pos!.r, sp[0], sp[1])} aria-label={`${api.info(it).title}, ${api.info(it).what}`}
                        onClick={() => api.onHit(it.id)} onDragStart={drag(it.id)} onDragEnd={dragEnd} onDragOver={allow}
                        onDrop={(e) => { const id = dropped(e); if (id != null && id !== it.id) api.onHit(it.id, id, true); }} />
                    );
                  })}
                </div>
              </div>
            );
          })}
          <button className="tp-addsheet" onClick={() => api.addSheet()}><span>＋</span>Add a sheet</button>
        </div>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ "Sheet is full"
export function RoomNote({ api }: { api: SheetApi }) {
  const { room, env } = api;
  if (!room) return null;
  const st = env.sheet;
  const list = room.list.map((id) => api.byId(st, id)).filter((t): t is Item => !!t);
  const ok = room.ok.map((id) => api.byId(st, id)).filter((t): t is Item => !!t);
  if (!list.length) return null;
  const free = allFree(st), one = list.length === 1;
  return (
    <div className="tp-room" role="dialog" aria-modal="true" aria-label="No room on the sheet" onPointerDown={(e) => e.target === e.currentTarget && api.roomAction('cancel')}>
      <div className="tp-rbox">
        <button className="tp-x tp-rclose" aria-label="Cancel" onClick={() => api.roomAction('cancel')}>✕</button>
        <div className="tp-rhead">
          <span className="tp-big">🙈</span>
          <div>
            <h3>{st.sheets === 1 ? 'Sheet 1 is full' : `All ${st.sheets} sheets are full`}</h3>
            <H as="p" html={`<span class="sub">Nothing's lost. ${ok.length ? `${api.names(ok)} went on ${sheetsOf(ok)}, but ${one ? "this card doesn't" : `these ${list.length} cards don't`}` : one ? "This card doesn't" : `These ${list.length} cards don't`} have a spot yet${free ? ` (${plural(free, 'square is', 'squares are')} free, but ${one ? 'it needs' : 'they need'} more room)` : ''}:</span>`} />
          </div>
        </div>
        <div className="tp-rlist">
          {list.map((it) => <div key={it.id}><Thumb api={api} it={it} h={50} /><span><b>{api.info(it).title}</b><small>{api.info(it).what} · needs {SPOT(spanOf(it))}</small></span></div>)}
        </div>
        <p className="tp-rq">What would you like to do?</p>
        <div className="tp-rbtns">
          <button className="btn primary" onClick={() => api.roomAction('new')}>📄 Start Sheet {st.sheets + 1}<small>{one ? 'It goes' : 'They go'} on a new sheet. You&apos;ll print one more page.</small></button>
          <button className="btn" onClick={() => api.roomAction('make')}>✋ Make room<small>Take another card off {st.sheets === 1 ? 'Sheet 1' : 'a sheet'} (or remove it), and {one ? 'this one goes' : 'these go'} in its place.</small></button>
          <button className="btn" onClick={() => api.roomAction('wait')}>🧺 Leave {one ? 'it' : 'them'} in the basket<small>{one ? 'It stays' : 'They stay'} in your basket, just not printed, until {one ? "it's" : "they're"} on a sheet.</small></button>
          <button className="btn ghost" onClick={() => api.roomAction('cancel')}>↩ Cancel<small>{room.added.length ? <H html={`Don't add anything${ok.length ? `, not even the ${api.names(ok)}` : ''}. Your sheet stays exactly as it was.`} /> : 'Close this. Nothing changes.'}</small></button>
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ friendly notes
export function SheetToast({ api }: { api: SheetApi }) {
  const t = api.toastS;
  if (!t) return null;
  return (
    <div className={`tp-toast${t.kind ? ' ' + t.kind : ''}`} role="status" aria-live="polite">
      <H html={(t.kind === 'oops' ? '💡 ' : '') + t.html} />
      {t.action && <button className="btn primary small" onClick={() => { const fn = t.action!.fn; api.hideToast(); fn(); }}>{t.action.label}</button>}
      <button className="tp-x" aria-label="Close" onClick={api.hideToast}>✕</button>
    </div>
  );
}

// ------------------------------------------------------------------ what the printer gets: every sheet at its real size
export function PrintOut({ svgs, paper }: { svgs: string[]; paper: PaperKey }) {
  const { w, h } = PAPERS[paper], inch = (v: number) => +(v / 72).toFixed(2);
  return (
    <>
      <style>{`@page { size: ${inch(w)}in ${inch(h)}in; margin: 0; } @media print { .tp-print svg { width: ${inch(w)}in !important; height: ${inch(h)}in !important; max-width: none !important; } }`}</style>
      {/* the screen's copies are hidden when printing, so the printed sheets get gradient ids of their own */}
      <div className="tp-print" dangerouslySetInnerHTML={{ __html: svgs.join('').replace(/(id="|url\(#|href="#)tg/g, '$1ptg') }} />
    </>
  );
}
/** Printing straight from the page (without the preview) prints the whole sheet as arranged. */
export function SheetPrintOut({ api }: { api: SheetApi }) {
  const { sheet, body, paper, fillGaps, gapFill } = api.env;
  const svgs = useMemo(() => (placed(sheet).length ? renderSheets(api, null, fillGaps) : []), [sheet, body, paper, fillGaps, gapFill]); // eslint-disable-line react-hooks/exhaustive-deps
  return api.preview ? null : <PrintOut svgs={svgs} paper={paper} />;
}

// ------------------------------------------------------------------ step 3: preview, then print or save as PDF
export function SheetPreview({ api }: { api: SheetApi }) {
  const p = api.preview;
  const [i, setI] = useState(0);
  const [actual, setActual] = useState(false);
  const [fill, setFill] = useState(p?.fill ?? true);
  useEffect(() => { setI(0); setFill(p?.fill ?? true); }, [p]);
  const svgs = useMemo(() => (p ? renderSheets(api, p.items, fill) : []), [p, fill, api.env.body, api.env.sheet, api.env.paper, api.env.gapFill]); // eslint-disable-line react-hooks/exhaustive-deps
  const n = svgs.length, k = Math.min(i, Math.max(0, n - 1));
  // iPhone/iPad home-screen app: window.print() does nothing there, so the sheets go out as a PDF via the share sheet
  const [ios] = useState(printBlocked);
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [pdfErr, setPdfErr] = useState(false);
  useEffect(() => {
    if (!ios || !p || !svgs.length) return;
    let live = true;
    setPdfFile(null); setPdfErr(false);
    const { w, h } = PAPERS[api.env.paper];
    const t = setTimeout(() => {
      sheetsPdf(svgs, w, h).then((b) => { if (live) setPdfFile(new File([b], `Color Grimoire ${new Date().toISOString().slice(0, 10)}.pdf`, { type: 'application/pdf' })); })
        .catch(() => { if (live) setPdfErr(true); });
    }, 300);
    return () => { live = false; clearTimeout(t); };
  }, [ios, p, svgs]); // eslint-disable-line react-hooks/exhaustive-deps
  const sharePdf = () => {
    if (!pdfFile) return;
    if (navigator.canShare?.({ files: [pdfFile] })) { navigator.share({ files: [pdfFile] }).catch(() => { /* share sheet closed */ }); return; }
    const u = URL.createObjectURL(pdfFile);
    window.open(u, '_blank') ?? (window.location.href = u);
  };
  useEffect(() => {
    if (!p) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') setI((v) => Math.min(n - 1, v + 1));
      if (e.key === 'ArrowLeft') setI((v) => Math.max(0, v - 1));
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [p, n]);
  if (!p) return null;
  const { w: pw, h: ph, label } = PAPERS[api.env.paper], inch = (v: number) => +(v / 72).toFixed(2);
  const whole = !p.items, st = api.env.sheet;
  const cards = whole ? placed(st).length : p.items!.length, wt = whole ? waiting(st).length : 0;
  const print = (pdf: boolean) => {
    const keep = document.title;
    if (pdf) document.title = `Color Grimoire print sheet ${new Date().toISOString().slice(0, 10)}`;
    const done = () => {
      document.title = keep;
      window.removeEventListener('afterprint', done);
      if (whole && cards) api.toast('Printed?', { label: 'Clear the sheet', fn: () => { api.setPreview(null); api.act.clear(); } });
    };
    window.addEventListener('afterprint', done);
    if (pdf) api.toast('In the print window, pick <b>Save as PDF</b> as the printer.');
    setTimeout(() => window.print(), pdf ? 400 : 0);
  };
  return (
    <>
      <div className="tp-pv" role="dialog" aria-modal="true" aria-label="Print preview">
        <div className="tp-pvbar">
          <button className="btn small" onClick={() => api.setPreview(null)}>← Back to edit</button>
          <div className="tp-pvnav">
            <button className="tp-x" aria-label="Previous sheet" disabled={k === 0} onClick={() => setI(k - 1)}>‹</button>
            <span>Sheet {k + 1} of {n}</span>
            <button className="tp-x" aria-label="Next sheet" disabled={k >= n - 1} onClick={() => setI(k + 1)}>›</button>
          </div>
          <div className="tp-opts">
            <button className="mode" aria-pressed={fill} onClick={() => setFill(!fill)}>Blank cards in the gaps</button>
            <button className="mode" aria-pressed={actual} onClick={() => setActual(!actual)}>Actual size</button>
            {ios ? (
              <button className="btn primary" disabled={!pdfFile} onClick={sharePdf}>{pdfErr ? 'PDF failed' : pdfFile ? '🖨 Print / Save PDF' : 'Making PDF…'}</button>
            ) : <>
              <button className="btn" onClick={() => print(true)}>⤓ Save PDF</button>
              <button className="btn primary" onClick={() => print(false)}>🖨 Print</button>
            </>}
          </div>
        </div>
        <div className={`tp-pvstage${actual ? ' actual' : ''}`}>
          <div style={actual ? { width: `${inch(pw)}in` } : undefined} dangerouslySetInnerHTML={{ __html: svgs[k] ?? '' }} />
        </div>
        <div className="tp-pvthumbs">
          {n > 1 && svgs.map((svg, j) => (
            <button key={j} aria-current={j === k} onClick={() => setI(j)}><span dangerouslySetInnerHTML={{ __html: svg }} />{j + 1}</button>
          ))}
        </div>
        <p className="tp-pvnote">{!whole && cards === 1 ? '1 card' : plural(cards, 'card')} · {plural(n, 'sheet')} · {label}{wt ? ` · 🧺 ${wt} not included` : ''}</p>
      </div>
      <PrintOut svgs={svgs} paper={api.env.paper} />
    </>
  );
}

// ------------------------------------------------------------------ the "Add cards" picker
interface PK {
  src: string | null; tiles: Record<string, boolean>; size: number; mode: Mode; copies: number; bsize: number; bbn: number;
  /** pattern cards: tall, and color spots left empty; blank pattern card: how many spots, and tall */
  ptall: boolean; pempty: boolean; bpn: number; bptall: boolean;
  /** blank page palette: how many spots */
  bpg: number;
  /** page palette: empty spots fill the last row */
  pad: boolean;
}
const BN_CHOICES = Array.from({ length: BLEND_MAX - BLEND_MIN + 1 }, (_, i) => BLEND_MIN + i);
const normCode = (c: string) => c.trim().toUpperCase();
/** A page's colors: its palette (as markers, when the planner gave them codes) and its pins (a blend's: each of its colors). */
const pageColors = (src: Sources, p: TPlan) => [...(p.colors ?? src.pal.get(p.palKey)?.colors ?? []), ...p.pins.flatMap((x) => x.blend ? x.blend.colors : [{ code: x.code, hex: x.hex, name: '' }])];
/** My saved blends made from this palette, used on this page, or whose colors are all on this page. */
function blendsFor(src: Sources, pal: TPalette, plan?: TPlan): Blend[] {
  const pid = pal.key.startsWith('p:') ? pal.key.slice(2) : null;
  const codes = new Set((plan ? pageColors(src, plan) : pal.colors).map((c) => normCode(c.code)).filter(Boolean));
  const used = new Set(plan?.pins.flatMap((x) => (x.blend?.id ? [x.blend.id] : [])));
  return [...src.blends.values()].filter((b) => (pid && b.palette_id === pid) || used.has(b.id) || (plan && b.colors.some(Boolean) && b.colors.every((c) => !c || codes.has(normCode(c.code)))));
}
/** A page plan's picture, small, for the page chooser. */
function PagePic({ path }: { path: string | null }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let on = true;
    if (!path) return;
    if (/^(https?:|blob:|data:|\/)/.test(path)) setUrl(path);
    else signedUrl(path).then((u) => on && setUrl(u)).catch(() => {});
    return () => { on = false; };
  }, [path]);
  // eslint-disable-next-line @next/next/no-img-element
  return url ? <img src={url} alt="" loading="lazy" /> : <span className="sub">{path ? '…' : '🖼️'}</span>;
}

export function CardPicker({ api }: { api: SheetApi }) {
  const init = api.picker;
  const { env } = api;
  const src = env.src;
  const [tab, setTab] = useState<PickTab>(init?.tab ?? 'palettes');
  const defaultSrc = (t: PickTab, want: string | null = null) => {
    if (!src || t === 'blank' || isLib(t)) return null;
    if (t === 'plans') return src.plans.find((p) => p.id === want && p.imagePath)?.id ?? src.plans.find((p) => p.imagePath)?.id ?? null;
    return src.palettes.find((p) => p.key === want)?.key ?? src.palettes.find((p) => p.key === env.samplePal)?.key ?? src.palettes[0]?.key ?? null;
  };
  const palOf = (t: PickTab, s: string | null): TPalette | undefined => {
    if (!src || !s || t === 'blank' || isLib(t)) return undefined;
    return t === 'plans' ? src.pal.get(src.plan.get(s)?.palKey ?? '') : src.pal.get(s);
  };
  const reset = (t: PickTab, s: string | null, prev?: PK): PK => {
    const pal = palOf(t, s);
    return {
      src: s, size: sizeFor(pal?.colors.length || 8),
      tiles: t === 'palettes' ? { card: true } : t === 'plans' ? { page: true } : isLib(t) ? {} : { bcard: true, bblend: false, bpat: false, bpage: false },
      copies: 1, mode: prev?.mode ?? env.ctx.mode, bsize: prev?.bsize ?? 8, bbn: prev?.bbn ?? 5, ptall: prev?.ptall ?? false,
      pempty: prev?.pempty ?? false, bpn: prev?.bpn ?? 6, bptall: prev?.bptall ?? false, bpg: prev?.bpg ?? 16, pad: prev?.pad ?? false,
    };
  };
  const [pk, setPk] = useState<PK>(() => reset(init?.tab ?? 'palettes', defaultSrc(init?.tab ?? 'palettes', init?.src ?? null)));
  const up = (p: Partial<PK>) => setPk((o) => ({ ...o, ...p }));
  const pal = palOf(tab, pk.src);
  const plan = tab === 'plans' && pk.src ? src?.plan.get(pk.src) : undefined;
  // "I'm coloring with" (shared with the Blends and Patterns pages): the cards I add switch to that set's
  // markers, and my blends and patterns that only use it come first
  const [cw, setCw] = useColoringWith();
  const mk = src?.markers ?? null;
  const cwSet = mk?.sets.find((x) => x.id === cw.id) ?? null;
  const withSet = (o: NewItem): NewItem => (cwSet && takesSet(o.kind) ? { ...o, set: cwSet.id } : o);
  const libBlends = bySetFirst([...(src?.blends.values() ?? [])], (b) => b.colors, cwSet);
  const libPats = bySetFirst([...(src?.patterns.values() ?? [])], (p) => p.colors, cwSet);
  // my tutorials, by book and chapter; the left side picks a book (pk.src), the box finds one by name
  const [tq, setTq] = useState('');
  const tutAll = useMemo(() => [...(src?.tutorials.values() ?? [])], [src]);
  const tutBooks = useMemo(() => byBook(tutAll), [tutAll]);
  const tutPics = usePictureUrls(tab === 'tutorials' && src ? tutAll.map((t) => tilePic(t, src)) : []);
  // my blends that go with this palette or page; they're always in the Blends tab too
  const ownBlends = src && pal && !isLib(tab) ? blendsFor(src, pal, plan) : [];

  const picked = (): NewItem[] => {
    const out: NewItem[] = [];
    const add = (o: NewItem) => { for (let k = 0; k < pk.copies; k++) out.push(withSet(o)); };
    if (tab === 'plans' && pk.tiles.page && pk.src && plan) add({ kind: 'page', plan: pk.src, mode: pk.mode, ...(pk.pad ? { pad: true } : {}) });
    if (tab === 'palettes' && pk.tiles.card && pal) add({ kind: 'card', pal: pal.key, size: pk.size, mode: pk.mode });
    Object.entries(pk.tiles).forEach(([k, on]) => {
      if (!on) return;
      if (k.startsWith('b:') && src?.blends.has(k.slice(2))) add({ kind: 'myBlend', ref: k.slice(2), mode: pk.mode });
      if (k.startsWith('t:') && src?.tutorials.has(k.slice(2))) add({ kind: 'tutorial', ref: k.slice(2), mode: pk.mode });
      if (k.startsWith('p:') && src?.patterns.has(k.slice(2))) add({ kind: 'pattern', ref: k.slice(2), tall: pk.ptall, mode: pk.mode, ...(pk.pempty ? { empty: true } : {}) });
    });
    if (tab === 'blank') {
      if (pk.tiles.bcard) add({ kind: 'blankCard', size: pk.bsize, mode: 'bw' });
      if (pk.tiles.bblend) add({ kind: 'blankBlend', n: pk.bbn, mode: 'bw' });
      if (pk.tiles.bpat) add({ kind: 'blankPattern', n: pk.bpn, tall: pk.bptall, mode: 'bw' });
      if (pk.tiles.bpage) add({ kind: 'blankPage', n: pk.bpg, mode: 'bw' });
    }
    return out;
  };
  const items = picked();
  // how many of these would find a spot right now
  const fitCount = (() => {
    const st = cloneSheet(env.sheet);
    let fit = 0;
    items.forEach((it, k) => { const c: Item = { ...it, id: -1 - k, pos: null }; st.items.push(c); if ((c.pos = firstFree(st, c))) fit++; });
    return fit;
  })();
  const demo = (o: NewItem): Item => ({ ...o, id: -999, pos: null });
  const thumb = (o: NewItem, h = 150) => <H html={thumbSVG(env.body(demo(withSet(o))), spanOf(o), h)} />;
  const tile = (key: string, title: string, desc: ReactNode, pics: ReactNode, extra?: ReactNode) => (
    <div key={key} className="tp-otile" role="button" tabIndex={0} aria-pressed={!!pk.tiles[key]} onClick={() => up({ tiles: { ...pk.tiles, [key]: !pk.tiles[key] } })}>
      <div className="tp-ohead"><span className="tp-check">{pk.tiles[key] ? '✓' : ''}</span><b>{title}</b></div>
      <div className="pics">{pics}</div>
      <small>{desc}</small>
      {extra && <div className="grid gap-1" onClick={(e) => e.stopPropagation()}>{extra}</div>}
    </div>
  );
  const close = () => api.setPicker(null);
  const go = () => { if (!items.length) return; const target = init?.target ?? null; close(); api.addCards(items, target); };
  const pickTab = (t: PickTab) => { setTab(t); setPk((o) => reset(t, defaultSrc(t), o)); };
  const pickSrc = (s: string) => setPk((o) => reset(tab, s, o));

  if (!init) return null;
  const tabs: [PickTab, string, number | ''][] = [
    ['palettes', '🎨 Palettes', src?.palettes.length ?? 0], ['plans', '📖 Page plans', src?.plans.length ?? 0],
    ['blends', '🌈 Blends', src?.blends.size ?? 0], ['patterns', '🧵 Patterns', src?.patterns.size ?? 0], ['tutorials', '🎓 Tutorials', src?.tutorials.size ?? 0], ['blank', '⬜ Blank cards', ''],
  ];
  const cnt: Record<string, number> = {};
  items.forEach((it) => { const k = KIND(spanOf(it)); cnt[k] = (cnt[k] || 0) + 1; });
  const need = Object.entries(cnt).map(([k, v]) => `${v} ${k}`).join(' + ');
  const fitTxt = !items.length ? '' : fitCount === items.length ? '🧺 Fits' : fitCount === 0 ? '🧺 New sheet' : `🧺 ${fitCount} of ${items.length} fit`;
  const n = pal?.colors.length ?? 0, okSizes = SIZES.filter((k) => k >= Math.min(n, 24));
  // blend tiles (here and in the Blends tab), and how each one fits the set
  const setNote = (cols: Parameters<typeof missingOf>[0]) => {
    if (!cwSet) return null;
    const m = missingOf(cols, cwSet).length;
    return <><br />{m ? `${plural(m, 'color')} ${m === 1 ? 'switches' : 'switch'} to ${cwSet.short} markers` : `✓ all in ${cwSet.short}`}</>;
  };
  const bTile = (b: Blend) => tile('b:' + b.id, b.name, <>{b.colors.length} colors · a tall spot{setNote(b.colors)}</>, thumb({ kind: 'myBlend', ref: b.id, mode: pk.mode }));
  // what the picked set does to this palette or page
  const here = src && (plan ? pageColors(src, plan) : pal?.colors);
  const swaps = cwSet && here ? new Set(missingOf(here.map(asL), cwSet).map((c) => (c.code + '|' + c.hex).toLowerCase())).size : 0;
  const cwRow = !!mk?.sets.length && tab !== 'blank' && tab !== 'tutorials' && (
    <div className="tp-cw">
      <b>🖍️ I&apos;m coloring with</b>
      <div className="tp-chips">
        {[['all', 'As planned'] as const, ...mk.sets.map((x) => [x.id, x.short] as const)].map(([id, l]) => (
          <button key={id} className="filter" aria-pressed={cw.id === id || (id === 'all' && !cwSet)} onClick={() => setCw({ id })}>{l}</button>
        ))}
      </div>
      {cwSet && swaps > 0 && <small className="sub">{`${plural(swaps, 'color')} switch`}</small>}
    </div>
  );
  // a tutorial's tile: its practice drawing, its page and how many colors it uses
  const tTile = (t: Tutorial) => {
    const key = 't:' + t.id, pic = src ? tutPics.get(tilePic(t, src)) : undefined;
    return (
      <div key={key} className="tp-otile tp-tut" role="button" tabIndex={0} aria-pressed={!!pk.tiles[key]} onClick={() => up({ tiles: { ...pk.tiles, [key]: !pk.tiles[key] } })}>
        <div className="tp-ohead"><span className="tp-check">{pk.tiles[key] ? '✓' : ''}</span><b>{t.name}</b></div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <div className="pics">{pic && <img src={pic} alt="" loading="lazy" />}</div>
        <small>{t.online ? (t.artist ? `${t.artist} · ` : '') : t.page != null ? `p. ${t.page} · ` : ''}{plural(t.swatches, 'color')}</small>
      </div>
    );
  };
  const tFind = tq.trim().toLowerCase();
  const tutShown = tutBooks.filter((b) => !pk.src || b.name === pk.src)
    .map((b) => ({ ...b, sections: b.sections.map((s) => ({ ...s, list: s.list.filter((t) => !tFind || `${t.name} ${s.name}`.toLowerCase().includes(tFind)) })).filter((s) => s.list.length) }))
    .filter((b) => b.sections.length);
  const ownBlendsRow = ownBlends.length > 0 && <>
    <h3 style={{ marginTop: 6 }}>Your blends {plan ? 'for this page' : 'from this palette'} · {ownBlends.length}</h3>
    <div className="tp-otiles">{ownBlends.map(bTile)}</div>
  </>;

  return (
    <div className="tp-modal" role="dialog" aria-modal="true" aria-label="Add cards to your basket" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="tp-mbox">
        <div className="tp-mhead"><h2>Add cards to your basket</h2><button className="tp-x" aria-label="Close" onClick={close}>✕</button></div>
        <div className="tp-tabs" role="tablist">
          {tabs.map(([k, l, c]) => <button key={k} className="tp-tab" role="tab" aria-selected={tab === k} onClick={() => pickTab(k)}>{l}{c !== '' && <> <span className="cnt">{c}</span></>}</button>)}
        </div>
        <div className="tp-mbody">
          <div className="tp-srcs">
            {tab === 'palettes' && (src?.palettes.length ? src.palettes.map((p) => (
              <button key={p.key} className="tp-src" aria-pressed={pk.src === p.key} onClick={() => pickSrc(p.key)}>
                <b>{p.name}</b>
                <span className="tp-mini">{p.colors.map((c, i) => <i key={i} style={{ background: c.hex }} />)}</span>
                <small>{plural(p.colors.length, 'color')}</small>
              </button>
            )) : <p className="sub">No palettes yet</p>)}
            {tab === 'plans' && (src?.plans.length ? <>
              <div className="tp-pages">{src.plans.map((p) => (
                <button key={p.id} className="tp-page" aria-pressed={pk.src === p.id} disabled={!p.imagePath} onClick={() => pickSrc(p.id)}>
                  <span className="pic"><PagePic path={p.imagePath} /></span>
                  <b>{p.name}</b>
                  <span className="tp-mini">{(p.colors ?? src.pal.get(p.palKey)?.colors ?? []).slice(0, 16).map((c, i) => <i key={i} style={{ background: c.hex }} />)}</span>
                  <small>{p.imagePath ? p.sub : 'No page picture yet'}</small>
                </button>
              ))}</div>
            </> : <p className="sub">No page plans yet</p>)}
            {tab === 'tutorials' && tutBooks.length > 0 && <>
              <button className="tp-src" aria-pressed={!pk.src} onClick={() => up({ src: null })}><b>All my tutorials</b><small>{plural(tutAll.length, 'tutorial')}</small></button>
              {tutBooks.map((b) => <button key={b.name} className="tp-src" aria-pressed={pk.src === b.name} onClick={() => up({ src: b.name })}><b>{b.name}</b><small>{plural(b.count, 'tutorial')}</small></button>)}
            </>}
          </div>
          <div className="tp-opts2">
            {cwRow}
            {tab === 'tutorials' ? (
              <>
                <h3>Tutorial worksheets</h3>
                {!src?.tutLoaded ? <p className="sub">Couldn&apos;t load your tutorials</p> : !tutAll.length ? <p className="sub">No tutorials yet</p> : <>
                  <input className="input" type="search" placeholder="Find a tutorial" aria-label="Find a tutorial" value={tq} onChange={(e) => setTq(e.target.value)} />
                  {!tutShown.length && <p className="sub">Nothing matches “{tq}”.</p>}
                  {tutShown.map((b) => b.sections.map((s) => (
                    <Fragment key={b.name + s.name}>
                      <h4 className="tp-sec">{[pk.src ? '' : b.name, s.name].filter(Boolean).join(' · ')} <span className="sub">{s.list.length}</span></h4>
                      <div className="tp-otiles tut">{s.list.map(tTile)}</div>
                    </Fragment>
                  )))}
                  <small className="sub">A worksheet is a big spot (4 × 5.25 in): the practice drawing, a numbered swatch for each color, and a box for blend and pattern tests. The color steps stay on the screen. To print one with another drawing, tap its card on the sheet and choose Drawing.</small>
                  <div className="tp-row"><b>Print as</b><div className="tp-opts">{(Object.entries(MODES) as [Mode, string][]).map(([v, l]) => <button key={v} className="mode tp-mode-sm" aria-pressed={cardMode(pk.mode) === v} onClick={() => up({ mode: v })}>{l}</button>)}</div></div>
                </>}
              </>
            ) : isLib(tab) ? (() => {
              const isB = tab === 'blends';
              const pTile = (p: (typeof libPats)[number]) => tile('p:' + p.id, p.name, <>{pk.ptall ? 'a tall spot (2 squares)' : '1 square'}{p.image_path ? ' · the picture prints in color' : ''}{pk.pempty ? ` · ${plural(Math.min(p.colors.length, PATTERN_SPOTS(pk.ptall)), 'empty spot')}` : setNote(p.colors)}</>, thumb({ kind: 'pattern', ref: p.id, tall: pk.ptall, mode: pk.mode, ...(pk.pempty ? { empty: true } : {}) }));
              // like the library pages: the ones that use only the set first, then the rest under their own heading
              const split = <T extends { colors: Parameters<typeof missingOf>[0] }>(list: T[], draw: (x: T) => ReactNode) => {
                if (!cwSet) return <div className="tp-otiles">{list.map(draw)}</div>;
                const inSet = list.filter((x) => !missingOf(x.colors, cwSet).length), rest = list.filter((x) => missingOf(x.colors, cwSet).length);
                return <>
                  {inSet.length ? <div className="tp-otiles">{inSet.map(draw)}</div> : null}
                  {!!rest.length && <><h3 style={{ marginTop: 6 }}>Some colors switch to your closest {cwSet.short} markers · {rest.length}</h3><div className="tp-otiles">{rest.map(draw)}</div></>}
                </>;
              };
              return (
                <>
                  <h3>{isB ? 'Blend cards' : 'Pattern cards'}</h3>
                  {!src?.libLoaded ? <p className="sub">Couldn&apos;t load</p>
                    : isB ? (libBlends.length ? split(libBlends, bTile) : <p className="sub">No blends yet</p>)
                    : (libPats.length ? split(libPats, pTile) : <p className="sub">No patterns yet</p>)}
                  {!isB && <div className="tp-row"><b>Card size</b><div className="tp-opts">
                    <button className="mode tp-mode-sm" aria-pressed={!pk.ptall} onClick={() => up({ ptall: false })}>Small · 1 square</button>
                    <button className="mode tp-mode-sm" aria-pressed={pk.ptall} onClick={() => up({ ptall: true })}>Tall · 2 squares</button>
                  </div></div>}
                  {!isB && <div className="tp-row"><b>Color spots</b><div className="tp-opts">
                    <button className="mode tp-mode-sm" aria-pressed={!pk.pempty} onClick={() => up({ pempty: false })}>With its colors</button>
                    <button className="mode tp-mode-sm" aria-pressed={pk.pempty} onClick={() => up({ pempty: true })}>Empty, to swatch my own</button>
                  </div></div>}
                  <div className="tp-row"><b>Print as</b><div className="tp-opts">{(Object.entries(MODES) as [Mode, string][]).map(([v, l]) => <button key={v} className="mode tp-mode-sm" aria-pressed={cardMode(pk.mode) === v} onClick={() => up({ mode: v })}>{l}</button>)}</div></div>
                </>
              );
            })() : tab === 'blank' ? (
              <>
                <h3>Blank cards</h3>
                <div className="tp-otiles">
                  {tile('bcard', 'Blank palette card', `${pk.bsize} empty spots · ${inchOf(CARD_SIZES[pk.bsize][0])} × ${inchOf(CARD_SIZES[pk.bsize][1])} in · a ${KIND(spanOf({ kind: 'blankCard', size: pk.bsize }))} spot`,
                    thumb({ kind: 'blankCard', size: pk.bsize, mode: 'bw' }),
                    <div className="tp-chips"><span className="sub">Spots:</span>{SIZES.map((k) => <button key={k} className="filter" aria-pressed={pk.bsize === k} onClick={() => up({ bsize: k, tiles: { ...pk.tiles, bcard: true } })}>{k}</button>)}</div>)}
                  {tile('bblend', 'Blank blend card', `${pk.bbn} empty spots, light to dark · a tall spot`, thumb({ kind: 'blankBlend', n: pk.bbn, mode: 'bw' }),
                    <div className="tp-chips"><span className="sub">Spots:</span>{BN_CHOICES.map((k) => <button key={k} className="filter" aria-pressed={pk.bbn === k} onClick={() => up({ bbn: k, tiles: { ...pk.tiles, bblend: true } })}>{k}</button>)}</div>)}
                  {tile('bpat', 'Blank pattern card', `${plural(pk.bpn, 'empty spot')} · ${pk.bptall ? 'a tall spot (2 squares)' : '1 square'}`,
                    thumb({ kind: 'blankPattern', n: pk.bpn, tall: pk.bptall, mode: 'bw' }),
                    <>
                      <div className="tp-chips"><span className="sub">Size:</span>{([[false, 'Small'], [true, 'Tall']] as const).map(([t, l]) => (
                        <button key={l} className="filter" aria-pressed={pk.bptall === t} onClick={() => up({ bptall: t, bpn: Math.min(pk.bpn, PATTERN_SPOTS(t)), tiles: { ...pk.tiles, bpat: true } })}>{l}</button>
                      ))}</div>
                      <div className="tp-chips"><span className="sub">Colors:</span>{Array.from({ length: PATTERN_SPOTS(pk.bptall) }, (_, i) => i + 1).map((k) => (
                        <button key={k} className="filter" aria-pressed={pk.bpn === k} onClick={() => up({ bpn: k, tiles: { ...pk.tiles, bpat: true } })}>{k}</button>
                      ))}</div>
                    </>)}
                  {tile('bpage', 'Blank page palette', `${pk.bpg} empty spots · 4 × 5.25 in`,
                    thumb({ kind: 'blankPage', n: pk.bpg, mode: 'bw' }),
                    <div className="tp-chips"><span className="sub">Spots:</span>{[8, 16, 24, 32].map((k) => <button key={k} className="filter" aria-pressed={pk.bpg === k} onClick={() => up({ bpg: k, tiles: { ...pk.tiles, bpage: true } })}>{k}</button>)}</div>)}
                </div>
              </>
            ) : tab === 'plans' && plan && pal ? (
              <>
                <h3>What to print for {plan.name}</h3>
                <div className="tp-otiles one">
                  {tile('page', 'Page palette card', `${plural(pal.colors.length, 'color')} · 4 × 5.25 in`, thumb({ kind: 'page', plan: plan.id, mode: pk.mode, ...(pk.pad ? { pad: true } : {}) }, 300))}
                </div>
                {ownBlendsRow}
                <div className="tp-row"><b>Print as</b><div className="tp-opts">{(Object.entries(PAGE_MODES) as [Mode, string][]).map(([v, l]) => <button key={v} className="mode tp-mode-sm" aria-pressed={pk.mode === v} onClick={() => up({ mode: v })}>{l}</button>)}</div></div>
                <div className="tp-row"><b>Last row</b><div className="tp-opts">
                  <button className="mode tp-mode-sm" aria-pressed={!pk.pad} onClick={() => up({ pad: false })}>As is</button>
                  <button className="mode tp-mode-sm" aria-pressed={pk.pad} onClick={() => up({ pad: true })}>Fill with empty spots</button>
                </div></div>
              </>
            ) : tab === 'palettes' && pal ? (
              <>
                <h3>What to print for {pal.name}</h3>
                <div className="tp-otiles one">
                  {tile('card', 'Palette card',
                    `${plural(n, 'color')} → the ${pk.size}-color card · ${inchOf(CARD_SIZES[pk.size][0])} × ${inchOf(CARD_SIZES[pk.size][1])} in · a ${KIND(spanOf({ kind: 'card', size: pk.size }))} spot${pk.size > n ? ` · ${pk.size - n} empty ${pk.size - n === 1 ? 'spot' : 'spots'} to add by hand` : ''}${n > pk.size ? ` · only the first ${pk.size} colors fit` : ''}`,
                    thumb({ kind: 'card', pal: pal.key, size: pk.size, mode: pk.mode }, 240),
                    <div className="tp-chips"><span className="sub">Size:</span>{okSizes.map((k) => <button key={k} className="filter" aria-pressed={pk.size === k} onClick={() => up({ size: k, tiles: { ...pk.tiles, card: true } })}>{k}{k === okSizes[0] ? ' ★' : ''}</button>)}</div>)}
                </div>
                {ownBlendsRow}
                <div className="tp-row"><b>Print as</b><div className="tp-opts">{(Object.entries(MODES) as [Mode, string][]).map(([v, l]) => <button key={v} className="mode tp-mode-sm" aria-pressed={cardMode(pk.mode) === v} onClick={() => up({ mode: v })}>{l}</button>)}</div></div>
              </>
            ) : <p className="sub">{tab === 'plans' ? 'Pick a page plan on the left.' : 'Pick a palette on the left.'}</p>}
            <div className="tp-row"><b>Copies</b><div className="tp-stepper">
              <button className="tp-x" aria-label="Fewer" onClick={() => up({ copies: Math.max(1, pk.copies - 1) })}>−</button><span>{pk.copies}</span>
              <button className="tp-x" aria-label="More" onClick={() => up({ copies: Math.min(8, pk.copies + 1) })}>＋</button><span className="sub">of each card</span>
            </div></div>
          </div>
        </div>
        <div className="tp-mfoot">
          <div>
            <b>{plural(items.length, 'card')}</b>{need && <span className="sub"> ({need} {items.length === 1 ? 'spot' : 'spots'})</span>}<br />
            <span className={`tp-fit${items.length && fitCount < items.length ? ' no' : ''}`}>{fitTxt}</span>
          </div>
          <div className="tp-opts"><button className="btn" onClick={close}>Cancel</button><button className="btn primary" disabled={!items.length} onClick={go}>＋ Add to basket</button></div>
        </div>
      </div>
    </div>
  );
}
