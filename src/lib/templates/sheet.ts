'use client';
// The print sheet: cards on a 4 × 4 grid of cut squares, over one or more sheets of paper.
// A card only remembers where it comes from (a palette, a page plan, or blank) and where it sits.
import { currentUserId, supabase } from '@/lib/supabase';
import {
  BLEND_MAX, BLEND_MIN, CARD_SIZES, DEFAULT_SET, FONTS, MODES, PAPERS, SH, blendCard, blendGroups, blendN, blendSpots, pagePalette, paletteCard,
  type BlendGroup, type Ctx, type FontKey, type Mode, type PaperKey,
} from './draw';
import { planArt, type Sources, type TPalette, type TPlan } from './sources';

export type Span = [number, number];
export interface Pos { s: number; c: number; r: number }
/**
 * Card kinds. More are planned (pattern cards: small or tall, and blends from a blend library).
 * A new kind needs: spanOf, infoOf, drawItem, KINDS and clean() below, plus a picker tab in PrintSheet.
 * A saved sheet keeps kinds this version doesn't know in `later`, so an older open tab can't drop them.
 */
export type Kind = 'card' | 'blend' | 'page' | 'blankCard' | 'blankBlend';
export interface Item {
  id: number;
  kind: Kind;
  mode: Mode;
  pos: Pos | null;
  /** palette key ('p:…' or 'j:…'), for palette and blend cards */
  pal?: string;
  /** project id, for page palettes */
  plan?: string;
  /** palette card size: 6 to 24 colors */
  size?: number;
  /** blend card: the color family, and how many spots (2 to 12) */
  family?: string;
  n?: number;
}
export type NewItem = Omit<Item, 'id' | 'pos'>;
export interface SheetState { sheets: number; items: Item[]; next: number }
export const EMPTY_SHEET: SheetState = { sheets: 1, items: [], next: 1 };

const cellsOf = (w: number, h: number): Span => [Math.round(w / 144), Math.round(h / 189)];
export function spanOf(it: Pick<Item, 'kind' | 'size'>): Span {
  if (it.kind === 'page') return [2, 2];
  if (it.kind === 'blend' || it.kind === 'blankBlend') return [1, 2];
  const [w, h] = CARD_SIZES[it.size ?? 8] ?? CARD_SIZES[8];
  return cellsOf(w, h);
}
export const SPOT = (sp: Span) => (sp[0] * sp[1] === 1 ? '1 square' : sp[0] === 1 ? 'a tall spot (2 squares stacked)' : 'a big spot (2 × 2 squares)');
export const KIND = (sp: Span) => (sp[0] * sp[1] === 1 ? 'small' : sp[0] === 1 ? 'tall' : 'big');
export const clampN = (n: number) => Math.max(BLEND_MIN, Math.min(BLEND_MAX, Math.round(n)));

// ------------------------------------------------------------------ the grid
type Grid = (number | null)[][];
export function gridOf(items: Item[], s: number, ignore: number | null = null): Grid {
  const g: Grid = Array.from({ length: 4 }, () => Array(4).fill(null));
  for (const it of items) if (it.pos && it.pos.s === s && it.id !== ignore) {
    const [w, h] = spanOf(it);
    for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) if (g[it.pos.r + j]) g[it.pos.r + j][it.pos.c + i] = it.id;
  }
  return g;
}
export const freeSquares = (st: SheetState, s: number) => gridOf(st.items, s).flat().filter((v) => v == null).length;
export const allFree = (st: SheetState) => [...Array(st.sheets).keys()].reduce((a, s) => a + freeSquares(st, s), 0);
export const placed = (st: SheetState) => st.items.filter((t) => t.pos);
export const waiting = (st: SheetState) => st.items.filter((t) => !t.pos);
export const onSheet = (st: SheetState, s: number) => st.items.filter((t) => t.pos?.s === s);

