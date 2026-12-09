'use client';
// Temperature (warm / cool / neutral) and undertone of a color. Blending, shadows and "darker" read
// better from these than from hex math. Ohuhu Honolulu colors start from their chart group (the
// brand family, e.g. "Dusty Purple Blues"); anything can be set by hand on the color page, shared
// like the chart color (update 031).
import { supabase } from '@/lib/supabase';
import type { StashEntry } from './data';

export const TEMPS = ['warm', 'cool', 'neutral'] as const;
export const UNDERTONES = ['yellow', 'red', 'violet', 'blue', 'green', 'grey'] as const;
export type Temp = (typeof TEMPS)[number];
export type Undertone = (typeof UNDERTONES)[number];
export interface Tone { temp: Temp | null; under: Undertone | null; set?: boolean }

/** A first guess per chart group: how the group leans. */
const GROUPS: Record<string, [Temp, Undertone]> = {
  'neutral greys': ['neutral', 'grey'], 'natural greys': ['neutral', 'grey'],
  'cool greys': ['cool', 'blue'], 'blue greys': ['cool', 'blue'], 'green greys': ['cool', 'green'],
  'warm greys': ['warm', 'red'], 'yellow greys': ['warm', 'yellow'], 'red greys': ['warm', 'red'],
  'purple greys': ['cool', 'violet'], 'yellow green greys': ['neutral', 'green'],
  'red browns': ['warm', 'red'], 'reds': ['warm', 'red'], 'pink reds': ['cool', 'blue'],
  'corals': ['warm', 'yellow'], 'fluorescent oranges': ['warm', 'yellow'], 'oranges': ['warm', 'yellow'],
  'fair skin': ['warm', 'yellow'], 'fair skins': ['warm', 'yellow'], 'skin tones / pastel blossoming': ['warm', 'yellow'],
  'pale pinks': ['cool', 'blue'], 'bright pinks': ['cool', 'blue'], 'dusty pinks': ['cool', 'grey'],
  'bright purple pinks': ['cool', 'blue'], 'dusty red purples': ['warm', 'red'], 'dusty pink purples': ['warm', 'red'],
  'purples': ['neutral', 'red'], 'dusty purples': ['neutral', 'grey'], 'cool purples': ['cool', 'blue'],
  'blue purples': ['cool', 'blue'], 'dusty purple blues': ['warm', 'violet'], 'bright purple blues': ['warm', 'violet'],
  'pure blues': ['neutral', 'blue'], 'dusty green blues': ['cool', 'green'], 'ice blues': ['cool', 'green'],
  'ice green blues': ['cool', 'green'], 'ice blue greens': ['cool', 'blue'], 'bright blue greens': ['cool', 'blue'],
  'dusty blue greens': ['cool', 'blue'], 'jade greens': ['cool', 'blue'], 'cool greens': ['cool', 'blue'],
  'greens': ['warm', 'yellow'], 'dusty yellow greens': ['warm', 'yellow'], 'yellow greens': ['warm', 'yellow'],
  'green yellows': ['cool', 'green'], 'fluorescent yellows': ['cool', 'green'], 'yellows': ['warm', 'yellow'],
  'dusty green yellow browns': ['neutral', 'green'], 'dusty yellow browns': ['warm', 'yellow'],
  'golden browns': ['warm', 'yellow'], 'yellow coppers': ['warm', 'yellow'], 'bright coppers': ['warm', 'red'],
  'tan browns': ['warm', 'red'], 'earth browns': ['neutral', 'grey'],
};
const norm = (s: string) => s.trim().toLowerCase().replace(/grays\b/g, 'greys');

/** Colors whose temperature / undertone was set by hand: catalog color id -> tone. Cached for a minute. */
let cache: { at: number; p: Promise<Map<string, Tone>> } | null = null;
export function loadToneEdits(fresh = false): Promise<Map<string, Tone>> {
  if (fresh || !cache || Date.now() - cache.at > 60_000) {
    const p = (async () => {
      const out = new Map<string, Tone>();
      const { data, error } = await supabase().from('catalog_colors').select('id, temperature, undertone').or('temperature.not.is.null,undertone.not.is.null');
      if (error) return out; // before update 031
      for (const r of (data ?? []) as { id: string; temperature: Temp | null; undertone: Undertone | null }[])
        out.set(r.id, { temp: r.temperature, under: r.undertone, set: true });
      return out;
    })();
    cache = { at: Date.now(), p };
  }
  return cache.p;
}

export function toneOf(e: Pick<StashEntry, 'catalogColorId' | 'brandFamily'>, edits: Map<string, Tone>): Tone {
  const g = e.brandFamily ? GROUPS[norm(e.brandFamily)] : undefined;
  const set = e.catalogColorId ? edits.get(e.catalogColorId) : undefined;
  return { temp: set?.temp ?? g?.[0] ?? null, under: set?.under ?? g?.[1] ?? null, set: !!set };
}

/** How badly two tones go together (0 = same lean). Unknowns cost nothing. */
export function toneCost(a: Tone, b: Tone): number {
  let c = 0;
  if (a.under && b.under && a.under !== b.under) c += a.under === 'grey' || b.under === 'grey' ? 3 : 6;
  if (a.temp && b.temp && a.temp !== b.temp) c += a.temp === 'neutral' || b.temp === 'neutral' ? 2 : 4;
  return c;
}

/** A penalty for shading picks that lean differently from a color of this tone. dir -1 = darker / shadow,
 *  1 = lighter / highlight: shadows may go cooler but not warmer, highlights warmer but not cooler. */
export function leanCost(tone: Tone, edits: Map<string, Tone>) {
  const rank = { cool: 0, neutral: 1, warm: 2 } as const;
  return (e: Pick<StashEntry, 'catalogColorId' | 'brandFamily'>, dir: -1 | 1 = -1) => {
    const t = toneOf(e, edits);
    let c = toneCost(tone, { ...t, temp: null });
    if (tone.temp && t.temp && t.temp !== tone.temp) c += (rank[t.temp] - rank[tone.temp]) * dir < 0 ? 4 : 1;
    return c;
  };
}

export async function saveTone(catalogColorId: string, t: { temp: Temp | null; under: Undertone | null }) {
  const { error } = await supabase().from('catalog_colors').update({ temperature: t.temp, undertone: t.under }).eq('id', catalogColorId);
  if (error) throw new Error(/column|schema cache/i.test(error.message) ? 'Run update 031 first' : error.message);
  cache = null;
}
