'use client';
// My own lines on a planned page (update 033): boundaries drawn in the planner with the Pencil (freehand)
// or the Pen (points and curves, like Illustrator). They show on the page and work as walls for fills,
// exactly like the printed line art, so one big area can be split into smaller ones (bands of water, a
// highlight shape) and each filled with its own color or blend.
// Saved with the page (projects.lines) as paths: anchors in % of the page, each with optional curve
// handles (offsets from the anchor, in %), so a path keeps its shape on any screen size.
import type { LineArt } from './fill';

export type Vec = [number, number];
/** A point of a path (x, y in % of the page); i / o: its curve handles, as offsets from it (in %). */
export interface Anchor { x: number; y: number; i?: Vec | null; o?: Vec | null }
export interface PlanLine { id: string; pts: Anchor[]; closed?: boolean }

/** True when the error means update 033 hasn't been run yet (no "lines" column on pages). */
export const needsLinesUpdate = (msg: string) => /\blines\b.*(does not exist|schema cache)|column [\w.]*lines\b/i.test(msg);
export const LINES_UPDATE_MSG = 'Your lines work on this screen but are not saved yet: they need database update 033 (033_drawn_lines.sql), run once in Supabase.';

export const newLineId = () => Math.random().toString(36).slice(2, 10);
const r2 = (n: number) => Math.round(n * 100) / 100;
const fin = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const vec = (v: unknown): Vec | null => (Array.isArray(v) && v.length === 2 && fin(v[0]) && fin(v[1]) && (v[0] || v[1]) ? [r2(v[0]), r2(v[1])] : null);

/** An anchor as stored: rounded, and without handles it doesn't have. */
export function anchor(x: number, y: number, i?: Vec | null, o?: Vec | null): Anchor {
  const ii = vec(i), oo = vec(o);
  return { x: r2(x), y: r2(y), ...(ii ? { i: ii } : {}), ...(oo ? { o: oo } : {}) };
}

/** Stored lines, checked (anything odd is dropped, so a bad value can't break the page). */
export function cleanLines(v: unknown): PlanLine[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((raw): PlanLine[] => {
    if (!raw || typeof raw !== 'object') return [];
    const l = raw as { id?: unknown; pts?: unknown; closed?: unknown };
    const pts = (Array.isArray(l.pts) ? l.pts : [])
      .filter((p): p is Anchor => !!p && typeof p === 'object' && fin((p as Anchor).x) && fin((p as Anchor).y))
      .map((p) => anchor(p.x, p.y, p.i, p.o));
    if (pts.length < 2) return [];
    return [{ id: typeof l.id === 'string' && l.id ? l.id : newLineId(), pts, ...(l.closed ? { closed: true } : {}) }];
  });
}

// ------------------------------------------------------------------ drawing a path
/** The path as SVG / canvas path data, with x scaled by sx and y by sy (from % of the page). */
export function pathOf(l: { pts: Anchor[]; closed?: boolean }, sx: number, sy: number): string {
  const n = l.pts.length;
  if (!n) return '';
  const P = (x: number, y: number) => `${(x * sx).toFixed(2)} ${(y * sy).toFixed(2)}`;
  const seg = (A: Anchor, B: Anchor) => (A.o || B.i
    ? `C${P(A.x + (A.o?.[0] ?? 0), A.y + (A.o?.[1] ?? 0))} ${P(B.x + (B.i?.[0] ?? 0), B.y + (B.i?.[1] ?? 0))} ${P(B.x, B.y)}`
    : `L${P(B.x, B.y)}`);
  let d = `M${P(l.pts[0].x, l.pts[0].y)}`;
  for (let k = 1; k < n; k++) d += seg(l.pts[k - 1], l.pts[k]);
  if (l.closed && n > 1) d += seg(l.pts[n - 1], l.pts[0]) + 'Z';
  return d;
}

