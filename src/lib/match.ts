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

/** Best match per medium (so you see the closest marker AND the closest pencil). */
export function nearestByMedium(index: Indexed[], hex: string, perMedium = 2) {
  const media = [...new Set(index.map((x) => x.e.medium))];
  return media
    .map((m) => ({ medium: m, matches: nearest(index, hex, perMedium, (e) => e.medium === m) }))
    .filter((g) => g.matches.length)
    .sort((a, b) => a.matches[0].de - b.matches[0].de);
}
