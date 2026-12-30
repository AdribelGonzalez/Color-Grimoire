'use client';
// The print sheet: cards on a 4 × 4 grid of cut squares, over one or more sheets of paper.
// A card only remembers where it comes from (a palette, a page plan, or blank) and where it sits.
import { ownerNames } from '@/lib/sharing';
import { currentUserId, supabase } from '@/lib/supabase';
import {
  BLEND_MAX, BLEND_MIN, CARD_SIZES, DEFAULT_GAP_FILL, DEFAULT_SET, FONTS, GAP_CARDS, MODES, PAGE_MODES, PAGE_SPOTS, PAPERS, PATTERN_SPOTS, SH, blankPage, blendCard, blendGroups, blendN, blendSpots, gapSizeFor, pagePalette, paletteCard, patternCard, tutorialCard,
  type BlendGroup, type Ctx, type Theme, type GapFill, type GapKind, type FontKey, type Match, type Mode, type PaperKey, type PatSpec, type TColor, type TutorialSlot,
} from './draw';
import { de00, hexToLab, level } from '@/lib/color';
import { inkOn } from '@/lib/paper';
import { planArt, type Sources, type TPalette, type TPlan } from './sources';
import { photoUrl } from '@/lib/library/patterns';
import { combineSets, missingOf, setOf, swapToSet, type LColor, type MSet } from '@/lib/library/markers';
import { artName, artOf, whereOf, type Tutorial } from '@/lib/library/tutorials';

export type Span = [number, number];
export interface Pos { s: number; c: number; r: number }
/**
 * Card kinds: palette cards, a palette's blend families, page palettes, blank cards, and from the
 * libraries a blend I made or saved (myBlend) and a pattern card (small, or tall), plus a blank pattern card
 * and a blank page palette (blankPage), and a tutorial's worksheet (tutorial: its practice drawing, numbered
 * swatches and a test box; big). A card with no spot (pos null) is in the basket.
 * A new kind needs: spanOf, infoOf, drawItem, KINDS and clean() below, plus a picker tab in PrintSheet.
 * A saved sheet keeps kinds this version doesn't know in `later`, so an older open tab can't drop them.
 */
export type Kind = 'card' | 'blend' | 'page' | 'blankCard' | 'blankBlend' | 'myBlend' | 'pattern' | 'blankPattern' | 'blankPage' | 'tutorial';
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
  /** blend card: the color family, and how many spots (2 to 12); blank pattern card and blank page palette: how many spots */
  family?: string;
  n?: number;
  /** blend, pattern or tutorial id, for cards from the Blends and Patterns libraries */
  ref?: string;
  /** pattern card (and blank pattern card): tall (2 squares) instead of small (1 square) */
  tall?: boolean;
  /** pattern card: the color spots left empty, to swatch my own markers in */
  empty?: boolean;
  /** page palette: empty spots fill the last row */
  pad?: boolean;
  /** blend card on a coloring session's board: just the blend, its colors and the set (never on a print sheet) */
  compact?: boolean;
  /** tutorial worksheet: the drawing this card prints with, when it isn't the tutorial's usual one (see artOf) */
  art?: string;
  /** the set I'm coloring this card with (a set id from "I'm coloring with"; a coloring session can give
   *  several, comma-separated): every color the set doesn't have becomes my closest marker in it. None = the
   *  colors as they were planned. */
  set?: string;
}
export type NewItem = Omit<Item, 'id' | 'pos'>;
export interface SheetState { sheets: number; items: Item[]; next: number }
export const EMPTY_SHEET: SheetState = { sheets: 1, items: [], next: 1 };