/** Points along the path (flat x, y list), scaled like pathOf. */
function samples(l: PlanLine, sx: number, sy: number, per = 12): number[] {
  const n = l.pts.length, m = l.closed ? n : n - 1, out: number[] = [];
  for (let k = 0; k < m; k++) {
    const A = l.pts[k], B = l.pts[(k + 1) % n];
    const x0 = A.x * sx, y0 = A.y * sy, x3 = B.x * sx, y3 = B.y * sy;
    const x1 = (A.x + (A.o?.[0] ?? 0)) * sx, y1 = (A.y + (A.o?.[1] ?? 0)) * sy;
    const x2 = (B.x + (B.i?.[0] ?? 0)) * sx, y2 = (B.y + (B.i?.[1] ?? 0)) * sy;
    const steps = A.o || B.i ? per : 1;
    for (let j = k === 0 ? 0 : 1; j <= steps; j++) {
      const t = j / steps, u = 1 - t;
      out.push(u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3, u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3);
    }
  }
  return out;
}
function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
  const t = L2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}
function distTo(s: number[], x: number, y: number) {
  let best = Infinity;
  if (s.length === 2) return Math.hypot(x - s[0], y - s[1]);
  for (let i = 2; i < s.length; i += 2) best = Math.min(best, segDist(x, y, s[i - 2], s[i - 1], s[i], s[i + 1]));
  return best;
}

// ------------------------------------------------------------------ on screen: "units"
// On screen the page is 1000 units wide and the same scale both ways (a = the page's width / height), so
// distances (a tap near a line, a smooth curve) come out right on a tall page too.
export interface U { X: number; Y: number }
export const toU = (x: number, y: number, a: number): U => ({ X: x * 10, Y: (y * 10) / a });
/** units → % of the page */
export const pctOf = (p: U, a: number) => ({ x: p.X / 10, y: (p.Y * a) / 10 });
/** an offset in units → in % of the page */
export const vecPct = (dx: number, dy: number, a: number): Vec => [dx / 10, (dy * a) / 10];
const vecU = (v: Vec, a: number): Vec => [v[0] * 10, (v[1] * 10) / a];
const dist = (p: U, q: U) => Math.hypot(p.X - q.X, p.Y - q.Y);

/** The line nearest to a point (in units), within tol units; null if none. */
export function hitLine(lines: PlanLine[], p: U, a: number, tol: number): string | null {
  let best: string | null = null, bd = tol;
  for (const l of lines) {
    const d = distTo(samples(l, 10, 10 / a), p.X, p.Y);
    if (d <= bd) { bd = d; best = l.id; }
  }
  return best;
}

/** Which point or handle of a line is under p (handles first, only those shown), within tol units. */
export function grabAt(l: PlanLine, p: U, a: number, tol: number, handleShown: (k: number) => boolean): { k: number; part: 'a' | 'i' | 'o' } | null {
  let best: { k: number; part: 'a' | 'i' | 'o' } | null = null, bd = tol;
  l.pts.forEach((A, k) => {
    const at = toU(A.x, A.y, a);
    const cand: ['a' | 'i' | 'o', U][] = [['a', at]];
    if (handleShown(k)) {
      if (A.o) { const v = vecU(A.o, a); cand.push(['o', { X: at.X + v[0], Y: at.Y + v[1] }]); }
      if (A.i) { const v = vecU(A.i, a); cand.push(['i', { X: at.X + v[0], Y: at.Y + v[1] }]); }
    }
    for (const [part, q] of cand) {
      // a handle sitting on its own point loses to the point
      const d = dist(p, q) + (part === 'a' ? 0 : 0.01);
      if (d <= bd) { bd = d; best = { k, part }; }
    }
  });
  return best;
}

/** Curve handles at cur that bend the path smoothly from prev to next (units); a sharp turn stays a corner
 *  unless force. Each handle is a third of the way to its neighbor. */
