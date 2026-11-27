'use client';
// Paint-bucket fill for line art: find the white area under a tap (bounded by dark lines)
// and paint it. Fills are recomputed from the image + pin positions, so only pins are stored.
import { hexToRgb } from './color';

export interface LineArt { w: number; h: number; wall: Uint8Array } // wall[i] = 1 where there's a line
export interface FillSpec { x: number; y: number; hex: string } // x/y in % of the image

const MAX_SIDE = 1400; // work at a reduced size: fast on iPad, still smooth on screen

export async function loadLineArt(src: string, threshold = 170): Promise<LineArt> {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = src;
  await img.decode();
  const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale)), h = Math.max(1, Math.round(img.naturalHeight * scale));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  const wall = new Uint8Array(w * h);
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    wall[p] = lum < threshold ? 1 : 0;
  }
  return { w, h, wall };
}

/** Scanline flood fill from (sx, sy) over non-line pixels. Returns the region mask. */
export function regionAt(art: LineArt, xPct: number, yPct: number): Uint8Array | null {
  const { w, h, wall } = art;
  let sx = Math.min(w - 1, Math.max(0, Math.round((xPct / 100) * w)));
  let sy = Math.min(h - 1, Math.max(0, Math.round((yPct / 100) * h)));
  // tapped right on a line? step to the nearest open pixel
  if (wall[sy * w + sx]) {
    let found = false;
    for (let r = 1; r <= 8 && !found; r++) {
      for (let dy = -r; dy <= r && !found; dy++) for (let dx = -r; dx <= r && !found; dx++) {
        const x = sx + dx, y = sy + dy;
        if (x >= 0 && y >= 0 && x < w && y < h && !wall[y * w + x]) { sx = x; sy = y; found = true; }
      }
    }
    if (!found) return null;
  }
  const region = new Uint8Array(w * h);
  const stack = [sx, sy];
  while (stack.length) {
    const y = stack.pop()!, x0 = stack.pop()!;
    let x = x0;
    const row = y * w;
    while (x >= 0 && !wall[row + x] && !region[row + x]) x--;
    x++;
    let up = false, down = false;
    for (; x < w && !wall[row + x] && !region[row + x]; x++) {
      region[row + x] = 1;
      if (y > 0) {
        const o = (y - 1) * w + x, open = !wall[o] && !region[o];
        if (open && !up) { stack.push(x, y - 1); up = true; } else if (!open) up = false;
      }
      if (y < h - 1) {
        const o = (y + 1) * w + x, open = !wall[o] && !region[o];
        if (open && !down) { stack.push(x, y + 1); down = true; } else if (!open) down = false;
      }
    }
  }
  return region;
}

/** Paint all fills (later ones win) onto a transparent canvas the size of the line art. */
export function renderFills(art: LineArt, fills: FillSpec[], canvas?: HTMLCanvasElement): HTMLCanvasElement {
  const { w, h } = art;
  const c = canvas ?? document.createElement('canvas');
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const ctx = c.getContext('2d')!;
  const out = ctx.createImageData(w, h);
  const px = out.data;
  for (const f of fills) {
    const region = regionAt(art, f.x, f.y);
    if (!region) continue;
    const [r, g, b] = hexToRgb(f.hex);
    for (let p = 0; p < region.length; p++) {
      if (!region[p]) continue;
      // grow one pixel into the anti-aliased edge so no white halo shows next to the lines
      const i = p * 4;
      px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = 255;
      const x = p % w;
      for (const q of [p - 1, p + 1, p - w, p + w]) {
        if (q < 0 || q >= region.length || region[q] || (q % w !== x && Math.abs((q % w) - x) > 1)) continue;
        const j = q * 4;
        if (px[j + 3] === 0) { px[j] = r; px[j + 1] = g; px[j + 2] = b; px[j + 3] = 255; }
      }
    }
  }
  ctx.putImageData(out, 0, 0);
  return c;
}
