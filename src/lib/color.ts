// Color math: hex/rgb/hsv/lab conversions, CIEDE2000, match levels, color families.

export type RGB = [number, number, number];
export type Lab = [number, number, number];

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export const isHex = (h: string | null | undefined): h is string => !!h && /^#[0-9a-f]{6}$/i.test(h);

export function normalizeHex(input: string): string | null {
  let s = input.trim().replace(/^#/, '').toLowerCase();
  if (/^[0-9a-f]{3}$/.test(s)) s = s.split('').map((c) => c + c).join('');
  return /^[0-9a-f]{6}$/.test(s) ? '#' + s : null;
}

export const hexToRgb = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;
export const rgbToHex = (rgb: number[]) =>
  '#' + rgb.map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('');

export function rgbToLab(rgb: RGB): Lab {
  const lin = (c: number) => {
    c /= 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  const [r, g, b] = rgb.map(lin);
  const X = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047;
  const Y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
  const Z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883;
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116);
  return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))];
}

export const hexToLab = (h: string) => rgbToLab(hexToRgb(h));

export function de00([L1, a1, b1]: Lab, [L2, a2, b2]: Lab): number {
  const rad = Math.PI / 180, deg = 180 / Math.PI;
  const C1 = Math.hypot(a1, b1), C2 = Math.hypot(a2, b2), Cb = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Cb ** 7 / (Cb ** 7 + 25 ** 7)));
  const a1p = (1 + G) * a1, a2p = (1 + G) * a2;
  const C1p = Math.hypot(a1p, b1), C2p = Math.hypot(a2p, b2);
  const h1p = C1p ? (Math.atan2(b1, a1p) * deg + 360) % 360 : 0;
  const h2p = C2p ? (Math.atan2(b2, a2p) * deg + 360) % 360 : 0;
  const dL = L2 - L1, dC = C2p - C1p;
  let dh = 0;
  if (C1p * C2p) {
    dh = h2p - h1p;
    if (dh > 180) dh -= 360;
    else if (dh < -180) dh += 360;
  }
  const dH = 2 * Math.sqrt(C1p * C2p) * Math.sin((dh * rad) / 2);
  const Lb = (L1 + L2) / 2, Cbp = (C1p + C2p) / 2;
  let hb = h1p + h2p;
  if (C1p * C2p) {
    hb = (h1p + h2p) / 2;
    if (Math.abs(h1p - h2p) > 180) hb += hb < 180 ? 180 : -180;
  }
  const T = 1 - 0.17 * Math.cos((hb - 30) * rad) + 0.24 * Math.cos(2 * hb * rad) +
    0.32 * Math.cos((3 * hb + 6) * rad) - 0.2 * Math.cos((4 * hb - 63) * rad);
  const SL = 1 + (0.015 * (Lb - 50) ** 2) / Math.sqrt(20 + (Lb - 50) ** 2);
  const SC = 1 + 0.045 * Cbp, SH = 1 + 0.015 * Cbp * T;
  const RT = -2 * Math.sin(2 * 30 * Math.exp(-(((hb - 275) / 25) ** 2)) * rad) * Math.sqrt(Cbp ** 7 / (Cbp ** 7 + 25 ** 7));
  return Math.sqrt((dL / SL) ** 2 + (dC / SC) ** 2 + (dH / SH) ** 2 + RT * (dC / SC) * (dH / SH));
}

export const LEVELS: [number, string, string][] = [
  [2.5, 'twin', 'Twin'],
  [5, 'vclose', 'Very close'],
  [8, 'close', 'Close'],
  [12, 'near', 'Near'],
  [Infinity, 'far', 'Stand-in'],
];
export const level = (de: number) => LEVELS.find((l) => Math.round(de * 10) / 10 < l[0])!;

// HSV <-> RGB for the visual editor
export function rgbToHsv([r, g, b]: RGB): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
  }
  return [h, max ? d / max : 0, max];
}
export function hsvToRgb(h: number, s: number, v: number): RGB {
  const c = v * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = v - c;
  const [r, g, b] =
    h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

export const FAMILIES = [
  ['reds', 'Reds'], ['pinks', 'Pinks'], ['oranges', 'Oranges'], ['yellows', 'Yellows'], ['greens', 'Greens'],
  ['blues', 'Blues'], ['purples', 'Purples'], ['browns', 'Browns & Neutrals'], ['grays', 'Grays & Blacks'],
  ['whites', 'Whites'], ['metallics', 'Metallics'],
] as const;
export type Family = (typeof FAMILIES)[number][0];
export const familyLabel = (f: string | null | undefined) => FAMILIES.find((x) => x[0] === f)?.[1] ?? 'Unsorted';

// Same rules as scripts/build-seed.mjs so new colors land in the same buckets.
export function familyOf(hex: string | null | undefined): Family | null {
  if (!isHex(hex)) return null;
  const [r, g, b] = hexToRgb(hex).map((v) => v / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  if (s < 0.12 || d < 0.06) return l > 0.93 ? 'whites' : 'grays';
  if ((h < 45 || h >= 330) && l < 0.45 && s < 0.6) return 'browns';
  if (h >= 10 && h < 55 && (l < 0.5 || s < 0.45)) return 'browns';
  if (h >= 345 || h < 12) return l > 0.72 ? 'pinks' : 'reds';
  if (h < 40) return 'oranges';
  if (h < 68) return 'yellows';
  if (h < 170) return 'greens';
  if (h < 255) return 'blues';
  if (h < 300) return 'purples';
  return 'pinks';
}

export const isDark = (hex: string) => hexToLab(hex)[0] < 52;

// Multiply-blend ink over a paper tint (used by the Paper Simulator)
export function multiply(ink: string, paper: string): string {
  const a = hexToRgb(ink), b = hexToRgb(paper);
  return rgbToHex(a.map((v, i) => (v * b[i]) / 255));
}
export function desaturate(hex: string, amt: number): string {
  const [h, s, v] = rgbToHsv(hexToRgb(hex));
  return rgbToHex(hsvToRgb(h, s * (1 - amt), v));
}
export function mix(a: string, b: string, t: number): string {
  const x = hexToRgb(a), y = hexToRgb(b);
  return rgbToHex(x.map((v, i) => v + (y[i] - v) * t));
}
