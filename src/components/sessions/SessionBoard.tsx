'use client';
// The session's board: every card and photo is a tile I can move any time, inside an outline the size of a
// letter page (so I know what will print). Drag to move, pull the corner to resize; they snap to a grid.
// A click or tap opens a tile big. Everything is placed in shares of the page, so the board looks the same
// on a phone, an iPad and paper.
// Touch: press and hold a tile to pick it up (a quick swipe still scrolls the page).
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { MoveDiagonal2, X } from 'lucide-react';
import { CW, EDGE, moved, PAGE_GAP, PAGE_H, PAGE_W, pageOf, pagesOf, pt, putAt, resized, RH, ROWS, type Box, type Boxes, type Tile } from '@/lib/sessionBoard';

export interface BoardTile extends Tile { name: string; view: ReactNode }
interface Drag { key: string; how: 'move' | 'size'; box: Box }
const pct = (v: number, of: number) => `${(v / of) * 100}%`;
/** How long a finger rests on a tile before it's picked up. */
const HOLD = 280;

export function SessionBoard({ tiles, boxes, onBoxes, onOpen, onRemove }: {
  tiles: BoardTile[]; boxes: Boxes; onBoxes: (b: Boxes) => void; onOpen: (key: string) => void; onRemove: (key: string) => void;
}) {
  const board = useRef<HTMLDivElement>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const stop = useRef<(() => void) | null>(null);
  const lifted = useRef(false); // a finger has picked something up: the page stays still
  const noClick = useRef(0); // until when a click is the end of a drag, not a tap
  useEffect(() => () => stop.current?.(), []);
  useEffect(() => {
    const el = board.current;
    if (!el) return;
    const still = (e: TouchEvent) => { if (lifted.current && e.cancelable) e.preventDefault(); };
    el.addEventListener('touchmove', still, { passive: false });
    return () => el.removeEventListener('touchmove', still);
  }, []);
  // tapping anywhere else lets go of the picked tile
  useEffect(() => {
    if (!sel) return;
    const away = (e: PointerEvent) => { if (!(e.target as HTMLElement).closest?.('.sb-tile.sel')) setSel(null); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [sel]);

  const pages = pagesOf(boxes), step = PAGE_H + PAGE_GAP;
  // while something moves, the next page shows too, so it can go there
  const shown = pages + (drag?.how === 'move' ? 1 : 0), tall = shown * step - PAGE_GAP;

  const start = useCallback((e: React.PointerEvent, t: BoardTile, how: Drag['how']) => {
    if (e.button !== 0 || !board.current) return;
    const from = boxes.get(t.key);
    if (!from) return;
    e.stopPropagation();
    stop.current?.();
    const touch = e.pointerType === 'touch';
    const id = e.pointerId, x0 = e.clientX, y0 = e.clientY, ratio = t.lock ? t.h / t.w : null;
    // where on the board the pointer is, in points
    const at = (x: number, y: number) => { const r = board.current!.getBoundingClientRect(), k = PAGE_W / r.width; return { x: (x - r.left) * k, y: (y - r.top) * k }; };
    const p0 = at(x0, y0), home = pt(from), top = pageOf(from.y) * step + home.y;
    const grab = { x: p0.x - home.x, y: p0.y - top }, end = { x: home.x + home.w - p0.x, y: top + home.h - p0.y };
    let px = x0, py = y0, on = false, box = from, raf = 0, held = false;
    const lift = () => { lifted.current = true; if (touch) setSel(t.key); };
    let hold: ReturnType<typeof setTimeout> | undefined;
    if (!touch || how === 'size' || sel === t.key) lift();
    else hold = setTimeout(() => { held = true; lift(); navigator.vibrate?.(12); }, HOLD);
    const update = () => {
      const p = at(px, py);
      let next: Box;
      if (how === 'move') {
        const y = p.y - grab.y, page = Math.max(0, Math.min(pages, Math.floor((y + home.h / 2) / step)));
        next = moved(from, Math.round((p.x - grab.x - EDGE) / CW), page, Math.round((y - page * step - EDGE) / RH));
      } else next = resized(from, Math.round((p.x + end.x - home.x) / CW), Math.round((p.y + end.y - top) / RH), ratio);
      if (on && next.x === box.x && next.y === box.y && next.w === box.w && next.h === box.h) return;
      box = next;
      setDrag({ key: t.key, how, box });
    };
    // near the top or bottom of the screen, the page scrolls along
    const roll = () => {
      const d = py > innerHeight - 90 ? 9 : py < 130 ? -9 : 0;
      if (d) { window.scrollBy(0, d); update(); }
      raf = requestAnimationFrame(roll);
    };
    const move = (m: PointerEvent) => {
      if (m.pointerId !== id) return;
      px = m.clientX; py = m.clientY;
      if (!on) {
        const far = Math.hypot(px - x0, py - y0);
        if (!lifted.current) { if (far > 8) finish(); return; } // moved before the hold: it's a scroll
        if (far < 5) return;
        update();
        on = true;
        raf = requestAnimationFrame(roll);
        return;
      }
      update();
    };
    const finish = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', esc);
      cancelAnimationFrame(raf);
      clearTimeout(hold);
      lifted.current = false;
      stop.current = null;
      setDrag(null);
    };
    const up = (m: PointerEvent) => {
      if (m.pointerId !== id) return;
      finish();
      if (on || held) noClick.current = Date.now() + (touch ? 400 : 60);
      if (!on) return;
      if (box.x !== from.x || box.y !== from.y || box.w !== from.w || box.h !== from.h) onBoxes(putAt(boxes, t.key, box));
    };
    const cancel = (m: PointerEvent) => { if (m.pointerId === id) finish(); };
    const esc = (k: KeyboardEvent) => { if (k.key === 'Escape') finish(); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', esc);
    stop.current = finish;
  }, [boxes, onBoxes, pages, step, sel]);

  /** Arrow keys move the tile, with Shift they resize it. */
  const keys = (e: React.KeyboardEvent, t: BoardTile) => {
    const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key];
    const b = boxes.get(t.key);
    if (!d || !b) return;
    e.preventDefault();
    const ratio = t.lock ? t.h / t.w : null, row = (b.y % ROWS) + d[1];
    const next = e.shiftKey
      ? ratio ? resized(b, b.w + d[0] + d[1], 0, ratio) : resized(b, b.w + d[0], b.h + d[1], null)
      : moved(b, b.x + d[0], pageOf(b.y), row);
    if (next.x !== b.x || next.y !== b.y || next.w !== b.w || next.h !== b.h) onBoxes(putAt(boxes, t.key, next));
  };

  return (
    <div ref={board} className={`sb${drag ? ' moving' : ''}`} style={{ aspectRatio: `${PAGE_W} / ${tall}` }}>
      {Array.from({ length: shown }, (_, p) => (
        <div key={p} className={`sb-page${p >= pages ? ' next' : ''}`} style={{ top: pct(p * step, tall), height: pct(PAGE_H, tall) }}>
          <span className="sb-pageno">{p >= pages ? `Drop here for page ${p + 1}` : pages > 1 ? `Page ${p + 1}` : 'Letter page'}</span>
          {!tiles.length && <p className="sb-empty">Add something and it lands here</p>}
        </div>
      ))}
      {tiles.map((t) => {
        const live = drag?.key === t.key, b = live ? drag.box : boxes.get(t.key);
        if (!b) return null;
        const r = pt(b);
        return (
          <div key={t.key} className={`sb-tile${sel === t.key ? ' sel' : ''}${live ? ' live' : ''}`}
            style={{ left: pct(r.x, PAGE_W), top: pct(pageOf(b.y) * step + r.y, tall), width: pct(r.w, PAGE_W), height: pct(r.h, tall) }}>
            <button type="button" className="sb-body" aria-label={`${t.name}: open it big. Arrow keys move it, Shift and arrow keys resize it`}
              onPointerDown={(e) => start(e, t, 'move')}
              onContextMenu={(e) => { if (lifted.current) e.preventDefault(); }}
              onClick={() => { if (Date.now() > noClick.current) onOpen(t.key); }}
              onKeyDown={(e) => keys(e, t)}>
              {t.view}
            </button>
            {!live && <button type="button" className="tp-x sb-x" onClick={() => onRemove(t.key)} aria-label={`Take ${t.name} out of this session`}><X size={14} /></button>}
            <span className="sb-size" onPointerDown={(e) => start(e, t, 'size')} title="Drag to resize" aria-hidden><MoveDiagonal2 size={14} /></span>
          </div>
        );
      })}
    </div>
  );
}
