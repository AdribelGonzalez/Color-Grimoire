'use client';
// Snap a swatch on white paper, get a suggested hex (white-balanced against the paper), then adjust it by eye.
import { useEffect, useRef, useState } from 'react';
import { Camera, X } from 'lucide-react';
import { clusterColors } from '@/lib/image';
import { hexToRgb, rgbToHex, rgbToLab, type RGB } from '@/lib/color';
import { ColorEditor } from './ColorEditor';
import { ImageSampler } from './ImageSampler';
import { Flower } from './Flower';

const toLin = (c: number) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
const toSrgb = (c: number) => 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);

/** Per-channel gains that turn the paper (the brightest tenth of the photo) into pure white. */
function paperGains(d: Uint8ClampedArray): [number, number, number] {
  const step = Math.max(1, Math.floor(d.length / 4 / 40000));
  const px: number[][] = [];
  for (let i = 0; i < d.length; i += 4 * step) px.push([toLin(d[i]), toLin(d[i + 1]), toLin(d[i + 2])]);
  px.sort((a, b) => b[0] + b[1] + b[2] - (a[0] + a[1] + a[2]));
  const top = px.slice(Math.floor(px.length * 0.02), Math.max(2, Math.floor(px.length * 0.12)));
  const w = [0, 1, 2].map((k) => top.reduce((s, p) => s + p[k], 0) / (top.length || 1));
  return w.map((v) => Math.min(4, Math.max(0.6, 1 / Math.max(v, 0.01)))) as [number, number, number];
}
const balance = (rgb: number[], g: number[]) => rgbToHex(rgb.map((c, k) => toSrgb(Math.min(1, toLin(c) * g[k]))));

/** A white-balanced copy of the middle of the photo (where the swatch usually is), for finding it. */
function balancedCenter(img: ImageData, g: number[]): Uint8ClampedArray {
  const lut = g.map((gk) => Array.from({ length: 256 }, (_, c) => Math.round(toSrgb(Math.min(1, toLin(c) * gk)))));
  const x0 = Math.floor(img.width * 0.2), x1 = Math.ceil(img.width * 0.8);
  const y0 = Math.floor(img.height * 0.2), y1 = Math.ceil(img.height * 0.8);
  const step = Math.max(1, Math.floor(Math.sqrt(((x1 - x0) * (y1 - y0)) / 20000)));
  const out: number[] = [];
  for (let y = y0; y < y1; y += step)
    for (let x = x0; x < x1; x += step) {
      const i = (y * img.width + x) * 4;
      out.push(lut[0][img.data[i]], lut[1][img.data[i + 1]], lut[2][img.data[i + 2]], 255);
    }
  return new Uint8ClampedArray(out);
}

/** The swatch: the most colorful sizable area that isn't paper, shadow or a marker body. */
function findSwatch(data: Uint8ClampedArray): string | null {
  let best: string | null = null, score = 0;
  for (const c of clusterColors(data, 6, 12)) {
    const [L, a, b] = rgbToLab(hexToRgb(c.hex));
    const chroma = Math.hypot(a, b);
    if (L > 90 && chroma < 8) continue; // paper
    if (c.share < 0.03) continue;
    const sc = c.share * (chroma + 4) * (L < 20 && chroma < 10 ? 0.2 : 1);
    if (sc > score) { score = sc; best = c.hex; }
  }
  return best;
}

/** Median color in a small square around a point, so paper texture and specks don't skew it. */
function regionColor(img: ImageData, xPct: number, yPct: number): RGB {
  const r = Math.max(2, Math.round(Math.min(img.width, img.height) * 0.012));
  const cx = Math.round((xPct / 100) * (img.width - 1)), cy = Math.round((yPct / 100) * (img.height - 1));
  const ch: number[][] = [[], [], []];
  for (let y = Math.max(0, cy - r); y <= Math.min(img.height - 1, cy + r); y++)
    for (let x = Math.max(0, cx - r); x <= Math.min(img.width - 1, cx + r); x++) {
      const i = (y * img.width + x) * 4;
      for (let k = 0; k < 3; k++) ch[k].push(img.data[i + k]);
    }
  return ch.map((a) => a.sort((p, q) => p - q)[a.length >> 1] ?? 0) as RGB;
}

export function ColorMatch({ draft, current, onChange }: { draft: string | null; current: string | null; onChange: (hex: string) => void }) {
  const [suggest, setSuggest] = useState<string | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const imgRef = useRef<ImageData | null>(null);
  const gainsRef = useRef<[number, number, number]>([1, 1, 1]);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo); }, [photo]);

  function clearPhoto() {
    setPhoto(null);
    imgRef.current = null;
  }
  function onReady(img: ImageData) {
    imgRef.current = img;
    const g = paperGains(img.data);
    gainsRef.current = g;
    const hex = findSwatch(balancedCenter(img, g));
    if (!hex) return;
    setSuggest(hex);
    onChange(hex);
  }
  function onTap(_hex: string, x: number, y: number) {
    if (!imgRef.current) return;
    const hex = balance(regionColor(imgRef.current, x, y), gainsRef.current);
    setSuggest(hex);
    onChange(hex);
  }

  return (
    <div className="grid gap-3">
      <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) setPhoto(URL.createObjectURL(f)); e.target.value = ''; }} />
      {photo ? (
        <div className="grid gap-2">
          <ImageSampler src={photo} onReady={onReady} onSample={onTap} maxHeight="55dvh" />
          <div className="flex justify-center gap-2">
            <button type="button" className="btn small" onClick={() => fileRef.current?.click()}><Camera size={16} /> Again</button>
            <button type="button" className="btn small ghost" aria-label="Remove photo" onClick={clearPhoto}><X size={16} /></button>
          </div>
        </div>
      ) : (
        <button type="button" className="btn justify-self-center" onClick={() => fileRef.current?.click()}><Camera size={18} /> Photo</button>
      )}
      {suggest && (
        <div className="flex items-center justify-center gap-2 text-sm">
          <Flower hex={suggest} size={26} stroke={2} />
          <span className="sub">{suggest}</span>
          {draft !== suggest && <button type="button" className="btn small ghost" onClick={() => onChange(suggest)}>Use</button>}
        </div>
      )}
      <ColorEditor value={draft} compareTo={current} onChange={onChange} />
    </div>
  );
}
