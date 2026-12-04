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
const balance = (rgb: number[], g: number[]) => rgbToHex(rgb.map((c, k) => toSrgb(Math.min(1, toLin(c) * g[k]))));

const labDist = (p: number[], q: number[]) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);

/**
 * Reads the photo: the paper is the biggest area (its color sets the white balance), and the swatch is the
 * biggest area that clearly isn't paper. Returns the white-balance gains and where to put the pin.
 */
function analyze(img: ImageData): { gains: [number, number, number]; pin: { x: number; y: number } | null } {
  const step = Math.max(1, Math.floor(Math.sqrt((img.width * img.height) / 30000)));
  const px: { x: number; y: number; rgb: RGB; lab: number[] }[] = [];
  for (let y = 0; y < img.height; y += step)
    for (let x = 0; x < img.width; x += step) {
      const i = (y * img.width + x) * 4;
      const rgb: RGB = [img.data[i], img.data[i + 1], img.data[i + 2]];
      px.push({ x, y, rgb, lab: rgbToLab(rgb) });
    }
  const flat = (list: typeof px) => {
    const d = new Uint8ClampedArray(list.length * 4);
    list.forEach((p, j) => { d.set(p.rgb, j * 4); d[j * 4 + 3] = 255; });
    return d;
  };
  // paper: the biggest bright cluster
  const groups = clusterColors(flat(px), 4, 10);
  const paperHex = groups.find((g) => rgbToLab(hexToRgb(g.hex))[0] > 45)?.hex ?? groups[0]?.hex ?? '#ffffff';
  const paper = hexToRgb(paperHex);
  const gains = paper.map((c) => Math.min(4, Math.max(0.6, 1 / Math.max(toLin(c), 0.01)))) as [number, number, number];
  // swatch: what's clearly not paper, skipping very dark bits (marker bodies, shadows)
  const pl = rgbToLab(paper);
  const ink = px.filter((p) => labDist(p.lab, pl) > 14 && !(p.lab[0] < 22 && Math.hypot(p.lab[1], p.lab[2]) < 12));
  if (ink.length < px.length * 0.004) return { gains, pin: null };
  const top = clusterColors(flat(ink), 3, 10)[0];
  if (!top) return { gains, pin: null };
  const tl = rgbToLab(hexToRgb(top.hex));
  const mine = ink.filter((p) => labDist(p.lab, tl) < 14);
  if (!mine.length) return { gains, pin: null };
  const med = (a: number[]) => a.sort((p, q) => p - q)[a.length >> 1];
  return { gains, pin: { x: (med(mine.map((p) => p.x)) / (img.width - 1)) * 100, y: (med(mine.map((p) => p.y)) / (img.height - 1)) * 100 } };
}

/** The color you see from a step back: average of the area around a point, leaving out the lightest
 *  and darkest fifth (paper texture, specks), so the mixed pixels blend into one color. */
function regionColor(img: ImageData, xPct: number, yPct: number, size: number): RGB {
  const r = Math.max(2, Math.round(Math.min(img.width, img.height) * size));
  const cx = Math.round((xPct / 100) * (img.width - 1)), cy = Math.round((yPct / 100) * (img.height - 1));
  const px: number[][] = [];
  for (let y = Math.max(0, cy - r); y <= Math.min(img.height - 1, cy + r); y++)
    for (let x = Math.max(0, cx - r); x <= Math.min(img.width - 1, cx + r); x++) {
      if ((x - cx) ** 2 + (y - cy) ** 2 > r * r) continue;
      const i = (y * img.width + x) * 4;
      px.push([toLin(img.data[i]), toLin(img.data[i + 1]), toLin(img.data[i + 2])]);
    }
  px.sort((p, q) => p[0] + p[1] + p[2] - (q[0] + q[1] + q[2]));
  const keep = px.slice(Math.floor(px.length * 0.2), Math.max(1, Math.ceil(px.length * 0.8)));
  return [0, 1, 2].map((k) => toSrgb(keep.reduce((t, p) => t + p[k], 0) / keep.length)) as RGB;
}

const SIZES = [['S', 0.008], ['M', 0.02], ['L', 0.045]] as const;

export function ColorMatch({ draft, current, onChange }: { draft: string | null; current: string | null; onChange: (hex: string) => void }) {
  const [suggest, setSuggest] = useState<string | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [pin, setPin] = useState<{ x: number; y: number; hex: string } | null>(null);
  const [size, setSize] = useState<number>(SIZES[1][1]);
  const imgRef = useRef<ImageData | null>(null);
  const gainsRef = useRef<[number, number, number]>([1, 1, 1]);
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo); }, [photo]);

  function clearPhoto() {
    setPhoto(null);
    setPin(null);
    imgRef.current = null;
  }
  function pick(x: number, y: number, sz = size) {
    if (!imgRef.current) return;
    const hex = balance(regionColor(imgRef.current, x, y, sz), gainsRef.current);
    setPin({ x, y, hex });
    setSuggest(hex);
    onChange(hex);
  }
  function onReady(img: ImageData) {
    imgRef.current = img;
    const a = analyze(img);
    gainsRef.current = a.gains;
    if (a.pin) pick(a.pin.x, a.pin.y);
  }

  return (
    <div className="grid gap-3">
      <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) { setPin(null); setPhoto(URL.createObjectURL(f)); } e.target.value = ''; }} />
      {photo ? (
        <div className="grid gap-2">
          <ImageSampler src={photo} onReady={onReady} onSample={(_h, x, y) => pick(x, y)} marks={pin ? [{ x: pin.x, y: pin.y, hex: pin.hex, label: '' }] : []} maxHeight="55dvh" />
          <div className="flex justify-center gap-2">
            {SIZES.map(([l, v]) => (
              <button key={l} type="button" className="filter" aria-pressed={size === v} onClick={() => { setSize(v); if (pin) pick(pin.x, pin.y, v); }}>{l}</button>
            ))}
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
      <ColorEditor value={draft} compareTo={current} onChange={onChange} rgb />
    </div>
  );
}