export function fitsAt(st: SheetState, it: Item, s: number, c: number, r: number): boolean {
  const [w, h] = spanOf(it);
  if (s >= st.sheets || c < 0 || r < 0 || c + w > 4 || r + h > 4) return false;
  const g = gridOf(st.items, s, it.id);
  for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) if (g[r + j][c + i] != null) return false;
  return true;
}
export function firstFree(st: SheetState, it: Item): Pos | null {
  const [w, h] = spanOf(it), cols = w === 2 ? [0, 2, 1] : [0, 1, 2, 3], rows = h === 2 ? [0, 2, 1] : [0, 1, 2, 3];
  for (let s = 0; s < st.sheets; s++) {
    const cand: [number, number][] = [];
    for (const r of rows) for (const c of cols) if (fitsAt(st, it, s, c, r)) cand.push([c, r]);
    if (w * h === 1 && cand.length) { // tuck small cards next to a used square, so tall spots stay open
      const g = gridOf(st.items, s, it.id);
      cand.sort((a, b) => +(g[b[1] ^ 1][b[0]] != null) - +(g[a[1] ^ 1][a[0]] != null));
    }
    if (cand.length) return { s, c: cand[0][0], r: cand[0][1] };
  }
  return null;
}
/** A spot for the card that covers the square you tapped. */
export function nearSpot(st: SheetState, it: Item, { s, c, r }: Pos): Pos | null {
  const [w, h] = spanOf(it);
  for (let dr = 0; dr < h; dr++) for (let dc = 0; dc < w; dc++) if (fitsAt(st, it, s, c - dc, r - dr)) return { s, c: c - dc, r: r - dr };
  return null;
}
export const cloneSheet = (st: SheetState): SheetState => ({ ...st, items: st.items.map((t) => ({ ...t, pos: t.pos && { ...t.pos } })) });
/** Pack everything as tight as it goes (biggest first). Mutates st. */
export function tidy(st: SheetState) {
  const order = [...st.items].sort((a, b) => spanOf(b)[0] * spanOf(b)[1] - spanOf(a)[0] * spanOf(a)[1] || a.id - b.id);
  st.items.forEach((t) => (t.pos = null));
  for (const it of order) it.pos = firstFree(st, it);
}
/** Just a few cards, packed onto fresh sheets (for "just this" previews). */
export function pack(items: Item[]): SheetState {
  const st: SheetState = { sheets: 99, items: items.map((t) => ({ ...t, pos: null })), next: 0 };
  tidy(st);
  st.sheets = Math.max(1, ...st.items.map((t) => (t.pos ? t.pos.s + 1 : 1)));
  return st;
}
/** "Sheet 1" or "Sheets 1 and 2", for the sheets these cards are on. */
export function sheetsOf(list: Item[]) {
  const s = [...new Set(list.filter((t) => t.pos).map((t) => t.pos!.s + 1))].sort((a, b) => a - b);
  return s.length === 1 ? `Sheet ${s[0]}` : `Sheets ${s.join(' and ')}`;
}

