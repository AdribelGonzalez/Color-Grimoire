// Where things sit on a coloring session's board. The board is a letter page (more pages only when things
// don't fit), split into a fine 24 × 32 grid that everything snaps to. Rows keep counting from page to page:
// row 32 is the top of page 2. A small Templates card is 6 × 8 squares, so at its full size it prints the
// same as on a print sheet. Things with no place yet are placed here, so old sessions open already arranged.
export interface Box { x: number; y: number; w: number; h: number }
/** Something on the board: its usual size in squares. lock = keeps its shape when resized (cards). */
export interface Tile { key: string; w: number; h: number; lock: boolean }
export type Boxes = Map<string, Box>;

export const COLS = 24, ROWS = 32, MIN = 3, MAX_PAGES = 40;
/** The page, in points (1/72 in): margins as on the print sheet, and the gap between pages on screen. */
export const PAGE_W = 612, PAGE_H = 792, EDGE = 18, CW = 576 / COLS, RH = 756 / ROWS, PAGE_GAP = 24;

export const pageOf = (y: number) => Math.floor(y / ROWS);
export const pagesOf = (b: Boxes) => Math.max(1, ...[...b.values()].map((v) => pageOf(v.y) + 1));
/** A box on its own page, in points. */
export const pt = (b: Box) => ({ x: EDGE + b.x * CW, y: EDGE + (b.y % ROWS) * RH, w: b.w * CW, h: b.h * RH });

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const hits = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const free = (b: Box, taken: Box[]) => !taken.some((t) => hits(b, t));
const onPage = (b: Box) => b.x >= 0 && b.y >= 0 && b.w >= 1 && b.h >= 1 && b.x + b.w <= COLS && (b.y % ROWS) + b.h <= ROWS && pageOf(b.y) < MAX_PAGES;

/** A saved place, checked; undefined when it isn't one. */
export function cleanBox(v: unknown): Box | undefined {
  const b = v as Box | null;
  if (!b || typeof b !== 'object' || ![b.x, b.y, b.w, b.h].every(Number.isInteger)) return undefined;
  const out = { x: b.x, y: b.y, w: b.w, h: b.h };
  return onPage(out) ? out : undefined;
}

/** The first open spot, from the top left, on pages 0 to `pages` - 1. */
function firstSpot(w: number, h: number, taken: Box[], pages: number): Box | null {
  for (let p = 0; p < pages; p++) for (let r = 0; r + h <= ROWS; r++) for (let x = 0; x + w <= COLS; x++) {
    const b = { x, y: p * ROWS + r, w, h };
    if (free(b, taken)) return b;
  }
  return null;
}
/** The open spot closest to where something was: same page first, then the nearest page. */
function nearSpot(from: Box, taken: Box[], pages: number): Box | null {
  let best: Box | null = null, score = Infinity;
  for (let p = 0; p < pages; p++) for (let r = 0; r + from.h <= ROWS; r++) for (let x = 0; x + from.w <= COLS; x++) {
    const b = { ...from, x, y: p * ROWS + r };
    const d = Math.abs(p - pageOf(from.y)) * 1000 + Math.abs(r - (from.y % ROWS)) + Math.abs(x - from.x);
    if (d < score && free(b, taken)) { best = b; score = d; }
  }
  return best;
}

/** A tile's size at a scale; cards keep their shape. */
function sized(t: Tile, k: number): { w: number; h: number } {
  const w = clamp(Math.round(t.w * k), MIN, COLS);
  return { w, h: clamp(Math.round(t.lock ? (w * t.h) / t.w : t.h * k), MIN, ROWS) };
}
/** Everything packed in the order given, at one scale; null when it takes more pages than allowed. */
function pack(tiles: Tile[], k: number, pages: number): Boxes | null {
  const out: Boxes = new Map();
  for (const t of tiles) {
    const { w, h } = sized(t, k), b = firstSpot(w, h, [...out.values()], pages);
    if (!b) return null;
    out.set(t.key, b);
  }
  return out;
}
/** Shrink everything together just enough to share one page; null when even `least` is too big. */
export function fitOne(tiles: Tile[], least = 0.25): Boxes | null {
  for (let k = 1; k >= least - 0.001; k -= 0.05) {
    const out = pack(tiles, k, 1);
    if (out) return out;
  }
  return null;
}

/** Where everything goes: saved places stay put, new things take the first open spot. A session I haven't
 *  arranged yet fills one page, or several when that would make the cards too small to read. */