const cellsOf = (w: number, h: number): Span => [Math.round(w / 144), Math.round(h / 189)];
export function spanOf(it: Pick<Item, 'kind' | 'size' | 'tall'>): Span {
  if (it.kind === 'page' || it.kind === 'blankPage' || it.kind === 'tutorial') return [2, 2];
  if (it.kind === 'blend' || it.kind === 'blankBlend' || it.kind === 'myBlend') return [1, 2];
  if (it.kind === 'pattern' || it.kind === 'blankPattern') return it.tall ? [1, 2] : [1, 1];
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
  const inf = baseInfo(it, src), s = setFor(it, src);
  if (s) inf.what += ` · ${s.short} markers`;
  return inf;
}
function baseInfo(it: Item, src: Sources | null): Info {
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
    case 'myBlend': {
      const b = it.ref ? src?.blends.get(it.ref) : undefined;
      // if the library couldn't be read this time, the card isn't treated as gone
      return { title: b?.name ?? 'Blend', label: `${b?.name ?? 'A'} blend card`, what: `Blend card · ${b ? b.colors.length + ' colors · ' : ''}from your blend library`, span, ok: !!b || !src?.libLoaded };
    }
    case 'pattern': {
      const p = it.ref ? src?.patterns.get(it.ref) : undefined;
      return { title: p?.name ?? 'Pattern', label: `${p?.name ?? 'A'} pattern card`, what: `Pattern card · ${it.tall ? 'tall' : 'small'}${it.empty ? ' · empty color spots' : ''}${p?.image_path ? ' · the picture prints in color' : ''}`, span, ok: !!p || !src?.libLoaded };
    }
    case 'tutorial': {
      const t = it.ref ? src?.tutorials.get(it.ref) : undefined;
      const art = t && src && it.art ? ` · drawing: ${artName(artOf(t, it.art, src)).toLowerCase()}` : '';
      return { title: t?.name ?? 'Tutorial', label: `${t?.name ?? 'A'} tutorial worksheet`, what: `Tutorial worksheet · ${t ? `${t.swatches} colors · ${whereOf(t)}${art}` : 'from your tutorials'}`, span, ok: !!t || !src?.tutLoaded };
    }
    case 'blankPage':
      return { title: 'Blank page palette', label: `blank page palette (${it.n} spots)`, what: `${it.n} empty spots and a box for the page, to fill in by hand`, span, ok: true };
    case 'blankPattern':
      return { title: 'Blank pattern card', label: `blank ${it.n}-color pattern card`, what: `${it.n} empty spots · ${it.tall ? 'tall' : 'small'}, to fill in by hand`, span, ok: true };
  }
}
/** The card's drawing, at 0,0, in its own print mode. */
export function drawItem(it: Item, src: Sources | null, ctx: Ctx, onArt: () => void): string {
  const c: Ctx = { ...ctx, mode: it.mode };
  const pal = it.pal ? src?.pal.get(it.pal) : undefined;
  switch (it.kind) {
    case 'card':
      return paletteCard(it.size ?? 8, pal ? { title: pal.name, ...forSet(pal.colors.slice(0, it.size), it, src, c) } : null, c);
    case 'blend': {
      const g = groupOf(pal, it.family);
      if (!g) return blendCard(null, it.n ?? 5, c);
      const { colors, foot } = forSet(blendSpots(g, it.n ?? blendN(g)), it, src, c);
      return blendCard({ title: g.title, spots: colors, pal: g.pal, offset: g.offset, foot }, 0, c);
    }
    case 'page': {
      const plan = it.plan ? src?.plan.get(it.plan) : undefined;
      if (!plan || !src) return '';
      return drawPage(plan, src, c, onArt, it.set, it.pad);
    }
    case 'blankCard':
      return paletteCard(it.size ?? 8, null, c);
    case 'blankBlend':
      return blendCard(null, it.n ?? 5, c);
    case 'myBlend': {
      const b = it.ref ? src?.blends.get(it.ref) : undefined;
      if (!b) return blendCard(null, 5, c);
      const { colors, foot } = forSet(b.colors, it, src, c);
      return blendCard({ title: b.name, spots: colors, pal: b.card_label || 'My blend', offset: 0, foot }, 0, c, it.compact);
    }
    case 'pattern': {
      const p = it.ref ? src?.patterns.get(it.ref) : undefined;
      if (!p) return patternCard({ name: '', spec: null, photo: null, colors: [] }, !!it.tall, c);
      const { colors, foot } = forSet(p.colors, it, src, c);
      // the made pattern's own colors switch too, so Filled prints it in the set's markers (and on screen, on the paper)
      const to = new Map(p.colors.map((x, i) => [x?.hex.toLowerCase() ?? '', colors[i]]));
      const sw = <T extends { hex: string }>(x: T): T => (to.get(x.hex.toLowerCase()) as T | undefined) ?? (c.paper ? { ...x, hex: inkOn(x.hex, c.paper) } : x);
      const spec: PatSpec | null = p.spec && (it.set || c.paper) ? { ...p.spec, bg: p.spec.bg && sw(p.spec.bg), cols: p.spec.cols.map(sw) } : p.spec;
      // a picture has a square crop for the tall card and a wide one for the small card (older ones: the square only)
      const pic = !it.tall && p.wide_path ? p.wide_path : p.image_path;
      return patternCard({ name: p.name, spec, photo: photoUrl(pic, onArt), colors: it.empty ? colors.map(() => null) : colors, foot: it.empty ? undefined : foot }, !!it.tall, c);
    }
    case 'tutorial': {
      const t = it.ref ? src?.tutorials.get(it.ref) : undefined;
      if (!t || !src) return tutorialCard(null, c);
      // its shape follows its place in the book, so a sheet of worksheets isn't all one shape
      return tutorialCard(tutorialSlot(t, it.art, src, onArt), c, t.position);
    }
    case 'blankPage':
      return blankPage(it.n ?? 16, c);
    case 'blankPattern':
      return patternCard({ name: '', spec: null, colors: Array<null>(it.n ?? 4).fill(null), blank: true }, !!it.tall, c);
  }
}
/** A tutorial's worksheet, with the drawing chosen for it: this card's own choice, else the tutorial's. */
export function tutorialSlot(t: Tutorial, pick: string | null | undefined, lib: Pick<Sources, 'tutorials' | 'drawings'>, onArt: () => void): TutorialSlot {
  const a = artOf(t, pick, lib);
  return {
    name: t.name, where: whereOf(t), n: t.swatches, mine: t.my_colors, book: t.colors,
    ...(a.kind === 'pic' ? { art: photoUrl(a.path, onArt) } : a.kind === 'none' ? { noArt: true } : { frame: true }),
  };
}
/** The page card. With a set, the palette and the pins on the page switch together (one page color, one
 *  marker), and Filled shows the page in those markers. Blends on the page get their own groups of colors,
 *  and switch with the set too. */
