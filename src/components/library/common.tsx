'use client';
// Pieces the Blends and Patterns pages share: "I'm coloring with", color buttons, the card preview,
// the maker window, a toast, and adding a card to the print sheet's basket.
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { FONT_LOADS, MODES, MODE_TXT, assignShapes, cardMode, blendGroups, clearMeasure, svgCard, type Ctx, type Mode } from '@/lib/templates/draw';
import { DEFAULT_STYLE, addToBasket, loadSaved, type NewItem, type Style } from '@/lib/templates/sheet';
import { missingOf, type ColoringWith, type LColor, type Markers, type MSet } from '@/lib/library/markers';
import '@/components/templates/templates.css';
import './library.css';
import { lockScroll } from '@/components/ui';
import { Picker } from '@/components/Picker';

/** My template style (shapes, code font, print mode) from the Templates tab, so cards here look like they'll print. */
export function useCardStyle(): { ctx: Ctx; mode: Mode; ready: boolean } {
  const [style, setStyle] = useState<Style>(DEFAULT_STYLE);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let live = true;
    loadSaved().then(({ saved }) => live && setStyle(saved.style)).catch(() => {});
    Promise.all(FONT_LOADS.map((f) => document.fonts.load(f))).catch(() => {}).finally(() => { if (live) { clearMeasure(); setReady(true); } });
    return () => { live = false; };
  }, []);
  const [ctx, setCtx] = useState<Ctx>(() => ({ mode: style.mode, font: style.font, theme: style.theme, assign: assignShapes(style.set, style.order, style.seed) }));
  useEffect(() => setCtx({ mode: style.mode, font: style.font, theme: style.theme, assign: assignShapes(style.set, style.order, style.seed) }), [style, ready]);
  return { ctx, mode: style.mode, ready };
}

// ------------------------------------------------------------------ a toast at the bottom, with one action (like Undo)
interface ToastT { msg: ReactNode; action?: { label: string; fn: () => void }; oops?: boolean; at: number }
export function useToastBar() {
  const [t, setT] = useState<ToastT | null>(null);
  const show = useCallback((msg: ReactNode, action?: ToastT['action'], oops = false) => setT({ msg, action, oops, at: Date.now() }), []);
  useEffect(() => { if (!t) return; const h = setTimeout(() => setT(null), t.action ? 9000 : 5500); return () => clearTimeout(h); }, [t]);
  const node = t && (
    <div className={`tp-toast${t.oops ? ' oops' : ''}`} role="status" aria-live="polite">
      <span>{t.oops ? '💡 ' : ''}{t.msg}</span>
      {t.action && <button className="btn primary small" onClick={() => { const fn = t.action!.fn; setT(null); fn(); }}>{t.action.label}</button>}
      <button className="tp-x" aria-label="Close" onClick={() => setT(null)}>✕</button>
    </div>
  );
  return { node, show };
}
export type Toast = ReturnType<typeof useToastBar>['show'];

/** Put one card in the print sheet's basket, and say so, with Undo. */
export async function addCard(card: NewItem, name: string, toast: Toast) {
  try {
    const r = await addToBasket(card);
    toast(<>Added <b>{name}</b> to your basket 🧺 ({r.inBasket === 1 ? '1 card' : `${r.inBasket} cards`} waiting to go on the print sheet). <Link href="/templates#print-sheet">Open it</Link></>, { label: 'Undo', fn: () => { r.undo().then(() => toast('Taken out of the basket.')); } });
  } catch (e) { toast(e instanceof Error ? e.message : 'Could not add it to the basket', undefined, true); }
}