// ------------------------------------------------------------------ what a card is, and how it looks
export interface Info { title: string; label: string; what: string; span: Span; ok: boolean }
export function groupOf(pal: TPalette | undefined, family: string | undefined): BlendGroup | undefined {
  return pal ? blendGroups(pal).find((g) => g.title === family) : undefined;
}
export function infoOf(it: Item, src: Sources | null): Info {
  const span = spanOf(it);
  const pal = it.pal ? src?.pal.get(it.pal) : undefined;
  switch (it.kind) {
    case 'card':
      return { title: pal?.name ?? 'Palette card', label: `${pal?.name ?? 'A'} palette card`, what: `Palette card · ${it.size} colors`, span, ok: !!pal };
    case 'blend': {
      const fam = it.family ?? 'Blend';
      return { title: fam, label: `${fam} blend card (${pal?.name ?? '?'})`, what: `Blend card · ${pal?.name ?? ''}`, span, ok: !!groupOf(pal, it.family) };
    }
    case 'page': {
      const plan = it.plan ? src?.plan.get(it.plan) : undefined;
      const pp = plan ? src?.pal.get(plan.palKey) : undefined;
      const t = pp?.name ?? plan?.name ?? 'Page palette';
      return { title: t, label: `${t} page palette`, what: `Page palette · ${plan?.name ?? ''}`, span, ok: !!plan?.imagePath };
    }
    case 'blankCard':
      return { title: 'Blank palette card', label: `blank ${it.size}-spot palette card`, what: `${it.size} empty spots, to fill in by hand`, span, ok: true };
    case 'blankBlend':
      return { title: 'Blank blend card', label: `blank ${it.n}-color blend card`, what: `${it.n} empty spots, to fill in by hand`, span, ok: true };
  }
}
/** The card's drawing, at 0,0, in its own print mode. */
export function drawItem(it: Item, src: Sources | null, ctx: Ctx, onArt: () => void): string {
  const c: Ctx = { ...ctx, mode: it.mode };
  const pal = it.pal ? src?.pal.get(it.pal) : undefined;
  switch (it.kind) {
    case 'card':
      return paletteCard(it.size ?? 8, pal ? { title: pal.name, colors: pal.colors.slice(0, it.size) } : null, c);
    case 'blend': {
      const g = groupOf(pal, it.family);
      if (!g) return blendCard(null, it.n ?? 5, c);
      return blendCard({ title: g.title, spots: blendSpots(g, it.n ?? blendN(g)), pal: g.pal, offset: g.offset }, 0, c);
    }
    case 'page': {
      const plan = it.plan ? src?.plan.get(it.plan) : undefined;
      if (!plan || !src) return '';
      return drawPage(plan, src, c, onArt);
    }
    case 'blankCard':
      return paletteCard(it.size ?? 8, null, c);
    case 'blankBlend':
      return blendCard(null, it.n ?? 5, c);
  }
}
export function drawPage(plan: TPlan, src: Sources, ctx: Ctx, onArt: () => void): string {
  const pp = src.pal.get(plan.palKey);
  const art = planArt(plan, onArt);
  return pagePalette({
    title: pp?.name ?? plan.name, label: plan.name, colors: (pp?.colors ?? []).slice(0, 32),
    pins: plan.pins, lineUrl: art?.lineUrl ?? null, fillUrl: art?.fillUrl ?? null, aspect: art?.aspect ?? 0.85,
  }, ctx);
}

// ------------------------------------------------------------------ saved between visits (with my account, and on this device)
export type Order = 'order' | 'random';
export interface Style { mode: Mode; font: FontKey; set: string[]; order: Order; seed: number }
export const DEFAULT_STYLE: Style = { mode: 'bw', font: 'Gaegu', set: DEFAULT_SET, order: 'random', seed: 3 };
export interface Saved {
  v: 1;
  savedAt: number;
  style: Style;
  paper: PaperKey;
  fillGaps: boolean;
  /** what the template examples are shown with */
  sample: { pal: string | null; plan: string | null };
  sheet: SheetState;
  /** cards of kinds this version can't draw (saved by a newer one): kept as they are and saved back */
  later?: unknown[];
}
export const DEFAULT_SAVED: Saved = { v: 1, savedAt: 0, style: DEFAULT_STYLE, paper: 'letter', fillGaps: true, sample: { pal: null, plan: null }, sheet: EMPTY_SHEET };

