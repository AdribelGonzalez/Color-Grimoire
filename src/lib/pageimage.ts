'use client';
// Encoding coloring pages for storage. Black-and-white line art compresses far better as a
// 4-shade grayscale PNG (lossless, no blur around the lines) than as WebP/JPEG: about half the
// size of WebP and a third of the JPEG that Safari falls back to. Pages with color or real
// gray shading keep the photo encoding.

/** Lossy WebP, JPEG where the browser can't make WebP (Safari). */
export function lossyBlob(canvas: HTMLCanvasElement, quality = 0.82): Promise<Blob> {
  const get = (t: string) => new Promise<Blob | null>((r) => canvas.toBlob(r, t, quality));
  return get('image/webp')
    .then((b) => (b && b.type === 'image/webp' ? b : get('image/jpeg')))
    .then((b) => { if (!b) throw new Error('Could not encode the image'); return b; });
}

/** True when the page is black lines on white: no color, and few in-between grays (only line edges). */
function isLineArt(d: Uint8ClampedArray): boolean {
  let n = 0, colored = 0, mid = 0;
  const step = 4 * 7; // every 7th pixel is plenty
  for (let i = 0; i < d.length; i += step) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    n++;
    if (Math.max(r, g, b) - Math.min(r, g, b) > 28) colored++;
    const v = (r * 299 + g * 587 + b * 114) / 1000;
    if (v > 56 && v < 200) mid++;
  }
  return colored / n < 0.004 && mid / n < 0.15;
}

const CRC = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (u: Uint8Array) => { let c = 0xffffffff; for (let i = 0; i < u.length; i++) c = CRC[(c ^ u[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

/** 2-bit grayscale PNG (white, light, dark, black). Needs CompressionStream (Safari 16.4+). */
async function grayPng(img: ImageData): Promise<Blob> {
  const { width: w, height: h, data } = img;
  const stride = Math.ceil(w / 4);
  const raw = new Uint8Array((stride + 1) * h);
  let prev = new Uint8Array(stride);
  for (let y = 0; y < h; y++) {
    const row = new Uint8Array(stride);
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const v = Math.round((data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114) / 85);
      row[x >> 2] |= v << (6 - 2 * (x & 3));
    }
    const o = y * (stride + 1);
    raw[o] = 2; // "Up" filter: most rows repeat the one above
    for (let k = 0; k < stride; k++) raw[o + 1 + k] = (row[k] - prev[k]) & 255;
    prev = row;
  }
  const z = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  const chunk = (type: string, body: Uint8Array) => {
    const c = new Uint8Array(12 + body.length);
    const v = new DataView(c.buffer);
    v.setUint32(0, body.length);
    for (let i = 0; i < 4; i++) c[4 + i] = type.charCodeAt(i);
    c.set(body, 8);
    v.setUint32(8 + body.length, crc32(c.subarray(4, 8 + body.length)));
    return c;
  };
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, w); dv.setUint32(4, h);
  ihdr[8] = 2; // bit depth
  ihdr[9] = 0; // grayscale
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  return new Blob([sig, chunk('IHDR', ihdr), chunk('IDAT', z), chunk('IEND', new Uint8Array())], { type: 'image/png' });
}

/** Encode a coloring page for upload: small gray PNG for line art, WebP/JPEG otherwise (whichever is smaller). */
export async function encodePage(canvas: HTMLCanvasElement, quality = 0.82): Promise<Blob> {
  const lossy = await lossyBlob(canvas, quality);
  if (typeof CompressionStream === 'undefined') return lossy;
  try {
    const img = canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, canvas.width, canvas.height);
    if (!isLineArt(img.data)) return lossy;
    const png = await grayPng(img);
    return png.size < lossy.size ? png : lossy;
  } catch {
    return lossy;
  }
}

/** File extension for a stored image blob. */
export const extFor = (b: Blob) => (b.type === 'image/webp' ? 'webp' : b.type === 'image/png' ? 'png' : 'jpg');