export function drawPage(plan: TPlan, src: Sources, ctx: Ctx, onArt: () => void, set?: string, pad?: boolean): string {
  const pp = src.pal.get(plan.palKey);
  const planned = (plan.colors ?? pp?.colors ?? []).slice(0, 32), plannedGroups = plan.blends ?? [];
  let colors: TColor[] = planned, groups = plannedGroups, page = plan;
  const want = setFor({ set }, src), k = (c: { code: string; hex: string }) => (c.code + '|' + c.hex).toLowerCase();
  if (want) {
    const each = new Map<string, TColor>();
    const pinCols = plan.pins.flatMap((p) => p.blend ? p.blend.colors : [{ code: p.code, hex: p.hex, name: '' }]);
    for (const c of [...colors, ...pinCols, ...groups.flatMap((g) => g.colors)]) if (!each.has(k(c))) each.set(k(c), c);
    const list = [...each.values()], out = swapToSet(list.map(asL), want).cols;
    const to = new Map(list.map((c, i) => [k(c), out[i] ?? c]));
    const sw = (c: TColor): TColor => (to.get(k(c)) as TColor | undefined) ?? c;
    colors = colors.map(sw);
    groups = groups.map((g) => ({ ...g, colors: g.colors.map(sw) }));
    page = {
      ...plan, pins: plan.pins.map((p) => {
        if (p.blend) { const cols = p.blend.colors.map(sw); return { ...p, hex: cols[0]?.hex ?? p.hex, blend: { ...p.blend, colors: cols } }; }
        const m = to.get(k(p));
        return m ? { ...p, code: p.code && m.code, hex: m.hex } : p;
      }),
    };
  }
  const all = [...colors, ...page.pins.filter((p) => p.code && !p.blend).map((p) => ({ code: p.code, hex: p.hex, name: '' })), ...groups.flatMap((g) => g.colors)].map(asL);
  const one = want && !missingOf(all, want).length ? want : src.markers ? setOf(all, src.markers.sets) : null;
  // on screen: a dot on each stand-in color, and everything as it looks on the paper
  colors = onScreen(planned, colors, ctx) as TColor[];
  groups = groups.map((g, i) => ({ ...g, colors: onScreen(plannedGroups[i].colors, g.colors, ctx) as TColor[] }));
  if (ctx.paper) {
    const ink = (h: string) => inkOn(h, ctx.paper!);
    page = { ...page, pins: page.pins.map((p) => ({ ...p, hex: ink(p.hex), ...(p.blend ? { blend: { ...p.blend, colors: p.blend.colors.map((c) => ({ ...c, hex: ink(c.hex) })) } } : {}) })) };
  }
  const art = planArt(page, onArt);
  return pagePalette({
    title: pp?.name ?? plan.name, label: plan.name, colors, groups,
    pins: page.pins.map((p) => (p.blend ? { x: p.x, y: p.y, code: p.code, hex: p.hex, dots: p.blend.colors.map((c) => c.hex) } : p)),
    lineUrl: art?.lineUrl ?? null, fillUrl: art?.fillUrl ?? null, aspect: art?.aspect ?? 0.85, foot: one ? setLabel(one) : undefined, pad,
  }, ctx);
}

