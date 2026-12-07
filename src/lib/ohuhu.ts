// How Ohuhu's alcohol marker codes (Honolulu / Oahu) work, so lighter / darker follow the brand's system
// before falling back to matching by color.
//
// A code is family letters + one series digit + a tone (light to dark): BV514 = family BV, series 5,
// tone 14; B015 = family B, series 0, tone 15. Colors in the same family and series blend easily, and
// running their tones in order makes a gradient. Blends (mine and the blending groups I import) are
// stored light to dark, so the colors next to one in a blend are its lighter and darker neighbors.
import { de00 } from './color';
import type { Indexed, Step } from './match';
import type { StashEntry } from './data';

export interface OhuhuCode { fam: string; series: number; tone: number }

/** Only Ohuhu alcohol markers share this code system (pencils and acrylics reuse codes for other colors). */
export const isOhuhuMarker = (e: Pick<StashEntry, 'brand' | 'medium'>) => e.brand === 'Ohuhu' && e.medium === 'alcohol_marker';

export function parseOhuhu(code: string | null | undefined): OhuhuCode | null {
  const m = /^([A-Z]{1,3})(\d)(\d{1,2})$/.exec((code ?? '').trim().toUpperCase());
  return m ? { fam: m[1], series: +m[2], tone: +m[3] } : null;
}

/** A blend as a list of codes / keys, light to dark (empty spots dropped). */
export interface BlendLine { name: string; spots: { key: string | null; code: string }[] }

export interface CodeSteps {
  lighter: Step | null;
  darker: Step | null;
  /** the same family + series that I have, light to dark (this color included) */
  series: StashEntry[];
  /** colors that sit with this one in my blends, most often first */
  mates: StashEntry[];
}

export function codeSteps(pool: Indexed[], self: StashEntry, blends: BlendLine[]): CodeSteps | null {
  if (!isOhuhuMarker(self)) return null;
  const me = parseOhuhu(self.code);
  const mine = pool.filter((x) => isOhuhuMarker(x.e) && x.e.key !== self.key);
  const byKey = new Map(mine.map((x) => [x.e.key, x]));
  const byCode = new Map(mine.map((x) => [x.e.code.toUpperCase(), x]));
  const selfLab = pool.find((x) => x.e.key === self.key)?.lab;
  const step = (x: Indexed | undefined): Step | null => (x ? { e: x.e, de: selfLab ? de00(selfLab, x.lab) : 0 } : null);
  const find = (s: { key: string | null; code: string }) => (s.key && byKey.get(s.key)) || byCode.get(s.code.toUpperCase());
  const isSelf = (s: { key: string | null; code: string }) => s.key === self.key || s.code.toUpperCase() === self.code.toUpperCase();

  // 1. the same series: the nearest tone each way
  const series: Indexed[] = [];
  if (me) for (const x of mine) { const c = parseOhuhu(x.e.code); if (c && c.fam === me.fam && c.series === me.series) series.push(x); }
  const tone = (x: Indexed) => parseOhuhu(x.e.code)!.tone;
  series.sort((a, b) => tone(a) - tone(b));
  const lighterS = me ? series.filter((x) => tone(x) < me.tone).pop() : undefined;
  const darkerS = me ? series.find((x) => tone(x) > me.tone) : undefined;

  // 2. my blends: the spot right before (lighter) and after (darker) this color, and everything blended with it
  const before = new Map<string, number>(), after = new Map<string, number>(), with_ = new Map<string, number>();
  const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
  for (const b of blends) {
    const i = b.spots.findIndex(isSelf);
    if (i < 0) continue;
    b.spots.forEach((s, j) => {
      const x = j !== i && find(s);
      if (!x) return;
      bump(with_, x.e.key);
      if (j === i - 1) bump(before, x.e.key);
      if (j === i + 1) bump(after, x.e.key);
    });
  }
  const top = (m: Map<string, number>) => [...m].sort((a, b) => b[1] - a[1])[0]?.[0];

  const mates = [...with_].sort((a, b) => b[1] - a[1]).map(([k]) => byKey.get(k)!.e);
  const selfEntry = me ? [self] : [];
  const ordered = me ? [...series.filter((x) => tone(x) < me.tone).map((x) => x.e), ...selfEntry, ...series.filter((x) => tone(x) > me.tone).map((x) => x.e)] : [];
  return {
    lighter: step(lighterS ?? byKey.get(top(before) ?? '')),
    darker: step(darkerS ?? byKey.get(top(after) ?? '')),
    series: ordered.length > 1 ? ordered : [],
    mates: mates.filter((e) => !ordered.includes(e)).slice(0, 10),
  };
}