// ------------------------------------------------------------------ "I'm coloring with"
export function SetBar({ sets, cw, setCw, bare = false }: { sets: MSet[]; cw: ColoringWith; setCw: (p: Partial<ColoringWith>) => void; bare?: boolean }) {
  const st = sets.find((s) => s.id === cw.id) ?? null;
  return (
    <div className={bare ? 'tp-chips' : 'lb-setbar'}>
      {!bare && <span className="lab">🖍️ I&apos;m coloring with</span>}
      <button className="filter" aria-pressed={!st} onClick={() => setCw({ id: 'all' })}>All my markers</button>
      {sets.map((s) => <button key={s.id} className="filter" aria-pressed={cw.id === s.id} title={s.name} onClick={() => setCw({ id: s.id })}>{s.short}</button>)}
      {st ? <label className="lb-hidechk"><input type="checkbox" checked={cw.hide} onChange={(e) => setCw({ hide: e.target.checked })} /> Hide the ones that need other markers</label>
        : sets.length ? null
          : <span className="sub">Mark the sets you own in <Link href="/catalog">My sets</Link> to pick one here.</span>}
    </div>
  );
}
export function SetBadge({ cols, set }: { cols: (LColor | null)[]; set: MSet | null }) {
  if (!set) return null;
  const miss = missingOf(cols, set), k = cols.filter(Boolean).length;
  return miss.length ? <span className="lb-inset no">{k - miss.length} of {k} in {set.short} · missing {[...new Set(miss.map((c) => c.code || c.hex))].join(', ')}</span>
    : <span className="lb-inset ok">✓ all in {set.short}</span>;
}
/** With a set picked: what you can make with it first, then the rest (or a note that they're hidden). */
export function BySet<T>({ list, colsOf, set, hide, onShow, what, tile }: { list: T[]; colsOf: (x: T) => (LColor | null)[]; set: MSet | null; hide: boolean; onShow: () => void; what: string; tile: (x: T) => ReactNode }) {
  if (!set) return <>{list.map(tile)}</>;
  const ok = list.filter((x) => !missingOf(colsOf(x), set).length), part = list.filter((x) => missingOf(colsOf(x), set).length);
  return (
    <>
      {ok.length ? ok.map(tile) : <p className="sub lb-div">None of these {what} use only {set.short} markers yet.</p>}
      {part.length > 0 && (hide
        ? <p className="sub lb-div">{part.length} more need markers that aren&apos;t in {set.short}. <button className="filter" onClick={onShow}>Show them</button></p>
        : <><div className="lb-div">Need markers that aren&apos;t in {set.short} · {part.length}</div>{part.map(tile)}</>)}
    </>
  );
}
export const Spots = ({ cols }: { cols: (LColor | null)[] }) => (
  <div className="lb-spots">
    {cols.map((c, i) => (c
      ? <span key={i} title={`${c.code}${c.name ? ' · ' + c.name : ''}`}><i style={{ background: c.hex }} />{c.code || c.hex}</span>
      : <span key={i} className="empty" title="An empty spot, for a shade you add by hand"><i />empty</span>))}
  </div>
);

// ------------------------------------------------------------------ picking colors
/** Where the colors come from: all my markers, one set, or one palette ('all', 's:<line id>', 'p:<palette id>'). */
export function poolOf(m: Markers, src: string): LColor[] {
  if (src.startsWith('s:')) return m.sets.find((s) => s.id === src.slice(2))?.list ?? [];
  if (src.startsWith('p:')) {
    const p = m.palettes.find((x) => x.id === src.slice(2));
    return (p?.colors ?? []).map((c) => (c.key && m.byKey.get(c.key)) || c);
  }
  return m.pool;
}
export const srcName = (m: Markers, src: string) =>
  src.startsWith('s:') ? m.sets.find((s) => s.id === src.slice(2))?.short ?? '' : src.startsWith('p:') ? m.palettes.find((p) => p.id === src.slice(2))?.name ?? '' : `all my ${m.what}`;
/** A set or palette's color families (pinks, greens…), light to dark, to start a blend from. */
export const familiesOf = (m: Markers, src: string) => (src === 'all' ? [] : blendGroups({ name: srcName(m, src), colors: poolOf(m, src) }).filter((g) => g.colors.length >= 2));
export const colId = (c: LColor) => c.key ?? c.code + c.hex;

