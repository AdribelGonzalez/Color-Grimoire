'use client';
// Black & white printing: pictures as gray copies, and any color left in a drawing as its gray.
const luma = (r: number, g: number, b: number) => Math.round(r * 0.299 + g * 0.587 + b * 0.114);
const grays = new Map<string, string>();
const loading = new Map<string, Promise<void>>();

async function makeGray(url: string): Promise<string> {
  const img = new Image();
  img.src = url;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = img.naturalWidth; c.height = img.naturalHeight;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0);
  const px = g.getImageData(0, 0, c.width, c.height), d = px.data;
  for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = luma(d[i], d[i + 1], d[i + 2]);
  g.putImageData(px, 0, 0);
  const out = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/png'));
  return out ? URL.createObjectURL(out) : url;
}
/** The gray copy of a local picture; undefined while it's being made (onReady fires when done). If it can't
 *  be made, the picture itself: the printer turns it gray. */
function grayUrl(url: string, onReady: () => void): string | undefined {
  if (grays.has(url)) return grays.get(url);
  if (!loading.has(url)) loading.set(url, makeGray(url).catch(() => url).then((u) => { grays.set(url, u); loading.delete(url); onReady(); }));
  return undefined;
}

/** A drawing with no color in it. ready: false while its pictures are still being turned gray. */
export function graySvg(svg: string, onReady: () => void): { svg: string; ready: boolean } {
  let ready = true;
  const out = svg
    .replace(/(="|:)#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})(?=["; ])/gi, (_m, a: string, r: string, g: string, b: string) => {
      const v = luma(parseInt(r, 16), parseInt(g, 16), parseInt(b, 16)).toString(16).padStart(2, '0');
      return `${a}#${v}${v}${v}`;
    })
    .replace(/(<image\b[^>]*?\bhref=")([^"]+)"/g, (m, a: string, url: string) => {
      const g = grayUrl(url, onReady);
      if (!g) { ready = false; return m; }
      return `${a}${g}"`;
    });
  return { svg: out, ready };
}
