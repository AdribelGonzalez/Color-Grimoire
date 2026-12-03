// Turn marker codes / names (typed, pasted, read from a screenshot) into supplies from my stash.
// Understands new codes (Y06), old codes (Y040), "new/old" pairs (E44/E160) and color names (Goldenrod).
import { isHex } from './color';
import type { StashEntry } from './data';

export type CodeMode = 'auto' | 'new' | 'old';

export interface CodeHit {
  input: string;            // what was typed/read
  entry: StashEntry;        // the chosen interpretation
  via: 'new' | 'old' | 'name';
  alternatives: { entry: StashEntry; via: 'new' | 'old' | 'name' }[]; // other readings (e.g. other set's old code)
}

const norm = (s: string) => s.toUpperCase().replace(/[^A-Z0-9.]/g, '');
const normName = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export interface CodeIndex {
  byNew: Map<string, StashEntry[]>;
  byOld: Map<string, StashEntry[]>;
  byName: Map<string, StashEntry[]>;
  prefixes: { prefix: string; n: number }[];
  oldPrefixes: { prefix: string; n: number }[];
  all: StashEntry[];
}

/** entries should be ordered by preferred set first (the caller sorts by the set chooser). */
export function buildCodeIndex(entries: StashEntry[]): CodeIndex {
  const usable = entries.filter((e) => isHex(e.hex) && e.status !== 'wishlist');
  const add = (m: Map<string, StashEntry[]>, k: string | null | undefined, e: StashEntry) => {
    if (!k) return;
    if (!m.has(k)) m.set(k, []);
    const list = m.get(k)!;
    if (!list.some((x) => x.key === e.key)) list.push(e);
  };
  const byNew = new Map<string, StashEntry[]>(), byOld = new Map<string, StashEntry[]>(), byName = new Map<string, StashEntry[]>();
  for (const e of usable) {
    add(byNew, norm(e.code), e);
    for (const a of e.altCodes?.length ? e.altCodes : [e.altCode]) if (a) add(byOld, norm(a), e);
    if (e.name) add(byName, normName(e.name), e);
  }
  const count = (keys: Iterable<string>) => {
    const c = new Map<string, number>();
    for (const k of keys) { const p = k.match(/^[A-Z]+/)?.[0]; if (p) c.set(p, (c.get(p) ?? 0) + 1); }
    return [...c.entries()].map(([prefix, n]) => ({ prefix, n })).sort((a, b) => b.n - a.n || a.prefix.localeCompare(b.prefix));
  };
  return { byNew, byOld, byName, prefixes: count(byNew.keys()), oldPrefixes: count(byOld.keys()), all: usable };
}

/** Collapse entries that are the same color in different sets (Honolulu & Oahu share new codes). */
function uniqueByColor(list: StashEntry[]) {
  const seen = new Set<string>();
  return list.filter((e) => { const k = `${e.code}|${e.hex}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

export function resolveCode(idx: CodeIndex, raw: string, mode: CodeMode = 'auto'): CodeHit | null {
  const k = norm(raw);
  if (!k) return null;
  const asNew = mode !== 'old' ? idx.byNew.get(k) ?? [] : [];
  const asOld = mode !== 'new' ? idx.byOld.get(k) ?? [] : [];
  const readings = [
    ...asNew.map((entry) => ({ entry, via: 'new' as const })),
    ...asOld.map((entry) => ({ entry, via: 'old' as const })),
  ];
  // keep one reading per distinct color, preferring the first (preferred set, new before old)
  const seen = new Set<string>();
  const distinct = readings.filter((r) => { const c = `${r.entry.code}|${r.entry.hex}`; if (seen.has(c)) return false; seen.add(c); return true; });
  if (!distinct.length) return null;
  return { input: raw, entry: distinct[0].entry, via: distinct[0].via, alternatives: distinct.slice(1) };
}

export function resolveName(idx: CodeIndex, raw: string): CodeHit | null {
  const n = normName(raw);
  if (n.length < 3) return null;
  let list = idx.byName.get(n) ?? [];
  if (!list.length) {
    // starts-with / contains, for "Goldenrod" vs "Goldenrod Yellow" or OCR fragments
    const hits = [...idx.byName.entries()].filter(([name]) => name.startsWith(n) || (n.length >= 5 && name.includes(n)));
    list = hits.flatMap(([, l]) => l);
  }
  const u = uniqueByColor(list);
  if (!u.length) return null;
  return { input: raw, entry: u[0], via: 'name', alternatives: u.slice(1, 6).map((entry) => ({ entry, via: 'name' as const })) };
}

/** Codes that start with what's typed so far (for the keypad's live suggestions). */
export function suggest(idx: CodeIndex, typed: string, mode: CodeMode = 'auto', limit = 24): { code: string; entry: StashEntry; via: 'new' | 'old' }[] {
  const t = norm(typed);
  if (!t) return [];
  const out: { code: string; entry: StashEntry; via: 'new' | 'old' }[] = [];
  const push = (m: Map<string, StashEntry[]>, via: 'new' | 'old') => {
    for (const [code, list] of m) if (code.startsWith(t)) out.push({ code, entry: list[0], via });
  };
  if (mode !== 'old') push(idx.byNew, 'new');
  if (mode !== 'new') push(idx.byOld, 'old');
  const seen = new Set<string>();
  return out
    .sort((a, b) => a.code.length - b.code.length || a.code.localeCompare(b.code, undefined, { numeric: true }) || (a.via === 'new' ? -1 : 1))
    .filter((s) => { const k = `${s.via}|${s.code}`; if (seen.has(k)) return false; seen.add(k); return true; })
    .slice(0, limit);
}

/**
 * Parse free text: "Y040 Y070 YR4", "E44/E160, E46/E220", "Goldenrod, Apple Cider", OCR output…
 * Returns hits in reading order (duplicates of the same marker removed) plus words that didn't match.
 */
export function parseCodes(idx: CodeIndex, text: string, mode: CodeMode = 'auto'): { hits: CodeHit[]; unknown: string[] } {
  const hits: CodeHit[] = [];
  const unknown: string[] = [];
  const have = new Set<string>();
  const push = (h: CodeHit) => { if (!have.has(h.entry.key)) { have.add(h.entry.key); hits.push(h); } };
  // split into chunks on separators; inside a chunk, words may form a name ("Apple Cider")
  for (const chunk of text.split(/[\n,;|•·+()[\]]+/)) {
    const words = chunk.split(/[\s/]+/).map((w) => w.trim()).filter(Boolean);
    let i = 0;
    while (i < words.length) {
      const w = words[i];
      const code = /\d/.test(w) ? resolveCode(idx, w, mode) : null;
      if (code) { push(code); i++; continue; }
      // try the longest name starting here (up to 4 words)
      let matched = false;
      for (let len = Math.min(4, words.length - i); len >= 1 && !matched; len--) {
        const phrase = words.slice(i, i + len).join(' ');
        if (!/[a-z]/i.test(phrase) || /\d/.test(phrase)) continue;
        const exact = idx.byName.get(normName(phrase));
        if (exact?.length) {
          push({ input: phrase, entry: exact[0], via: 'name', alternatives: uniqueByColor(exact).slice(1).map((entry) => ({ entry, via: 'name' as const })) });
          i += len; matched = true;
        }
      }
      if (matched) continue;
      if (/^[A-Za-z]{1,4}\d[\d.]*$/.test(w.replace(/[^A-Za-z0-9.]/g, ''))) unknown.push(w);
      i++;
    }
  }
  return { hits, unknown: [...new Set(unknown)] };
}
