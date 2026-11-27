'use client';
// Tap/drag on an image to sample colors. A magnifier loupe floats above the finger
// (or beside an Apple Pencil) so you can see exactly which pixel you're on; lifting samples it.
import { useEffect, useRef, useState } from 'react';
import { rgbToHex } from '@/lib/color';

export interface SamplerMark { x: number; y: number; hex: string; label?: string }

export function ImageSampler({
  src,
  onSample,
  onReady,
  marks = [],
  maxHeight = '68dvh',
}: {
  src: string;
  onSample: (hex: string, xPct: number, yPct: number) => void;
  onReady?: (data: ImageData) => void;
  marks?: SamplerMark[];
  maxHeight?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const loupeRef = useRef<HTMLCanvasElement>(null);
  const [loupe, setLoupe] = useState<{ x: number; y: number; px: number; py: number; hex: string; pen: boolean } | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setReady(false);
    setFailed(false);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const c = canvasRef.current!;
      const scale = Math.min(1, 2000 / img.naturalWidth);
      c.width = Math.round(img.naturalWidth * scale);
      c.height = Math.round(img.naturalHeight * scale);
      const ctx = c.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(img, 0, 0, c.width, c.height);
      setReady(true);
      try {
        onReady?.(ctx.getImageData(0, 0, c.width, c.height));
      } catch {
        setFailed(true);
      }
    };
    img.onerror = () => setFailed(true);
    img.src = src;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);

  const read = (clientX: number, clientY: number) => {
    const c = canvasRef.current!;
    const r = c.getBoundingClientRect();
    const xf = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
    const yf = Math.min(1, Math.max(0, (clientY - r.top) / r.height));
    const px = Math.min(c.width - 1, Math.floor(xf * c.width));
    const py = Math.min(c.height - 1, Math.floor(yf * c.height));
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    const x0 = Math.max(0, px - 1), y0 = Math.max(0, py - 1);
    const d = ctx.getImageData(x0, y0, Math.min(3, c.width - x0), Math.min(3, c.height - y0)).data;
    let rr = 0, gg = 0, bb = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) { rr += d[i]; gg += d[i + 1]; bb += d[i + 2]; n++; }
    return { xf, yf, px, py, hex: rgbToHex([rr / n, gg / n, bb / n]), rect: r };
  };

  const drawLoupe = (px: number, py: number) => {
    const l = loupeRef.current, c = canvasRef.current;
    if (!l || !c) return;
    const ctx = l.getContext('2d')!;
    const zoom = 8, size = l.width, src = size / zoom;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(c, px - src / 2, py - src / 2, src, src, 0, 0, size, size);
    ctx.strokeStyle = '#2f2734';
    ctx.lineWidth = 2;
    ctx.strokeRect(size / 2 - zoom / 2 - 1, size / 2 - zoom / 2 - 1, zoom + 2, zoom + 2);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1;
    ctx.strokeRect(size / 2 - zoom / 2 - 3, size / 2 - zoom / 2 - 3, zoom + 6, zoom + 6);
  };

  const update = (e: React.PointerEvent) => {
    const s = read(e.clientX, e.clientY);
    const pen = e.pointerType !== 'touch';
    setLoupe({ x: s.xf * s.rect.width, y: s.yf * s.rect.height, px: s.px, py: s.py, hex: s.hex, pen });
    requestAnimationFrame(() => drawLoupe(s.px, s.py));
  };

  return (
    <div className="grid gap-2">
      <div
        className="stage mx-auto"
        style={{ maxWidth: '100%', width: 'fit-content', touchAction: 'none', overflow: 'visible' }}
        onPointerDown={(e) => {
          if (!ready) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          update(e);
        }}
        onPointerMove={(e) => loupe && update(e)}
        onPointerUp={(e) => {
          if (!loupe) return;
          const s = read(e.clientX, e.clientY);
          setLoupe(null);
          onSample(s.hex, s.xf * 100, s.yf * 100);
        }}
        onPointerCancel={() => setLoupe(null)}
        onContextMenu={(e) => e.preventDefault()}
      >
        <canvas ref={canvasRef} style={{ maxHeight, width: 'auto', maxWidth: '100%', borderRadius: 15 }} />
        {marks.map((m, i) => (
          <span
            key={i}
            className="pointer-events-none absolute grid h-6 min-w-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full px-1 text-[11px] font-bold"
            style={{ left: `${m.x}%`, top: `${m.y}%`, background: m.hex, border: '2.5px solid #fff', boxShadow: '0 0 0 2px #2f2734', color: '#2f2734' }}
          >
            {m.label ?? i + 1}
          </span>
        ))}
        {loupe && (
          <div
            className="pointer-events-none absolute z-10 grid justify-items-center gap-1"
            style={{
              left: loupe.x,
              top: loupe.y,
              transform: loupe.pen ? 'translate(18px, -110%)' : 'translate(-50%, calc(-100% - 46px))',
            }}
          >
            <canvas ref={loupeRef} width={120} height={120} className="rounded-full" style={{ width: 120, height: 120, border: '4px solid #2f2734', background: '#fff' }} />
            <span className="rounded-full px-2 text-sm font-bold" style={{ background: loupe.hex, border: '2px solid #2f2734', color: '#2f2734', boxShadow: 'inset 0 0 0 2px #fff' }}>
              {loupe.hex}
            </span>
          </div>
        )}
      </div>
      {!ready && !failed && <p className="sub text-center">Loading image…</p>}
      {failed && <p className="note">This image couldn&apos;t be read for colors. Try uploading it again.</p>}
      <p className="sub text-center">Press and drag to aim the magnifier, then lift to pick the color.</p>
    </div>
  );
}
