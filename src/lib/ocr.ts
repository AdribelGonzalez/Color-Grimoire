'use client';
// Read marker codes off a palette screenshot (e.g. a TikTok "markers I used" card) with on-device OCR.
import type { StashEntry } from './data';

export interface CodeHit { entry: StashEntry; text: string }

// OCR often swaps O↔0, I↔1, S↔5 inside codes; try the raw word, then a "digits" version of the number part.
function variants(word: string): string[] {
  const w = word.toUpperCase().replace(/[^A-Z0-9.]/g, '').replace(/\.$/, '');
  if (!w) return [];
  const out = new Set([w]);
  const m = w.match(/^([A-Z]+?)([0-9OIlSZB.]+)$/i);
  if (m) out.add(m[1] + m[2].replace(/O/g, '0').replace(/[IL]/g, '1').replace(/S/g, '5').replace(/Z/g, '2').replace(/B/g, '8'));
  // a letter prefix read with a stray O at the start of the digits, e.g. "RO14" → "R014"
  const n = w.match(/^([A-Z]{1,3})O(\d+)$/);
  if (n) out.add(`${n[1]}0${n[2]}`);
  return [...out];
}

/** OCR sometimes adds one stray character (BG05 → "BGO05"). Try dropping one digit-part character; accept only a unique match. */
function oneOff(word: string, byCode: Map<string, StashEntry>): StashEntry | undefined {
  const m = word.toUpperCase().replace(/[^A-Z0-9.]/g, '').match(/^([A-Z]{1,4}?)([0-9OIS.]{2,6})$/);
  if (!m) return undefined;
  const digits = m[2].replace(/O/g, '0').replace(/I/g, '1').replace(/S/g, '5');
  const hits = new Set<StashEntry>();
  for (let i = 0; i < digits.length; i++) {
    const e = byCode.get(m[1] + digits.slice(0, i) + digits.slice(i + 1));
    if (e) hits.add(e);
  }
  return hits.size === 1 ? [...hits][0] : undefined;
}

export async function readCodes(image: Blob | string, candidates: StashEntry[], onProgress?: (p: number) => void) {
  const { createWorker } = await import('tesseract.js');
  const base = `${window.location.origin}/tesseract`;
  const worker = await createWorker('eng', 1, {
    workerPath: `${base}/worker.min.js`,
    corePath: base,
    langPath: base,
    logger: (m: { status: string; progress: number }) => { if (m.status === 'recognizing text') onProgress?.(m.progress); },
  });
  try {
    const { data } = await worker.recognize(image);
    const byCode = new Map<string, StashEntry>();
    // earlier entries win (the caller orders candidates by preferred set)
    for (const e of candidates) {
      for (const k of [e.code, e.altCode]) {
        const key = k?.toUpperCase();
        if (key && !byCode.has(key)) byCode.set(key, e);
      }
    }
    const hits: CodeHit[] = [];
    const seen = new Set<string>();
    const unknown: string[] = [];
    const words = (data.words ?? []) as { text: string; confidence: number }[];
    for (const w of words) {
      const text = w.text.trim();
      let found: StashEntry | undefined;
      for (const v of variants(text)) { found = byCode.get(v); if (found) break; }
      if (!found) found = oneOff(text, byCode);
      if (found) {
        if (!seen.has(found.key)) { seen.add(found.key); hits.push({ entry: found, text }); }
      } else if (/^[A-Z]{1,4}\d{1,4}$/i.test(text.replace(/[^A-Za-z0-9]/g, ''))) {
        unknown.push(text);
      }
    }
    return { hits, unknown: [...new Set(unknown)] };
  } finally {
    await worker.terminate();
  }
}
