// The painter's color wheel (red, yellow and blue as primaries) as 12 named spots, for the color wheel
// guide and the color theory section of a color's sheet. Spot 0 is red and each spot is 30° on from the
// last: the same wheel `theory.ts` measures on, so a color's spot here is the spot its picks are chosen from.
import { hexToLab, mix } from './color';
import { GREY, wheelHue } from './theory';

export type Kind = 'primary' | 'secondary' | 'tertiary';
export type Side = 'warm' | 'cool' | 'between';
export interface Spot {
  key: string;
  name: string;
  /** a clear, middle-value version of the hue, for drawing the wheel */
  hex: string;
  kind: Kind;
  side: Side;
  /** what it's mixed from (secondaries and tertiaries) */
  from?: [string, string];
  /** the letters Ohuhu / Copic-style marker codes use for this part of the wheel */
  code: string;
}

export const SPOTS: Spot[] = [
  { key: 'R', name: 'Red', hex: '#e5525d', kind: 'primary', side: 'warm', code: 'R' },
  { key: 'RO', name: 'Red-orange', hex: '#ee7150', kind: 'tertiary', side: 'warm', from: ['red', 'orange'], code: 'YR' },
  { key: 'O', name: 'Orange', hex: '#f59a45', kind: 'secondary', side: 'warm', from: ['red', 'yellow'], code: 'YR' },
  { key: 'YO', name: 'Yellow-orange', hex: '#f8bc45', kind: 'tertiary', side: 'warm', from: ['yellow', 'orange'], code: 'YR' },
  { key: 'Y', name: 'Yellow', hex: '#f8da50', kind: 'primary', side: 'warm', code: 'Y' },
  { key: 'YG', name: 'Yellow-green', hex: '#b2d05a', kind: 'tertiary', side: 'between', from: ['yellow', 'green'], code: 'YG' },
  { key: 'G', name: 'Green', hex: '#5fba74', kind: 'secondary', side: 'cool', from: ['yellow', 'blue'], code: 'G' },
  { key: 'BG', name: 'Blue-green', hex: '#3cb0a5', kind: 'tertiary', side: 'cool', from: ['blue', 'green'], code: 'BG' },
  { key: 'B', name: 'Blue', hex: '#4a8dd6', kind: 'primary', side: 'cool', code: 'B' },
  { key: 'BV', name: 'Blue-violet', hex: '#6670cc', kind: 'tertiary', side: 'cool', from: ['blue', 'violet'], code: 'BV' },
  { key: 'V', name: 'Violet', hex: '#9563c6', kind: 'secondary', side: 'cool', from: ['red', 'blue'], code: 'V' },
  { key: 'RV', name: 'Red-violet', hex: '#d0569a', kind: 'tertiary', side: 'between', from: ['red', 'violet'], code: 'RV' },
];

export const spot = (i: number) => SPOTS[((Math.round(i) % 12) + 12) % 12];
/** The spot a wheel hue (degrees) falls in. */
export const spotAt = (hue: number) => Math.round((((hue % 360) + 360) % 360) / 30) % 12;
export const KINDS: Record<Kind, { label: string; short: string }> = {
  primary: { label: 'Primary', short: "Can't be mixed from other colors." },
  secondary: { label: 'Secondary', short: 'Two primaries mixed together.' },
  tertiary: { label: 'Tertiary', short: 'A primary mixed with the secondary next to it.' },
};
export const SIDES: Record<Side, string> = {
  warm: 'On the warm side of the wheel: sunny and lively, it comes forward on the page.',
  cool: 'On the cool side of the wheel: calm and shady, it steps back on the page.',
  between: 'Right on the border between warm and cool, so it leans whichever way its neighbors pull.',
};

export interface Place {
  /** painter's wheel hue in degrees */
  hue: number;
  spot: number;
  /** a gray, near-white or near-black: no real place on the wheel */
  neutral: boolean;
  L: number;
  C: number;
}
export function placeOf(hex: string): Place {
  const [L, a, b] = hexToLab(hex), C = Math.hypot(a, b), hue = wheelHue(hex);
  return { hue, spot: spotAt(hue), neutral: C < GREY, L, C };
}

/** How the color relates to its pure hue, in the words colorists use (tint, tone, shade). */
export function valueOf(p: Place): { word: 'tint' | 'tone' | 'shade' | 'pure'; text: string } {
  const brownish = p.spot <= 3 && p.L < 62 && p.C < 42; // reds and oranges that are dark and dull: browns
  if (p.L < 45) return { word: 'shade', text: brownish ? 'Dark and earthy: a shade. Browns are deep, dull oranges and reds.' : 'Dark and deep: a shade, like the hue with black added.' };
  if (brownish) return { word: 'tone', text: 'Soft and earthy: a tone. Browns are dull oranges and reds, so they sit here.' };
  if (p.L >= 70 && p.C < 45) return { word: 'tint', text: 'Light and soft: a tint, like the hue with white added.' };
  if (p.C < 25) return { word: 'tone', text: 'Dusty and calm: a tone, like the hue with gray added.' };
  return { word: 'pure', text: 'Strong and clear: close to the pure hue.' };
}

/** Tints (toward white), tones (toward gray) and shades (toward black) of a color, `n` steps each. */
export function ladder(hex: string, to: 'white' | 'gray' | 'black', n = 4): string[] {
  const end = to === 'white' ? '#ffffff' : to === 'gray' ? '#9a9a9a' : '#1f1b24';
  return Array.from({ length: n }, (_, i) => mix(hex, end, (i / n) * (to === 'black' ? 0.85 : 0.9)));
}