function smoothHandles(prev: U | null, cur: U, next: U | null, force = false): [Vec | null, Vec | null] {
  if (!prev && !next) return [null, null];
  if (!prev || !next) {
    // an end of an open path: aim at its one neighbor
    const q = (prev ?? next)!, v: Vec = [(q.X - cur.X) / 3, (q.Y - cur.Y) / 3];
    return prev ? [v, null] : [null, v];
  }
  const ix = cur.X - prev.X, iy = cur.Y - prev.Y, ox = next.X - cur.X, oy = next.Y - cur.Y;
  const d1 = Math.hypot(ix, iy), d2 = Math.hypot(ox, oy);
  if (!d1 || !d2) return [null, null];
  if (!force && (ix * ox + iy * oy) / (d1 * d2) < 0.2) return [null, null];
  const tx = next.X - prev.X, ty = next.Y - prev.Y, L = Math.hypot(tx, ty) || 1;
  return [[(-tx / L) * (d1 / 3), (-ty / L) * (d1 / 3)], [(tx / L) * (d2 / 3), (ty / L) * (d2 / 3)]];
}

/** The point k of a line made smooth (handles along the path through it). */
export function smoothAnchor(l: PlanLine, k: number, a: number): Anchor {
  const n = l.pts.length, A = l.pts[k];
  const nb = (j: number) => { const B = l.pts[(j + n) % n]; return toU(B.x, B.y, a); };
  const prev = k > 0 || l.closed ? nb(k - 1) : null, next = k < n - 1 || l.closed ? nb(k + 1) : null;
  const [i, o] = smoothHandles(prev, toU(A.x, A.y, a), next, true);
  return anchor(A.x, A.y, i && vecPct(i[0], i[1], a), o && vecPct(o[0], o[1], a));
}

