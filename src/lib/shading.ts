'use client';
// Shading for a color: a ramp of my own colors, lighter and darker, plus the color-theory highlight
// (lighter, a little warmer) and shadow (darker, a little cooler). The ramp is the Lighter / Darker a
// color's sheet shows, followed a few steps each way.
import type { StashEntry } from './data';
import { loadBlends } from './library/blends';
import { valueSteps, type Indexed, type Step } from './match';
import { codeSteps, type BlendLine } from './ohuhu';
import { theoryPicks } from './theory';
import { leanCost, toneCost, toneOf, type Tone } from './undertone';

/** My blends as code lists (loaded once a minute at most, shared by every color sheet). */
let blendCache: { at: number; p: Promise<BlendLine[]> } | null = null;
export function blendLines(): Promise<BlendLine[]> {
  if (!blendCache || Date.now() - blendCache.at > 60_000) {
    const p = loadBlends().then((bs) => bs.map((b) => ({ name: b.name, spots: b.colors.filter((c) => !!c).map((c) => ({ key: c!.key ?? null, code: c!.code })) })));
    p.catch(() => { blendCache = null; });
    blendCache = { at: Date.now(), p };
  }
  return blendCache.p;
}

export interface Shading {
  /** lightest first */
  lighter: StashEntry[];
  /** lightest first */
  darker: StashEntry[];
  highlight: StashEntry | null;
  shadow: StashEntry | null;
}

/**
 * pool: the colors to shade with (the same kind, ideally the same set); self: the color as a marker of mine,
 * or null when it's only a hex; prefer: wins a tie (the same marker in two sets); n: steps each way.
 */
export function shadingFor(pool: Indexed[], hex: string, self: StashEntry | null,
  ctx: { blends: BlendLine[]; edits: Map<string, Tone>; prefer?: (e: StashEntry) => boolean }, n = 2): Shading {
  const tone = self ? toneOf(self, ctx.edits) : null;
  const near = (e: StashEntry) => (tone ? toneCost(tone, toneOf(e, ctx.edits)) : 0);
  const stepFrom = (e: StashEntry | null, h: string): { lighter: Step | null; darker: Step | null } => {
    // Ohuhu markers follow the brand's code system and my blends first; anything else goes by color
    const coded = e ? codeSteps(pool, e, ctx.blends, near) : null;
    const byColor = valueSteps(pool, h, e?.key, ctx.prefer);
    return { lighter: coded?.lighter ?? byColor.lighter, darker: coded?.darker ?? byColor.darker };
  };
  const walk = (dir: 'lighter' | 'darker') => {
    const out: StashEntry[] = [], seen = new Set(self ? [self.key] : []);
    let e = self, h = hex;
    for (let k = 0; k < n; k++) {
      const s = stepFrom(e, h)[dir];
      if (!s?.e.hex || seen.has(s.e.key)) break;
      seen.add(s.e.key);
      out.push(s.e);
      e = s.e;
      h = s.e.hex;
    }
    return out;
  };
  const theory = theoryPicks(pool, hex, self?.key, tone ? (e, dir) => 2 * leanCost(tone, ctx.edits)(e, dir) : undefined);
  const pick = (id: string) => theory.picks.find((p) => p.id === id)?.step?.e ?? null;
  return { lighter: walk('lighter').reverse(), darker: walk('darker'), highlight: pick('highlight'), shadow: pick('shadow') };
}
