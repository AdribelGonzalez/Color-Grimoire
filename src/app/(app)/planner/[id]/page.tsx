'use client';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Copy, Eye, EyeOff, ImagePlus, MapPin, PaintBucket, Paintbrush, Printer, Send, Trash2, Trophy, Undo2, Users, Wand2, ZoomIn, ZoomOut } from 'lucide-react';
import { isDark, isHex } from '@/lib/color';
import { loadStash, sortEntries } from '@/lib/data';
import { loadLineArt, renderFills, type LineArt } from '@/lib/fill';
import { loadPalette } from '@/lib/palettes';
import { indexEntries, nearest } from '@/lib/match';
import { createProject, PROJECT_COLS, STATUS, useProjectOptions, type Project } from '@/lib/projects';
import { currentUserId, downloadImage, removeImage, signedUrl, supabase, uploadImage } from '@/lib/supabase';
import { colorOnFor, ProjectFields, type ProjectLinks } from '@/components/ProjectFields';
import { ColorToDrop } from '@/components/ColorToDrop';
import { Flower } from '@/components/Flower';
import { InspirationBoard } from '@/components/InspirationBoard';
import { FinishedSheet } from '@/components/FinishedSheet';
import { ColorSections } from '@/components/ColorSections';
import { copySections, loadSections, type SectionColor } from '@/lib/sections';
import { BackButton, ErrorNote, Loading, PageHead, PencilButton, Sheet, useAsync, useToast } from '@/components/ui';
import { TagInput } from '@/components/TagInput';
import { tagSuggestions } from '@/lib/tags';
import { PagePhotoButton, PagePhotoSheet } from '@/components/PagePhoto';

interface Pin { id: string; stash_item_id: string | null; hex: string; label: string; x: number; y: number; note: string | null; fill: boolean; created_at?: string }
interface Brush { hex: string; label: string; sub?: string }
const PIN_COLS = 'id, stash_item_id, hex, label, x, y, note, fill, created_at';

/** One pin edit that Undo can take back. A removed pin is kept whole so it comes back exactly as it was. */
type Edit =
  | { kind: 'add'; pin: Pin }
  | { kind: 'move'; id: string; label: string; from: { x: number; y: number } }
  | { kind: 'remove'; pin: Pin; index: number };
const MAX_UNDO = 50;
const editPin = (e: Edit) => (e.kind === 'move' ? e.id : e.pin.id);
const xy = (p: { x: number; y: number }) => ({ x: +p.x.toFixed(3), y: +p.y.toFixed(3) });

async function load(id: string) {
  const sb = supabase();
  const { data: project, error } = await sb
    .from('projects')
    .select(PROJECT_COLS)
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!project) return null;
  const p = project as unknown as Project;
  const [{ data: pins }, stash, palette, img, done, me] = await Promise.all([
    sb.from('project_pins').select(PIN_COLS).eq('project_id', id).order('created_at'),
    loadStash(),
    p.palette_id ? loadPalette(p.palette_id) : Promise.resolve(null),
    signedUrl(p.image_path),
    signedUrl(p.finished_image_path),
    currentUserId(),
  ]);
  return {
    project: p,
    pins: ((pins ?? []) as Pin[]).map((x) => ({ ...x, x: +x.x, y: +x.y })),
    entries: stash.entries.filter((e) => isHex(e.hex)).sort(sortEntries),
    palette,
    img,
    done,
    mine: p.user_id === me,
  };
}

