'use client';
// Photo → clean page: drag the 4 corners onto the page (they start where the page was found),
// then pick how clean it should be. Everything runs on this device.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ImagePlus, Maximize, RotateCcw, RotateCw, Wand2 } from 'lucide-react';
import { Sheet, useToast } from './ui';
import { TagInput } from './TagInput';
import { compressPage } from '@/lib/image';
import { centerDrawing, detectPage, findPage, FULL, loadPhoto, prepare, render, rotate90, toBlob, warp, type CleanMode, type Prepared, type Pt, type Quad } from '@/lib/pagephoto';

const MODES: [CleanMode, string, string][] = [
  ['lines', 'Crisp lines', 'Pure white paper, black lines. Best for planning and printing.'],
  ['gray', 'Soft', 'White paper, keeps the gray shading of the art.'],
  ['color', 'Color', 'Evens out the light but keeps the colors.'],
  ['none', 'As photographed', 'Only straightened.'],
];
const CORNERS = ['tl', 'tr', 'br', 'bl'] as const;
type Corner = (typeof CORNERS)[number];

/**
 * The cleanup sheet. onUse gets an upload-ready image; onSkip (when given) uses the photo as it is
 * (still resized and compressed like before), for screenshots and images that are already clean.
 */
export function PagePhotoSheet({ file, onUse, onClose, onSkip, onLeaveOut, tags, onTags, tagSuggestions, title = 'Clean up the page photo', step: counter }: {
  file: Blob; onUse: (b: Blob) => void | Promise<void>; onClose: () => void; onSkip?: (b: Blob) => void | Promise<void>; onLeaveOut?: () => void;
  tags?: string[]; onTags?: (t: string[]) => void; tagSuggestions?: string[]; title?: string; step?: string;
}) {
  const toast = useToast();
  const [src, setSrc] = useState<HTMLCanvasElement | null>(null);
  const [preview, setPreview] = useState('');
  const [quad, setQuad] = useState<Quad | null>(null);
  const [stage, setStage] = useState<'corners' | 'clean'>('corners');
  const [mode, setMode] = useState<CleanMode>(() => (localStorageGet('pagephoto-mode') as CleanMode) || 'lines');
  const [strength, setStrength] = useState(() => +(localStorageGet('pagephoto-strength') ?? 50) || 50);
  const [center, setCenter] = useState(() => localStorageGet('pagephoto-center') !== '0');
  const [prep, setPrep] = useState<Prepared | null>(null);
  const [busy, setBusy] = useState<string | null>('Opening the photo…');
  const [dragging, setDragging] = useState<Corner | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const out = useRef<HTMLCanvasElement>(null);
  const result = useRef<ImageData | null>(null);
  const final = useRef<ImageData | null>(null);

  // open the photo and find the page
  useEffect(() => {
    let off = false;
    loadPhoto(file).then((c) => { if (!off) show(c); }).catch(() => { if (!off) { toast('Could not open that photo'); onClose(); } });
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  function show(c: HTMLCanvasElement) {
    setSrc(c);
    setQuad(detectPage(c));
    // a smaller copy for the screen and the corner magnifier
    const s = Math.min(1, 1600 / Math.max(c.width, c.height));
    const p = document.createElement('canvas');
    p.width = Math.round(c.width * s); p.height = Math.round(c.height * s);
    p.getContext('2d')!.drawImage(c, 0, 0, p.width, p.height);
    setPreview(p.toDataURL('image/jpeg', 0.85));
    setBusy(null);
  }

  // straighten + measure the paper when entering the clean step
  function straighten() {
    if (!src || !quad) return;
    setBusy('Straightening and cleaning…');
    setTimeout(() => {
      try {
        setPrep(prepare(warp(src, quad)));
        setStage('clean');
      } catch (e) { toast(e instanceof Error ? e.message : 'Could not clean the photo'); }
      setBusy(null);
    }, 30);
  }

  // redraw the cleaned page when the look changes
  useEffect(() => {
    if (stage !== 'clean' || !prep || !out.current) return;
    const id = requestAnimationFrame(() => {
      const c = out.current;
      if (!c) return;
      result.current = render(prep, mode, strength, result.current ?? undefined);
      final.current = center && mode !== 'none' ? centerDrawing(result.current) : result.current;
      if (c.width !== final.current.width || c.height !== final.current.height) { c.width = final.current.width; c.height = final.current.height; }
      c.getContext('2d')!.putImageData(final.current, 0, 0);
    });
    return () => cancelAnimationFrame(id);
  }, [stage, prep, mode, strength, center]);

  async function use() {
    if (!final.current) return;
    setBusy('Saving…');
    localStorageSet('pagephoto-mode', mode);
    localStorageSet('pagephoto-strength', String(strength));
    localStorageSet('pagephoto-center', center ? '1' : '0');
    try { await onUse(await toBlob(final.current)); } catch (e) { toast(e instanceof Error ? e.message : 'Could not save'); setBusy(null); }
  }
  async function skip() {
    if (!onSkip) return;
    setBusy('Saving…');
    try { await onSkip(await compressPage(file)); } catch (e) { toast(e instanceof Error ? e.message : 'Could not save'); setBusy(null); }
  }
  function turn(dir: 1 | -1) {
    if (!src) return;
    setBusy('Turning…');
    setTimeout(() => show(rotate90(src, dir)), 20);
  }

  // corner dragging: grab the nearest corner, wherever you touch
  const pos = (e: React.PointerEvent): Pt => {
    const r = box.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };
  function down(e: React.PointerEvent) {
    if (!quad || !box.current) return;
    const p = pos(e), r = box.current.getBoundingClientRect();
    const d = (k: Corner) => Math.hypot((quad[k].x - p.x) * r.width, (quad[k].y - p.y) * r.height);
    const k = CORNERS.reduce((a, b) => (d(b) < d(a) ? b : a));
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(k);
  }
  function move(e: React.PointerEvent) {
    if (!dragging) return;
    const p = pos(e);
    setQuad((q) => (q ? { ...q, [dragging]: p } : q));
  }

  const aspect = src ? src.width / src.height : 3 / 4;
  const loupe = dragging && quad ? quad[dragging] : null;
  const boxW = box.current?.clientWidth ?? 1, boxH = box.current?.clientHeight ?? 1;

  return createPortal(
    <Sheet title={<>{title}{counter && <span className="sub ml-2 text-base font-normal">{counter}</span>}</>} onClose={onClose} wide>
      <div className="grid gap-3">
        {stage === 'corners' && (
          <>
            <p className="sub text-sm">Drag the corners to the page</p>
            <div className="flex justify-center">
              <div ref={box} className="relative touch-none select-none" onContextMenu={(e) => e.preventDefault()} style={{ WebkitTouchCallout: 'none', WebkitUserSelect: 'none', aspectRatio: String(aspect), width: `min(100%, ${(58 * aspect).toFixed(2)}dvh, ${Math.round(680 * aspect)}px)` }}
                onPointerDown={down} onPointerMove={move} onPointerUp={() => setDragging(null)} onPointerCancel={() => setDragging(null)}>
                {preview ? <img src={preview} alt="Your photo" draggable={false} className="pointer-events-none absolute inset-0 h-full w-full rounded-xl object-fill" style={{ WebkitTouchCallout: 'none' }} /> : <div className="absolute inset-0 animate-pulse rounded-xl bg-[var(--lav-soft)]" />}
                {quad && (
                  <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 1 1" preserveAspectRatio="none">
                    <path fillRule="evenodd" fill="rgba(20,14,30,.45)" d={`M0 0H1V1H0Z M${quad.tl.x} ${quad.tl.y} L${quad.tr.x} ${quad.tr.y} L${quad.br.x} ${quad.br.y} L${quad.bl.x} ${quad.bl.y}Z`} />
                    <polygon points={CORNERS.map((k) => `${quad[k].x},${quad[k].y}`).join(' ')} fill="none" stroke="#8f6fe8" strokeWidth="0.006" vectorEffect="non-scaling-stroke" style={{ strokeWidth: 3 }} />
                  </svg>
                )}
                {quad && CORNERS.map((k) => (
                  <span key={k} className="pointer-events-none absolute h-7 w-7 -translate-x-1/2 -translate-y-1/2 rounded-full"
                    style={{ left: `${quad[k].x * 100}%`, top: `${quad[k].y * 100}%`, border: '3px solid #fff', background: dragging === k ? '#ff97b4' : '#8f6fe8', boxShadow: '0 0 0 2px #2f2734' }} />
                ))}
                {loupe && preview && (
                  // magnifier so the corner can be placed exactly under a finger
                  <div className="pointer-events-none absolute h-28 w-28 overflow-hidden rounded-full"
                    style={{ border: '3px solid #2f2734', boxShadow: '0 4px 0 rgba(0,0,0,.25)', top: loupe.y > 0.5 ? 8 : undefined, bottom: loupe.y > 0.5 ? undefined : 8, left: loupe.x > 0.5 ? 8 : undefined, right: loupe.x > 0.5 ? undefined : 8,
                      backgroundImage: `url(${preview})`, backgroundRepeat: 'no-repeat', backgroundSize: `${boxW * 3}px ${boxH * 3}px`,
                      backgroundPosition: `${56 - loupe.x * boxW * 3}px ${56 - loupe.y * boxH * 3}px` }}>
                    <span className="absolute top-1/2 left-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ border: '2px solid #ff97b4' }} />
                  </div>
                )}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn small" disabled={!src} onClick={() => src && setQuad(detectPage(src))}><Wand2 size={14} /> Find the page again</button>
              <button type="button" className="btn small" disabled={!src} onClick={() => setQuad(FULL)}><Maximize size={14} /> Whole photo</button>
              <button type="button" className="btn small icon" disabled={!src} aria-label="Turn left" onClick={() => turn(-1)}><RotateCcw size={16} /></button>
              <button type="button" className="btn small icon" disabled={!src} aria-label="Turn right" onClick={() => turn(1)}><RotateCw size={16} /></button>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn primary" disabled={!quad || !!busy} onClick={straighten}>{busy ?? <>Straighten &amp; clean</>}</button>
              {onSkip && <button type="button" className="btn ghost" disabled={!!busy} onClick={skip}>Use the photo as it is</button>}
              {onLeaveOut && <button type="button" className="btn ghost" disabled={!!busy} onClick={onLeaveOut}>Skip this photo</button>}
            </div>
          </>
        )}
        {stage === 'clean' && (
          <>
            <div className="flex flex-wrap gap-2">
              {MODES.map(([m, label]) => <button key={m} type="button" className="mode" aria-pressed={mode === m} onClick={() => setMode(m)}>{label}</button>)}
            </div>
            {mode !== 'none' && (
              <label className="flex items-center gap-2 text-sm font-semibold">
                <input type="checkbox" checked={center} onChange={(e) => setCenter(e.target.checked)} />
                Center the drawing
              </label>
            )}
            {mode !== 'none' && (
              <label className="flex items-center gap-3 text-sm font-semibold">
                <span className="whitespace-nowrap">Whiter paper</span>
                <input type="range" min={0} max={100} value={strength} onChange={(e) => setStrength(+e.target.value)} className="flex-1" aria-label="Line strength" />
                <span className="whitespace-nowrap">Bolder lines</span>
              </label>
            )}
            <div className="flex justify-center rounded-xl bg-[var(--lav-soft)] p-2">
              <canvas ref={out} className="h-auto max-h-[56dvh] w-auto max-w-full rounded-md bg-white" style={{ boxShadow: '0 2px 0 rgba(0,0,0,.2)' }} />
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn primary" disabled={!!busy} onClick={use}><Check size={16} /> {busy ?? 'Use this page'}</button>
              <button type="button" className="btn" disabled={!!busy} onClick={() => setStage('corners')}>Adjust corners</button>
              {onLeaveOut && <button type="button" className="btn ghost" disabled={!!busy} onClick={onLeaveOut}>Skip this photo</button>}
            </div>
          </>
        )}
        {tags && onTags && (
          <div className="grid gap-1"><span className="text-sm font-semibold">Tags</span><TagInput value={tags} onChange={onTags} suggestions={tagSuggestions ?? []} /></div>
        )}
      </div>
    </Sheet>,
    document.body,
  );
}

/**
 * Clean a page photo with no questions, using the look picked last time. Null when the page
 * can't be found with confidence (then show the sheet instead).
 */
export async function autoClean(file: Blob): Promise<Blob | null> {
  const c = await loadPhoto(file);
  const f = findPage(c);
  if (!f.sure) return null;
  const mode = (localStorageGet('pagephoto-mode') as CleanMode) || 'lines';
  const strength = +(localStorageGet('pagephoto-strength') ?? 50) || 50;
  const img = render(prepare(warp(c, f.quad)), mode, strength);
  return toBlob(mode !== 'none' && localStorageGet('pagephoto-center') !== '0' ? centerDrawing(img) : img);
}

/** A button that picks a photo (or opens the camera on phones), runs it through the cleanup, and hands back the clean image. */
export function PagePhotoButton({ label, onBlob, className = 'btn primary', allowSkip = true }: {
  label: string; onBlob: (b: Blob) => Promise<void> | void; className?: string; allowSkip?: boolean;
}) {
  const [file, setFile] = useState<File | null>(null);
  const done = async (b: Blob) => { await onBlob(b); setFile(null); };
  return (
    <>
      <label className={className}>
        <ImagePlus size={18} /> {label}
        <input type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) setFile(f); }} />
      </label>
      {file && <PagePhotoSheet file={file} onUse={done} onSkip={allowSkip ? done : undefined} onClose={() => setFile(null)} />}
    </>
  );
}

function localStorageGet(k: string): string | null {
  try { return typeof window === 'undefined' ? null : window.localStorage.getItem(k); } catch { return null; }
}
function localStorageSet(k: string, v: string) {
  try { window.localStorage.setItem(k, v); } catch { /* private mode */ }
}