// ------------------------------------------------------------------ the set a card is colored with
/** Card kinds whose colors can switch to a set. */
export const takesSet = (k: Kind) => k === 'card' || k === 'blend' || k === 'page' || k === 'myBlend' || k === 'pattern';
/** The set a card switches to, if I still have it (several sets, comma-separated, work as one). */
export function setFor(it: Pick<Item, 'set'>, src: Sources | null): MSet | null {
  const sets = src?.markers?.sets;
  if (!it.set || !sets) return null;
  const ids = it.set.split(',');
  return combineSets(sets.filter((s) => ids.includes(s.id)));
}
/** A set's name for the card footer: "Ohuhu · Bobbie Goods 48" (the brand once). */
export const setLabel = (s: MSet) => (s.brand && !s.short.toLowerCase().includes(s.brand.toLowerCase()) ? `${s.brand} · ${s.short}` : s.short);
/** A card color as the libraries keep one (key null when unknown). */
export const asL = (c: TColor | LColor | null): LColor | null => c && { key: c.key ?? null, code: c.code, hex: c.hex, name: c.name };
/** A card's colors with its set: each one the set doesn't have becomes my closest marker in it. Plus the
 *  footer: the one set every color comes from, if there is one (the card's own set first). */
export function forSet(cols: (TColor | LColor | null)[], it: Pick<Item, 'set'>, src: Sources | null, ctx?: Ctx): { colors: (TColor | null)[]; foot?: string } {
  const sets = src?.markers?.sets;
  if (!sets) return { colors: onScreen(cols, cols, ctx) };
  const want = setFor(it, src);
  const out = want ? swapToSet(cols.map(asL), want).cols : cols.map(asL);
  const one = want && !missingOf(out, want).length ? want : setOf(out, sets);
  return { colors: onScreen(cols, out, ctx), foot: one ? setLabel(one) : undefined };
}
/** How close a stand-in is to the color it replaces, in the three steps of the Twin / Close / Stand-in pills. */
export function matchOf(was: string, now: string): Match {
  const cls = level(de00(hexToLab(was), hexToLab(now)))[1];
  return cls === 'twin' ? 'twin' : cls === 'vclose' || cls === 'close' ? 'close' : 'far';
}
/** On screen only (ctx.badges / ctx.paper): mark each color that changed from the planned one, and show every
 *  color as it looks on the chosen paper. Print sheets pass neither, so they're unchanged. */
