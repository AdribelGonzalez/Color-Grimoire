'use client';
// The drawing layer of the page planner: my own lines over the page (see lib/drawnLines.ts) and the tools that
// draw and change them, modeled on Illustrator:
//   Pencil (N): whatever is dragged (finger, mouse or stylus) becomes a smooth line.
//   Pen (P): tap to place points, drag to pull out curve handles; tap the first point to close the shape,
//     the last one (or Done / Enter) to finish an open line.
//   Edit lines (A): tap a line to select it; drag its points or their handles to reshape it, or the line to move it.
// Lines are walls for fills. The tools' bar (Done, Delete…) shows under the page, in barHost.
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Circle, MousePointer2, PenTool, Pencil, Spline, Trash2 } from 'lucide-react';
import {
  anchor, grabAt, hitLine, newLineId, pathOf, pctOf, smoothAnchor, strokeLength, strokeToAnchors, toU, vecPct, wallWidth,
  type Anchor, type PlanLine, type U,
} from '@/lib/drawnLines';

export type LineTool = 'pencil' | 'pen' | 'edit';
export const LINE_TOOLS: { tool: LineTool; key: string; name: string }[] = [
  { tool: 'pencil', key: 'n', name: 'Pencil' },
  { tool: 'pen', key: 'p', name: 'Pen' },
  { tool: 'edit', key: 'a', name: 'Edit lines' },
];
export const LineToolIcon = ({ tool, size = 16 }: { tool: LineTool; size?: number }) =>
  tool === 'pencil' ? <Pencil size={size} /> : tool === 'pen' ? <PenTool size={size} /> : <MousePointer2 size={size} />;

export interface LineLayerHandle {
  /** Take back the last point of a Pen line still being drawn; false when there is none. */
  undoDraft(): boolean;
}

const INK = '#2f2734', LAV = '#8f6fe8', PAPER = '#fffbf3';

type Gesture =
  | { kind: 'stroke'; id: number; pts: U[] }
  /** pen: a point just placed (or the first point, to close), its handles pulled out by the drag */
  | { kind: 'pull'; id: number; k: number; at: U; moved: boolean; closing: boolean; added: boolean }
  /** edit: a point, one of its handles, or the whole line dragged */
  | { kind: 'shape'; id: number; line: PlanLine; k: number; part: 'a' | 'i' | 'o' | 'line'; at: U; moved: boolean; out?: PlanLine };

