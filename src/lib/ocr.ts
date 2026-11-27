'use client';
// On-device text reading (Tesseract) for a cropped, straightened part of a screenshot.
// Works well on clean printed text; handwriting is better served by "Read with Claude" or the keypad.

let workerPromise: Promise<import('tesseract.js').Worker> | null = null;

async function getWorker() {
  if (!workerPromise) {
    workerPromise = (async () => {
      const { createWorker } = await import('tesseract.js');
      const base = `${window.location.origin}/tesseract`;
      return createWorker('eng', 1, { workerPath: `${base}/worker.min.js`, corePath: base, langPath: base });
    })();
  }
  return workerPromise;
}

/** Enlarge, grayscale and stretch contrast so small/stylized text reads better. */
export function prepareForOcr(src: HTMLCanvasElement): HTMLCanvasElement {
  const scale = Math.min(4, Math.max(1, 1600 / src.width));
  const c = document.createElement('canvas');
  c.width = Math.round(src.width * scale);
  c.height = Math.round(src.height * scale);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, c.width, c.height);
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  let lo = 255, hi = 0;
  const lum = new Float32Array(d.length / 4);
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    lum[p] = l;
    if (l < lo) lo = l;
    if (l > hi) hi = l;
  }
  const range = Math.max(1, hi - lo);
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    const v = Math.round(((lum[p] - lo) / range) * 255);
    d[i] = d[i + 1] = d[i + 2] = v;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

export async function readText(canvas: HTMLCanvasElement): Promise<string> {
  const worker = await getWorker();
  const prepared = prepareForOcr(canvas);
  let best = '';
  // a block of text, then sparse text: keep whichever finds more code-like words
  for (const psm of ['6', '11']) {
    await worker.setParameters({ tessedit_pageseg_mode: psm as never, tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789./,- ' });
    const { data } = await worker.recognize(prepared);
    const score = (t: string) => (t.match(/[A-Za-z]{1,4}\s?\d/g) ?? []).length;
    if (score(data.text) > score(best)) best = data.text;
  }
  // common OCR slips inside codes: letter O for zero after letters, "Yo40" → "Y040"
  return best.replace(/\b([A-Za-z]{1,4})[oO](\d)/g, (_, p, d) => `${p}0${d}`);
}
