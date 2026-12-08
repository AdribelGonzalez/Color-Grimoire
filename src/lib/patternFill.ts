'use client';
// A pattern from my library as a fill: the whole page covered in the pattern (at its printed size, a page
// being 8.5 in across), and the fill renderer copies the area's pixels from it.
import type { FillSpec, LineArt, PatternLook } from './fill';
import { signedUrl } from './supabase';
import { patternArt } from './templates/draw';

const PAGE_PT = 612; // a letter page across, in the pattern's units (1/72 in)
const PIC_PT = 122; // a picture pattern repeats at the width of its box on a pattern card (square or wide, as cropped)

const cache = new Map<string, Promise<Uint8ClampedArray | null>>();

async function loadImg(src: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = src;
  await img.decode();
  return img;
}

async function texture(w: number, h: number, p: PatternLook): Promise<Uint8ClampedArray | null> {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, w, h);
  const px = (w / PAGE_PT) * p.scale; // pixels per pattern unit
  if (p.spec) {
    const W = w / px, H = h / px;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}" viewBox="0 0 ${W.toFixed(2)} ${H.toFixed(2)}">`
      + (p.spec.bg ? `<rect width="${W.toFixed(2)}" height="${H.toFixed(2)}" fill="${p.spec.bg.hex}"/>` : '')
      + patternArt(p.spec, W, H, false).replace(/<use href=/g, '<use xlink:href=') + '</svg>';
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    try { g.drawImage(await loadImg(url), 0, 0, w, h); } finally { URL.revokeObjectURL(url); }
  } else if (p.image_path) {
    const src = /^(https?:|blob:|data:|\/)/.test(p.image_path) ? p.image_path : await signedUrl(p.image_path);
    if (!src) return null;
    const img = await loadImg(src);
    const pat = g.createPattern(img, 'repeat');
    if (!pat) return null;
    const k = (PIC_PT * px) / img.naturalWidth; // the same both ways, so a wide picture stays wide
    pat.setTransform(new DOMMatrix().scale(k, k));
    g.fillStyle = pat;
    g.fillRect(0, 0, w, h);
  } else return null;
  return g.getImageData(0, 0, w, h).data;
}

/** The fills, each pattern one with its picture ready (one that can't be had falls back to its first color). */
export async function withTextures(art: LineArt, fills: FillSpec[]): Promise<FillSpec[]> {
  return Promise.all(fills.map(async (f) => {
    if (!f.pattern) return f;
    const k = `${art.w}x${art.h}|${JSON.stringify(f.pattern)}`;
    let t = cache.get(k);
    if (t) cache.delete(k); // keep the most recent last
    else t = texture(art.w, art.h, f.pattern).catch(() => null);
    cache.set(k, t);
    while (cache.size > 6) cache.delete(cache.keys().next().value!); // each is a full page of pixels
    return { ...f, tex: await t };
  }));
}