export const LineLayer = forwardRef<LineLayerHandle, {
  lines: PlanLine[];
  /** the page's width / height */
  aspect: number;
  /** the line art's size in pixels (for how thick a line is), once it's ready */
  art: { w: number; h: number } | null;
  /** the line tool in use; null = another tool (lines are only shown) */
  tool: LineTool | null;
  show: boolean;
  zoom: number;
  /** true while two fingers zoom the page */
  pinching: { current: boolean };
  /** where the tool's bar goes (under the page) */
  barHost: HTMLElement | null;
  /** false before update 033: lines work but aren't saved */
  saved: boolean;
  onChange: (next: PlanLine[], what: string) => void;
  /** whether a Pen line is being drawn (so Undo can take back its points) */
  onDraft?: (drawing: boolean) => void;
}>(function LineLayer({ lines, aspect: a, art, tool, show, zoom, pinching, barHost, saved, onChange, onDraft }, ref) {
  const svgRef = useRef<SVGSVGElement>(null);
  const VH = 1000 / a;
  // the layer's width on screen (unzoomed), for sizing the points and handles
  const [boxW, setBoxW] = useState(600);
  useEffect(() => {
    const s = svgRef.current;
    if (!s) return;
    const ro = new ResizeObserver(([e]) => { if (e.contentRect.width) setBoxW(e.contentRect.width); });
    ro.observe(s);
    return () => ro.disconnect();
  }, []);
  const k = 1000 / (boxW * zoom); // units per screen pixel

  const [selId, setSelId] = useState<string | null>(null);
  const [selK, setSelK] = useState<number | null>(null);
  const select = (id: string | null, k: number | null = null) => { setSelId(id); setSelK(k); };
  // the Pen line being drawn: kept in a ref too, so quick taps never read an old copy
  const draftRef = useRef<Anchor[] | null>(null);
  const [draft, setDraftState] = useState<Anchor[] | null>(null);
  const putDraft = (d: Anchor[] | null) => { draftRef.current = d; setDraftState(d); };
  const [stroke, setStroke] = useState<U[] | null>(null);
  const [preview, setPreview] = useState<PlanLine | null>(null);
  const [hover, setHover] = useState<U | null>(null);
  const g = useRef<Gesture | null>(null);
  // once a stylus draws, a resting hand (touch) doesn't
  const penSeen = useRef(false);

  const sel = lines.find((l) => l.id === selId) ?? null;
  const selPt = sel && selK !== null && selK < sel.pts.length ? selK : null;

  function finishDraft(close = false) {
    const d = draftRef.current;
    putDraft(null);
    setHover(null);
    if (!d || d.length < 2) return;
    const line: PlanLine = { id: newLineId(), pts: d, ...(close ? { closed: true } : {}) };
    onChange([...lines, line], 'drew a line');
    select(line.id);
  }
  useImperativeHandle(ref, () => ({
    undoDraft() {
      const d = draftRef.current;
      if (!d) return false;
      putDraft(d.length > 1 ? d.slice(0, -1) : null);
      return true;
    },
  }));
  // leaving the Pen finishes its line; leaving the line tools lets go of the selection
  useEffect(() => {
    if (tool !== 'pen' && draftRef.current) finishDraft();
    if (!tool) select(null);
    setHover(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool]);
  useEffect(() => { onDraft?.(!!draft); }, [!!draft, onDraft]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- changing a selected line
  const put = (l: PlanLine, what: string) => onChange(lines.map((x) => (x.id === l.id ? l : x)), what);
  function deleteLine() {
    if (!sel) return;
    onChange(lines.filter((l) => l.id !== sel.id), 'deleted a line');
    select(null);
  }
  function deletePoint() {
    if (!sel || selPt === null) return;
    const pts = sel.pts.filter((_, i) => i !== selPt);
    if (pts.length < 2) return deleteLine();
    put({ ...sel, pts }, 'deleted a point');
    setSelK(null);
  }
  function toggleClosed() {
    if (!sel) return;
    put({ id: sel.id, pts: sel.pts, ...(sel.closed ? {} : { closed: true }) }, sel.closed ? 'opened a line' : 'closed a line');
  }
  const isCurve = (A: Anchor) => !!(A.i || A.o);
  function toggleCurve() {
    if (!sel || selPt === null) return;
    const A = sel.pts[selPt];
    const B = isCurve(A) ? anchor(A.x, A.y) : smoothAnchor(sel, selPt, a);
    put({ ...sel, pts: sel.pts.map((q, i) => (i === selPt ? B : q)) }, isCurve(A) ? 'made a corner' : 'made a curve');
  }

  // ---- the keyboard: Enter / Esc finish a Pen line, Delete takes out the selected point or line
  useEffect(() => {
    if (!tool) return;
    const onKey = (ev: KeyboardEvent) => {
      const t = ev.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
      if (ev.key === 'Enter' || ev.key === 'Escape') {
        if (draftRef.current) { ev.preventDefault(); finishDraft(); } else if (ev.key === 'Escape') select(null);
      } else if (ev.key === 'Delete' || ev.key === 'Backspace') {
        const d = draftRef.current;
        if (d) putDraft(d.length > 1 ? d.slice(0, -1) : null);
        else if (selPt !== null) deletePoint();
        else if (sel) deleteLine();
        else return;
        ev.preventDefault();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ---- the pointer (mouse, finger or stylus)
  const unitsAt = (e: { clientX: number; clientY: number }, r: DOMRect): U => ({
    X: Math.min(1000, Math.max(0, ((e.clientX - r.left) / r.width) * 1000)),
    Y: Math.min(VH, Math.max(0, ((e.clientY - r.top) / r.height) * VH)),
  });
  const handleShown = (l: PlanLine, sk: number | null) => (j: number) => l.pts.length <= 16 || (sk !== null && Math.abs(j - sk) <= 1);
  function cancel() {
    const gg = g.current;
    g.current = null;
    setStroke(null);
    setPreview(null);
    if (gg?.kind === 'pull' && gg.added) {
      const d = draftRef.current;
      if (d) putDraft(d.length > 1 ? d.filter((_, i) => i !== gg.k) : null);
    }
  }

  function onDown(e: React.PointerEvent<SVGSVGElement>) {
    // a second finger landing means zoom: whatever the first one started is called off
    if (pinching.current) { cancel(); return; }
    if (!tool || e.button > 0) return;
    e.stopPropagation();
    if (e.pointerType === 'pen') penSeen.current = true;
    if (tool !== 'edit' && e.pointerType === 'touch' && penSeen.current) return;
    const r = e.currentTarget.getBoundingClientRect(), ku = 1000 / r.width, p = unitsAt(e, r);
    const tol = (e.pointerType === 'touch' ? 16 : 9) * ku;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
    const id = e.pointerId;
    if (tool === 'pencil') {
      select(null);
      g.current = { kind: 'stroke', id, pts: [p] };
      setStroke([p]);
      return;
    }
    if (tool === 'pen') {
      const d = draftRef.current;
      if (d) {
        const first = toU(d[0].x, d[0].y, a), last = toU(d[d.length - 1].x, d[d.length - 1].y, a);
        if (d.length >= 2 && Math.hypot(p.X - first.X, p.Y - first.Y) <= tol) { g.current = { kind: 'pull', id, k: 0, at: first, moved: false, closing: true, added: false }; return; }
        if (Math.hypot(p.X - last.X, p.Y - last.Y) <= tol) { g.current = null; if (d.length >= 2) finishDraft(); return; }
        const at = pctOf(p, a);
        putDraft([...d, anchor(at.x, at.y)]);
        g.current = { kind: 'pull', id, k: d.length, at: p, moved: false, closing: false, added: true };
        return;
      }
      select(null);
      const at = pctOf(p, a);
      putDraft([anchor(at.x, at.y)]);
      g.current = { kind: 'pull', id, k: 0, at: p, moved: false, closing: false, added: true };
      return;
    }
    // Edit lines
    if (sel) {
      const hit = grabAt(sel, p, a, tol, handleShown(sel, selPt));
      if (hit) {
        setSelK(hit.k);
        g.current = { kind: 'shape', id, line: sel, k: hit.k, part: hit.part, at: p, moved: false };
        return;
      }
    }
    const lid = hitLine(lines, p, a, tol);
    const line = lid ? lines.find((l) => l.id === lid) : undefined;
    if (!line) { select(null); g.current = null; return; }
    if (line.id !== selId) select(line.id);
    g.current = { kind: 'shape', id, line, k: -1, part: 'line', at: p, moved: false };
  }

  function onMove(e: React.PointerEvent<SVGSVGElement>) {
    if (!tool) return;
    const gg = g.current;
    const r = e.currentTarget.getBoundingClientRect(), ku = 1000 / r.width, p = unitsAt(e, r);
    if (!gg) {
      if (tool === 'pen' && draftRef.current && e.pointerType !== 'touch') setHover(p);
      return;
    }
    if (gg.id !== e.pointerId) return;
    e.stopPropagation();
    if (pinching.current) return cancel(); // a second finger: it's a zoom, not a line
    if (gg.kind === 'stroke') {
      const evs = e.nativeEvent.getCoalescedEvents?.() ?? [];
      for (const ev of evs.length ? evs : [e.nativeEvent]) {
        const q = unitsAt(ev, r), last = gg.pts[gg.pts.length - 1];
        if (Math.hypot(q.X - last.X, q.Y - last.Y) >= 0.6 * ku) gg.pts.push(q);
      }
      setStroke(gg.pts.slice());
      return;
    }
    if (!gg.moved && Math.hypot(p.X - gg.at.X, p.Y - gg.at.Y) < 4 * ku) return;
    gg.moved = true;
    const dx = p.X - gg.at.X, dy = p.Y - gg.at.Y;
    if (gg.kind === 'pull') {
      // the drag pulls the point's handles out: the line leaves it the way the drag goes
      const d = draftRef.current;
      if (!d) return;
      const o = vecPct(dx, dy, a);
      putDraft(d.map((q, i) => (i === gg.k ? anchor(q.x, q.y, [-o[0], -o[1]], o) : q)));
      return;
    }
    gg.out = reshape(gg.line, gg.k, gg.part, vecPct(dx, dy, a), e.altKey, a);
    setPreview(gg.out);
  }

  function onUp(e: React.PointerEvent<SVGSVGElement>) {
    const gg = g.current;
    if (!gg || gg.id !== e.pointerId) return;
    e.stopPropagation();
    if (pinching.current) return cancel();
    g.current = null;
    const ku = 1000 / e.currentTarget.getBoundingClientRect().width;
    if (gg.kind === 'stroke') {
      setStroke(null);
      const pts = gg.pts, len = strokeLength(pts);
      if (len < 6 * ku) return; // a tap: nothing to draw
      const closed = pts.length > 3 && len > 60 * ku && Math.hypot(pts[0].X - pts[pts.length - 1].X, pts[0].Y - pts[pts.length - 1].Y) < 14 * ku;
      const anchors = strokeToAnchors(pts, 1.2 * ku, closed, a);
      if (anchors.length < 2) return;
      const line: PlanLine = { id: newLineId(), pts: anchors, ...(closed ? { closed: true } : {}) };
      onChange([...lines, line], 'drew a line');
      select(line.id);
      return;
    }
    if (gg.kind === 'pull') {
      if (gg.closing) finishDraft(true);
      return;
    }
    setPreview(null);
    if (gg.moved && gg.out) put(gg.out, gg.part === 'line' ? 'moved a line' : 'reshaped a line');
  }

  // ---- drawing it
  const wallU = art ? (wallWidth(art.w, art.h) / art.w) * 1000 : 2.8;
  const sw = Math.max(wallU * 1.6, 2 * k); // wider than the wall, so it covers it, and never a hairline
  const sy = 10 / a;
  const shown = preview ? lines.map((l) => (l.id === preview.id ? preview : l)) : lines;
  const selShown = sel ? shown.find((l) => l.id === sel.id) ?? null : null;
  const at = (A: Anchor) => toU(A.x, A.y, a);
  const box = (p: U, s: number, fill: string, key: string | number) => (
    <rect key={key} x={p.X - s / 2} y={p.Y - s / 2} width={s} height={s} fill={fill} stroke={LAV} strokeWidth={1.5 * k} />
  );
  const handles = (A: Anchor, key: string | number) => {
    const p = at(A);
    return [A.i, A.o].map((h, j) => h && (() => {
      const q = { X: p.X + h[0] * 10, Y: p.Y + h[1] * sy };
      return (
        <g key={`${key}-${j}`}>
          <line x1={p.X} y1={p.Y} x2={q.X} y2={q.Y} stroke={LAV} strokeWidth={1.2 * k} />
          <circle cx={q.X} cy={q.Y} r={3.5 * k} fill={PAPER} stroke={LAV} strokeWidth={1.5 * k} />
        </g>
      );
    })());
  };
  const last = draft?.[draft.length - 1];
  const nearFirst = !!(draft && draft.length >= 2 && hover && Math.hypot(hover.X - at(draft[0]).X, hover.Y - at(draft[0]).Y) <= 9 * k);

  const svg = (
    <svg
      ref={svgRef}
      viewBox={`0 0 1000 ${VH.toFixed(3)}`}
      preserveAspectRatio="none"
      className="absolute inset-0 h-full w-full"
      style={{ zIndex: tool ? 5 : 1, pointerEvents: tool ? 'auto' : 'none', touchAction: 'none', overflow: 'visible', cursor: tool === 'edit' ? 'default' : tool ? 'crosshair' : undefined }}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={cancel}
      onPointerLeave={() => setHover(null)}
      onContextMenu={(e) => e.preventDefault()}
    >
      {(show || tool) && shown.map((l) => (
        <path key={l.id} d={pathOf(l, 10, sy)} fill="none" stroke={tool && l.id === selId ? LAV : INK} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" />
      ))}
      {stroke && stroke.length > 1 && (
        <polyline points={stroke.map((p) => `${p.X.toFixed(1)},${p.Y.toFixed(1)}`).join(' ')} fill="none" stroke={INK} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" />
      )}
      {draft && (
        <>
          <path d={pathOf({ pts: draft }, 10, sy)} fill="none" stroke={INK} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" />
          {last && hover && (
            // where the next point would go
            <path d={`M${at(last).X} ${at(last).Y}${last.o ? ` Q${at(last).X + last.o[0] * 10} ${at(last).Y + last.o[1] * sy}` : ' L'} ${(nearFirst ? at(draft[0]) : hover).X} ${(nearFirst ? at(draft[0]) : hover).Y}`}
              fill="none" stroke={LAV} strokeWidth={1.5 * k} strokeDasharray={`${5 * k} ${4 * k}`} />
          )}
          {last && handles(last, 'h')}
          {draft.map((A, i) => box(at(A), (i === 0 && draft.length >= 2 ? (nearFirst ? 13 : 10) : 8) * k, i === draft.length - 1 ? LAV : PAPER, i))}
        </>
      )}
      {tool === 'edit' && selShown && (
        <>
          {selShown.pts.map((A, i) => handleShown(selShown, selPt)(i) && handles(A, i))}
          {selShown.pts.map((A, i) => box(at(A), 9 * k, i === selPt ? LAV : PAPER, 'a' + i))}
        </>
      )}
    </svg>
  );

  // ---- the bar under the page
  const hint = tool === 'pencil'
    ? 'Draw with a finger, the mouse or a stylus. Each line is a wall for fills.'
    : tool === 'pen'
      ? draft ? 'Tap to add points, drag to curve. Tap the first point to close the shape, the last one to finish.' : 'Tap to place points, drag to pull out a curve.'
      : sel ? 'Drag its points or handles to reshape it, or the line to move it. Tap a point to pick it.' : 'Tap a line to select it.';
  // (the bar is shown under the page but belongs to this layer, inside the page: its presses must stop here)
  const stop = (e: React.PointerEvent) => e.stopPropagation();
  const bar = tool && (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-2xl px-2 py-1" style={{ border: '2.5px solid var(--ink)', background: 'var(--lav-soft)' }}
      onPointerDown={stop} onPointerUp={stop} onPointerMove={stop} onPointerCancel={stop}>
      <LineToolIcon tool={tool} />
      <b className="font-[family-name:var(--font-display)] text-lg leading-none">{LINE_TOOLS.find((t) => t.tool === tool)!.name}</b>
      <span className="sub min-w-0 flex-1 text-xs">{hint}</span>
      {draft && (
        <>
          {draft.length >= 2 && <button className="btn small !min-h-[28px] !py-0" onClick={() => finishDraft(true)}><Circle size={14} /> Close</button>}
          <button className="btn small primary !min-h-[28px] !py-0" onClick={() => finishDraft()}><Check size={14} /> Done</button>
        </>
      )}
      {!draft && sel && (
        <div className="flex w-full flex-wrap items-center gap-1">
          <span className="sub text-xs">This line:</span>
          {tool === 'edit' && <button className="filter !px-2 !py-0.5" aria-pressed={!!sel.closed} onClick={toggleClosed}>{sel.closed ? 'Closed shape' : 'Close it'}</button>}
          {tool === 'edit' && selPt !== null && (
            <>
              <button className="filter !px-2 !py-0.5" onClick={toggleCurve}><Spline size={13} className="mr-1 inline" />{isCurve(sel.pts[selPt]) ? 'Make corner' : 'Make curve'}</button>
              <button className="filter !px-2 !py-0.5" onClick={deletePoint}>Delete point</button>
            </>
          )}
          <button className="btn small ml-auto !min-h-[28px] !py-0" onClick={deleteLine}><Trash2 size={14} /> Delete line</button>
        </div>
      )}
      {!saved && <span className="sub w-full text-xs">Not saved yet: needs database update 033.</span>}
    </div>
  );

  return <>{svg}{bar && barHost ? createPortal(bar, barHost) : null}</>;
});

/** A line with a point, one of its handles, or all of it moved by d (in %). A smooth point's other handle turns
 *  with the one dragged (keeping its length), unless alt is held. a: the page's width / height. */
function reshape(l: PlanLine, k: number, part: 'a' | 'i' | 'o' | 'line', d: [number, number], alt: boolean, a: number): PlanLine {
  if (part === 'line') return { ...l, pts: l.pts.map((A) => anchor(A.x + d[0], A.y + d[1], A.i, A.o)) };
  const pts = l.pts.map((A, i) => {
    if (i !== k) return A;
    if (part === 'a') return anchor(A.x + d[0], A.y + d[1], A.i, A.o);
    const mine = part === 'o' ? A.o : A.i, other = part === 'o' ? A.i : A.o;
    const h: [number, number] = [(mine?.[0] ?? 0) + d[0], (mine?.[1] ?? 0) + d[1]];
    let o2 = other ?? null;
    if (other && mine && !alt) {
      // smooth when the two handles were (nearly) opposite: keep them that way (worked out on screen, in units)
      const u = (v: [number, number]) => [v[0] * 10, (v[1] * 10) / a] as const;
      const [mx, my] = u(mine), [ox, oy] = u(other), [hx, hy] = u(h);
      const L = Math.hypot(ox, oy), H = Math.hypot(hx, hy);
      if ((mx * ox + my * oy) / (Math.hypot(mx, my) * L || 1) < -0.97 && H) o2 = vecPct((-hx / H) * L, (-hy / H) * L, a);
    }
    return part === 'o' ? anchor(A.x, A.y, o2, h) : anchor(A.x, A.y, h, o2);
  });
  return { ...l, pts };
}