function onScreen(was: (TColor | LColor | null)[], now: (TColor | LColor | null)[], ctx?: Ctx): (TColor | null)[] {
  if (!ctx?.badges && !ctx?.paper) return now;
  return now.map((c, i) => {
    if (!c) return c;
    const o = was[i];
    let t: TColor = c;
    if (ctx.badges && o && (o.hex.toLowerCase() !== c.hex.toLowerCase() || o.code !== c.code)) t = { ...t, match: matchOf(o.hex, c.hex) };
    if (ctx.paper) t = { ...t, hex: inkOn(t.hex, ctx.paper) };
    return t;
  });
}

// ------------------------------------------------------------------ saved between visits (with my account, and on this device)
export type Order = 'order' | 'random';
export interface Style { mode: Mode; font: FontKey; set: string[]; order: Order; seed: number; theme: Theme }
export const DEFAULT_STYLE: Style = { mode: 'bw', font: 'Gaegu', set: DEFAULT_SET, order: 'random', seed: 3, theme: 'cute' };
export interface Saved {
  v: 1;
  savedAt: number;
  style: Style;
  paper: PaperKey;
  fillGaps: boolean;
  /** which blank card fills the empty squares, and how big it may be */
  gapFill: GapFill;
  /** what the template examples are shown with */
  sample: { pal: string | null; plan: string | null };
  sheet: SheetState;
  /** cards of kinds this version can't draw (saved by a newer one): kept as they are and saved back */
  later?: unknown[];
}
export const DEFAULT_SAVED: Saved = { v: 1, savedAt: 0, style: DEFAULT_STYLE, paper: 'letter', fillGaps: true, gapFill: DEFAULT_GAP_FILL, sample: { pal: null, plan: null }, sheet: EMPTY_SHEET };

const KINDS: Kind[] = ['card', 'blend', 'page', 'blankCard', 'blankBlend', 'myBlend', 'pattern', 'blankPattern', 'blankPage', 'tutorial'];
const isMode = (m: unknown): m is Mode => typeof m === 'string' && m in PAGE_MODES;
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
    theme: st.theme === 'witchy' ? 'witchy' : 'cute',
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
    if (t.ref) it.ref = String(t.ref);
    if ((t.kind === 'pattern' || t.kind === 'blankPattern') && t.tall) it.tall = true;
    if (t.kind === 'pattern' && t.empty) it.empty = true;
    if (t.kind === 'page' && t.pad) it.pad = true;
    if (takesSet(t.kind) && typeof t.set === 'string' && t.set) it.set = t.set;
    if (t.kind === 'tutorial' && typeof t.art === 'string' && t.art) it.art = t.art;
    if (t.kind === 'blankPage') it.n = Math.max(PAGE_SPOTS[0], Math.min(PAGE_SPOTS[1], Math.round(+(t.n ?? 16)) || 16));
    if (t.kind === 'blankPattern') it.n = Math.max(1, Math.min(PATTERN_SPOTS(!!it.tall), Math.round(+(t.n ?? 4)) || 4));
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
    gapFill: cleanGapFill(r.gapFill),
    sample: { pal: r.sample?.pal ?? null, plan: r.sample?.plan ?? null },
    sheet: { sheets, items, next },
    ...(later.length ? { later } : {}),
  };
}

/** A saved gap fill, checked: a kind this version knows, in a size it comes in. */
function cleanGapFill(v: unknown): GapFill {
  const f = v as Partial<GapFill> | null;
  if (!f || typeof f !== 'object' || typeof f.kind !== 'string' || !(f.kind in GAP_CARDS)) return DEFAULT_GAP_FILL;
  const kind = f.kind as GapKind;
  return { kind, size: gapSizeFor(kind, Number(f.size) || 1) };
}

