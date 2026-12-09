'use client';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowDown, ArrowUpDown, BookOpen, ChevronDown, Copy, Eye, EyeOff, GripVertical, ImagePlus, MapPin, PaintBucket, Paintbrush, Palette as PaletteIcon, Printer, Send, Trash2, Trophy, Undo2, Users, Wand2, ZoomIn, ZoomOut } from 'lucide-react';
import { PlanSearch } from '@/components/PlanSearch';
import { SwatchSheet } from '@/components/SwatchSheet';
import { linkInspiration } from '@/lib/inspiration';
import type { StashEntry } from '@/lib/data';
import { isDark, isHex } from '@/lib/color';
import { loadStash, sortEntries } from '@/lib/data';
import { aimAcross, aimAngle, areaAt, flipAim, loadLineArt, renderFills, type Aim, type LineArt } from '@/lib/fill';
import { withTextures } from '@/lib/patternFill';
import { BLEND_UPDATE_MSG, blendCss, blendHex, cleanBlend, fillSpec, isUsed, legendColors, legendOf, needsBlendUpdate, toggleUse, usedColors, PATTERN_SCALES, type PinBlend } from '@/lib/pinBlend';
import { loadPalette } from '@/lib/palettes';
import { indexEntries, nearest } from '@/lib/match';
import { createProject, PROJECT_COLS, STATUS, useProjectOptions, type Project } from '@/lib/projects';
import { currentUserId, downloadImage, removeImage, signedUrl, supabase, uploadImage } from '@/lib/supabase';
import { colorOnFor, ProjectFields, type ProjectLinks } from '@/components/ProjectFields';
import { ColorToDrop, type DropBrush } from '@/components/ColorToDrop';
import { Flower } from '@/components/Flower';
import { InspirationBoard } from '@/components/InspirationBoard';
import { FinishedSheet } from '@/components/FinishedSheet';
import { ColorSections } from '@/components/ColorSections';
import { copySections, loadSections, type SectionColor } from '@/lib/sections';
import { BackButton, ErrorNote, Loading, PageHead, PencilButton, Sheet, useAsync, useToast } from '@/components/ui';
import { TagInput } from '@/components/TagInput';
import { MiniSwitch } from '@/components/Share';
import { BasketAdd } from '@/components/Basket';
import { tagSuggestions } from '@/lib/tags';
import { PagePhotoButton, PagePhotoSheet } from '@/components/PagePhoto';
import { addPlannedToBook } from '@/lib/books';
import { LineLayer, LINE_TOOLS, LineToolIcon, type LineLayerHandle, type LineTool } from '@/components/LineLayer';
import { cleanLines, LINES_UPDATE_MSG, needsLinesUpdate, withLines, type PlanLine } from '@/lib/drawnLines';

/** blend: a blend from my library instead of one marker (update 027); label is then the blend's name and hex its lightest color in use */
interface Pin { id: string; stash_item_id: string | null; hex: string; label: string; x: number; y: number; note: string | null; fill: boolean; blend: PinBlend | null; created_at?: string }
type Brush = DropBrush;
const PIN_BASE = 'id, stash_item_id, hex, label, x, y, note, fill, created_at';
const PIN_COLS = PIN_BASE + ', blend';

/** One pin edit that Undo can take back. A removed pin is kept whole so it comes back exactly as it was.
 *  blend: a blend area's colors or aim changed (from = how it was). */
type Edit =
  | { kind: 'add'; pin: Pin }
  | { kind: 'move'; id: string; label: string; from: { x: number; y: number } }
  | { kind: 'remove'; pin: Pin; index: number }
  | { kind: 'blend'; id: string; label: string; what: 'aimed' | 'recolored' | 'resized'; from: PinBlend }
  /** my drawn lines changed (what: "drew a line"…); from = all of them as they were */
  | { kind: 'lines'; what: string; from: PlanLine[] };