export default function PlannerPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const { data, error, loading, reload } = useAsync(() => load(id), [id]);
  useEffect(() => {
    if (data?.mine) supabase().from('projects').update({ opened_at: new Date().toISOString() }).eq('id', id).then(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.mine, id]);
  const [pins, setPins] = useState<Pin[]>([]);
  const [brush, setBrush] = useState<Brush | null>(null);
  const [show, setShow] = useState(true);
  const [tool, setTool] = useState<'fill' | 'pin'>('fill');
  const [showColors, setShowColors] = useState(true);
  const [art, setArt] = useState<LineArt | null>(null);
  const fillRef = useRef<HTMLCanvasElement>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [showDone, setShowDone] = useState(false);
  // after marking a page Finished: ask for a photo of it (skippable)
  const [finishing, setFinishing] = useState<null | 'prompt' | 'add'>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: string | null; x0: number; y0: number; moved: boolean; pointer: number; from: { x: number; y: number } | null } | null>(null);
  // pinch-to-zoom: two fingers zoom + pan, one finger still drops / drags pins
  const viewRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState({ s: 1, x: 0, y: 0 });
  const touches = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d0: number; s0: number; cx: number; cy: number } | null>(null);
  const pinching = useRef(false);
  const clampZoom = (s: number, x: number, y: number) => {
    const v = viewRef.current;
    if (!v) return { s, x, y };
    const w = v.clientWidth, h = v.clientHeight;
    s = Math.min(6, Math.max(1, s));
    return { s, x: Math.min(0, Math.max(w - w * s, x)), y: Math.min(0, Math.max(h - h * s, y)) };
  };
  /** zoom by factor around a point given in viewport pixels */
  const zoomAt = (factor: number, px: number, py: number) => setZoom((z) => {
    const s = Math.min(6, Math.max(1, z.s * factor));
    const cx = (px - z.x) / z.s, cy = (py - z.y) / z.s;
    return clampZoom(s, px - cx * s, py - cy * s);
  });
  const twoFinger = (e: React.PointerEvent) => {
    if (e.pointerType !== 'touch') return;
    const v = viewRef.current!.getBoundingClientRect();
    touches.current.set(e.pointerId, { x: e.clientX - v.left, y: e.clientY - v.top });
    if (touches.current.size === 2) {
      const [a, b] = [...touches.current.values()];
      pinching.current = true;
      drag.current = null; // a second finger means zoom, never a drop
      pinch.current = { d0: Math.hypot(a.x - b.x, a.y - b.y), s0: zoom.s, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
    }
  };

  useEffect(() => { if (data) setPins(data.pins); }, [data]);

  // ---- Undo: the recent pin edits on this page, newest last ----
  const history = useRef<Edit[]>([]);
  const [undoCount, setUndoCount] = useState(0);
  // Saves run one after another, so an undo is never overtaken by the edit it takes back.
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const save = <T,>(fn: () => PromiseLike<T>): Promise<T> => {
    const p = saving.current.then(fn);
    saving.current = p.catch(() => {});
    return p;
  };
  // A just-dropped pin has a temporary id until it is saved; this maps it to the saved id.
  const savedIds = useRef(new Map<string, string>());
  const savedId = (pinId: string) => {
    const real = savedIds.current.get(pinId) ?? pinId;
    return real.startsWith('tmp-') ? null : real;
  };
  const remember = (e: Edit) => {
    history.current = [...history.current.slice(1 - MAX_UNDO), e];
    setUndoCount(history.current.length);
  };
  const forget = (pinId: string) => {
    history.current = history.current.filter((h) => editPin(h) !== pinId);
    setUndoCount(history.current.length);
  };
  useEffect(() => { history.current = []; savedIds.current.clear(); setUndoCount(0); }, [id]);

  async function undo() {
    if (drag.current) return; // let a drag finish first
    const e = history.current.pop();
    setUndoCount(history.current.length);
    if (!e) return;
    setSelected(null);
    const same = (q: Pin, pinId: string) => q.id === pinId || q.id === savedIds.current.get(pinId);
    const pins_ = () => supabase().from('project_pins');
    let error: { message: string } | null = null;
    if (e.kind === 'add') {
      setPins((p) => p.filter((q) => !same(q, e.pin.id)));
      ({ error } = await save(async () => {
        const pid = savedId(e.pin.id);
        return pid ? pins_().delete().eq('id', pid) : { error: null };
      }));
    } else if (e.kind === 'move') {
      setPins((p) => p.map((q) => (same(q, e.id) ? { ...q, ...e.from } : q)));
      ({ error } = await save(async () => {
        const pid = savedId(e.id);
        return pid ? pins_().update(xy(e.from)).eq('id', pid) : { error: null };
      }));
    } else {
      // put the pin back in its old place, with its old id, so older undo steps still find it
      setPins((p) => [...p.slice(0, e.index), e.pin, ...p.slice(e.index)]);
      ({ error } = await save(async () => {
        const pid = savedId(e.pin.id);
        if (!pid) return { error: null };
        const { id: _old, created_at, ...rest } = e.pin;
        void _old;
        return pins_().insert({ ...rest, ...xy(e.pin), id: pid, user_id: await currentUserId(), project_id: id, ...(created_at ? { created_at } : {}) });
      }));
    }
    if (error) { toast(`Could not undo: ${error.message}`); reload(); return; }
    const label = e.kind === 'move' ? e.label : e.pin.label;
    toast(`Undone: ${e.kind === 'add' ? 'dropped' : e.kind === 'move' ? 'moved' : 'removed'} ${label}`);
  }
  // Ctrl+Z / Cmd+Z, except while typing in a box (that keeps its own undo)
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (!(ev.ctrlKey || ev.metaKey) || ev.shiftKey || ev.altKey || ev.key.toLowerCase() !== 'z') return;
      const t = ev.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (!history.current.length) return;
      ev.preventDefault();
      undo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // line art for the paint-bucket fill (computed on this device)
  useEffect(() => {
    setArt(null);
    if (data?.img) loadLineArt(data.img).then(setArt).catch(() => setArt(null));
  }, [data?.img]);
  useEffect(() => {
    if (!art || !fillRef.current) return;
    renderFills(art, pins.filter((p) => p.fill).map((p) => ({ x: p.x, y: p.y, hex: p.hex })), fillRef.current);
  }, [art, pins, showColors]);

  // Stash matches for palette colors, so a palette swatch drops a pin labeled with a real marker code.
  const paletteBrushes: Brush[] = useMemo(() => {
    if (!data?.palette) return [];
    const idx = indexEntries(data.entries);
    return data.palette.palette_colors.map((c) => {
      const best = nearest(idx, c.hex, 1)[0];
      return best ? { hex: best.e.hex!, label: best.e.code || best.e.name, sub: `for ${c.hex}` } : { hex: c.hex, label: c.label ?? c.hex };
    });
  }, [data]);

  if (loading && !data) return <main className="wrap"><Loading what="this page" /></main>;
  if (error) return <main className="wrap"><ErrorNote error={error} /></main>;
  if (!data) return <main className="wrap"><p className="empty">Page not found.</p></main>;
  const { project, mine } = data;

  const pos = (e: React.PointerEvent) => {
    const r = stageRef.current!.getBoundingClientRect();
    return { x: Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)), y: Math.min(100, Math.max(0, ((e.clientY - r.top) / r.height) * 100)) };
  };

  async function drop(x: number, y: number) {
    if (!brush) return toast('Pick a color first');
    const { hex, label } = brush;
    const fill = tool === 'fill';
    const tmp: Pin = { id: 'tmp-' + Date.now(), stash_item_id: null, hex, label, x, y, note: null, fill };
    setPins((p) => [...p, tmp]);
    remember({ kind: 'add', pin: tmp });
    const { data: row, error } = await save(async () => {
      const res = await supabase()
        .from('project_pins')
        .insert({ user_id: await currentUserId(), project_id: project.id, hex, label, ...xy({ x, y }), fill })
        .select(PIN_COLS)
        .single();
      // recorded before the next save runs, so a quick move/remove/undo of this pin finds it
      if (res.data) savedIds.current.set(tmp.id, (res.data as Pin).id);
      return res;
    });
    if (error) { toast(error.message); setPins((p) => p.filter((q) => q.id !== tmp.id)); forget(tmp.id); return; }
    const saved: Pin = { ...(row as Pin), x, y };
    setPins((p) => p.map((q) => (q.id === tmp.id ? saved : q)));
    setSelected((s) => (s === tmp.id ? saved.id : s));
  }
  async function movePin(pinId: string, from: { x: number; y: number } | null, x: number, y: number) {
    const label = pins.find((q) => q.id === pinId)?.label ?? '';
    if (from) remember({ kind: 'move', id: pinId, label, from });
    const { error } = await save(async () => {
      const pid = savedId(pinId);
      return pid ? supabase().from('project_pins').update(xy({ x, y })).eq('id', pid) : { error: null };
    });
    if (error) toast(error.message);
  }
  async function deletePin(pinId: string) {
    const index = pins.findIndex((q) => q.id === pinId);
    if (index < 0) return;
    remember({ kind: 'remove', pin: pins[index], index });
    setPins((p) => p.filter((q) => q.id !== pinId));
    setSelected(null);
    const { error } = await save(async () => {
      const pid = savedId(pinId);
      return pid ? supabase().from('project_pins').delete().eq('id', pid) : { error: null };
    });
    if (error) toast(error.message);
  }

  const findEntry = (code: string, hex: string) => data.entries.find((e) => (e.code || e.name) === code && e.hex?.toLowerCase() === hex.toLowerCase());
  const asColor = (code: string, hex: string): SectionColor => {
    const e = findEntry(code, hex);
    return { hex, code, name: e?.name || null, line: e ? `${e.brand} ${e.line}`.trim() : null };
  };
  const eyebrow = `${project.books ? `${project.books.artist ?? ''} · ${project.books.title}` : 'Page planner'}${project.page_number ? ` · p.${project.page_number}` : ''}`;
  const legend = [...new Map(pins.map((p) => [p.label + p.hex, p])).values()].map((p) => ({ ...p, count: pins.filter((q) => q.label === p.label && q.hex === p.hex).length }));
  const sel = pins.find((p) => p.id === selected) ?? null;

  return (
    <>
      <PageHead
        back={{ href: '/planner', label: 'Pages' }}
        eyebrow={eyebrow}
        title={project.title}
      >
        <a className="btn small" href={`/print/project/${project.id}`}><Printer size={16} /> Print</a>
        {mine && data.img && <a className="btn small" href={`/templates?add=plan:${project.id}`}>＋ Add to basket</a>}
        {mine && <Link className="btn small" href={`/sessions?page=${project.id}`}><Paintbrush size={16} /> Session</Link>}
        {mine && <PencilButton label="Edit page" onClick={() => setEditing(true)} />}
      </PageHead>
      <main className="wrap">
        {mine ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {STATUS.map(([s, l]) => (
              <button key={s} className="filter" aria-pressed={project.status === s} onClick={async () => {
                const { error } = await supabase().from('projects').update({ status: s }).eq('id', project.id);
                if (error) return toast(error.message);
                if (s === 'finished' && project.status !== 'finished') setFinishing('prompt');
                reload();
              }}>{l}</button>
            ))}
            <span className="mx-1" />
            <button
              className="filter"
              aria-pressed={project.shared}
              onClick={async () => {
                await supabase().from('projects').update({ shared: !project.shared }).eq('id', project.id);
                toast(project.shared ? 'No longer shared' : 'Shared: your friend can now see this page');
                reload();
              }}
            ><Users size={13} className="mr-1 inline" />{project.shared ? 'Shared with friends' : 'Share with friends'}</button>
            {project.shared && (
              <button className="filter" onClick={() => shareLink(project.title, toast)}><Send size={13} className="mr-1 inline" />Send link</button>
            )}
            {project.status === 'finished' && (
              <>
                <span className="mx-1" />
                <button className="filter" onClick={() => setFinishing('add')}><ImagePlus size={13} className="mr-1 inline" />{data.done ? 'Add another finished photo' : 'Add finished photo'}</button>
                <Link className="filter no-underline" href="/finished"><Trophy size={13} className="mr-1 inline" />Finished pages</Link>
              </>
            )}
          </div>
        ) : (
          <div className="note flex flex-wrap items-center gap-2">
            <span><Users size={14} className="mr-1 inline" />Shared with you, view only.</span>
            <button className="btn small" onClick={async () => {
              try {
                toast('Copying…');
                const newId = await copyToMine(project, pins);
                router.push(`/planner/${newId}`);
              } catch (e) { toast(e instanceof Error ? e.message : 'Could not copy'); }
            }}><Copy size={14} /> Plan this page too</button>
          </div>
        )}

        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
          {/* self-start/content-start: hug the picture instead of stretching to the legend's height */}
          <section className="card grid content-start gap-3 self-start !p-3">
            {!data.img ? (
              <div className="empty">
                <p>Add a photo of the blank page to start dropping pins.</p>
                <PagePhotoButton label="Upload page photo" onBlob={async (f) => {
                  const path = await uploadImage(f, 'projects', 'page');
                  await supabase().from('projects').update({ image_path: path }).eq('id', project.id);
                  reload();
                }} />
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  {mine && (
                    <div className="flex gap-1" role="group" aria-label="Tool">
                      <button className="mode !text-base" aria-pressed={tool === 'fill'} onClick={() => setTool('fill')}><PaintBucket size={15} className="mr-1 inline" />Fill</button>
                      <button className="mode !text-base" aria-pressed={tool === 'pin'} onClick={() => setTool('pin')}><MapPin size={15} className="mr-1 inline" />Pin</button>
                    </div>
                  )}
                  {mine && <button className="btn small" disabled={!undoCount} onClick={undo} title="Undo your last change (Ctrl+Z)"><Undo2 size={16} /> Undo</button>}
                  <button className="btn small" onClick={() => setShow(!show)}>{show ? <EyeOff size={16} /> : <Eye size={16} />} {show ? 'Hide pins' : 'Show pins'}</button>
                  <button className="btn small" onClick={() => setShowColors(!showColors)}>{showColors ? <EyeOff size={16} /> : <Eye size={16} />} {showColors ? 'Hide colors' : 'Show colors'}</button>
                  {data.done && <button className="btn small" onClick={() => setShowDone(!showDone)}>{showDone ? 'Show plan' : 'Show finished'}</button>}
                  <span className="inline-flex items-center gap-1">
                    <button className="btn small icon" aria-label="Zoom out" disabled={zoom.s <= 1} onClick={() => { const v = viewRef.current; if (v) zoomAt(1 / 1.5, v.clientWidth / 2, v.clientHeight / 2); }}><ZoomOut size={16} /></button>
                    <button className="btn small icon" aria-label="Zoom in" disabled={zoom.s >= 6} onClick={() => { const v = viewRef.current; if (v) zoomAt(1.5, v.clientWidth / 2, v.clientHeight / 2); }}><ZoomIn size={16} /></button>
                    {zoom.s > 1 && <button className="btn small" onClick={() => setZoom({ s: 1, x: 0, y: 0 })}>{Math.round(zoom.s * 100)}% · Fit</button>}
                  </span>
                  {brush ? (
                    <span className="chip"><b>DROPPING</b><span className="inline-block h-3 w-3 rounded-full" style={{ background: brush.hex, border: '1.5px solid var(--ink)' }} /> {brush.label}</span>
                  ) : <span className="sub">Pick a color, then tap the page.</span>}
                </div>
                <div
                  ref={viewRef}
                  className="relative overflow-hidden rounded-[18px]"
                  style={{ touchAction: 'none' }}
                  onPointerDownCapture={twoFinger}
                  onPointerMoveCapture={(e) => {
                    if (e.pointerType !== 'touch' || !touches.current.has(e.pointerId)) return;
                    const v = viewRef.current!.getBoundingClientRect();
                    touches.current.set(e.pointerId, { x: e.clientX - v.left, y: e.clientY - v.top });
                    const pc = pinch.current;
                    if (touches.current.size >= 2 && pc) {
                      e.stopPropagation();
                      const [a, b] = [...touches.current.values()];
                      const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
                      setZoom((z) => {
                        const s = Math.min(6, Math.max(1, pc.s0 * (d / Math.max(1, pc.d0))));
                        // keep the content under the fingers' midpoint under it, and follow the midpoint (pan)
                        const cx = (pc.cx - z.x) / z.s, cy = (pc.cy - z.y) / z.s;
                        pc.cx = mx; pc.cy = my;
                        return clampZoom(s, mx - cx * s, my - cy * s);
                      });
                    }
                  }}
                  onPointerUpCapture={(e) => {
                    if (e.pointerType !== 'touch') return;
                    touches.current.delete(e.pointerId);
                    if (touches.current.size < 2) pinch.current = null;
                    if (touches.current.size === 0) setTimeout(() => { pinching.current = false; }, 0);
                    else e.stopPropagation();
                  }}
                  onPointerCancelCapture={(e) => { touches.current.delete(e.pointerId); if (touches.current.size < 2) pinch.current = null; if (!touches.current.size) pinching.current = false; }}
                  onWheel={(e) => {
                    if (!e.ctrlKey) return; // trackpad pinch on laptops
                    const v = viewRef.current!.getBoundingClientRect();
                    zoomAt(Math.exp(-e.deltaY / 200), e.clientX - v.left, e.clientY - v.top);
                  }}
                >
                <div
                  ref={stageRef}
                  className="stage"
                  style={{ transform: `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.s})`, transformOrigin: '0 0' }}
                  onPointerDown={(e) => {
                    if (showDone || !mine || pinching.current) return;
                    const target = (e.target as HTMLElement).closest('[data-pin]') as HTMLElement | null;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    const pin = target ? pins.find((q) => q.id === target.dataset.pin) : undefined;
                    drag.current = { id: target?.dataset.pin ?? null, x0: e.clientX, y0: e.clientY, moved: false, pointer: e.pointerId, from: pin ? { x: pin.x, y: pin.y } : null };
                  }}
                  onPointerMove={(e) => {
                    const d = drag.current;
                    if (!d || d.pointer !== e.pointerId) return;
                    if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) > 6) d.moved = true;
                    if (d.id && d.moved) {
                      const { x, y } = pos(e);
                      setPins((p) => p.map((q) => (q.id === d.id ? { ...q, x, y } : q)));
                    }
                  }}
                  onPointerUp={(e) => {
                    const d = drag.current;
                    drag.current = null;
                    if (!d || pinching.current) return;
                    const { x, y } = pos(e);
                    if (d.id) {
                      if (d.moved) movePin(d.id, d.from, x, y);
                      else setSelected(d.id === selected ? null : d.id);
                    } else if (!d.moved) {
                      setSelected(null);
                      if (show || tool === 'fill') drop(x, y);
                    }
                  }}
                  onPointerCancel={() => (drag.current = null)}
                  onContextMenu={(e) => e.preventDefault()}
                >
                  <img src={showDone && data.done ? data.done : data.img} alt={project.title} draggable={false} />
                  {!showDone && (
                    <canvas
                      ref={fillRef}
                      className="pointer-events-none absolute inset-0 h-full w-full"
                      style={{ mixBlendMode: 'multiply', opacity: showColors ? 1 : 0, width: '100%', height: '100%' }}
                    />
                  )}
                  {!showDone && tool === 'fill' && mine && !art && pins.length === 0 && (
                    <span className="pointer-events-none absolute top-2 left-2 rounded-full px-2 text-xs" style={{ background: 'var(--card)', border: '1.5px solid var(--ink)' }}>Preparing fill…</span>
                  )}
                  {show && !showDone && pins.map((p) => p.fill ? (
                    <span
                      key={p.id}
                      data-pin={p.id}
                      className="absolute -translate-x-1/2 -translate-y-1/2 cursor-grab rounded-full px-1 text-[10px] leading-[16px] font-bold whitespace-nowrap"
                      style={{ left: `${p.x}%`, top: `${p.y}%`, scale: String(1 / zoom.s), pointerEvents: 'auto', touchAction: 'none', zIndex: p.id === selected ? 3 : 2, background: '#fffbf3', color: '#2f2734', border: `2px solid ${p.hex}`, boxShadow: p.id === selected ? '0 0 0 2px #8f6fe8' : '0 1px 0 #2f2734', opacity: 0.92 }}
                    >{p.label}</span>
                  ) : (
                    <span
                      key={p.id}
                      data-pin={p.id}
                      className="absolute grid -translate-x-1/2 -translate-y-full cursor-grab place-items-center"
                      style={{ left: `${p.x}%`, top: `${p.y}%`, scale: String(1 / zoom.s), transformOrigin: '50% 100%', pointerEvents: 'auto', touchAction: 'none', zIndex: p.id === selected ? 3 : 2 }}
                    >
                      <span
                        className="rounded-full px-1.5 text-[12px] leading-[20px] font-bold whitespace-nowrap"
                        style={{ background: p.hex, color: isDark(p.hex) ? '#fffbf3' : '#2f2734', border: '2.5px solid #2f2734', boxShadow: p.id === selected ? '0 0 0 3px #fff, 0 0 0 5px #8f6fe8' : '0 2px 0 #2f2734' }}
                      >{p.label}</span>
                      <span style={{ width: 0, height: 0, borderLeft: '6px solid transparent', borderRight: '6px solid transparent', borderTop: '8px solid #2f2734' }} />
                    </span>
                  ))}
                </div>
                </div>
                {sel && mine && (
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-2xl px-2 py-1" style={{ border: '2.5px solid var(--ink)', background: 'var(--lav-soft)' }}>
                    <Flower hex={sel.hex} size={24} stroke={2} />
                    <b className="font-[family-name:var(--font-display)] text-lg leading-none">{sel.label}</b>
                    {/* on a phone the hint drops to its own short line under the code and button */}
                    <span className="sub order-last w-full text-xs leading-tight max-sm:!text-xs sm:order-none sm:w-auto sm:min-w-0 sm:flex-1">{sel.fill ? 'Fill: drag the label to fill a different area' : 'Drag the pin to move it'}</span>
                    <button className="btn small ml-auto !min-h-[28px] !py-0" onClick={() => deletePin(sel.id)}><Trash2 size={14} /> Remove pin</button>
                  </div>
                )}
              </>
            )}
          </section>

          <aside className="grid content-start gap-4">
            {mine && (
              <ColorToDrop projectId={project.id} paletteId={project.palette_id} entries={data.entries} brush={brush} onPick={setBrush} onPaletteChange={reload} />
            )}
            <section className="card grid gap-2 !p-3">
              <h3 className="text-[1.4rem]">Legend</h3>
              {legend.length === 0 ? <p className="sub">Pins you drop are listed here.</p> : (
                <ul className="m-0 grid list-none gap-1 p-0">
                  {legend.map((l) => (
                    <li key={l.label + l.hex} className="flex items-center gap-2">
                      <Flower hex={l.hex} size={28} stroke={2} />
                      <b className="font-[family-name:var(--font-display)] text-lg">{l.label}</b>
                      <span className="sub text-xs">{l.count}×</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </aside>
        </div>
        <ColorSections
          projectId={project.id}
          title={project.title}
          eyebrow={project.books ? eyebrow : undefined}
          readOnly={!mine}
          pinColors={legend.map((l) => asColor(l.label, l.hex))}
          paletteColors={paletteBrushes.filter((b) => isHex(b.hex)).map((b) => asColor(b.label, b.hex))}
          entries={data.entries}
        />
        <InspirationBoard projectId={project.id} readOnly={!mine} />
      </main>
      {editing && (
        <EditProject
          project={project}
          onClose={() => setEditing(false)}
          onSaved={() => { setEditing(false); reload(); }}
          onDeleted={() => router.push('/planner')}
          onAddFinished={() => { setEditing(false); setFinishing('add'); }}
        />
      )}
      {finishing && (
        <FinishedSheet
          prompt={finishing === 'prompt'}
          preset={{ project_id: project.id, book_id: project.book_id, title: project.title }}
          onClose={() => setFinishing(null)}
          onSaved={() => { setFinishing(null); setShowDone(true); reload(); }}
        />
      )}
    </>
  );
}

function EditProject({ project, onClose, onSaved, onDeleted, onAddFinished }: { project: Project; onClose: () => void; onSaved: () => void; onDeleted: () => void; onAddFinished: () => void }) {
  const { data: opts, setData: setOpts } = useProjectOptions();
  const [title, setTitle] = useState(project.title);
  const [links, setLinks] = useState<ProjectLinks>({ bookId: project.book_id ?? '', paletteId: project.palette_id ?? '', paperId: project.paper_id ?? '', colorOn: project.color_on ?? '' });
  const [notes, setNotes] = useState(project.notes ?? '');
  const [tags, setTagList] = useState<string[] | null>(null); // null until loaded (and if update 015 isn't run yet)
  useEffect(() => {
    supabase().from('projects').select('tags').eq('id', project.id).maybeSingle().then(({ data, error }) => { if (!error) setTagList((data as { tags?: string[] } | null)?.tags ?? []); });
  }, [project.id]);
  const sugg = useAsync(() => tagSuggestions());
  const toast = useToast();
  // a page that came from a book keeps using the book page's image, so never delete that file here
  const ownsImage = !project.book_page_id;
  async function save() {
    const { error } = await supabase().from('projects').update({
      title: title.trim() || project.title, book_id: links.bookId || null, palette_id: links.paletteId || null, paper_id: links.paperId || null, color_on: colorOnFor(links, opts), notes: notes.trim() || null,
      ...(tags ? { tags: [...new Set(tags)] } : {}),
    }).eq('id', project.id);
    if (error) toast(error.message); else onSaved();
  }
  const [recleaning, setRecleaning] = useState<Blob | null>(null);
  async function replace(f: Blob) {
    const path = await uploadImage(f, 'projects', 'page');
    if (ownsImage) await removeImage(project.image_path);
    await supabase().from('projects').update({ image_path: path, book_page_id: null }).eq('id', project.id);
    toast('Photo saved');
    onSaved();
  }
  async function remove() {
    if (!confirm(`Delete “${project.title}” and its pins? Its finished photos stay in Finished pages.`)) return;
    if (ownsImage) await removeImage(project.image_path);
    await supabase().from('projects').delete().eq('id', project.id);
    onDeleted();
  }
  return (
    <Sheet title="Edit page" onClose={onClose}>
      <div className="grid gap-3">
        <label className="label"><span>Title</span><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        {tags && <div className="label"><span>Tags</span><TagInput value={tags} onChange={setTagList} suggestions={sugg.data ?? []} /></div>}
        <ProjectFields opts={opts} value={links} onChange={setLinks} onOptions={(o) => setOpts(o)} />
        <label className="label"><span>Notes</span><textarea className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
        <div className="flex flex-wrap gap-2">
          <PagePhotoButton label="Replace page image" onBlob={replace} />
          {project.image_path && (
            <button className="btn" type="button" onClick={async () => {
              try { setRecleaning(await downloadImage(project.image_path!)); } catch (e) { toast(e instanceof Error ? e.message : 'Could not open the image'); }
            }}><Wand2 size={18} /> Straighten &amp; clean this image</button>
          )}
          <button className="btn" type="button" onClick={onAddFinished}><Trophy size={18} /> Add finished photo</button>
        </div>
        {recleaning && <PagePhotoSheet file={recleaning} onClose={() => setRecleaning(null)} onUse={async (b) => { await replace(b); setRecleaning(null); }} />}
        <div className="flex flex-wrap gap-2">
          <button className="btn primary" onClick={save}>Save</button>
          <button className="btn small ghost" onClick={remove}><Trash2 size={14} /> Delete page</button>
        </div>
      </div>
    </Sheet>
  );
}

async function shareLink(title: string, toast: (m: string) => void) {
  const url = window.location.href;
  try {
    if (navigator.share) await navigator.share({ title: `Color Grimoire: ${title}`, text: `My plan for “${title}”`, url });
    else { await navigator.clipboard.writeText(url); toast('Link copied'); }
  } catch { /* share sheet closed */ }
}

/** Copy a friend's shared page (image + pins) into my own pages. */
async function copyToMine(project: Project, pins: Pin[]): Promise<string> {
  let image_path: string | null = null;
  if (project.image_path) image_path = await uploadImage(await downloadImage(project.image_path), 'projects', 'page');
  const id = await createProject({
    title: project.title, book_id: project.book_id, book_name: project.book_name, image_path, page_number: project.page_number,
    notes: project.owner_name ? `Copied from ${project.owner_name}` : null,
  });
  const user_id = await currentUserId();
  if (pins.length) {
    const { error } = await supabase().from('project_pins').insert(pins.map((p) => ({ user_id, project_id: id, hex: p.hex, label: p.label, x: p.x, y: p.y, note: p.note, fill: p.fill })));
    if (error) throw new Error(error.message);
  }
  const sections = await loadSections(project.id).catch(() => null);
  if (sections?.length) await copySections(sections, id);
  return id;
}
