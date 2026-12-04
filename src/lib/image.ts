'use client';
// Client-side image helpers: compression before upload, and k-means palette extraction.
import { rgbToHex, rgbToLab, type RGB } from './color';
import { encodePage, lossyBlob } from './pageimage';

export async function loadBitmap(file: Blob): Promise<ImageBitmap | HTMLImageElement> {
  if ('createImageBitmap' in window) {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
    } catch {
      /* fall through to <img> (older iOS) */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

const dims = (img: ImageBitmap | HTMLImageElement) =>
  'naturalWidth' in img ? [img.naturalWidth, img.naturalHeight] : [img.width, img.height];

/** Resize to max 1600px wide and encode WebP (JPEG fallback) at ~0.82. */
export async function compressImage(file: Blob, maxWidth = 1600, quality = 0.82): Promise<Blob> {
  return encode(await loadBitmap(file), (w) => maxWidth / w, quality);
}

/** Resize so the LONGEST side is at most maxSide (good for tall phone screenshots). */
export async function fitImage(file: Blob | ImageBitmap | HTMLImageElement, maxSide: number, quality = 0.8): Promise<Blob> {
  const img = file instanceof Blob ? await loadBitmap(file) : file;
  return encode(img, (w, h) => maxSide / Math.max(w, h), quality);
}

function drawScaled(img: ImageBitmap | HTMLImageElement, ratio: (w: number, h: number) => number): HTMLCanvasElement {
  const [w0, h0] = dims(img);
  const scale = Math.min(1, ratio(w0, h0));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w0 * scale);
  canvas.height = Math.round(h0 * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img as CanvasImageSource, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function encode(img: ImageBitmap | HTMLImageElement, ratio: (w: number, h: number) => number, quality: number): Promise<Blob> {
  return lossyBlob(drawScaled(img, ratio), quality);
}

/** A coloring page (photo, screenshot): max maxWidth wide, gray PNG when it's line art (see pageimage.ts). */
export async function compressPage(file: Blob, maxWidth = 2000): Promise<Blob> {
  return encodePage(drawScaled(await loadBitmap(file), (w) => maxWidth / w));
}

/** Main colors of an image (small downsample, background dropped). */
export async function imageColors(img: ImageBitmap | HTMLImageElement, k = 6): Promise<string[]> {
  const [w0, h0] = dims(img);
  const scale = Math.min(1, 200 / Math.max(w0, h0));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w0 * scale));
  c.height = Math.max(1, Math.round(h0 * scale));
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img as CanvasImageSource, 0, 0, c.width, c.height);
  return dominantColors(ctx.getImageData(0, 0, c.width, c.height).data, k);
}

/**
 * k-means++ in Lab space on a downsampled copy; returns hexes sorted by cluster size.
 * Screenshots usually have a big white/cream/black backdrop, so we cluster one extra
 * color and drop the largest cluster when it's a near-neutral that covers a lot of the image.
 */
export function dominantColors(data: Uint8ClampedArray, k = 5, iterations = 12, ignoreBackground = true): string[] {
  const res = clusterColors(data, ignoreBackground ? k + 1 : k, iterations);
  if (ignoreBackground && res.length > k) {
    const [first] = res;
    const lab = rgbToLab([1, 3, 5].map((i) => parseInt(first.hex.slice(i, i + 2), 16)) as RGB);
    const chroma = Math.hypot(lab[1], lab[2]);
    if (first.share > 0.3 && chroma < 12) return res.slice(1, k + 1).map((c) => c.hex);
  }
  return res.slice(0, k).map((c) => c.hex);
}

export function clusterColors(data: Uint8ClampedArray, k: number, iterations: number): { hex: string; share: number }[] {
  const pts: { rgb: RGB; lab: number[] }[] = [];
  const step = Math.max(1, Math.floor(data.length / 4 / 6000));
  for (let i = 0; i < data.length; i += 4 * step) {
    if (data[i + 3] < 128) continue;
    const rgb: RGB = [data[i], data[i + 1], data[i + 2]];
    pts.push({ rgb, lab: rgbToLab(rgb) });
  }
  if (!pts.length) return [];
  const total0 = pts.length;
  const dist = (a: number[], b: number[]) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  // deterministic k-means++ seeding
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const centers: number[][] = [pts[Math.floor(rand() * pts.length)].lab.slice()];
  while (centers.length < Math.min(k, pts.length)) {
    const d = pts.map((p) => Math.min(...centers.map((c) => dist(p.lab, c))));
    const total = d.reduce((a, b) => a + b, 0);
    let r = rand() * total, idx = 0;
    while (idx < d.length - 1 && (r -= d[idx]) > 0) idx++;
    centers.push(pts[idx].lab.slice());
  }
  let assign = new Array(pts.length).fill(0);
  for (let it = 0; it < iterations; it++) {
    assign = pts.map((p) => {
      let best = 0, bd = Infinity;
      centers.forEach((c, j) => {
        const dd = dist(p.lab, c);
        if (dd < bd) { bd = dd; best = j; }
      });
      return best;
    });
    centers.forEach((c, j) => {
      const members = pts.filter((_, i) => assign[i] === j);
      if (!members.length) return;
      for (let a = 0; a < 3; a++) c[a] = members.reduce((s, m) => s + m.lab[a], 0) / members.length;
    });
  }
  // Report the average RGB of each cluster (more faithful than converting Lab back)
  return centers
    .map((_, j) => {
      const m = pts.filter((_, i) => assign[i] === j);
      const avg = [0, 1, 2].map((a) => m.reduce((s, p) => s + p.rgb[a], 0) / (m.length || 1));
      return { hex: rgbToHex(avg), n: m.length };
    })
    .filter((c) => c.n > 0)
    .sort((a, b) => b.n - a.n)
    .map((c) => ({ hex: c.hex, share: c.n / total0 }));
}