const MAX_UNDO = 50;
const editPin = (e: Edit) => (e.kind === 'lines' ? '' : e.kind === 'move' || e.kind === 'blend' ? e.id : e.pin.id);
const xy = (p: { x: number; y: number }) => ({ x: +p.x.toFixed(3), y: +p.y.toFixed(3) });
const r3 = (n: number) => +n.toFixed(3);
/** A pin row as saved: the blend only when there is one, so plain pins still save before update 027 is run. */
const pinRow = ({ id: _id, created_at: _c, blend, ...rest }: Pin) => { void _id; void _c; return { ...rest, ...xy(rest), ...(blend ? { blend } : {}) }; };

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
  // with blends; before update 027 is run, without (and blends can't be dropped yet)
  const pinsOf = (cols: string) => sb.from('project_pins').select(cols).eq('project_id', id).order('created_at');
  const pinsWithBlends = async () => {
    const r = await pinsOf(PIN_COLS);
    if (r.error && needsBlendUpdate(r.error.message)) return { ...(await pinsOf(PIN_BASE)), blends: false };
    return { ...r, blends: true };
  };
  // my drawn lines (update 033); before it, none (and lines drawn aren't saved)
  const linesOf = async () => {
    const r = await sb.from('projects').select('lines').eq('id', id).maybeSingle();
    if (r.error && !needsLinesUpdate(r.error.message)) throw new Error(r.error.message);
    return { lines: r.error ? [] : cleanLines((r.data as { lines?: unknown } | null)?.lines), ready: !r.error };
  };
  const [{ data: pins, blends: blendsReady }, drawn, stash, palette, img, done, me] = await Promise.all([
    pinsWithBlends(),
    linesOf(),
    loadStash(),
    p.palette_id ? loadPalette(p.palette_id) : Promise.resolve(null),
    signedUrl(p.image_path),
    signedUrl(p.finished_image_path),
    currentUserId(),
  ]);
  return {
    project: p,
    pins: ((pins ?? []) as unknown as Pin[]).map((x) => ({ ...x, x: +x.x, y: +x.y, blend: cleanBlend(x.blend) })),
    blendsReady,
    lines: drawn.lines,
    linesReady: drawn.ready,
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
  // pins start hidden (remembered on this device): the colors on the page say enough
  const [show, setShowRaw] = useState(false);
  useEffect(() => { try { setShowRaw(localStorage.getItem('cg-show-pins') === 'on'); } catch {} }, []);
  const setShow = (v: boolean) => { setShowRaw(v); try { localStorage.setItem('cg-show-pins', v ? 'on' : 'off'); } catch {} };
  const [aspect, setAspect] = useState<number | null>(null);
  const [colorSheet, setColorSheet] = useState<StashEntry | null>(null);
  const [inspKey, setInspKey] = useState(0);
  const [mods, setMods] = useModules();
  // a second tap on the same color (even a little later) opens it
  const lastTap = useRef<{ k: string; t: number } | null>(null);
  const tappedTwice = (k: string) => {
    const now = Date.now(), was = lastTap.current;
    lastTap.current = { k, t: now };
    if (was && was.k === k && now - was.t < 900) { lastTap.current = null; return true; }
    return false;
  };
  const [tool, setToolRaw] = useState<'fill' | 'pin' | LineTool>('fill');
  const lineTool = tool === 'pencil' || tool === 'pen' || tool === 'edit' ? tool : null;
  const [showColors, setShowColors] = useState(true);
  // my drawn lines: shown over the page, and walls for fills (art = the page's line art with them added)
  const [lines, setLinesRaw] = useState<PlanLine[]>([]);
  const linesRef = useRef<PlanLine[]>([]);
  const setLines = (l: PlanLine[]) => { linesRef.current = l; setLinesRaw(l); };
  const [showLines, setShowLinesRaw] = useState(true);
  useEffect(() => { try { setShowLinesRaw(localStorage.getItem('cg-show-lines') !== 'off'); } catch {} }, []);
  const setShowLines = (v: boolean) => { setShowLinesRaw(v); try { localStorage.setItem('cg-show-lines', v ? 'on' : 'off'); } catch {} };
  const setTool = (t: 'fill' | 'pin' | LineTool) => { setToolRaw(t); if (t !== 'fill' && t !== 'pin' && !showLines) setShowLines(true); };
  const layerRef = useRef<LineLayerHandle>(null);
  const [drawingLine, setDrawingLine] = useState(false);
  const [lineBar, setLineBar] = useState<HTMLDivElement | null>(null);
  const [rawArt, setRawArt] = useState<LineArt | null>(null);
  const art = useMemo(() => (rawArt ? withLines(rawArt, lines) : null), [rawArt, lines]);
  const fillRef = useRef<HTMLCanvasElement>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [showDone, setShowDone] = useState(false);
  // after marking a page Finished: ask for a photo of it (skippable)
  const [finishing, setFinishing] = useState<null | 'prompt' | 'add'>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  // start: where the press began (% of the page); aim: set once a drag on the page aims a blend
  // (the blend area's pin id, or null for a new fill)
  const drag = useRef<{ id: string | null; x0: number; y0: number; moved: boolean; pointer: number; from: { x: number; y: number } | null; start: { x: number; y: number }; aim?: string | null } | null>(null);
  // a blend being aimed by a drag (shown live): light at (x1, y1), dark at (x2, y2), in % of the page
  // the angle slider of the selected blend area, while it's being moved (shown live, saved on release)
  // which way the next blend fills run (see aimAcross); 0 = top to bottom
  const [brushDeg, setBrushDeg] = useState(0);
  const [turn, setTurn] = useState<{ pin: string; deg: number } | null>(null);
  const [aiming, setAiming] = useState<{ pin: string | null; x1: number; y1: number; x2: number; y2: number } | null>(null);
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
    // (presses on the line tools' bar under the page reach here through the app's structure: not a finger on the page)
    if (e.pointerType !== 'touch' || !viewRef.current?.contains(e.target as Node)) return;
    const v = viewRef.current!.getBoundingClientRect();
    touches.current.set(e.pointerId, { x: e.clientX - v.left, y: e.clientY - v.top });
    if (touches.current.size === 2) {
      const [a, b] = [...touches.current.values()];
      pinching.current = true;
      drag.current = null; // a second finger means zoom, never a drop
      setAiming(null);
      pinch.current = { d0: Math.hypot(a.x - b.x, a.y - b.y), s0: zoom.s, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
    }
  };

  useEffect(() => { if (data) { setPins(data.pins); setLines(data.lines); } }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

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

  /** Save my lines with the page. Before update 033 there's nowhere to keep them: they then last only on this screen. */
  const linesWarned = useRef(false);
  const saveLines = (l: PlanLine[]) => save(async (): Promise<{ error: { message: string } | null }> => {
    if (!data?.linesReady) {
      if (!linesWarned.current) { linesWarned.current = true; toast(LINES_UPDATE_MSG); }
      return { error: null };
    }
    const r = await supabase().from('projects').update({ lines: l.length ? l : null }).eq('id', id);
    return { error: r.error && needsLinesUpdate(r.error.message) ? { message: LINES_UPDATE_MSG } : r.error };
  });
  /** A change to my lines from the drawing tools: on screen at once (fills follow), saved, and undoable. */
  function commitLines(next: PlanLine[], what: string) {
    remember({ kind: 'lines', what, from: linesRef.current });
    setLines(next);
    saveLines(next).then(({ error }) => { if (error) toast(error.message); });
  }

  async function undo() {
    if (drag.current) return; // let a drag finish first
    const e = history.current.pop();
    setUndoCount(history.current.length);
    if (!e) return;
    setSelected(null);
    if (e.kind === 'lines') {
      setLines(e.from);
      const { error: le } = await saveLines(e.from);
      if (le) { toast(`Could not undo: ${le.message}`); reload(); return; }
      toast(`Undone: ${e.what}`);
      return;
    }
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
    } else if (e.kind === 'blend') {
      const hex = blendHex(e.from);
      setPins((p) => p.map((q) => (same(q, e.id) ? { ...q, blend: e.from, hex } : q)));
      ({ error } = await save(async () => {
        const pid = savedId(e.id);
        return pid ? pins_().update({ blend: e.from, hex }).eq('id', pid) : { error: null };
      }));
    } else {
      // put the pin back in its old place, with its old id, so older undo steps still find it
      setPins((p) => [...p.slice(0, e.index), e.pin, ...p.slice(e.index)]);
      ({ error } = await save(async () => {
        const pid = savedId(e.pin.id);
        if (!pid) return { error: null };
        const { created_at } = e.pin;
        return pins_().insert({ ...pinRow(e.pin), id: pid, user_id: await currentUserId(), project_id: id, ...(created_at ? { created_at } : {}) });
      }));
    }
    if (error) { toast(`Could not undo: ${error.message}`); reload(); return; }
    const label = e.kind === 'move' || e.kind === 'blend' ? e.label : e.pin.label;
    toast(`Undone: ${e.kind === 'add' ? 'dropped' : e.kind === 'move' ? 'moved' : e.kind === 'blend' ? (e.what === 'aimed' ? 'aimed' : e.what === 'resized' ? 'resized' : 'changed the colors of') : 'removed'} ${label}`);
  }
  // Ctrl+Z / Cmd+Z, except while typing in a box (that keeps its own undo)
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (!(ev.ctrlKey || ev.metaKey) || ev.shiftKey || ev.altKey || ev.key.toLowerCase() !== 'z') return;
      const t = ev.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      // a Pen line still being drawn: take back its last point first
      if (layerRef.current?.undoDraft()) { ev.preventDefault(); return; }
      if (!history.current.length) return;
      ev.preventDefault();
      undo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  // N pencil, P pen, A edit lines (as in Illustrator)
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.ctrlKey || ev.metaKey || ev.altKey || !data?.mine || !data.img) return;
      const t = ev.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      const next = LINE_TOOLS.find((x) => x.key === ev.key.toLowerCase());
      if (!next) return;
      ev.preventDefault();
      setTool(next.tool);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // line art for the paint-bucket fill (computed on this device)
  useEffect(() => {
    setRawArt(null);
    if (data?.img) loadLineArt(data.img).then(setRawArt).catch(() => setRawArt(null));
  }, [data?.img]);
  useEffect(() => {
    if (!art || !fillRef.current) return;
    // while a blend is being aimed, show it aimed as the finger moves
    const a = aiming, aimOf = (x: number, y: number): Aim | null => (a ? [r3(a.x1 - x), r3(a.y1 - y), r3(a.x2 - x), r3(a.y2 - y)] : null);
    const fills = pins.filter((p) => p.fill).map((p) => fillSpec(p, a?.pin === p.id ? aimOf(p.x, p.y) : undefined));
    if (a && !a.pin && brush?.blend) fills.push(fillSpec({ x: a.x1, y: a.y1, hex: brush.hex, blend: brush.blend }, aimOf(a.x1, a.y1)));
    const canvas = fillRef.current;
    renderFills(art, fills, canvas);
    // patterns: shown in their first color until the pattern is drawn, then for real
    if (!fills.some((f) => f.pattern)) return;
    let live = true;
    withTextures(art, fills).then((f) => { if (live) renderFills(art, f, canvas); });
    return () => { live = false; };
  }, [art, pins, showColors, aiming, brush]);

  // Stash matches for palette colors, so a palette swatch drops a pin labeled with a real marker code.
  const stashIndex = useMemo(() => indexEntries(data?.entries ?? []), [data]);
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

  /** Drop the brush at x/y. aim: a blend fill aimed by dragging (offsets from the pin, see Aim). */
  async function drop(x: number, y: number, aim: Aim | null = null) {
    if (!brush) return toast('Pick a color first');
    const { hex, label } = brush;
    const fill = tool === 'fill';
    // a pin (not a fill) has nothing to aim
    const blend = brush.blend ? { ...brush.blend, aim: fill ? (aim ?? (brushDeg && art && !brush.blend.pattern ? aimAcross(art, x, y, brushDeg) : null)) : null } : null;
    if (blend && !data!.blendsReady) return toast(BLEND_UPDATE_MSG);
    const tmp: Pin = { id: 'tmp-' + Date.now(), stash_item_id: null, hex, label, x, y, note: null, fill, blend };
    setPins((p) => [...p, tmp]);
    remember({ kind: 'add', pin: tmp });
    const { data: row, error } = await save(async () => {
      const res = await supabase()
        .from('project_pins')
        .insert({ user_id: await currentUserId(), project_id: project.id, hex, label, ...xy({ x, y }), fill, ...(blend ? { blend } : {}) })
        .select(data!.blendsReady ? PIN_COLS : PIN_BASE)
        .single();
      // recorded before the next save runs, so a quick move/remove/undo of this pin finds it
      if (res.data) savedIds.current.set(tmp.id, (res.data as unknown as Pin).id);
      return res;
    });
    if (error) { toast(needsBlendUpdate(error.message) ? BLEND_UPDATE_MSG : error.message); setPins((p) => p.filter((q) => q.id !== tmp.id)); forget(tmp.id); return; }
    const saved: Pin = { ...(row as unknown as Pin), x, y, blend };
    // keep what changed on screen while it saved (a quick drag, or a blend re-aimed or recolored)
    setPins((p) => p.map((q) => (q.id === tmp.id ? { ...saved, x: q.x, y: q.y, hex: q.hex, blend: q.blend } : q)));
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
  /** Change a blend area: which of its colors it uses, or which way it runs. */
  async function changeBlend(pinId: string, next: PinBlend, what: 'aimed' | 'recolored' | 'resized') {
    const pin = pins.find((q) => q.id === pinId);
    if (!pin?.blend) return;
    remember({ kind: 'blend', id: pinId, label: pin.label, what, from: pin.blend });
    const hex = blendHex(next);
    setPins((p) => p.map((q) => (q.id === pinId ? { ...q, blend: next, hex } : q)));
    const { error } = await save(async () => {
      const pid = savedId(pinId);
      return pid ? supabase().from('project_pins').update({ blend: next, hex }).eq('id', pid) : { error: null };
    });
    if (error) toast(needsBlendUpdate(error.message) ? BLEND_UPDATE_MSG : error.message);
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
  const legend = legendOf(pins);
  // tap a legend row to drop that color (or blend) again
  const pickedKey = brush ? (brush.blend ? 'b:' + (brush.blend.id ?? brush.blend.name) : 'c:' + brush.label + brush.hex) : null;
  function pickLegend(key: string) {
    const p = [...pins].reverse().find((x) => (x.blend ? 'b:' + (x.blend.id ?? x.blend.name) : 'c:' + x.label + x.hex) === key);
    if (!p) return;
    if (p.blend) { const b = { ...p.blend, aim: null }; setBrush({ hex: blendHex(b), label: b.name, blend: b }); }
    else setBrush({ hex: p.hex, label: p.label });
  }
  const sel = pins.find((p) => p.id === selected) ?? null;
  function previewTurn(p: Pin, deg: number) {
    setTurn({ pin: p.id, deg });
    const a = art && aimAcross(art, p.x, p.y, deg);
    setAiming(a ? { pin: p.id, x1: p.x + a[0], y1: p.y + a[1], x2: p.x + a[2], y2: p.y + a[3] } : null);
  }
  function commitTurn() {
    const t = turn, p = t && pins.find((q) => q.id === t.pin);
    setTurn(null); setAiming(null);
    if (!t || !p?.blend || !art) return;
    const aim = t.deg % 360 === 0 ? null : aimAcross(art, p.x, p.y, t.deg);
    if (t.deg % 360 !== 0 && !aim) return;
    if (aimAngle(art, p.blend.aim) === aimAngle(art, aim) && !!p.blend.aim === !!aim) return;
    changeBlend(p.id, { ...p.blend, aim }, 'aimed');
  }
  function flipBlend(p: Pin) {
    if (!p.blend || !art) return;
    const aim = p.blend.aim ? flipAim(p.blend.aim) : aimAcross(art, p.x, p.y, 180);
    if (aim) changeBlend(p.id, { ...p.blend, aim }, 'aimed');
  }
  // colors kept in the legend without a spot on the page: a shadow or highlight next to its color
  const kept = pins.filter((p) => p.x < 0 && p.note?.includes(':')).map((p) => { const [as, ...b] = p.note!.split(':'); return { pin: p, as, base: b.join(':') }; });
  const shownLegend = legendOf(pins.filter((p) => p.x >= 0));
  const orphans = legendOf(kept.filter((k) => !shownLegend.some((l) => l.kind === 'color' && l.label === k.base)).map((k) => k.pin));
  function tapLegend(key: string, label: string, hex: string) {
    pickLegend(key);
    if (!pins.some((p) => 'c:' + p.label + p.hex === key && p.x >= 0)) setBrush({ hex, label });
    if (tappedTwice(key)) { const e = findEntry(label, hex); if (e) setColorSheet(e); }
  }
  async function keepNext(base: StashEntry, e: StashEntry, as: 'shadow' | 'highlight') {
    const baseLabel = base.code || base.name, label = e.code || e.name;
    if (kept.some((k) => k.base === baseLabel && k.pin.label === label)) return toast('Already in the legend');
    const tmp: Pin = { id: 'tmp-' + Date.now(), stash_item_id: null, hex: e.hex!, label, x: -1, y: -1, note: `${as}:${baseLabel}`, fill: false, blend: null };
    setPins((p) => [...p, tmp]);
    const { data: row, error } = await save(async () => {
      const res = await supabase().from('project_pins').insert({ user_id: await currentUserId(), project_id: project.id, hex: tmp.hex, label, x: -1, y: -1, fill: false, note: tmp.note }).select(PIN_BASE).single();
      if (res.data) savedIds.current.set(tmp.id, (res.data as unknown as Pin).id);
      return res;
    });
    if (error) { toast(error.message); setPins((p) => p.filter((q) => q.id !== tmp.id)); return; }
    setPins((p) => p.map((q) => (q.id === tmp.id ? { ...(row as unknown as Pin), x: -1, y: -1, blend: null } : q)));
    toast(`${label} kept as ${as}`);
  }

  return (
    <>
      <PageHead
        back={{ href: '/planner', label: 'Pages' }}
        eyebrow={eyebrow}
        title={project.title}
      >
        <a className="btn small icon" href={`/print/project/${project.id}`} aria-label="Print" title="Print"><Printer size={16} /></a>
        {legend.length > 0 && <Link className="btn small icon plus-badge" href={`/palettes/new?page=${project.id}`} aria-label="Make a palette from this page" title="Make a palette from this page"><PaletteIcon size={15} /><i aria-hidden>+</i></Link>}
        {mine && <BasketAdd item={{ t: 'page', id: project.id, name: project.title, img: project.image_path }} />}
        {mine && <Link className="btn small" href={`/sessions?page=${project.id}`}><Paintbrush size={16} /> Session</Link>}
        {mine && <PencilButton label="Edit page" onClick={() => setEditing(true)} />}
      </PageHead>
      <main className="wrap !max-w-[1440px]">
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
            <MiniSwitch on={!!project.shared} label="Shared" onClick={async () => {
              await supabase().from('projects').update({ shared: !project.shared }).eq('id', project.id);
              toast(project.shared ? 'Only you can see this page now' : 'Shared with your friend');
              reload();
            }} />
            {project.shared && (
              <button className="share-txt" onClick={() => shareLink(project.title, toast)} aria-label="Send link"><Send size={13} /></button>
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
                const newId = await copyToMine(project, pins, lines);
                router.push(`/planner/${newId}`);
              } catch (e) { toast(e instanceof Error ? e.message : 'Could not copy'); }
            }}><Copy size={14} /> Plan this page too</button>
          </div>
        )}

        <div className="plan-cols">
          {/* self-start/content-start: hug the picture instead of stretching to the legend's height */}
          <section className="plan-page card grid content-start gap-3 self-start !p-3">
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
                <div className="plan-tools">
                  {mine && (
                    <span className="view-toggle" role="group" aria-label="Tool">
                      <button type="button" aria-pressed={tool === 'fill'} aria-label="Fill" title="Fill" onClick={() => setTool('fill')}><PaintBucket size={16} /></button>
                      <button type="button" aria-pressed={tool === 'pin'} aria-label="Pin" title="Pin" onClick={() => setTool('pin')}><MapPin size={16} /></button>
                      {LINE_TOOLS.map((t) => (
                        <button key={t.tool} type="button" aria-pressed={tool === t.tool} aria-label={t.name} title={`${t.name} (${t.key.toUpperCase()})`} onClick={() => setTool(t.tool)}><LineToolIcon tool={t.tool} /></button>
                      ))}
                    </span>
                  )}
                  {mine && <button className="btn small icon" disabled={!undoCount && !drawingLine} onClick={() => { if (!layerRef.current?.undoDraft()) undo(); }} aria-label="Undo" title="Undo (Ctrl+Z)"><Undo2 size={16} /></button>}
                  <button className="btn small tog" aria-pressed={show} onClick={() => setShow(!show)} title={show ? 'Hide pins' : 'Show pins'}>{show ? <Eye size={15} /> : <EyeOff size={15} />} Pins</button>
                  <button className="btn small tog" aria-pressed={showColors} onClick={() => setShowColors(!showColors)} title={showColors ? 'Hide colors' : 'Show colors'}>{showColors ? <Eye size={15} /> : <EyeOff size={15} />} Colors</button>
                  {(lines.length > 0 || lineTool) && (
                    <button className="btn small tog" aria-pressed={showLines} onClick={() => setShowLines(!showLines)} title={showLines ? 'Hide my lines (they still keep fills apart)' : 'Show my lines'}>{showLines ? <Eye size={15} /> : <EyeOff size={15} />} Lines</button>
                  )}
                  {data.done && <button className="btn small tog" aria-pressed={showDone} onClick={() => setShowDone(!showDone)}><Trophy size={15} /> Finished</button>}
                  <span className="inline-flex items-center gap-1">
                    <button className="btn small icon" aria-label="Zoom out" disabled={zoom.s <= 1} onClick={() => { const v = viewRef.current; if (v) zoomAt(1 / 1.5, v.clientWidth / 2, v.clientHeight / 2); }}><ZoomOut size={16} /></button>
                    <button className="btn small icon" aria-label="Zoom in" disabled={zoom.s >= 6} onClick={() => { const v = viewRef.current; if (v) zoomAt(1.5, v.clientWidth / 2, v.clientHeight / 2); }}><ZoomIn size={16} /></button>
                    {zoom.s > 1 && <button className="btn small" onClick={() => setZoom({ s: 1, x: 0, y: 0 })}>{Math.round(zoom.s * 100)}%</button>}
                  </span>
                  {brush && (
                    <button type="button" className="chip ml-auto" title="Open this color" onClick={() => { if (!brush.blend) { const e = findEntry(brush.label, brush.hex); if (e) setColorSheet(e); } }}>{brush.blend
                      ? <span className="inline-block h-3 w-7 rounded-full" style={{ background: blendCss(usedColors(brush.blend).map((c) => c.hex)), border: '1.5px solid var(--ink)' }} />
                      : <span className="inline-block h-3 w-3 rounded-full" style={{ background: brush.hex, border: '1.5px solid var(--ink)' }} />} {brush.label}</button>
                  )}
                </div>
                <div
                  ref={viewRef}
                  className="plan-view relative mx-auto w-full overflow-hidden rounded-[18px]"
                  style={{ touchAction: 'none', ...(aspect ? { ['--plan-aspect' as string]: String(aspect) } : {}) }}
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
                    // only presses on the page itself: the line tools' bar is drawn under the page but passes its presses through here
                    if (showDone || !mine || pinching.current || !e.currentTarget.contains(e.target as Node)) return;
                    const target = (e.target as HTMLElement).closest('[data-pin]') as HTMLElement | null;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    const pin = target ? pins.find((q) => q.id === target.dataset.pin) : undefined;
                    drag.current = { id: target?.dataset.pin ?? null, x0: e.clientX, y0: e.clientY, moved: false, pointer: e.pointerId, from: pin ? { x: pin.x, y: pin.y } : null, start: pos(e) };
                  }}
                  onPointerMove={(e) => {
                    const d = drag.current;
                    if (!d || d.pointer !== e.pointerId) return;
                    if (!d.moved && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) > 6) {
                      d.moved = true;
                      // a drag on the page aims a blend: the selected blend area when it starts inside it,
                      // otherwise a new fill with the blend being dropped
                      if (!d.id && art) {
                        const at = areaAt(art, d.start.x, d.start.y);
                        d.aim = at < 0 ? undefined : sel?.fill && sel.blend && !sel.blend.pattern && areaAt(art, sel.x, sel.y) === at ? sel.id : tool === 'fill' && brush?.blend && !brush.blend.pattern ? null : undefined;
                      }
                    }
                    if (!d.moved) return;
                    const { x, y } = pos(e);
                    if (d.id) setPins((p) => p.map((q) => (q.id === d.id ? { ...q, x, y } : q)));
                    else if (d.aim !== undefined) setAiming({ pin: d.aim, x1: d.start.x, y1: d.start.y, x2: x, y2: y });
                  }}
                  onPointerUp={(e) => {
                    const d = drag.current;
                    drag.current = null;
                    setAiming(null);
                    if (!d || pinching.current) return;
                    const { x, y } = pos(e);
                    if (d.id) {
                      if (d.moved) movePin(d.id, d.from, x, y);
                      else setSelected(d.id === selected ? null : d.id);
                    } else if (!d.moved) {
                      setSelected(null);
                      if (tool === 'pin' && !show) setShow(true);
                      // tapping an area already filled with this blend selects it (to flip or turn it)
                      const at = tool === 'fill' && brush?.blend && art ? areaAt(art, x, y) : -1;
                      const top = at < 0 ? null : [...pins].reverse().find((q) => q.fill && areaAt(art!, q.x, q.y) === at);
                      if (top?.blend && !top.blend.pattern && (top.blend.id ?? top.blend.name) === (brush!.blend!.id ?? brush!.blend!.name)) { setSelected(top.id); return; }
                      drop(x, y);
                    } else if (d.aim !== undefined) {
                      // light where the drag started, dark where it ended
                      const s0 = d.start, p = d.aim ? pins.find((q) => q.id === d.aim) : null;
                      if (p?.blend) changeBlend(p.id, { ...p.blend, aim: [r3(s0.x - p.x), r3(s0.y - p.y), r3(x - p.x), r3(y - p.y)] }, 'aimed');
                      else if (!d.aim) drop(s0.x, s0.y, [0, 0, r3(x - s0.x), r3(y - s0.y)]);
                    }
                  }}
                  onPointerCancel={() => { drag.current = null; setAiming(null); }}
                  onContextMenu={(e) => e.preventDefault()}
                >
                  <img src={showDone && data.done ? data.done : data.img} alt={project.title} draggable={false}
                    onLoad={(e) => { const im = e.currentTarget; if (im.naturalWidth && im.naturalHeight) setAspect(im.naturalWidth / im.naturalHeight); }} />
                  {!showDone && (
                    <canvas
                      ref={fillRef}
                      className="pointer-events-none absolute inset-0 h-full w-full"
                      style={{ mixBlendMode: 'multiply', opacity: showColors ? 1 : 0, width: '100%', height: '100%' }}
                    />
                  )}
                  {!showDone && aspect && (
                    <LineLayer ref={layerRef} lines={lines} aspect={aspect} art={rawArt} tool={mine ? lineTool : null} show={showLines} zoom={zoom.s}
                      pinching={pinching} barHost={lineBar} saved={data.linesReady} onChange={commitLines} onDraft={setDrawingLine} />
                  )}
                  {aiming && (() => {
                    // the drag that aims a blend: a dotted line from its light end to its dark end
                    const used = (() => { const b = aiming.pin ? pins.find((q) => q.id === aiming.pin)?.blend : brush?.blend; return b ? usedColors(b) : []; })();
                    const k = 1 / zoom.s, at = (v: number) => `${v}%`;
                    return (
                      <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" style={{ zIndex: 4 }} aria-hidden>
                        <line x1={at(aiming.x1)} y1={at(aiming.y1)} x2={at(aiming.x2)} y2={at(aiming.y2)} stroke="#fffbf3" strokeWidth={6 * k} strokeLinecap="round" />
                        <line x1={at(aiming.x1)} y1={at(aiming.y1)} x2={at(aiming.x2)} y2={at(aiming.y2)} stroke="#2f2734" strokeWidth={2.5 * k} strokeLinecap="round" strokeDasharray={`${6 * k} ${5 * k}`} />
                        <circle cx={at(aiming.x1)} cy={at(aiming.y1)} r={8 * k} fill={used[0]?.hex ?? '#fffbf3'} stroke="#2f2734" strokeWidth={2.5 * k} />
                        <circle cx={at(aiming.x2)} cy={at(aiming.y2)} r={8 * k} fill={used[used.length - 1]?.hex ?? '#2f2734'} stroke="#2f2734" strokeWidth={2.5 * k} />
                      </svg>
                    );
                  })()}
                  {!showDone && tool === 'fill' && mine && !art && pins.length === 0 && (
                    <span className="pointer-events-none absolute top-2 left-2 rounded-full px-2 text-xs" style={{ background: 'var(--card)', border: '1.5px solid var(--ink)' }}>Preparing fill…</span>
                  )}
                  {show && !showDone && pins.filter((p) => p.x >= 0).map((p) => p.blend ? (
                    <span
                      key={p.id}
                      data-pin={p.id}
                      className={`absolute cursor-grab ${p.fill ? '' : 'grid place-items-center'}`}
                      // a blend's tag is long: near the left or right edge it hangs inward instead of centered, so it isn't cut off
                      style={{
                        left: `${p.x}%`, top: `${p.y}%`, translate: `${p.x < 18 ? '-12px' : p.x > 82 ? 'calc(12px - 100%)' : '-50%'} ${p.fill ? '-50%' : '-100%'}`,
                        scale: String(1 / zoom.s), transformOrigin: `${p.x < 18 ? '12px' : p.x > 82 ? 'calc(100% - 12px)' : '50%'} ${p.fill ? '50%' : '100%'}`,
                        pointerEvents: 'auto', touchAction: 'none', zIndex: p.id === selected ? 3 : 2, opacity: p.fill ? 0.92 : 1,
                      }}
                    >
                      <BlendTag b={p.blend} big={!p.fill} ring={p.id === selected ? (p.fill ? '0 0 0 2px #8f6fe8' : '0 0 0 3px #fff, 0 0 0 5px #8f6fe8') : p.fill ? '0 1px 0 #2f2734' : '0 2px 0 #2f2734'} />
                      {!p.fill && <span style={{ width: 0, height: 0, borderLeft: '6px solid transparent', borderRight: '6px solid transparent', borderTop: '8px solid #2f2734' }} />}
                    </span>
                  ) : p.fill ? (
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
                {mine && <div ref={setLineBar} className={lineTool ? '' : 'hidden'} />}
                {!sel && mine && tool === 'fill' && brush?.blend && !brush.blend.pattern && (
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-2xl px-2 py-1" style={{ border: '2.5px solid var(--ink)', background: 'var(--lav-soft)' }}>
                    <span className="inline-block h-5 w-10 shrink-0 rounded-full" style={{ background: blendCss(usedColors(brush.blend).map((c) => c.hex), 180 + brushDeg), border: '2px solid var(--ink)' }} />
                    <b className="font-[family-name:var(--font-display)] text-lg leading-none">{brush.blend.name}</b>
                    <AngleRow deg={brushDeg} onFlip={() => setBrushDeg((d) => (d + 180) % 360)} onTurn={setBrushDeg} onDone={() => {}} />
                  </div>
                )}
                {sel && mine && (
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-2xl px-2 py-1" style={{ border: '2.5px solid var(--ink)', background: 'var(--lav-soft)' }}>
                    {sel.blend
                      ? <span className="inline-block h-5 w-10 shrink-0 rounded-full" style={{ background: blendCss(usedColors(sel.blend).map((c) => c.hex)), border: '2px solid var(--ink)' }} />
                      : <Flower hex={sel.hex} size={24} stroke={2} />}
                    <b className="font-[family-name:var(--font-display)] text-lg leading-none">{sel.label}</b>
                    <button className="btn small ml-auto !min-h-[28px] !py-0" onClick={() => deletePin(sel.id)}><Trash2 size={14} /> Remove</button>
                    {sel.blend?.pattern && (
                      <div className="order-last flex w-full flex-wrap items-center gap-1 pb-0.5">
                        <span className="sub text-xs">Size:</span>
                        {PATTERN_SCALES.map((k) => (
                          <button key={k} className="filter !px-2 !py-0.5" aria-pressed={sel.blend!.pattern!.scale === k}
                            onClick={() => changeBlend(sel.id, { ...sel.blend!, pattern: { ...sel.blend!.pattern!, scale: k } }, 'resized')}>{k}×</button>
                        ))}
                      </div>
                    )}
                    {sel.blend && !sel.blend.pattern && (
                      <div className="order-last flex w-full flex-wrap items-center gap-1 pb-0.5">
                        <span className="sub text-xs">Colors here:</span>
                        {sel.blend.colors.map((c, i) => (
                          <button key={i} className="filter !px-2 !py-0.5" aria-pressed={isUsed(sel.blend!, i)} title={c.name}
                            onClick={() => changeBlend(sel.id, toggleUse(sel.blend!, i), 'recolored')}>
                            <span className="mr-1 inline-block h-3 w-3 rounded-full align-[-1px]" style={{ background: c.hex, border: '1.5px solid var(--ink)', opacity: isUsed(sel.blend!, i) ? 1 : 0.35 }} />
                            {c.code || c.name}
                          </button>
                        ))}
                      </div>
                    )}
                    {sel.fill && sel.blend && !sel.blend.pattern && art && (
                      <AngleRow deg={turn?.pin === sel.id ? turn.deg : aimAngle(art, sel.blend.aim)} onFlip={() => flipBlend(sel)}
                        onTurn={(d) => previewTurn(sel, d)} onDone={() => turn && commitTurn()} />
                    )}
                  </div>
                )}
              </>
            )}
          </section>

          <aside className="plan-side">
            {mods.order.map((id) => {
              const body: Record<ModId, React.ReactNode> = {
                search: mine ? (
                  <PlanSearch
                    onColor={(e) => setBrush({ hex: e.hex!, label: e.code || e.name })}
                    onBlend={(b) => setBrush({ hex: blendHex(b), label: b.name, blend: b })}
                    onPalette={async (pid) => { const { error } = await supabase().from('projects').update({ palette_id: pid }).eq('id', project.id); if (error) toast(error.message); else { toast('Palette set'); reload(); } }}
                    onInspiration={async (iid) => { try { await linkInspiration(iid, { kind: 'page', id: project.id }); toast('Added to this page'); setInspKey((k) => k + 1); } catch (e) { toast(e instanceof Error ? e.message : 'Could not add'); } }}
                  />
                ) : null,
                colors: mine ? (
                  <ColorToDrop projectId={project.id} paletteId={project.palette_id} entries={data.entries} brush={brush} onPaletteChange={reload}
                    usedBlendIds={pins.flatMap((p) => (p.blend?.id && !p.blend.pattern ? [p.blend.id] : []))}
                    onPick={(b) => { setBrush(b); if (!b.blend && tappedTwice('c:' + b.label + b.hex)) { const e = findEntry(b.label, b.hex); if (e) setColorSheet(e); } }} />
                ) : null,
                legend: (
                  <section className="card grid gap-2 !p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-[1.4rem]">Legend</h3>
                      {legend.length > 0 && <Link className="btn small" href={`/palettes/new?page=${project.id}`}><PaletteIcon size={15} /> Make a palette from this page</Link>}
                    </div>
                    {legend.length === 0 ? <p className="sub">None yet</p> : (
                      <ul className="m-0 grid list-none gap-1 p-0">
                        {[...shownLegend, ...orphans].map((l) => l.kind === 'blend' ? (
                          // a blend: its name, then the markers its areas use, together
                          <li key={l.key} className="grid gap-1 rounded-2xl px-2 py-1.5" style={{ border: '2px solid var(--ink)', background: pickedKey === l.key ? 'var(--card)' : 'var(--lav-soft)' }}>
                            <button type="button" className="flex items-center gap-2 text-left" disabled={!mine} aria-pressed={pickedKey === l.key} onClick={() => pickLegend(l.key)}>
                              <span className="inline-block h-4 w-10 shrink-0 rounded-full" style={{ background: blendCss(l.colors.map((c) => c.hex)), border: '2px solid var(--ink)' }} />
                              <b className="min-w-0 font-[family-name:var(--font-display)] text-lg leading-none">{l.name}</b>
                              <span className="sub text-xs">{l.pattern ? 'pattern' : 'blend'} · {l.count}×</span>
                            </button>
                            <div className="flex flex-wrap gap-x-2.5 gap-y-0.5">
                              {l.colors.map((c) => (
                                <span key={c.code + c.hex} className="flex items-center gap-1" title={c.name}>
                                  <Flower hex={c.hex} size={24} stroke={2} />
                                  <b className="font-[family-name:var(--font-display)]">{c.code || c.name}</b>
                                </span>
                              ))}
                            </div>
                          </li>
                        ) : (
                          <li key={l.key} className="flex flex-wrap items-center gap-x-2">
                            <button type="button" className="flex items-center gap-2 rounded-2xl px-1 text-left" disabled={!mine} aria-pressed={pickedKey === l.key}
                              style={pickedKey === l.key ? { background: 'var(--lav-soft)', outline: '2px solid var(--ink)' } : undefined} onClick={() => tapLegend(l.key, l.label, l.hex)}>
                              <Flower hex={l.hex} size={28} stroke={2} />
                              <b className="font-[family-name:var(--font-display)] text-lg">{l.label}</b>
                              <span className="sub text-xs">{l.count}×</span>
                            </button>
                            {kept.filter((k) => k.base === l.label).map((k) => (
                              <span key={k.pin.id} className="inline-flex items-center gap-1 rounded-full py-0.5 pr-1 pl-0.5 text-sm" style={{ border: '1.5px dashed var(--ink-soft)' }}>
                                <button type="button" className="inline-flex items-center gap-1" title={k.as} onClick={() => tapLegend('c:' + k.pin.label + k.pin.hex, k.pin.label, k.pin.hex)}>
                                  <Flower hex={k.pin.hex} size={20} stroke={2} /><b className="font-[family-name:var(--font-display)]">{k.pin.label}</b><span className="sub text-[10px]">{k.as}</span>
                                </button>
                                {mine && <button type="button" className="share-txt" aria-label="Take out" onClick={() => deletePin(k.pin.id)}>✕</button>}
                              </span>
                            ))}
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                ),
                sections: (
                  <ColorSections
                    projectId={project.id}
                    title={project.title}
                    eyebrow={project.books ? eyebrow : undefined}
                    readOnly={!mine}
                    pinColors={legendColors(legend).map((c) => asColor(c.code, c.hex))}
                    paletteColors={paletteBrushes.filter((b) => isHex(b.hex)).map((b) => asColor(b.label, b.hex))}
                    entries={data.entries}
                  />
                ),
                inspiration: <InspirationBoard key={inspKey} projectId={project.id} readOnly={!mine} />,
              };
              if (!body[id]) return null;
              return <PlanModule key={id} id={id} mods={mods} setMods={setMods}>{body[id]}</PlanModule>;
            })}
          </aside>
        </div>
      </main>
      {colorSheet && (
        <SwatchSheet key={colorSheet.key} entry={colorSheet} index={stashIndex} allTags={[...new Set(data.entries.flatMap((e) => e.tags))]}
          onClose={() => setColorSheet(null)} onOpen={setColorSheet} onSaved={() => { setColorSheet(null); reload(); }}
          use={mine ? {
            onPaint: () => { setBrush({ hex: colorSheet.hex!, label: colorSheet.code || colorSheet.name }); setColorSheet(null); },
            onKeep: (e, as) => { keepNext(colorSheet, e, as); },
          } : undefined} />
      )}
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
  // a page photographed before planner photos went into their book: put it there now
  const canAddToBook = !!project.book_id && !project.book_page_id && !!project.image_path;
  async function addToBook() {
    try {
      await addPlannedToBook({ id: project.id, book_id: project.book_id!, image_path: project.image_path!, page_number: project.page_number ?? null, title: project.title });
      toast('Added to the book’s pages ✓');
      onSaved();
    } catch (e) { toast(e instanceof Error ? e.message : 'Could not add it'); }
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
          {canAddToBook && <button className="btn" type="button" onClick={addToBook}><BookOpen size={18} /> Add to the book&apos;s pages</button>}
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

/** A blend's tag on the page: its name, then each marker its area uses as a dot and code, in a gradient edge. */
/** Flip a blend, and turn it (0 = top to bottom; the arrow points light to dark). */
function AngleRow({ deg, onFlip, onTurn, onDone }: { deg: number; onFlip: () => void; onTurn: (d: number) => void; onDone: () => void }) {
  return (
    <div className="order-last flex w-full items-center gap-2 pb-0.5">
      <button className="filter !px-2 !py-0.5" title="Flip" aria-label="Flip" onClick={onFlip}><ArrowUpDown size={14} /> Flip</button>
      <ArrowDown size={16} className="shrink-0" style={{ rotate: `${deg}deg` }} />
      <input type="range" min={0} max={359} step={1} value={deg} aria-label="Angle" className="min-w-0 flex-1"
        onChange={(e) => onTurn(+e.target.value)} onPointerUp={onDone} onKeyUp={onDone} onBlur={onDone} />
      <span className="sub w-9 text-right text-xs tabular-nums">{deg}°</span>
    </div>
  );
}

function BlendTag({ b, big, ring }: { b: PinBlend; big?: boolean; ring: string }) {
  const used = usedColors(b), hexes = used.map((c) => c.hex);
  return (
    <span
      className={`inline-flex items-center rounded-full font-bold whitespace-nowrap ${big ? 'gap-1 px-1.5 text-[12px] leading-[18px]' : 'gap-[3px] px-1 text-[10px] leading-[14px]'}`}
      style={{ color: '#2f2734', border: `${big ? 2.5 : 2}px solid transparent`, background: `linear-gradient(#fffbf3, #fffbf3) padding-box, ${blendCss(hexes.length > 1 ? hexes : [hexes[0], hexes[0]])} border-box`, boxShadow: ring }}
    >
      <span>{b.name}</span>
      {used.map((c, i) => (
        <span key={i} className="inline-flex items-center gap-[2px] font-semibold">
          <i className={`inline-block shrink-0 rounded-full ${big ? 'h-2 w-2' : 'h-[7px] w-[7px]'}`} style={{ background: c.hex, boxShadow: '0 0 0 1px #2f2734' }} />
          {c.code || c.name}
        </span>
      ))}
    </span>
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
async function copyToMine(project: Project, pins: Pin[], lines: PlanLine[]): Promise<string> {
  let image_path: string | null = null;
  if (project.image_path) image_path = await uploadImage(await downloadImage(project.image_path), 'projects', 'page');
  const id = await createProject({
    title: project.title, book_id: project.book_id, book_name: project.book_name, image_path, page_number: project.page_number,
    notes: project.owner_name ? `Copied from ${project.owner_name}` : null,
  });
  const user_id = await currentUserId();
  if (pins.length) {
    const { error } = await supabase().from('project_pins').insert(pins.map((p) => ({ user_id, project_id: id, hex: p.hex, label: p.label, x: p.x, y: p.y, note: p.note, fill: p.fill, ...(p.blend ? { blend: p.blend } : {}) })));
    if (error) throw new Error(error.message);
  }
  // the lines drawn on it too (skipped quietly before update 033)
  if (lines.length) await supabase().from('projects').update({ lines }).eq('id', id);
  const sections = await loadSections(project.id).catch(() => null);
  if (sections?.length) await copySections(sections, id);
  return id;
}

/* ---------- the side modules: search, colors, legend, colors used, inspiration ----------
   On a laptop they sit beside the page; drag one by its handle to reorder, fold any of them away.
   Remembered on this device. */
type ModId = 'search' | 'colors' | 'legend' | 'sections' | 'inspiration';
const MOD_IDS: ModId[] = ['legend', 'search', 'colors', 'sections', 'inspiration'];
const MOD_NAME: Record<ModId, string> = { search: 'Search', colors: 'Colors', legend: 'Legend', sections: 'Colors used', inspiration: 'Inspiration' };
interface Mods { order: ModId[]; folded: ModId[]; v?: number }
function useModules(): [Mods, (m: Mods) => void] {
  const [m, setM] = useState<Mods>({ order: MOD_IDS, folded: [] });
  useEffect(() => {
    try {
      const raw = JSON.parse(localStorage.getItem('cg-plan-modules') ?? 'null') as Partial<Mods> | null;
      if (!raw) return;
      let order = (raw.order ?? []).filter((x): x is ModId => MOD_IDS.includes(x as ModId));
      // v2: the legend moved to the top (right under the page on a phone)
      if (!raw.v) order = ['legend', ...order.filter((x) => x !== 'legend')];
      setM({ order: [...order, ...MOD_IDS.filter((x) => !order.includes(x))], folded: (raw.folded ?? []).filter((x): x is ModId => MOD_IDS.includes(x as ModId)) });
    } catch {}
  }, []);
  return [m, (n: Mods) => { setM(n); try { localStorage.setItem('cg-plan-modules', JSON.stringify({ ...n, v: 2 })); } catch {} }];
}
function PlanModule({ id, mods, setMods, children }: { id: ModId; mods: Mods; setMods: (m: Mods) => void; children: React.ReactNode }) {
  const folded = mods.folded.includes(id);
  const [over, setOver] = useState(false);
  const move = (from: ModId) => {
    if (from === id) return;
    const order = mods.order.filter((x) => x !== from);
    order.splice(order.indexOf(id), 0, from);
    setMods({ ...mods, order });
  };
  return (
    <div className={`plan-mod${over ? ' over' : ''}`}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('text/plan-mod')) { e.preventDefault(); setOver(true); } }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { setOver(false); const from = e.dataTransfer.getData('text/plan-mod') as ModId; if (MOD_IDS.includes(from)) move(from); }}>
      <div className="plan-mod-bar">
        <button type="button" className="plan-grip" draggable aria-label={`Move ${MOD_NAME[id]}`} title="Drag to move"
          onDragStart={(e) => { e.dataTransfer.setData('text/plan-mod', id); e.dataTransfer.effectAllowed = 'move'; }}><GripVertical size={14} /></button>
        <button type="button" className="plan-fold" aria-expanded={!folded} onClick={() => setMods({ ...mods, folded: folded ? mods.folded.filter((x) => x !== id) : [...mods.folded, id] })}>
          {folded && <span>{MOD_NAME[id]}</span>}<ChevronDown size={14} style={{ transform: folded ? 'rotate(-90deg)' : undefined }} />
        </button>
      </div>
      {!folded && children}
    </div>
  );
}