export function layout(tiles: Tile[], saved: Boxes): Boxes {
  const out: Boxes = new Map();
  for (const t of tiles) {
    let b = saved.get(t.key);
    // a card that needs less height than when I placed it (its drawing got shorter) gives the rest back
    if (b && t.lock) b = { ...b, h: Math.min(b.h, Math.ceil((b.w * t.h) / t.w)) };
    if (b && free(b, [...out.values()])) out.set(t.key, b);
  }
  if (!out.size) return fitOne(tiles, 0.5) ?? pack(tiles, 0.75, MAX_PAGES) ?? out;
  for (const t of tiles) if (!out.has(t.key)) {
    const b = firstSpot(t.w, t.h, [...out.values()], MAX_PAGES);
    if (b) out.set(t.key, b);
  }
  return out;
}

/** The tiles as they sit now, top to bottom, at their current sizes (for tidying up without mixing them up). */
export function inOrder(tiles: Tile[], boxes: Boxes): Tile[] {
  return tiles.filter((t) => boxes.has(t.key))
    .sort((a, b) => { const p = boxes.get(a.key)!, q = boxes.get(b.key)!; return p.y - q.y || p.x - q.x; })
    .map((t) => ({ ...t, w: boxes.get(t.key)!.w, h: boxes.get(t.key)!.h }));
}

// ---- tidying up: every page becomes one block with straight edges and no holes in it. The page is cut in two
// (side by side, or one above the other), each part again, down to single tiles; a cut always follows where
// things already are, so what was on top stays on top. Tiles keep their shape, so their sizes follow from the
// cuts. Many ways of cutting are tried, and the one that changes sizes and places least and fills best wins.
interface Leaf { key: string; ratio: number; box: Box; cx: number; cy: number }
type Cut = { leaf: Leaf; a: number } | { side: boolean; one: Cut; two: Cut; a: number }; // a = height for every square of width
const GROW = 1.3; // a page with little on it isn't blown up more than this

function cutUp(list: Leaf[], rnd: () => number): Cut {
  if (list.length === 1) return { leaf: list[0], a: list[0].ratio };
  const side = rnd() < 0.5;
  const by = [...list].sort((p, q) => (side ? p.cx - q.cx || p.cy - q.cy : p.cy - q.cy || p.cx - q.cx));
  const at = 1 + Math.floor(rnd() * (by.length - 1));
  const one = cutUp(by.slice(0, at), rnd), two = cutUp(by.slice(at), rnd);
  return { side, one, two, a: side ? 1 / (1 / one.a + 1 / two.a) : one.a + two.a };
}
/** Where each tile of a cut-up page lands, before snapping to the grid. */
function spread(c: Cut, x: number, y: number, w: number, out: { leaf: Leaf; x: number; y: number; w: number; h: number }[]) {
  if ('leaf' in c) { out.push({ leaf: c.leaf, x, y, w, h: w * c.a }); return; }
  if (c.side) {
    const w1 = (w * c.a) / c.one.a;
    spread(c.one, x, y, w1, out); spread(c.two, x + w1, y, w - w1, out);
  } else { spread(c.one, x, y, w, out); spread(c.two, x, y + w * c.one.a, w, out); }
}
function tidyPage(leaves: Leaf[]): Boxes | null {
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }; // the same page always tidies the same way
  let best: Boxes | null = null, score = Infinity;
  for (let i = 0; i < 4000; i++) {
    const cut = cutUp(leaves, rnd), at: Parameters<typeof spread>[4] = [];
    let w = Math.min(COLS, ROWS / cut.a);
    spread(cut, 0, 0, w, at);
    const grow = Math.exp(at.reduce((s, t) => s + Math.log(t.w / t.leaf.box.w), 0) / at.length);
    if (grow > GROW) { w *= GROW / grow; at.length = 0; spread(cut, 0, 0, w, at); }
    let bad = 6 * (1 - (w * w * cut.a) / (COLS * ROWS));
    for (const t of at) {
      const k = Math.log(t.w / t.leaf.box.w);
      bad += (k < 0 ? 8 : 4) * k * k + 0.04 * Math.hypot(t.x + t.w / 2 - t.leaf.cx, t.y + t.h / 2 - t.leaf.cy);
    }
    if (bad >= score) continue;
    const got: Boxes = new Map();
    for (const t of at) {
      const x = Math.round(t.x), y = Math.round(t.y);
      got.set(t.leaf.key, { x, y, w: Math.min(COLS, Math.round(t.x + t.w)) - x, h: Math.min(ROWS, Math.round(t.y + t.h)) - y });
    }
    if ([...got.values()].some((b) => b.w < MIN || b.h < 2)) continue;
    best = got; score = bad;
  }
  return best;
}
/** Line everything up without holes, page by page. Things on later pages move up first when they fit. */
export function tidyUp(tiles: Tile[], boxes: Boxes): Boxes {
  const order = inOrder(tiles, boxes), tight = pack(order, 1, MAX_PAGES);
  const from = tight && pagesOf(tight) < pagesOf(boxes) ? tight : boxes, out: Boxes = new Map(from);
  for (let p = 0; p < pagesOf(from); p++) {
    const leaves = tiles.filter((t) => from.has(t.key) && pageOf(from.get(t.key)!.y) === p).map((t) => {
      const b = from.get(t.key)!, box = { ...b, y: b.y - p * ROWS };
      return { key: t.key, ratio: t.lock ? t.h / t.w : b.h / b.w, box, cx: box.x + box.w / 2, cy: box.y + box.h / 2 };
    });
    if (leaves.length) tidyPage(leaves)?.forEach((b, k) => out.set(k, { ...b, y: b.y + p * ROWS }));
  }
  return out;
}