/** compact: the palettes sit in one searchable dropdown instead of a chip each (the planner's quick makers) */
export function SrcChips({ m, cur, onPick, compact = false }: { m: Markers; cur: string; onPick: (v: string) => void; compact?: boolean }) {
  return (
    <>
      <div className="tp-chips">
        <span className="sub">From:</span>
        <button className="filter" aria-pressed={cur === 'all'} onClick={() => onPick('all')}>All my {m.what} · {m.pool.length}</button>
        {m.sets.map((s) => <button key={s.id} className="filter" aria-pressed={cur === 's:' + s.id} title={s.name} onClick={() => onPick('s:' + s.id)}>🖍️ {s.short}</button>)}
        {!compact && m.palettes.length > 0 && <span className="sub">· palettes:</span>}
        {!compact && m.palettes.map((p) => <button key={p.id} className="filter" aria-pressed={cur === 'p:' + p.id} onClick={() => onPick('p:' + p.id)}>{p.name}</button>)}
      </div>
      {compact && m.palettes.length > 0 && (
        <Picker title="Colors from a palette" none="Or one of your palettes…" threshold={0} className="!py-1 text-sm"
          value={cur.startsWith('p:') ? cur.slice(2) : ''} onChange={(id) => onPick(id ? 'p:' + id : 'all')}
          options={m.palettes.map((p) => ({ value: p.id, label: p.name, hint: `${p.colors.length} colors` }))} />
      )}
    </>
  );
}
export const ColBtn = ({ c, on, disabled, onClick }: { c: LColor; on: boolean; disabled?: boolean; onClick: () => void }) => (
  <button className="lb-colbtn" aria-pressed={on} disabled={disabled} title={`${c.code}${c.name ? ' · ' + c.name : ''}`} onClick={onClick}>
    <i style={{ background: c.hex }} /><span><b>{c.code || c.hex}</b>{c.name}</span>
  </button>
);
export const ModeChips = ({ mode, setMode }: { mode: Mode; setMode: (m: Mode) => void }) => (
  <div className="tp-chips" style={{ justifyContent: 'center' }}>
    {(Object.keys(MODES) as Mode[]).map((v) => <button key={v} className="filter" aria-pressed={cardMode(mode) === v} onClick={() => setMode(v)}>{MODE_TXT[v]}</button>)}
  </div>
);
/** A card on paper, as it will print. */
export const CardSvg = ({ w, h, body, scale }: { w: number; h: number; body: string; scale: number }) => (
  <span style={{ display: 'block', lineHeight: 0 }} dangerouslySetInnerHTML={{ __html: svgCard(w, h, body, scale) }} />
);

// ------------------------------------------------------------------ the maker window: controls on the left, the live card on the right
export function LibModal({ title, onClose, main, side, foot, mainRef }: { title: string; onClose: () => void; main: ReactNode; side: ReactNode; foot: ReactNode; mainRef?: React.Ref<HTMLDivElement> }) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close.current(); } };
    document.addEventListener('keydown', k);
    const unlock = lockScroll();
    return () => { document.removeEventListener('keydown', k); unlock(); };
  }, []);
  return (
    <div className="tp-modal" role="dialog" aria-label={title} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="tp-mbox lb-box">
        <div className="tp-mhead"><h2>{title}</h2><button className="tp-x" aria-label="Close" onClick={onClose}>✕</button></div>
        <div className={`lb-body${side ? '' : ' solo'}`}>
          <div className="lb-main" ref={mainRef}>{main}</div>
          {side && <div className="lb-side">{side}</div>}
        </div>
        <div className="tp-mfoot">{foot}</div>
      </div>
    </div>
  );
}

/** A friendly note when a library's table isn't there yet (its update hasn't been run in Supabase). */
export const NeedsUpdate = ({ what }: { what: string }) => (
  <div className="lb-empty">
    <b>Almost ready</b>
    <span>The {what} library needs a one-time update in Supabase before it can save anything: <code>supabase/migrations/020_blend_pattern_library.sql</code>. Once it&apos;s run, come back and start your library.</span>
  </div>
);
