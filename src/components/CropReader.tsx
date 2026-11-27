'use client';
// Drag a box around the codes on a screenshot, straighten it, and read just that part.
import { useEffect, useRef, useState } from 'react';
import { RotateCcw, RotateCw, ScanText } from 'lucide-react';
import { parseCodes, type CodeHit, type CodeIndex, type CodeMode } from '@/lib/codes';
import { readText } from '@/lib/ocr';
import { Flower } from './Flower';

interface Box { x0: number; y0: number; x1: number; y1: number } // 0..1 of the displayed canvas

export function CropReader({ src, idx, mode, onAdd }: { src: string; idx: CodeIndex; mode: CodeMode; onAdd: (h: CodeHit) => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [angle, setAngle] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ hits: CodeHit[]; unknown: string[]; text: string } | null>(null);

  // draw the (rotated) screenshot
  useEffect(() => {
    const img = new Image();
    img.onload = () => { imgRef.current = img; draw(); };
    img.src = src;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);
  useEffect(() => { draw(); setBox(null); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [angle]);

  function draw() {
    const img = imgRef.current, c = canvasRef.current;
    if (!img || !c) return;
    const rad = (angle * Math.PI) / 180;
    const scale = Math.min(1, 1800 / Math.max(img.naturalWidth, img.naturalHeight));
    const w = img.naturalWidth * scale, h = img.naturalHeight * scale;
    const cw = Math.abs(w * Math.cos(rad)) + Math.abs(h * Math.sin(rad));
    const ch = Math.abs(w * Math.sin(rad)) + Math.abs(h * Math.cos(rad));
    c.width = Math.round(cw); c.height = Math.round(ch);
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.translate(c.width / 2, c.height / 2);
    ctx.rotate(rad);
    ctx.drawImage(img, -w / 2, -h / 2, w, h);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  const pos = (e: React.PointerEvent) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };

  async function read() {
    const c = canvasRef.current;
    if (!c) return;
    const b = box ?? { x0: 0, y0: 0, x1: 1, y1: 1 };
    const x = Math.round(Math.min(b.x0, b.x1) * c.width), y = Math.round(Math.min(b.y0, b.y1) * c.height);
    const w = Math.max(8, Math.round(Math.abs(b.x1 - b.x0) * c.width)), h = Math.max(8, Math.round(Math.abs(b.y1 - b.y0) * c.height));
    const crop = document.createElement('canvas');
    crop.width = w; crop.height = h;
    crop.getContext('2d')!.drawImage(c, x, y, w, h, 0, 0, w, h);
    setBusy(true);
    try {
      const text = await readText(crop);
      setResult({ ...parseCodes(idx, text, mode), text });
    } finally {
      setBusy(false);
    }
  }

  const sel = box && { left: `${Math.min(box.x0, box.x1) * 100}%`, top: `${Math.min(box.y0, box.y1) * 100}%`, width: `${Math.abs(box.x1 - box.x0) * 100}%`, height: `${Math.abs(box.y1 - box.y0) * 100}%` };

  return (
    <div className="grid gap-2">
      <p className="sub text-sm">Drag a box around the codes. If the writing is tilted, turn the picture until it’s level.</p>
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" className="btn small" onClick={() => setAngle((a) => a - 5)}><RotateCcw size={15} /> 5°</button>
        <button type="button" className="btn small" onClick={() => setAngle((a) => a + 5)}><RotateCw size={15} /> 5°</button>
        <button type="button" className="btn small" onClick={() => setAngle((a) => a + 90)}>Turn 90°</button>
        {angle !== 0 && <button type="button" className="btn small ghost" onClick={() => setAngle(0)}>Reset</button>}
        <span className="sub text-xs">{angle}°</span>
      </div>
      <div
        className="relative mx-auto touch-none select-none"
        style={{ width: 'fit-content', maxWidth: '100%' }}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); const p = pos(e); drag.current = p; setBox({ x0: p.x, y0: p.y, x1: p.x, y1: p.y }); }}
        onPointerMove={(e) => { if (!drag.current) return; const p = pos(e); setBox((b) => (b ? { ...b, x1: p.x, y1: p.y } : b)); }}
        onPointerUp={() => { drag.current = null; setBox((b) => (b && Math.abs(b.x1 - b.x0) * Math.abs(b.y1 - b.y0) < 0.0005 ? null : b)); }}
      >
        <canvas ref={canvasRef} className="block rounded-2xl" style={{ maxWidth: '100%', maxHeight: '60dvh', width: 'auto', border: '2.5px solid var(--ink)' }} />
        {sel && <span className="pointer-events-none absolute rounded-md" style={{ ...sel, border: '3px dashed #8f6fe8', background: 'rgba(143,111,232,.12)' }} />}
      </div>
      <button type="button" className="btn primary justify-self-start" disabled={busy} onClick={read}>
        <ScanText size={18} /> {busy ? 'Reading…' : box ? 'Read the box' : 'Read the whole picture'}
      </button>
      {result && (
        <div className="grid gap-2 rounded-2xl p-2" style={{ border: '2px dashed var(--ink)' }}>
          {result.hits.length ? (
            <>
              <div className="flex flex-wrap gap-1.5">
                {result.hits.map((h) => (
                  <span key={h.entry.key} className="flex items-center gap-1 rounded-full py-0.5 pr-2 pl-1 text-sm" style={{ border: '2px solid var(--ink)', background: 'var(--field)' }}>
                    <Flower hex={h.entry.hex} size={22} stroke={2} /><b>{h.entry.code}</b>{h.via !== 'new' && <span className="sub text-[11px]">← {h.input}</span>}
                  </span>
                ))}
              </div>
              <button type="button" className="btn primary justify-self-start" onClick={() => { result.hits.forEach(onAdd); setResult(null); }}>Add {result.hits.length}</button>
            </>
          ) : <p className="sub text-sm">No marker codes recognized in that area.</p>}
          {result.unknown.length > 0 && <p className="sub text-xs">Looked like codes but not in the chosen sets: {result.unknown.join(', ')}</p>}
          <details className="sub text-xs"><summary>What the reader saw</summary><pre className="whitespace-pre-wrap">{result.text || '(nothing)'}</pre></details>
        </div>
      )}
    </div>
  );
}
