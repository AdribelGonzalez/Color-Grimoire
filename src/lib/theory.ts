// Color theory picks for one color, chosen from the colors I have (a session's sets, or my supplies of
// the same kind). Everything is measured on each color's hex as it's used for matching: how it looks on
// paper when I've swatched it, else the brand's chart.
//
// The wheel is the painter's one (red, yellow and blue as primaries), so red sits across from green,
// blue from orange and yellow from purple, the way colorists use it. Screens use a red-green-blue wheel
// (red across from cyan), so each hue is converted first.
import { de00, hexToLab, hexToRgb, rgbToHsv } from './color';
import type { Indexed, Step } from './match';

/** [screen hue, painter's wheel hue]: red 0, orange 60, yellow 120, green 180, blue 240, purple 300. */
const WHEEL: [number, number][] = [[0, 0], [35, 60], [60, 120], [120, 180], [190, 215], [230, 240], [275, 300], [330, 340], [360, 360]];
function convert(x: number, from: 0 | 1): number {
  const to = from ? 0 : 1;
  x = ((x % 360) + 360) % 360;
  for (let k = 1; k < WHEEL.length; k++) {
    if (x <= WHEEL[k][from]) {
      const a = WHEEL[k - 1], b = WHEEL[k];
      return a[to] + ((x - a[from]) / (b[from] - a[from])) * (b[to] - a[to]);
    }
  }
  return x;
}
/** A hex's place on the painter's wheel, in degrees. */
export const wheelHue = (hex: string) => convert(rgbToHsv(hexToRgb(hex))[0], 0);
/** How far apart two wheel hues are (0–180°). */
const gap = (a: number, b: number) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };
const wrap = (h: number) => ((h % 360) + 360) % 360;

/** Below this chroma (CIELAB) a color is a gray, brown-gray or near-white: it has no real place on the wheel. */
export const GREY = 10;

export interface TheoryPick { id: string; label: string; step: Step | null }
export const THEORY_HINTS: [string, string][] = [
  ['Shadow', 'Darker and a little cooler. Real shadows lean toward violet (warm colors through red, cool ones through blue).'],
  ['Highlight', 'Lighter and a little warmer, like light falling on it: it leans toward yellow.'],
  ['Complement', 'Straight across the wheel. The strongest contrast: small touches make the color pop.'],
  ['Split complement', 'Either side of the complement. Contrast that is easier to balance.'],
  ['Analogous', 'Next door on the wheel. Calm, and blends smoothly with it.'],
  ['Triad', 'A third of the way round the wheel. Lively and balanced together.'],
];

/** `cost` adds a penalty to shadow / highlight candidates (e.g. a different undertone). */
export function theoryPicks(pool: Indexed[], hex: string, exclude?: string, cost?: (e: Indexed['e'], dir: -1 | 1) => number): { neutral: boolean; picks: TheoryPick[] } {
  const lab = hexToLab(hex), [L0, a0, b0] = lab, C0 = Math.hypot(a0, b0), h0 = wheelHue(hex);
  const neutral = C0 < GREY;
  const cands = pool
    .filter((x) => x.e.key !== exclude && x.e.hex)
    .map((x) => ({ x, L: x.lab[0], C: Math.hypot(x.lab[1], x.lab[2]), h: wheelHue(x.e.hex!) }));
  type C = (typeof cands)[number];
  const best = (score: (c: C) => number | null, skip?: string): Step | null => {
    let top: C | null = null, low = Infinity;
    for (const c of cands) {
      if (c.x.e.key === skip) continue;
      const v = score(c);
      if (v != null && v < low) { low = v; top = c; }
    }
    return top && { e: top.x.e, de: de00(lab, top.x.lab) };
  };

  // Shadow and highlight: a value step plus the painter's hue shift (shadows cooler, highlights warmer).
  const SHIFT = 15; // a gentle shift: enough to read as cooler / warmer, not a different color
  const shadowHue = h0 <= 120 ? h0 - Math.min(SHIFT, h0 + 90) : h0 <= 270 ? h0 + Math.min(SHIFT, 270 - h0) : h0 - Math.min(SHIFT, h0 - 270);
  const lightHue = h0 <= 120 ? h0 + Math.min(SHIFT, 120 - h0) : h0 < 300 ? h0 - Math.min(SHIFT, h0 - 120) : h0 + SHIFT;
  const step = (dir: -1 | 1) => {
    const hue = wrap(dir < 0 ? shadowHue : lightHue), want = L0 + dir * 18;
    return (c: C) => {
      if ((c.L - L0) * dir < 4) return null; // a visible step lighter / darker (the same step as Lighter / Darker)
      const hueCost = neutral ? c.C * 0.8 : c.C < GREY ? 22 : gap(c.h, hue);
      return hueCost + Math.abs(c.L - want) * 0.8 + Math.max(0, c.C - Math.max(C0, GREY)) * (dir < 0 ? 0.4 : 0.2) + (cost?.(c.x.e, dir) ?? 0);
    };
  };
  // A turn round the wheel: a real color (no grays) within 35° of the spot, about as light as this one.
  const turn = (deg: number) => {
    const hue = wrap(h0 + deg);
    return (c: C) => {
      if (c.C < Math.max(8, C0 * 0.3)) return null;
      const d = gap(c.h, hue);
      return d > 35 ? null : d + Math.abs(c.L - L0) * 0.35 + Math.abs(c.C - C0) * 0.1;
    };
  };
  const pair = (id: string, label: string, a: number, b: number): TheoryPick[] => {
    const one = best(turn(a)), two = best(turn(b), one?.e.key);
    return [{ id: id + '1', label, step: one }, { id: id + '2', label, step: two }];
  };

  const picks: TheoryPick[] = [
    { id: 'shadow', label: 'Shadow', step: best(step(-1)) },
    { id: 'highlight', label: 'Highlight', step: best(step(1)) },
  ];
  if (!neutral) {
    picks.push(
      { id: 'comp', label: 'Complement', step: best(turn(180)) },
      ...pair('split', 'Split complement', 150, 210),
      ...pair('ana', 'Analogous', -30, 30),
      ...pair('tri', 'Triad', 120, 240),
    );
  }
  return { neutral, picks };
}
