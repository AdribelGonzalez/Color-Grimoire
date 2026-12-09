// Color-theory palette generator in OKLCH (perceptual lightness / chroma / hue).
import { hexToRgb, rgbToHex } from './color';

type Oklch = [number, number, number]; // L 0..1, C 0..~0.37, h degrees

const toLin = (c: number) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const fromLin = (c: number) => 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

export function hexToOklch(hex: string): Oklch {
  const [r, g, b] = hexToRgb(hex).map(toLin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [L, Math.hypot(A, B), ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360];
}

function oklchToRgbRaw([L, C, h]: Oklch): number[] {
  const A = C * Math.cos((h * Math.PI) / 180), B = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

/** OKLCH → hex, lowering chroma until the color fits on screen (keeps hue + lightness). */
export function oklchToHex([L, C, h]: Oklch): string {
  let c = C;
  for (let i = 0; i < 30; i++) {
    const rgb = oklchToRgbRaw([L, c, h]);
    if (rgb.every((v) => v >= -0.0005 && v <= 1.0005)) return rgbToHex(rgb.map(fromLin));
    c *= 0.9;
  }
  return rgbToHex(oklchToRgbRaw([L, 0, h]).map(fromLin));
}

export const VIBES = {
  pastel: { label: 'Light / pastel', L: [0.86, 0.95], C: [0.035, 0.085] },
  muted: { label: 'Muted', L: [0.52, 0.78], C: [0.025, 0.065] },
  middling: { label: 'Middling', L: [0.58, 0.78], C: [0.075, 0.125] },
  vivid: { label: 'Vivid', L: [0.6, 0.8], C: [0.15, 0.24] },
  deep: { label: 'Deep', L: [0.36, 0.52], C: [0.1, 0.17] },
  dark: { label: 'Dark', L: [0.2, 0.36], C: [0.03, 0.08] },
} as const;
export type Vibe = keyof typeof VIBES;

export const HARMONIES = {
  analogous: { label: 'Analogous', offsets: [0, -30, 30, -60, 60] },
  complementary: { label: 'Complementary', offsets: [0, 180] },
  split: { label: 'Split complementary', offsets: [0, 150, 210] },
  triadic: { label: 'Triad', offsets: [0, 120, 240] },
  square: { label: 'Square', offsets: [0, 90, 180, 270] },
  mono: { label: 'Monochrome', offsets: [0] },
} as const;
export type Harmony = keyof typeof HARMONIES;

function rng(seed: number) {
  let s = seed % 2147483647 || 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** A random stream of its own for each slot of a roll, so one slot's color doesn't depend on the others. */
const slotRng = (seed: number, i: number) => {
  const r = rng((((Math.imul(seed + 1, 2654435761) ^ Math.imul(i + 1, 40503)) >>> 0) % 2147483646) + 1);
  r(); r(); // let nearby seeds drift apart
  return r;
};

/**
 * Fills the open slots of a palette (null) and keeps the locked ones. Hues follow the harmony around the
 * first slot, the main color (locked, or a random hue); each open slot depends only on its position, so
 * locking a color doesn't reshuffle the rest. Lightness runs light → dark along the palette, within the
 * vibe's range, so there are lights and darks to shade with.
 */
export function generateSlots({ slots, harmony, vibe, seed }: { slots: (string | null)[]; harmony: Harmony; vibe: Vibe; seed: number }): string[] {
  const v = VIBES[vibe], n = slots.length;
  const baseHue = slots[0] ? hexToOklch(slots[0])[2] : rng(seed)() * 360;
  const offsets = HARMONIES[harmony].offsets;
  return slots.map((hex, i) => {
    if (hex) return hex;
    const rand = slotRng(seed, i);
    const jitter = i ? (rand() - 0.5) * (harmony === 'mono' ? 8 : 16) : 0;
    const h = (baseHue + offsets[i % offsets.length] + jitter + 360) % 360;
    const t = n === 1 ? rand() : (i + rand() * 0.6) / (n - 1 + 0.6);
    const L = v.L[1] - t * (v.L[1] - v.L[0]);
    const C = v.C[0] + rand() * (v.C[1] - v.C[0]);
    return oklchToHex([L, C, h]);
  });
}