const LS = 'cg-print-sheet';
/** The newer of what's saved with my account and what's saved on this device. */
export async function loadSaved(): Promise<{ saved: Saved; synced: boolean }> {
  let local: Saved | null = null;
  try { local = clean(JSON.parse(localStorage.getItem(LS) ?? 'null')); } catch {}
  let remote: Saved | null = null, synced = false;
  try {
    // only mine (my friend's sheet can be readable too, when it's shared)
    const { data, error } = await supabase().from('print_sheets').select('data').eq('user_id', await currentUserId()).maybeSingle();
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

/**
 * Add one card to the print sheet's basket from another page (Blends, Patterns): it waits there until I
 * put it on a sheet in the Templates tab. Saved on this device and with my account, like the Templates tab does.
 * Returns how many cards the basket has now, and an undo.
 */
export async function addToBasket(card: NewItem): Promise<{ inBasket: number; undo: () => Promise<void> }> {
  const { saved } = await loadSaved();
  const before = saved;
  const st = cloneSheet(saved.sheet);
  st.items.push({ ...card, id: st.next++, pos: null });
  const next: Saved = { ...saved, sheet: st, savedAt: Date.now() };
  saveLocal(next);
  await saveRemote(next);
  return {
    inBasket: waiting(st).length,
    undo: async () => { const back = { ...before, savedAt: Date.now() }; saveLocal(back); await saveRemote(back); },
  };
}

/** Several cards at once into the print sheet's basket (from the floating basket's Print). */
export async function addManyToBasket(cards: Omit<NewItem, 'mode'>[]): Promise<number> {
  const { saved } = await loadSaved();
  const st = cloneSheet(saved.sheet);
  for (const card of cards) st.items.push({ mode: saved.style.mode, ...card, id: st.next++, pos: null } as Item);
  const next: Saved = { ...saved, sheet: st, savedAt: Date.now() };
  saveLocal(next);
  await saveRemote(next);
  return waiting(st).length;
}

/** Put every card in the basket on the sheets, biggest first, as tight as they go; adds sheets when they're full. Mutates st; returns the cards placed. */
export function placeAll(st: SheetState): Item[] {
  const list = waiting(st).sort((a, b) => spanOf(b)[0] * spanOf(b)[1] - spanOf(a)[0] * spanOf(a)[1] || a.id - b.id);
  for (const it of list) {
    let p = firstFree(st, it);
    while (!p && st.sheets < 50) { st.sheets++; p = firstFree(st, it); }
    it.pos = p;
  }
  return list.filter((t) => t.pos);
}

// ------------------------------------------------------------------ sharing the sheet with my friend (update 021)
export interface FriendSheet { user_id: string; owner_name: string; saved: Saved }
/** Whether my sheet is shared (null before update 021 or before it was ever saved), and my friend's shared sheets. */
export async function sheetSharing(): Promise<{ me: string; mine: boolean | null; friends: FriendSheet[] }> {
  const me = await currentUserId();
  const { data, error } = await supabase().from('print_sheets').select('user_id, data, shared').eq('shared', true).neq('user_id', me);
  const own = await supabase().from('print_sheets').select('shared').eq('user_id', me).maybeSingle();
  const mine = own.error ? null : (own.data as { shared?: boolean } | null)?.shared ?? null;
  if (error) return { me, mine, friends: [] };
  const rows = (data ?? []) as { user_id: string; data: unknown }[];
  const who = await ownerNames(rows.map((r) => r.user_id));
  return { me, mine, friends: rows.map((r) => ({ user_id: r.user_id, owner_name: who.get(r.user_id) ?? 'a friend', saved: clean(r.data) ?? DEFAULT_SAVED })).filter((f) => f.saved.sheet.items.length || f.saved.style.set.length) };
}
/** Cards that don't point at anything (blank templates): the ones I can take from my friend's sheet as they are. */
export const blankCards = (s: Saved): NewItem[] => s.sheet.items.filter((t) => t.kind.startsWith('blank')).map(({ id: _id, pos: _pos, ...rest }) => rest);