/** Ramer–Douglas–Peucker: the points that keep the stroke within tol of where it was drawn. */
function simplify(p: U[], tol: number): U[] {
  if (p.length < 3) return p.slice();
  const keep = new Uint8Array(p.length);
  keep[0] = keep[p.length - 1] = 1;
  const stack: [number, number][] = [[0, p.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop()!;
    let best = -1, bd = tol;
    for (let i = s + 1; i < e; i++) {
      const d = segDist(p[i].X, p[i].Y, p[s].X, p[s].Y, p[e].X, p[e].Y);
      if (d > bd) { bd = d; best = i; }
    }
    if (best >= 0) { keep[best] = 1; stack.push([s, best], [best, e]); }
  }
  return p.filter((_, i) => keep[i]);
}

/** A freehand stroke (points in units) as a smooth path that follows it within tol units: fewer points,
 *  with curve handles between them, and sharp turns kept sharp. Like Illustrator's pencil. */
export function strokeToAnchors(raw: U[], tol: number, closed: boolean, a: number): Anchor[] {
  let p = simplify(raw, tol);
  if (closed) {
    // the stroke ends near where it started: the closing segment takes over from the last bit
    while (p.length > 3 && dist(p[p.length - 1], p[0]) < tol * 4) p = p.slice(0, -1);
  }
  const n = p.length;
  return p.map((q, k) => {
    const prev = k > 0 ? p[k - 1] : closed ? p[n - 1] : null;
    const next = k < n - 1 ? p[k + 1] : closed ? p[0] : null;
    const [i, o] = prev && next ? smoothHandles(prev, q, next) : [null, null];
    const at = pctOf(q, a);
    return anchor(at.x, at.y, i && vecPct(i[0], i[1], a), o && vecPct(o[0], o[1], a));
  });
}

/** Total length of a stroke, in its own units. */
export const strokeLength = (p: U[]) => p.reduce((s, q, i) => (i ? s + dist(p[i - 1], q) : 0), 0);

// ------------------------------------------------------------------ as walls for the fill
/** How thick a drawn line is as a wall, in pixels of the line art (see fill.ts). */
export const wallWidth = (w: number, h: number) => Math.max(2, Math.round(Math.max(w, h) / 450));

const merged = new WeakMap<LineArt, { key: string; art: LineArt }>();

/** The line art with my lines added as walls. drawn: the pixels only my lines block (the fill paints them in
 *  the color next to them, so the parts meet without a gap when the lines are hidden or not printed). */
export function withLines(art: LineArt, lines: PlanLine[]): LineArt {
  if (!lines.length) return art;
  const key = JSON.stringify(lines);
  const got = merged.get(art);
  if (got?.key === key) return got.art;
  const { w, h } = art, N = w * h, sx = w / 100, sy = h / 100;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  const lw = wallWidth(w, h);
  g.lineWidth = lw; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#000';
  for (const l of lines) g.stroke(new Path2D(pathOf(l, sx, sy)));
  const alpha = (d: Uint8ClampedArray) => (p: number) => d[p * 4 + 3] > 40;
  let on = alpha(g.getImageData(0, 0, w, h).data);

  // a line that stops just short of a printed line (or another of mine, or the page's edge) carries on to it,
  // so a small gap doesn't let a fill leak through
  const maxGap = Math.round(Math.max(w, h) * 0.025);
  const near = (x: number, y: number, r: number) => {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const X = Math.round(x) + dx, Y = Math.round(y) + dy;
      if (X >= 0 && Y >= 0 && X < w && Y < h && art.wall[Y * w + X]) return true;
    }
    return false;
  };
  const shapes = lines.map((l) => samples(l, sx, sy));
  const capR = Math.floor(lw / 2); // how far a line's round end reaches past its last point
  const ext: number[] = [];
  lines.forEach((l, li) => {
    if (l.closed) return;
    for (const end of [0, 1] as const) {
      const e = endOf(l, end, sx, sy);
      if (!e) continue;
      const [ex, ey, dx, dy] = e;
      // its round end already covers a printed line: nothing to bridge
      if (near(ex, ey, capR)) continue;
      // it ends at (or just short of) another of my lines: join it at its nearest point
      let bx = 0, by = 0, bd = Infinity;
      shapes.forEach((s, j) => {
        if (j === li) return;
        for (let i = 0; i < s.length; i += 2) { const d = Math.hypot(s[i] - ex, s[i + 1] - ey); if (d < bd) { bd = d; bx = s[i]; by = s[i + 1]; } }
      });
      if (bd <= lw) continue;
      if (bd <= lw * 4) { ext.push(ex, ey, bx, by); continue; }
      // otherwise carry on the way it points until it meets a line or the page's edge
      for (let s = capR + 1; s <= maxGap; s++) {
        const x = Math.round(ex + dx * s), y = Math.round(ey + dy * s);
        if (x < 0 || y < 0 || x >= w || y >= h) { ext.push(ex, ey, Math.min(w - 1, Math.max(0, x)), Math.min(h - 1, Math.max(0, y))); break; }
        // (my own lines only count past this line's own end)
        if (art.wall[y * w + x] || (s > lw + 1 && on(y * w + x))) { ext.push(ex, ey, x, y); break; }
      }
    }
  });
  if (ext.length) {
    g.beginPath();
    for (let i = 0; i < ext.length; i += 4) { g.moveTo(ext[i], ext[i + 1]); g.lineTo(ext[i + 2], ext[i + 3]); }
    g.stroke();
    on = alpha(g.getImageData(0, 0, w, h).data);
  }

  const wall = new Uint8Array(art.wall), drawn: number[] = [];
  for (let p = 0; p < N; p++) if (!wall[p] && on(p)) { wall[p] = 1; drawn.push(p); }
  const out: LineArt = { w, h, wall, drawn: Int32Array.from(drawn) };
  merged.set(art, { key, art: out });
  return out;
}

/** An open path's end (0 = start, 1 = finish) in pixels, and the way it points out of the path. */
function endOf(l: PlanLine, end: 0 | 1, sx: number, sy: number): [number, number, number, number] | null {
  const n = l.pts.length;
  const A = end === 0 ? l.pts[0] : l.pts[n - 1], B = end === 0 ? l.pts[1] : l.pts[n - 2];
  const ex = A.x * sx, ey = A.y * sy;
  const hA = end === 0 ? A.o : A.i, hB = end === 0 ? B.i : B.o;
  const cands = [hA && [(A.x + hA[0]) * sx, (A.y + hA[1]) * sy], hB && [(B.x + hB[0]) * sx, (B.y + hB[1]) * sy], [B.x * sx, B.y * sy]];
  for (const c of cands) {
    if (!c) continue;
    const dx = ex - c[0], dy = ey - c[1], L = Math.hypot(dx, dy);
    if (L > 0.5) return [ex, ey, dx / L, dy / L];
  }
  return null;
}
