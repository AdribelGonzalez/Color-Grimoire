import { de00, hexToLab, isHex, type Lab } from './color';
import type { StashEntry } from './data';

export interface Indexed { e: StashEntry; lab: Lab }
export const indexEntries = (entries: StashEntry[]): Indexed[] =>
  entries.filter((e) => isHex(e.hex) && e.status !== 'wishlist' && e.status !== 'empty').map((e) => ({ e, lab: hexToLab(e.hex!) }));

export function nearest(index: Indexed[], hex: string, n = 3, filter?: (e: StashEntry) => boolean, exclude?: string) {
  const lab = hexToLab(hex);
  return index
    .filter((x) => x.e.key !== exclude && (!filter || filter(x.e)))
    .map((x) => ({ e: x.e, de: de00(lab, x.lab) }))
    .sort((a, b) => a.de - b.de)
    .slice(0, n);
}

export interface Step { e: StashEntry; de: number }
/** The next lighter and next darker color to this one, for going from highlight to shadow: the closest
 *  color that is a visible step lighter (or darker), keeping about the same hue when there is one. On a
 *  tie (the same marker in two sets) the one `prefer` likes wins. */
export function valueSteps(index: Indexed[], hex: string, exclude?: string, prefer?: (e: StashEntry) => boolean): { lighter: Step | null; darker: Step | null } {
  const lab = hexToLab(hex), [L, a, b] = lab;
  const STEP = 4, HUE = (35 * Math.PI) / 180, GREY = 12;
  const chroma = Math.hypot(a, b), hue = Math.atan2(b, a);
  const sameHue = (x: Indexed) => {
    if (chroma < GREY || Math.hypot(x.lab[1], x.lab[2]) < GREY) return true;
    const d = Math.abs(Math.atan2(x.lab[2], x.lab[1]) - hue);
    return Math.min(d, 2 * Math.PI - d) <= HUE;
  };
  const pick = (lighter: boolean): Step | null => {
    const side = index.filter((x) => x.e.key !== exclude && (lighter ? x.lab[0] - L : L - x.lab[0]) >= STEP);
    const near = side.filter(sameHue);
    const best = (near.length ? near : side)
      .map((x) => ({ e: x.e, de: de00(lab, x.lab) }))
      .sort((p, q) => p.de - q.de || (prefer ? +!prefer(p.e) - +!prefer(q.e) : 0));
    return best[0] ?? null;
  };
  return { lighter: pick(true), darker: pick(false) };
}

/** Best match per medium (so you see the closest marker AND the closest pencil). */
export function nearestByMedium(index: Indexed[], hex: string, perMedium = 2) {
  const media = [...new Set(index.map((x) => x.e.medium))];
  return media
    .map((m) => ({ medium: m, matches: nearest(index, hex, perMedium, (e) => e.medium === m) }))
    .filter((g) => g.matches.length)
    .sort((a, b) => a.matches[0].de - b.matches[0].de);
}
