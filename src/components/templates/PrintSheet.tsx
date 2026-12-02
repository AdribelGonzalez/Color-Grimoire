'use client';
// The print sheet in the Templates tab, in three steps: pick cards, arrange them, then preview and print.
// Ported from Carla's approved mockup: tap or drag to move, swap same-size cards, cards wait at the side
// when there's no room, and every note is friendly (never an error).
import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import {
  BLEND_MAX, BLEND_MIN, CARD_SIZES, MODES, MODE_TXT, PAPERS, SIZES, blendGroups, esc, inchOf, sheetSVG, sizeFor, thumbSVG,
  type Ctx, type Mode, type PaperKey,
} from '@/lib/templates/draw';
import type { Sources, TPalette } from '@/lib/templates/sources';
import {
  KIND, SPOT, allFree, clampN, cloneSheet, firstFree, gridOf, infoOf, nearSpot, onSheet, pack, placed, sheetsOf, spanOf, tidy, waiting,
  type Item, type NewItem, type Pos, type SheetState,
} from '@/lib/templates/sheet';

export type PickTab = 'palettes' | 'plans' | 'blank';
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
  const [step, setStep] = useState<1 | 2>(1);
  const [sel, setSel] = useState<number | null>(null);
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

  function goStep(n: 1 | 2 | 3, scroll = false) {
    if (n === 3) return setPreview({ items: null, fill: env.fillGaps });
    setStep(n);
    if (n === 1) setSel(null);
    if (scroll) scrollToBuilder();
  }

  function addCards(newItems: NewItem[], target: Pos | null = null, outside = false) {
    const next = cloneSheet(sheet);
    const items: Item[] = newItems.map((o) => ({ ...o, id: next.next++, pos: null }));
    next.items.push(...items);
    items.forEach((it, k) => { it.pos = (k === 0 && target && nearSpot(next, it, target)) || firstFree(next, it); });
    setSheet(next);
    const wt = items.filter((t) => !t.pos), ok = items.filter((t) => t.pos);
    if (wt.length) { hideToast(); setRoom({ list: wt.map((t) => t.id), ok: ok.map((t) => t.id), added: items.map((t) => t.id) }); return; }
    const what = items.length === 1 ? `the <b>${esc(info(items[0]).label)}</b>` : plural(items.length, 'card');
    toast(`Added ${what} to your print sheet, on ${sheetsOf(items)} ✓`,
      outside ? { label: 'See the print sheet ↓', fn: () => goStep(1, true) } : step === 1 ? { label: 'Arrange them →', fn: () => goStep(2) } : undefined);
  }

  function addSheet(ids = waiting(sheet).map((t) => t.id)) {
    const next = cloneSheet(sheet);
    next.sheets++;
    const put = ids.map((id) => byId(next, id)).filter((t): t is Item => !!t && !t.pos).filter((t) => (t.pos = firstFree(next, t)));
    setSheet(next);
    setMaking((mk) => mk.filter((id) => !byId(next, id)?.pos));
    toast(put.length ? `Started Sheet ${next.sheets}. ${names(put)} ${put.length === 1 ? 'has' : 'have'} a spot now (${sheetsOf(put)}).` : `Added Sheet ${next.sheets}. Tap its empty squares to add cards there.`);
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
    toast(`OK! ${names(list)} ${list.length === 1 ? 'is' : 'are'} waiting at the side, and won't print until there's a spot.`, { label: 'Go to Arrange', fn: () => goStep(2, true) });
  }

  function removeSheet(s: number) {
    const prev = sheet, next = cloneSheet(sheet);
    const on = next.items.filter((t) => t.pos?.s === s);
    on.forEach((t) => (t.pos = null));
    next.items.forEach((t) => { if (t.pos && t.pos.s > s) t.pos.s--; });
    next.sheets = Math.max(1, next.sheets - 1);
    setSel(null);
    setSheet(next);
    toast(on.length ? `Removed Sheet ${s + 1}. Its ${plural(on.length, 'card')} ${on.length === 1 ? 'is' : 'are'} waiting at the side.` : `Removed Sheet ${s + 1}.`, { label: 'Undo', fn: undoTo(prev) });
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

  function onFree(s: number, c: number, r: number) {
    const it = byId(sheet, sel);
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
    toast(anyGreen ? `That spot is too small. <b>${lb}</b> needs ${SPOT(sp)}. The green squares show where it fits.`
      : `<b>${lb}</b> needs ${SPOT(sp)}, and there isn't one free right now. Swap it with a card the same size (pink outline), take a card off the sheet, or add a sheet.`, undefined, 'oops');
  }

  function onHit(id: number) {
    const s0 = byId(sheet, sel), t = byId(sheet, id);
    if (!t) return;
    if (!s0 || s0.id === id) return setSel(s0?.id === id ? null : id);
    if (spanOf(s0).join() === spanOf(t).join()) {
      const next = cloneSheet(sheet), a = byId(next, s0.id)!, b = byId(next, id)!;
      [a.pos, b.pos] = [b.pos, a.pos];
      setSel(null);
      setSheet(next);
      if (!b.pos) toast(`Swapped. <b>${esc(info(t).label)}</b> is waiting at the side now.`);
      return;
    }
    toast(`<b>${esc(info(s0).label)}</b> (${KIND(spanOf(s0))}) and <b>${esc(info(t).label)}</b> (${KIND(spanOf(t))}) are different sizes, so they can't swap. Move one to a free spot first.`,
      { label: `Pick up the ${KIND(spanOf(t))} one instead`, fn: () => setSel(id) }, 'oops');
  }

  const act = {
    add: () => setPicker({ tab: 'palettes', src: null, target: null }),
    newSheet: () => addSheet(),
    makeRoom: () => { setMaking(waiting(sheet).map((t) => t.id)); setSel(null); goStep(2); },
    tidy: () => {
      const prev = sheet, next = cloneSheet(sheet), before = waiting(sheet).length;
      tidy(next);
      setSel(null);
      setSheet(next);
      setMaking((mk) => mk.filter((id) => !byId(next, id)?.pos));
      const w = waiting(next);
      toast(w.length ? `Tidied up ✨ Still no room for ${names(w)}.` : `Tidied up ✨ Everything's packed as tight as it goes${before ? `, and the ${plural(before, 'waiting card')} found a spot` : ''}.`, { label: 'Undo', fn: undoTo(prev) });
    },
    clear: () => {
      const prev = sheet;
      setSheet({ sheets: 1, items: [], next: sheet.next });
      setSel(null); setMaking([]);
      toast('Cleared the print sheet.', { label: 'Undo', fn: undoTo(prev) });
    },
    takeoff: () => {
      const t = byId(sheet, sel);
      if (!t) return;
      const next = cloneSheet(sheet);
      byId(next, t.id)!.pos = null;
      setSel(null);
      const { mk, msg } = afterFree(next, making);
      setMaking(mk);
      setSheet(next);
      if (!making.length) toast(`<b>${esc(info(t).label)}</b> is waiting at the side now. Tap it to put it back.`);
      else if (msg) toast(msg);
    },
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
    blendN: (id: number, dv: number) => {
      const next = cloneSheet(sheet), t = byId(next, id);
      if (t?.n) { t.n = clampN(t.n + dv); setSheet(next); }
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
    env, step, sel, setSel, making, setMaking, room, picker, setPicker, preview, setPreview, toastS, hideToast, toast,
    info, names, byId, goStep, addCards, addSheet, roomAction, removeSheet, removeItem, onFree, onHit, act,
  };
}
export type SheetApi = ReturnType<typeof usePrintSheet>;

// ------------------------------------------------------------------ drawing helpers
function sheetHTML(api: SheetApi, st: SheetState, s: number, fillGaps: boolean, showFree: boolean, cls?: string) {
  const { env } = api;
  return sheetSVG(onSheet(st, s).map((it) => ({ body: env.body(it), span: spanOf(it), c: it.pos!.c, r: it.pos!.r })), env.paper, env.ctx, fillGaps, showFree, cls);
}
/** The whole print sheet as arranged (empty sheets left out), or just a few cards packed onto fresh sheets. */
function renderSheets(api: SheetApi, items: Item[] | null, fill: boolean) {
  const st = items ? pack(items) : api.env.sheet;
  const used = [...Array(st.sheets).keys()].filter((s) => onSheet(st, s).length);
  return (used.length ? used : [0]).map((s) => sheetHTML(api, st, s, fill, false));
}
const Thumb = ({ api, it, h = 46 }: { api: SheetApi; it: Item; h?: number }) => <H html={thumbSVG(api.env.body(it), spanOf(it), h)} />;

function BlendStep({ api, it }: { api: SheetApi; it: Item }) {
  if (!it.n) return null;
  const pal = it.pal ? api.env.src?.pal.get(it.pal) : undefined;
  const g = it.family ? (pal ? blendGroups(pal).find((x) => x.title === it.family) : undefined) : undefined;
  const empty = g ? it.n - g.colors.length : 0;
  return (
    <span className="tp-bnstep">
      <button className="tp-x" aria-label="Fewer colors" disabled={it.n <= BLEND_MIN} onClick={() => api.act.blendN(it.id, -1)}>−</button>
      <span className="bnn">{it.n}</span> colors
      <button className="tp-x" aria-label="More colors" disabled={it.n >= BLEND_MAX} onClick={() => api.act.blendN(it.id, 1)}>＋</button>
      {empty > 0 && <span className="bnx">· {empty} empty, for shades you add</span>}
    </span>
  );
}

// ------------------------------------------------------------------ the builder: steps 1 and 2
export function PrintSheet({ api, paperToggle, savedNote }: { api: SheetApi; paperToggle: ReactNode; savedNote: ReactNode }) {
  const { env, step, making, room } = api;
  const st = env.sheet;
  const pl = placed(st).sort((a, b) => a.pos!.s - b.pos!.s || a.pos!.r - b.pos!.r || a.pos!.c - b.pos!.c), wt = waiting(st);
  const paperLabel = PAPERS[env.paper].label;
  return (
    <section className="card" ref={env.builderRef} style={{ scrollMarginTop: 12 }}>
      <div className="flex flex-wrap items-end justify-between gap-2.5">
        <div><h2>Print sheet</h2><p className="sub">Three steps: pick the cards, arrange them on the sheet, then preview and print once. Cards from any palette or page plan can share a sheet.</p></div>
        <div className="tp-opts">{paperToggle}</div>
      </div>
      <div className="tp-where">
        <span className="tp-big">📌</span>
        <div><b>Where things are saved.</b> Your palettes and page plans stay where they are; nothing gets copied. This print sheet is saved in the Templates tab and remembers what&apos;s on it and where, so it&apos;s still here next time, until you clear it. If you change a palette, its cards here change too. Add cards here with <b>＋ Add cards</b>, or with the <b>＋ Add to print sheet</b> button on any palette, page plan or template. {savedNote}</div>
      </div>
      <nav className="tp-steps" aria-label="Print sheet steps">
        <button className="tp-stepbtn" aria-current={step === 1 ? 'step' : undefined} onClick={() => api.goStep(1)}><i>1</i>Pick cards</button><span className="arrow">→</span>
        <button className="tp-stepbtn" aria-current={step === 2 ? 'step' : undefined} onClick={() => api.goStep(2)}><i>2</i>Arrange</button><span className="arrow">→</span>
        <button className="tp-stepbtn" onClick={() => api.goStep(3)}><i>3</i>Preview &amp; print</button>
      </nav>
      {wt.length > 0 && !making.length && !room && (
        <div className="tp-banner">
          <span className="tp-big">🧺</span>
          <H as="p" html={`${wt.length === 1 ? '1 card is' : wt.length + ' cards are'} waiting for a spot: ${api.names(wt)}. There's no room on your ${st.sheets === 1 ? 'sheet' : st.sheets + ' sheets'} right now, so ${wt.length === 1 ? "it won't" : "they won't"} print yet.`} />
          <div className="tp-opts"><button className="btn primary small" onClick={api.act.newSheet}>📄 Start Sheet {st.sheets + 1}</button><button className="btn small" onClick={api.act.makeRoom}>✋ Make room</button></div>
        </div>
      )}

      {step === 1 && (
        <div className="tp-builder">
          <div className="tp-tray">
            <button className="btn primary" style={{ fontSize: '1.35rem' }} onClick={api.act.add}>＋ Add cards</button>
            <div className="tp-tray">
              {st.items.length ? [...pl, ...wt].map((it) => {
                const inf = api.info(it);
                return (
                  <div key={it.id} className={`tp-item${it.pos ? '' : ' waiting'}`}>
                    <div className="tp-thumb"><Thumb api={api} it={it} /></div>
                    <div>
                      <b>{inf.title}</b>
                      <span><span className="tp-pill">{MODE_TXT[it.mode]}</span>{inf.what} <span className={`tp-wtag${it.pos ? '' : ' wait'}`}>{it.pos ? `Sheet ${it.pos.s + 1}` : '🧺 waiting'}</span></span>
                      <BlendStep api={api} it={it} />
                    </div>
                    <div className="acts">
                      <button className="tp-x eye" title="Preview and print just this one" onClick={() => api.act.only(it.id)}>just this</button>
                      <button className="tp-x" aria-label={`Remove ${inf.title}`} onClick={() => api.removeItem(it.id)}>✕</button>
                    </div>
                  </div>
                );
              }) : <p className="sub">Nothing on your print sheet yet. Tap <b>＋ Add cards</b> to pick palettes, page plans or blank cards.</p>}
            </div>
            <p className="sub">{plural(pl.length, 'card')} on {plural(st.sheets, 'sheet')} of {paperLabel} · {plural(allFree(st), 'free square')}{wt.length ? <> · <b>{wt.length} waiting</b></> : null}.</p>
            <label className="flex items-center gap-2 text-[.9rem]"><input type="checkbox" checked={env.fillGaps} onChange={(e) => env.setFillGaps(e.target.checked)} /> When printing, fill empty squares with blank palette cards</label>
            <div className="tp-opts">{st.items.length > 0 && <button className="btn small" onClick={api.act.clear}>Clear the sheet</button>}</div>
            <div className="tp-opts"><button className="btn primary" onClick={() => api.goStep(2)}>Next: arrange →</button></div>
          </div>
          <div className="tp-sheets">
            <p className="tp-livehead">Your sheet right now · in step 2 you can move cards around</p>
            {[...Array(st.sheets).keys()].map((s) => (
              <div key={s} className="grid w-full justify-items-center gap-4">
                {st.sheets > 1 && <div className="tp-minihead">Sheet {s + 1}</div>}
                <div className="tp-live" dangerouslySetInnerHTML={{ __html: sheetHTML(api, st, s, false, true) }} />
              </div>
            ))}
          </div>
        </div>
      )}

      {step === 2 && <Arrange api={api} />}
    </section>
  );
}

function Arrange({ api }: { api: SheetApi }) {
  const { env, sel, making } = api;
  const st = env.sheet;
  const { w: pw, h: ph } = PAPERS[env.paper], gx = (pw - 576) / 2, gy = (ph - 756) / 2;
  const P = (v: number, t: number) => ((v / t) * 100).toFixed(3) + '%';
  const box = (c: number, r: number, w: number, h: number) => ({ left: P(gx + c * 144, pw), top: P(gy + r * 189, ph), width: P(w * 144, pw), height: P(h * 189, ph) });
  const selIt = api.byId(st, sel);
  const wt = waiting(st);
  const drag = (id: number) => (e: React.DragEvent) => { api.setSel(id); e.dataTransfer.setData('text/plain', String(id)); e.dataTransfer.effectAllowed = 'move'; };
  const allow = (e: React.DragEvent) => e.preventDefault();
  const mk = making.map((id) => api.byId(st, id)).filter((t): t is Item => !!t);

  return (
    <>
      <div>
        {mk.length > 0 && (
          <div className="tp-banner make">
            <span className="tp-big">✋</span>
            <H as="p" html={`Making room for ${api.names(mk)}, which ${mk.length === 1 ? 'needs' : 'need'} ${SPOT(spanOf(mk[0]))}. Tap a card on the sheet, then <b>Take it off the sheet</b> or <b>Remove</b>. ${mk.length === 1 ? 'It moves' : 'They move'} into the space as soon as there's room.`} />
            <button className="btn small" onClick={() => api.setMaking([])}>Stop</button>
          </div>
        )}
        {selIt ? (
          <div className="tp-selbar">
            <Thumb api={api} it={selIt} h={44} />
            <div className="who"><b>{api.info(selIt).label}</b><span>{api.info(selIt).what} · {selIt.pos ? `on Sheet ${selIt.pos.s + 1}` : 'waiting'}</span></div>
            <div className="tp-opts">{(Object.entries(MODES) as [Mode, string][]).map(([v, l]) => <button key={v} className="mode tp-mode-sm" aria-pressed={selIt.mode === v} onClick={() => api.act.setMode(v)}>{l}</button>)}</div>
            {selIt.n ? <div className="tp-opts"><BlendStep api={api} it={selIt} /></div> : null}
            <div className="tp-opts">
              {selIt.pos ? <button className="btn small" onClick={api.act.takeoff}>🧺 Take it off the sheet</button> : <button className="btn small" onClick={api.act.placeSel}>Put it in the first free spot</button>}
              <button className="btn small" onClick={() => api.removeItem(selIt.id)}>🗑 Remove</button>
              <button className="btn primary small" onClick={() => api.setSel(null)}>Done</button>
            </div>
            <p className="hint">{selIt.pos
              ? <>Now tap a <b className="tp-g">green</b> square to move it there, or a card with a <b className="tp-p">pink</b> outline to swap them.</>
              : <>Tap a <b className="tp-g">green</b> square to put it on a sheet, or a <b className="tp-p">pink</b>-outlined card to swap with it.</>}</p>
          </div>
        ) : !mk.length && <p className="tp-hint0">👆 Tap a card to pick it up (or drag it). Then tap a free square to move it there, or a card the same size to swap them. Tap an empty square to add a new card right there.</p>}
      </div>
      <div className="tp-arrange">
        <div className="tp-arrsheets">
          {[...Array(st.sheets).keys()].map((s) => {
            const g = gridOf(st.items, s);
            const used = 16 - g.flat().filter((v) => v == null).length;
            return (
              <div key={s} className="tp-sheetblock">
                <div className="tp-sheethead">Sheet {s + 1}<span>{used} of 16 squares used</span>{st.sheets > 1 && <button className="tp-x eye" onClick={() => api.removeSheet(s)}>Remove sheet</button>}</div>
                <div className="tp-sheetbox">
                  <div dangerouslySetInnerHTML={{ __html: sheetHTML(api, st, s, false, false) }} />
                  {g.flatMap((row, r) => row.map((v, c) => v == null && (
                    <button key={`f${r}-${c}`} className={`tp-free${selIt && nearSpot(st, selIt, { s, c, r }) ? ' ok' : ''}`} style={box(c, r, 1, 1)}
                      aria-label={`Free square on Sheet ${s + 1}`} onClick={() => api.onFree(s, c, r)} onDragOver={allow} onDrop={(e) => { e.preventDefault(); api.onFree(s, c, r); }}>＋</button>
                  )))}
                  {onSheet(st, s).map((it) => {
                    const sp = spanOf(it);
                    const swap = !!selIt && it.id !== selIt.id && sp.join() === spanOf(selIt).join();
                    return (
                      <div key={it.id} className={`tp-hit${it.id === sel ? ' sel' : ''}${swap ? ' swap' : ''}`} role="button" tabIndex={0} draggable
                        style={box(it.pos!.c, it.pos!.r, sp[0], sp[1])} aria-label={`${api.info(it).title}, ${api.info(it).what}`}
                        onClick={() => api.onHit(it.id)} onDragStart={drag(it.id)} onDragOver={allow}
                        onDrop={(e) => { e.preventDefault(); if (it.id !== sel) api.onHit(it.id); }} />
                    );
                  })}
                </div>
              </div>
            );
          })}
          <button className="tp-addsheet" onClick={() => api.addSheet()}><span>＋</span>Add a sheet</button>
        </div>
        <aside className="tp-shelf">
          <h3>🧺 Waiting for a spot</h3>
          {wt.length ? (
            <>
              <p className="sub">These have no room yet, so they won&apos;t print. Tap one, then a green square.</p>
              {wt.map((it) => (
                <div key={it.id} className={`tp-witem${it.id === sel ? ' sel' : ''}`} role="button" tabIndex={0} draggable onDragStart={drag(it.id)}
                  onClick={() => api.setSel(sel === it.id ? null : it.id)}>
                  <Thumb api={api} it={it} h={54} />
                  <div><b>{api.info(it).title}</b><span>{api.info(it).what}</span><span>needs {SPOT(spanOf(it))}</span></div>
                  <button className="tp-x" aria-label={`Remove ${api.info(it).title}`} onClick={(e) => { e.stopPropagation(); api.removeItem(it.id); }}>✕</button>
                </div>
              ))}
            </>
          ) : <p className="sub">Nothing waiting. Every card has a spot 🎉</p>}
          <div className="tp-shelfbtns">
            <button className="btn small" onClick={api.act.add}>＋ Add cards</button>
            <button className="btn small" onClick={api.act.tidy}>✨ Tidy up for me</button>
            <button className="btn small" onClick={() => api.addSheet()}>📄 Add a sheet</button>
            <button className="btn primary" onClick={() => api.goStep(3)}>👀 Preview &amp; print</button>
          </div>
          <p className="sub">Tidy up packs everything as tight as it goes, so you print fewer sheets. You can undo it.</p>
        </aside>
      </div>
    </>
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
          <button className="btn" onClick={() => api.roomAction('wait')}>🧺 Leave {one ? 'it' : 'them'} waiting<small>{one ? 'It stays' : 'They stay'} on your list, just not printed, until there&apos;s room.</small></button>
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
function PrintOut({ svgs, paper }: { svgs: string[]; paper: PaperKey }) {
  const { w, h } = PAPERS[paper], inch = (v: number) => +(v / 72).toFixed(2);
  return (
    <>
      <style>{`@page { size: ${inch(w)}in ${inch(h)}in; margin: 0; } @media print { .tp-print svg { width: ${inch(w)}in !important; height: ${inch(h)}in !important; max-width: none !important; } }`}</style>
      {/* the screen's copies are hidden when printing, so the printed sheets get gradient ids of their own */}
      <div className="tp-print" dangerouslySetInnerHTML={{ __html: svgs.join('').replace(/(id="|url\(#)tg/g, '$1ptg') }} />
    </>
  );
}
/** Printing straight from the page (without the preview) prints the whole sheet as arranged. */
export function SheetPrintOut({ api }: { api: SheetApi }) {
  const { sheet, body, paper, fillGaps } = api.env;
  const svgs = useMemo(() => (placed(sheet).length ? renderSheets(api, null, fillGaps) : []), [sheet, body, paper, fillGaps]); // eslint-disable-line react-hooks/exhaustive-deps
  return api.preview ? null : <PrintOut svgs={svgs} paper={paper} />;
}

// ------------------------------------------------------------------ step 3: preview, then print or save as PDF
export function SheetPreview({ api }: { api: SheetApi }) {
  const p = api.preview;
  const [i, setI] = useState(0);
  const [actual, setActual] = useState(false);
  const [fill, setFill] = useState(p?.fill ?? true);
  useEffect(() => { setI(0); setFill(p?.fill ?? true); }, [p]);
  const svgs = useMemo(() => (p ? renderSheets(api, p.items, fill) : []), [p, fill, api.env.body, api.env.sheet, api.env.paper]); // eslint-disable-line react-hooks/exhaustive-deps
  const n = svgs.length, k = Math.min(i, Math.max(0, n - 1));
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
  const empty = whole ? st.sheets - [...Array(st.sheets).keys()].filter((s) => onSheet(st, s).length).length : 0;
  const print = (pdf: boolean) => {
    const keep = document.title;
    if (pdf) document.title = `Color Grimoire print sheet ${new Date().toISOString().slice(0, 10)}`;
    const done = () => {
      document.title = keep;
      window.removeEventListener('afterprint', done);
      if (whole && cards) api.toast('Printed? You can clear the sheet for next time, or keep it as it is.', { label: 'Clear the sheet', fn: () => { api.setPreview(null); api.act.clear(); } });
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
            <button className="btn" onClick={() => print(true)}>⤓ Save PDF</button>
            <button className="btn primary" onClick={() => print(false)}>🖨 Print</button>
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
        <p className="tp-pvnote">
          {!whole && cards === 1 ? 'Just this card' : plural(cards, 'card')} on {plural(n, 'sheet')} of {label} ({inch(pw)} × {inch(ph)} in). This is exactly what prints: print at 100% (no scaling), and cut on the grey lines.
          {wt ? ` 🧺 ${plural(wt, 'card is', 'cards are')} still waiting for a spot, so ${wt === 1 ? "it's" : "they're"} not in this.` : ''}{empty && n ? ' Empty sheets are left out.' : ''}
        </p>
      </div>
      <PrintOut svgs={svgs} paper={api.env.paper} />
    </>
  );
}

// ------------------------------------------------------------------ the "Add cards" picker
interface PK { src: string | null; tiles: Record<string, boolean>; size: number; groups: Set<string>; mode: Mode; copies: number; bsize: number; bn: number; bbn: number }
const BN_CHOICES = Array.from({ length: BLEND_MAX - BLEND_MIN + 1 }, (_, i) => BLEND_MIN + i);

export function CardPicker({ api }: { api: SheetApi }) {
  const init = api.picker;
  const { env } = api;
  const src = env.src;
  const [tab, setTab] = useState<PickTab>(init?.tab ?? 'palettes');
  const defaultSrc = (t: PickTab, want: string | null = null) => {
    if (!src || t === 'blank') return null;
    if (t === 'plans') return src.plans.find((p) => p.id === want && p.imagePath)?.id ?? src.plans.find((p) => p.imagePath)?.id ?? null;
    return src.palettes.find((p) => p.key === want)?.key ?? src.palettes.find((p) => p.key === env.samplePal)?.key ?? src.palettes[0]?.key ?? null;
  };
  const palOf = (t: PickTab, s: string | null): TPalette | undefined => {
    if (!src || !s || t === 'blank') return undefined;
    return t === 'plans' ? src.pal.get(src.plan.get(s)?.palKey ?? '') : src.pal.get(s);
  };
  const reset = (t: PickTab, s: string | null, prev?: PK): PK => {
    const pal = palOf(t, s);
    return {
      src: s, size: sizeFor(pal?.colors.length || 8), groups: new Set(pal ? blendGroups(pal).map((g) => g.title) : []),
      tiles: t === 'palettes' ? { card: true, blends: false } : t === 'plans' ? { page: true, card: false, blends: false } : { bcard: true, bblend: false },
      copies: 1, mode: prev?.mode ?? env.ctx.mode, bsize: prev?.bsize ?? 8, bn: prev?.bn ?? 0, bbn: prev?.bbn ?? 5,
    };
  };
  const [pk, setPk] = useState<PK>(() => reset(init?.tab ?? 'palettes', defaultSrc(init?.tab ?? 'palettes', init?.src ?? null)));
  const up = (p: Partial<PK>) => setPk((o) => ({ ...o, ...p }));
  const pal = palOf(tab, pk.src);
  const groups = pal ? blendGroups(pal) : [];

  const picked = (): NewItem[] => {
    const out: NewItem[] = [];
    const add = (o: NewItem) => { for (let k = 0; k < pk.copies; k++) out.push(o); };
    if (tab === 'blank') {
      if (pk.tiles.bcard) add({ kind: 'blankCard', size: pk.bsize, mode: 'bw' });
      if (pk.tiles.bblend) add({ kind: 'blankBlend', n: pk.bbn, mode: 'bw' });
      return out;
    }
    if (!pal) return out;
    if (tab === 'plans' && pk.tiles.page && pk.src) add({ kind: 'page', plan: pk.src, mode: pk.mode });
    if (pk.tiles.card) add({ kind: 'card', pal: pal.key, size: pk.size, mode: pk.mode });
    if (pk.tiles.blends) groups.filter((g) => pk.groups.has(g.title)).forEach((g) => add({ kind: 'blend', pal: pal.key, family: g.title, n: pk.bn || clampN(g.colors.length), mode: pk.mode }));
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
  const thumb = (o: NewItem, h = 150) => <H html={thumbSVG(env.body(demo(o)), spanOf(o), h)} />;
  const tile = (key: string, title: string, desc: ReactNode, pics: ReactNode, extra?: ReactNode) => (
    <div className="tp-otile" role="button" tabIndex={0} aria-pressed={!!pk.tiles[key]} onClick={() => {
      const on = !pk.tiles[key];
      up({ tiles: { ...pk.tiles, [key]: on }, ...(key === 'blends' && on && !pk.groups.size ? { groups: new Set(groups.map((g) => g.title)) } : {}) });
    }}>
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
  const tabs: [PickTab, string, number | ''][] = [['palettes', '🎨 Palettes', src?.palettes.length ?? 0], ['plans', '📖 Page plans', src?.plans.length ?? 0], ['blank', '⬜ Blank cards', '']];
  const cnt: Record<string, number> = {};
  items.forEach((it) => { const k = KIND(spanOf(it)); cnt[k] = (cnt[k] || 0) + 1; });
  const need = Object.entries(cnt).map(([k, v]) => `${v} ${k}`).join(' + ');
  const yours = env.sheet.sheets === 1 ? 'your sheet' : `your ${env.sheet.sheets} sheets`;
  const fitTxt = !items.length ? 'Pick at least one card above.' : fitCount === items.length ? `✓ ${items.length === 1 ? 'It fits' : 'They all fit'} on ${yours}.`
    : fitCount === 0 ? `🙈 No room on ${yours} right now. Add ${items.length === 1 ? 'it' : 'them'} anyway and you can start a new sheet or make room.`
    : `🙈 Only ${fitCount} of these ${items.length} fit right now. Add them anyway and you can start a new sheet or make room for the rest.`;
  const n = pal?.colors.length ?? 0, okSizes = SIZES.filter((k) => k >= Math.min(n, 24));
  const short = pk.bn ? groups.filter((g) => pk.groups.has(g.title) && g.colors.length < pk.bn) : [];
  const plan = tab === 'plans' && pk.src ? src?.plan.get(pk.src) : undefined;

  return (
    <div className="tp-modal" role="dialog" aria-modal="true" aria-label="Add cards to your print sheet" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="tp-mbox">
        <div className="tp-mhead"><h2>Add cards to your print sheet</h2><button className="tp-x" aria-label="Close" onClick={close}>✕</button></div>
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
            )) : <p className="sub">No palettes yet. Make one in the Palettes tab and it shows up here.</p>)}
            {tab === 'plans' && (src?.plans.length ? src.plans.map((p) => (
              <button key={p.id} className="tp-src" aria-pressed={pk.src === p.id} disabled={!p.imagePath} onClick={() => pickSrc(p.id)}>
                <span><b>{p.name}</b>{!p.imagePath && <> <span className="tp-badge">no page picture yet</span></>}</span>
                <small>{p.sub}</small>
              </button>
            )) : <p className="sub">No page plans yet. Plan a page in the Planner and it shows up here, with its page and pins.</p>)}
            {tab === 'blank' && <p className="sub">Empty cards to fill in by hand, for palettes you haven&apos;t made in the app yet. They&apos;re also what fills the gaps on a sheet.</p>}
          </div>
          <div className="tp-opts2">
            {tab === 'blank' ? (
              <>
                <h3>Blank cards</h3>
                <div className="tp-otiles">
                  {tile('bcard', 'Blank palette card', `${pk.bsize} empty spots · ${inchOf(CARD_SIZES[pk.bsize][0])} × ${inchOf(CARD_SIZES[pk.bsize][1])} in · a ${KIND(spanOf({ kind: 'blankCard', size: pk.bsize }))} spot`,
                    thumb({ kind: 'blankCard', size: pk.bsize, mode: 'bw' }),
                    <div className="tp-chips"><span className="sub">Spots:</span>{SIZES.map((k) => <button key={k} className="filter" aria-pressed={pk.bsize === k} onClick={() => up({ bsize: k, tiles: { ...pk.tiles, bcard: true } })}>{k}</button>)}</div>)}
                  {tile('bblend', 'Blank blend card', `${pk.bbn} empty spots, light to dark · a tall spot`, thumb({ kind: 'blankBlend', n: pk.bbn, mode: 'bw' }),
                    <div className="tp-chips"><span className="sub">Spots:</span>{BN_CHOICES.map((k) => <button key={k} className="filter" aria-pressed={pk.bbn === k} onClick={() => up({ bbn: k, tiles: { ...pk.tiles, bblend: true } })}>{k}</button>)}</div>)}
                </div>
              </>
            ) : pal ? (
              <>
                <h3>What to print for {tab === 'plans' ? plan?.name : pal.name}</h3>
                <div className="tp-otiles">
                  {tab === 'plans' && pk.src && tile('page', 'Page palette', 'The page with its pins, and the palette under it · 4 × 5.25 in · a big spot', thumb({ kind: 'page', plan: pk.src, mode: pk.mode }))}
                  {tile('card', 'Palette card',
                    `${plural(n, 'color')} → the ${pk.size}-color card · ${inchOf(CARD_SIZES[pk.size][0])} × ${inchOf(CARD_SIZES[pk.size][1])} in · a ${KIND(spanOf({ kind: 'card', size: pk.size }))} spot${pk.size > n ? ` · ${pk.size - n} empty ${pk.size - n === 1 ? 'spot' : 'spots'} to add by hand` : ''}${n > pk.size ? ` · only the first ${pk.size} colors fit` : ''}`,
                    thumb({ kind: 'card', pal: pal.key, size: pk.size, mode: pk.mode }),
                    <div className="tp-chips"><span className="sub">Size:</span>{okSizes.map((k) => <button key={k} className="filter" aria-pressed={pk.size === k} onClick={() => up({ size: k, tiles: { ...pk.tiles, card: true } })}>{k}{k === okSizes[0] ? ' ★' : ''}</button>)}</div>)}
                  {groups.length > 0 && tile('blends', 'Blend cards',
                    `One card per color family, light to dark · ${pk.bn ? `${pk.bn} colors each` : 'each with all its colors'} · tall spots · ${pk.groups.size} of ${groups.length} picked`,
                    groups.slice(0, 3).map((g) => <span key={g.title}>{thumb({ kind: 'blend', pal: pal.key, family: g.title, n: pk.bn || clampN(g.colors.length), mode: pk.mode })}</span>),
                    <>
                      <div className="tp-chips"><span className="sub">Families:</span>{groups.map((g) => (
                        <button key={g.title} className="filter" aria-pressed={pk.groups.has(g.title)} onClick={() => {
                          const s = new Set(pk.groups); if (s.has(g.title)) s.delete(g.title); else s.add(g.title);
                          up({ groups: s, tiles: { ...pk.tiles, blends: s.size > 0 } });
                        }}>{g.title} · {g.colors.length}</button>
                      ))}</div>
                      <div className="tp-chips"><span className="sub">Colors in each blend:</span>
                        <button className="filter" aria-pressed={!pk.bn} title="Each family with all its colors" onClick={() => up({ bn: 0, tiles: { ...pk.tiles, blends: true }, groups: pk.groups.size ? pk.groups : new Set(groups.map((g) => g.title)) })}>All</button>
                        {BN_CHOICES.map((k) => <button key={k} className="filter" aria-pressed={pk.bn === k} onClick={() => up({ bn: k, tiles: { ...pk.tiles, blends: true }, groups: pk.groups.size ? pk.groups : new Set(groups.map((g) => g.title)) })}>{k}</button>)}
                      </div>
                      {short.length > 0 && <H as="p" html={`<span class="tp-picknote">${short.length > 1 && short.length === pk.groups.size ? 'These families all have' : `${short.map((g) => `<b>${esc(g.title)}</b>`).join(', ')} ${short.length === 1 ? 'has' : 'have'}`} fewer than ${pk.bn} colors, so ${short.length === 1 ? 'its colors spread' : 'their colors spread'} from light to dark with empty spots between, for in-between shades you add by hand.</span>`} />}
                    </>)}
                </div>
                <div className="tp-row"><b>Print as</b><div className="tp-opts">{(Object.entries(MODES) as [Mode, string][]).map(([v, l]) => <button key={v} className="mode tp-mode-sm" aria-pressed={pk.mode === v} onClick={() => up({ mode: v })}>{l}</button>)}</div></div>
              </>
            ) : <p className="sub">{tab === 'plans' ? 'Pick a page plan on the left.' : 'Pick a palette on the left.'}</p>}
            <div className="tp-row"><b>Copies</b><div className="tp-stepper">
              <button className="tp-x" aria-label="Fewer" onClick={() => up({ copies: Math.max(1, pk.copies - 1) })}>−</button><span>{pk.copies}</span>
              <button className="tp-x" aria-label="More" onClick={() => up({ copies: Math.min(8, pk.copies + 1) })}>＋</button><span className="sub">of each card</span>
            </div></div>
            {tab === 'blank' && <p className="sub">Blank cards always print in black &amp; white.</p>}
          </div>
        </div>
        <div className="tp-mfoot">
          <div>
            <b>{plural(items.length, 'card')}</b>{need && <span className="sub"> ({need} {items.length === 1 ? 'spot' : 'spots'})</span>}<br />
            <span className={`tp-fit${items.length && fitCount < items.length ? ' no' : ''}`}>{fitTxt}</span>
            {init.target && <><br /><span className="sub">The first one goes in the square you tapped on Sheet {init.target.s + 1}, if it fits there.</span></>}
          </div>
          <div className="tp-opts"><button className="btn" onClick={close}>Cancel</button><button className="btn primary" disabled={!items.length} onClick={go}>＋ Add to print sheet</button></div>
        </div>
      </div>
    </div>
  );
}