const KINDS: Kind[] = ['card', 'blend', 'page', 'blankCard', 'blankBlend'];
const isMode = (m: unknown): m is Mode => typeof m === 'string' && m in MODES;
/** Accept only what this version understands, so an odd saved value can't break the page. */
function clean(raw: unknown): Saved | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<Saved>;
  const st = r.style ?? DEFAULT_STYLE;
  const style: Style = {
    mode: isMode(st.mode) ? st.mode : 'bw',
    font: st.font && st.font in FONTS ? st.font : 'Gaegu',
    set: Array.isArray(st.set) ? st.set.filter((k) => SH.order.includes(k)) : DEFAULT_SET,
    order: st.order === 'order' ? 'order' : 'random',
    seed: Number.isFinite(st.seed) ? st.seed : 3,
  };
  const sh = r.sheet ?? EMPTY_SHEET;
  const sheets = Math.max(1, Math.min(50, Math.floor(+sh.sheets || 1)));
  // the sheet's cards, plus any set aside earlier because that version couldn't draw them (once a version
  // knows their kind, they come back onto the sheet); each id once
  type Raw = Partial<Item> & { kind?: unknown; id?: unknown };
  const cards: (Raw & { id: number })[] = [];
  for (const t of [...(Array.isArray(sh.items) ? sh.items : []), ...(Array.isArray(r.later) ? r.later : [])] as Raw[]) {
    if (t && typeof t === 'object' && typeof t.id === 'number' && Number.isFinite(t.id) && !cards.some((x) => x.id === t.id)) cards.push(t as Raw & { id: number });
  }
  const known = (t: Raw): t is Item => KINDS.includes(t.kind as Kind);
  const items = cards.filter(known).map((t) => {
    const it: Item = { id: t.id, kind: t.kind, mode: isMode(t.mode) ? t.mode : 'bw', pos: null };
    if (t.pal) it.pal = String(t.pal);
    if (t.plan) it.plan = String(t.plan);
    if (t.kind === 'card' || t.kind === 'blankCard') it.size = CARD_SIZES[t.size ?? 0] ? t.size : 8;
    if (t.kind === 'blend' || t.kind === 'blankBlend') it.n = clampN(t.n ?? 5);
    if (t.family) it.family = String(t.family);
    const p = t.pos;
    if (p && [p.s, p.c, p.r].every(Number.isInteger) && p.s >= 0 && p.s < sheets) it.pos = { s: p.s, c: p.c, r: p.r };
    return it;
  });
  // a card that would overlap another one waits at the side instead
  const st2: SheetState = { sheets, items: [], next: 0 };
  for (const it of items) {
    if (it.pos && !fitsAt(st2, it, it.pos.s, it.pos.c, it.pos.r)) it.pos = null;
    st2.items.push(it);
  }
  // cards from a newer version of the app: kept aside untouched, not dropped
  const later = cards.filter((t) => !known(t)).slice(0, 500);
  const next = Math.max(Number.isFinite(sh.next) ? sh.next : 1, ...items.map((t) => t.id + 1), ...later.map((t) => t.id + 1), 1);
  return {
    v: 1, savedAt: +(r.savedAt ?? 0) || 0, style,
    paper: r.paper && r.paper in PAPERS ? r.paper : 'letter',
    fillGaps: r.fillGaps !== false,
    sample: { pal: r.sample?.pal ?? null, plan: r.sample?.plan ?? null },
    sheet: { sheets, items, next },
    ...(later.length ? { later } : {}),
  };
}

const LS = 'cg-print-sheet';
/** The newer of what's saved with my account and what's saved on this device. */
export async function loadSaved(): Promise<{ saved: Saved; synced: boolean }> {
  let local: Saved | null = null;
  try { local = clean(JSON.parse(localStorage.getItem(LS) ?? 'null')); } catch {}
  let remote: Saved | null = null, synced = false;
  try {
    const { data, error } = await supabase().from('print_sheets').select('data').maybeSingle();
    if (!error) { synced = true; remote = clean(data?.data); }
  } catch {}
  const best = [local, remote].filter(Boolean).sort((a, b) => b!.savedAt - a!.savedAt)[0];
  return { saved: best ?? DEFAULT_SAVED, synced };
}
export function saveLocal(s: Saved) {
  try { localStorage.setItem(LS, JSON.stringify(s)); } catch {}
}
/** Returns false when the print_sheets table isn't there yet (its update hasn't been run). */
export async function saveRemote(s: Saved): Promise<boolean> {
  try {
    const user_id = await currentUserId();
    const { error } = await supabase().from('print_sheets').upsert({ user_id, data: s });
    return !error;
  } catch { return false; }
}