/** Put one thing in a new place or size. Whatever it lands on steps aside: one thing of the same size trades
 *  places with it, anything else goes to the closest open spot on the page. When there isn't one, the rest of
 *  the page closes up around the thing I placed (up to a fifth smaller); only what still doesn't fit goes to another page. */
export function putAt(boxes: Boxes, key: string, to: Box): Boxes {
  const was = boxes.get(key), out: Boxes = new Map(boxes);
  out.set(key, to);
  const bumped = [...boxes].filter(([k, b]) => k !== key && hits(b, to));
  const settled = [...out].filter(([k]) => !bumped.some(([j]) => j === k)).map(([, b]) => b);
  if (bumped.length === 1 && was) {
    const [k, b] = bumped[0], swap = { ...b, x: was.x, y: was.y };
    if (b.w === was.w && b.h === was.h && free(swap, settled)) return out.set(k, swap);
  }
  // the biggest finds its spot first
  bumped.sort(([, a], [, b]) => b.w * b.h - a.w * a.h);
  const pages = Math.min(MAX_PAGES, pagesOf(out) + 1), page = pageOf(to.y);
  const here = [...boxes].filter(([k, b]) => k !== key && pageOf(b.y) === page).sort(([, a], [, b]) => a.y - b.y || a.x - b.x);
  const stay = new Map<string, Box>(), taken = [...settled];
  for (const [k, b] of bumped) {
    const spot = nearSpot(b, taken, pages);
    if (!spot || pageOf(spot.y) !== page) { stay.clear(); break; }
    stay.set(k, spot); taken.push(spot);
  }
  if (bumped.length && !stay.size) { // no room as it is: try the whole page again, in the same order, a touch smaller if need be
    const top = page * ROWS, bigFirst = [...here].sort(([, a], [, b]) => b.w * b.h - a.w * a.h);
    tries: for (const list of [here, bigFirst]) for (const k of [1, 0.95, 0.9, 0.85, 0.8]) {
      const got = new Map<string, Box>(), around = [{ ...to, y: to.y - top }];
      for (const [key2, b] of list) {
        const w = k === 1 ? b.w : Math.max(Math.min(MIN, b.w), Math.round(b.w * k)), h = k === 1 ? b.h : Math.max(1, Math.round((w * b.h) / b.w));
        const spot = firstSpot(w, h, around, 1);
        if (!spot) break;
        got.set(key2, { ...spot, y: spot.y + top }); around.push(spot);
      }
      if (got.size === list.length) { got.forEach((v, n) => stay.set(n, v)); break tries; }
    }
  }
  if (stay.size) { stay.forEach((b, k) => out.set(k, b)); return out; }
  for (const [k, b] of bumped) {
    const spot = nearSpot(b, settled, pages) ?? firstSpot(b.w, b.h, settled, MAX_PAGES);
    if (spot) { out.set(k, spot); settled.push(spot); }
  }
  return out;
}

/** A box moved to a column, page and row, kept on the page. */
export const moved = (b: Box, x: number, page: number, row: number): Box =>
  ({ ...b, x: clamp(x, 0, COLS - b.w), y: clamp(page, 0, MAX_PAGES - 1) * ROWS + clamp(row, 0, ROWS - b.h) });
/** A box resized from its bottom right corner, kept on the page. ratio = its height for every square of width. */
export function resized(b: Box, w: number, h: number, ratio: number | null): Box {
  const maxW = COLS - b.x, maxH = ROWS - (b.y % ROWS);
  if (!ratio) return { ...b, w: clamp(w, Math.min(MIN, maxW), maxW), h: clamp(h, Math.min(MIN, maxH), maxH) };
  const nw = clamp(Math.round(Math.max(w, h / ratio)), Math.min(MIN, maxW), Math.max(1, Math.min(maxW, Math.floor(maxH / ratio + 0.01))));
  return { ...b, w: nw, h: clamp(Math.round(nw * ratio), 1, maxH) };
}
