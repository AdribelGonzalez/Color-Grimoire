'use client';
// What the Blends and Patterns pages draw from: every marker in my stash, the sets I own
// (for "I'm coloring with"), and my palettes. Plus the color math the libraries share:
// closest marker, a marker that sits between two others, and which set or palette a list fits.
import { useEffect, useState } from 'react';
import { hexToLab, isHex, type Lab } from '@/lib/color';
import { lineLabel, loadStash, sortEntries, type Line } from '@/lib/data';
import { currentUserId, supabase } from '@/lib/supabase';

/** A color as a blend or pattern keeps it: which stash color it is (null for an exact color from a picture), plus code, hex and name. */
export interface LColor { key: string | null; code: string; hex: string; name: string }
export interface Marker extends LColor { key: string; lab: Lab; line: string | null; lines: string[]; brand: string }
/** A set I own, e.g. "Ohuhu Honolulu B 48 × Bobbie Goods", shown as "Bobbie Goods 48". `parts`: the sets a
 *  combined set is made of (a coloring session can use several at once, see combineSets). */
export interface MSet { id: string; name: string; short: string; brand: string; medium: string; keys: Set<string>; codes: Set<string>; list: Marker[]; parts?: MSet[] }
export interface LPalette { id: string; name: string; colors: LColor[] }
export interface Markers {
  pool: Marker[];
  byKey: Map<string, Marker>;
  sets: MSet[];
  palettes: LPalette[];
  /** "markers", or "supplies" when the stash has pencils, paints… too */
  what: string;
}

const MARKERS = new Set<string>(['alcohol_marker', 'acrylic_marker', 'washable_marker', 'permanent_marker', 'blender']);
const normCode = (s: string) => s.trim().toUpperCase();
/** Each stash color's brand, so a code only counts as the same marker within one brand. */
const brandOfKey = new Map<string, string>();

/** "Honolulu B 48 × Bobbie Goods" → "Bobbie Goods 48"; other names stay as they are. */
export function shortSetName(l: Pick<Line, 'name' | 'set_size'>): string {
  const m = l.name.split(/\s+[×x]\s+/);
  if (m.length < 2) return l.name;
  const size = l.set_size ?? +(m[0].match(/\b(\d{2,3})\b/)?.[1] ?? 0);
  return `${m.slice(1).join(' × ')}${size ? ' ' + size : ''}`.trim();
}

let cache: Promise<Markers> | null = null;
/** Loaded once per visit; pass fresh = true after the stash or palettes change. */
export function loadMarkers(fresh = false): Promise<Markers> {
  if (!cache || fresh) cache = build().catch((e) => { cache = null; throw e; });
  return cache;
}

async function build(): Promise<Markers> {
  const me = await currentUserId();
  const [{ entries, lines, owned }, pals] = await Promise.all([
    loadStash(),
    supabase().from('palettes').select('id, name, palette_colors(hex, label, position, source_key)').eq('user_id', me).order('updated_at', { ascending: false }),
  ]);
  const usable = entries.filter((e) => isHex(e.hex) && e.status !== 'wishlist' && e.status !== 'empty').sort(sortEntries);
  const all: Marker[] = usable.map((e) => ({ key: e.key, code: e.code || e.name, hex: e.hex!.toLowerCase(), name: e.name, lab: hexToLab(e.hex!), line: e.lineId, lines: e.lineIds ?? [], brand: e.brand }));
  const byKey = new Map(all.map((m) => [m.key, m]));
  // two sets of the same brand often share markers (Y55 is Y55 in both): "all my markers" lists each one once
  const seen = new Set<string>();
  const pool = all.filter((m) => { const k = m.brand + '|' + normCode(m.code); if (seen.has(k)) return false; seen.add(k); return true; });

  // the sets I own, each with the colors of it in my stash
  const lineById = new Map(lines.map((l) => [l.id, l]));
  const sets: MSet[] = owned
    .filter((o) => o.status !== 'wishlist' && lineById.has(o.line_id))
    .map((o) => {
      const l = lineById.get(o.line_id)!, list = all.filter((m) => m.lines.includes(o.line_id));
      return { id: o.line_id, name: lineLabel(l), short: shortSetName(l), brand: l.brands?.name ?? '', medium: l.medium, keys: new Set(list.map((m) => m.key)), codes: new Set(list.map((m) => normCode(m.code))), list };
    })
    .filter((s) => s.list.length >= 2)
    .sort((a, b) => a.name.localeCompare(b.name));
  // two sets with the same short name show their full names
  for (const s of sets) if (sets.filter((x) => x.short === s.short).length > 1) s.short = s.name;

  if (pals.error) throw new Error(pals.error.message);
  type PalRow = { id: string; name: string; palette_colors: { hex: string; label: string | null; position: number; source_key: string | null }[] };
  const palettes: LPalette[] = ((pals.data ?? []) as PalRow[]).map((p) => ({
    id: p.id,
    name: p.name,
    colors: [...p.palette_colors].sort((a, b) => a.position - b.position).filter((c) => isHex(c.hex)).map((c) => {
      const m = c.source_key ? byKey.get(c.source_key) : undefined;
      return { key: c.source_key, code: (c.label ?? m?.code ?? '').trim(), hex: (isHex(m?.hex) ? m!.hex! : c.hex).toLowerCase(), name: m?.name ?? '' };
    }),
  }));
  const what = usable.every((e) => MARKERS.has(e.medium)) ? 'markers' : 'supplies';
  return learnBrands({ pool, byKey, sets, palettes, what });
}
/** Remember each marker's brand (also for markers kept from last time, which didn't go through build). */
export function learnBrands(m: Markers): Markers {
  m.byKey.forEach((x) => brandOfKey.set(x.key, x.brand));
  return m;
}

// ------------------------------------------------------------------ color math (Lab distance, like the mockup's thresholds)
export const dE = (p: Lab, q: Lab) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
export const labOf = (c: { hex: string }) => hexToLab(c.hex);
export const plain = (c: LColor): LColor => ({ key: c.key, code: c.code, hex: c.hex, name: c.name });

/** The marker as one physical marker: its brand and code (the same in every set it comes in). */
const token = (c: LColor) => '#' + (brandOfKey.get(c.key ?? '') ?? '') + '|' + normCode(c.code);
/** What's already used, so it isn't suggested again (by stash color, and by marker). */
export const usedOf = (cols: (LColor | null)[]) => new Set(cols.filter((c): c is LColor => !!c).flatMap((c) => [c.key ?? '', token(c)]).filter(Boolean));
export function nearestMarker(L: Lab, skip: Set<string>, pool: Marker[]): { c: Marker | null; d: number } {
  let c: Marker | null = null, d = Infinity;
  for (const m of pool) if (!skip.has(m.key) && !skip.has(token(m))) { const x = dE(L, m.lab); if (x < d) { d = x; c = m; } }
  return { c, d };
}
export const closeness = (d: number) => (d < 4 ? 'spot on' : d < 9 ? 'very close' : d < 16 ? 'close' : 'your nearest');

/** One of my markers that sits between two neighbors, when the jump between them is big (ΔE 14 or more). */
export function between(a: LColor | null, b: LColor | null, used: Set<string>, pool: Marker[]): Marker | null {
  if (!a || !b) return null;
  const A = labOf(a), B = labOf(b), gap = dE(A, B);
  if (gap < 14) return null;
  const mid = A.map((v, k) => (v + B[k]) / 2) as Lab, { c, d } = nearestMarker(mid, used, pool);
  return c && d < gap * 0.38 && c.lab[0] >= Math.min(A[0], B[0]) - 3 && c.lab[0] <= Math.max(A[0], B[0]) + 3 ? c : null;
}

/** Is this color one of the set's markers? The same stash color, or the same code from the same brand (a typed-in code counts too). */
export function inSet(c: LColor, s: MSet): boolean {
  if (s.parts) return s.parts.some((p) => inSet(c, p));
  if (c.key && s.keys.has(c.key)) return true;
  if (!c.code || isHex(c.code) || !s.codes.has(normCode(c.code))) return false;
  const b = c.key ? brandOfKey.get(c.key) : undefined;
  return !b || !s.brand || b === s.brand;
}
/** Several sets used together, as one: a color counts as in it when any of them has it, and a missing color
 *  becomes my closest marker in any of them. One set stays itself. */
const combos = new Map<string, MSet>();
export function combineSets(parts: MSet[]): MSet | null {
  if (parts.length < 2) return parts[0] ?? null;
  const id = parts.map((p) => p.id).sort().join(',');
  const hit = combos.get(id);
  if (hit && hit.parts!.every((p, i) => p === parts[i])) return hit;
  const seen = new Set<string>(), list = parts.flatMap((p) => p.list).filter((m) => (seen.has(m.key) ? false : (seen.add(m.key), true)));
  const brands = [...new Set(parts.map((p) => p.brand))];
  const s: MSet = {
    id, parts, list,
    name: parts.map((p) => p.name).join(' + '),
    short: parts.map((p) => p.short).join(' + '),
    brand: brands.length === 1 ? brands[0] : '',
    medium: [...new Set(parts.map((p) => p.medium))].join(','),
    keys: new Set(list.map((m) => m.key)),
    codes: new Set(list.map((m) => normCode(m.code))),
  };
  combos.set(id, s);
  return s;
}
export const missingOf = (cols: (LColor | null)[], s: MSet) => cols.filter((c): c is LColor => !!c && !inSet(c, s));
/** The set every color comes from, if there is one. */
export const setOf = (cols: (LColor | null)[], sets: MSet[]) => (cols.some(Boolean) ? sets.find((s) => !missingOf(cols, s).length) ?? null : null);
const sameColor = (a: LColor, b: LColor) => (a.key && b.key && a.key === b.key) || (!!a.code && !isHex(a.code) && normCode(a.code) === normCode(b.code) && (brandOfKey.get(a.key ?? '') ?? '') === (brandOfKey.get(b.key ?? '') ?? ''));
/** The one palette that has every color, if any. */
export const palOf = (cols: (LColor | null)[], pals: LPalette[]) =>
  cols.some(Boolean) ? pals.find((p) => cols.every((c) => !c || p.colors.some((x) => sameColor(x, c)))) ?? null : null;
/** How many of my palettes these colors come from (for "mixes 2 palettes"). */
export const palCount = (cols: (LColor | null)[], pals: LPalette[]) =>
  new Set(cols.filter((c): c is LColor => !!c).map((c) => pals.find((p) => p.colors.some((x) => sameColor(x, c)))?.id).filter(Boolean)).size;

/** A set version: each color the set doesn't have becomes my closest marker in it. `was` says which color each one stands in for. */
export function swapToSet<T extends LColor | null>(cols: T[], s: MSet): { cols: (LColor | null)[]; was: Record<string, string> } {
  const used = usedOf(cols.filter((c): c is NonNullable<T> => !!c && inSet(c, s))), was: Record<string, string> = {};
  const out = cols.map((c) => {
    if (!c || inSet(c, s)) return c;
    const { c: n } = nearestMarker(labOf(c), used, s.list);
    if (!n) return c;
    used.add(n.key);
    used.add(token(n));
    was[n.key] = c.code || c.hex;
    return plain(n);
  });
  return { cols: out, was };
}

export function gradCss(cols: (LColor | null)[]) {
  const n = cols.length, st = cols.map((c, i) => c && `${c.hex} ${(n === 1 ? 0 : (i * 100) / (n - 1)).toFixed(1)}%`).filter(Boolean);
  return st.length > 1 ? `linear-gradient(90deg, ${st.join(', ')})` : st.length ? cols.find(Boolean)!.hex : '#fff';
}

// ------------------------------------------------------------------ "I'm coloring with": shared by both pages, remembered on this device
export interface ColoringWith { id: string; hide: boolean }
const CW = 'cg-coloring-with';
export function useColoringWith(): [ColoringWith, (p: Partial<ColoringWith>) => void] {
  const [cw, setCw] = useState<ColoringWith>({ id: 'all', hide: false });
  useEffect(() => {
    try { const v = JSON.parse(localStorage.getItem(CW) ?? 'null'); if (v && typeof v.id === 'string') setCw({ id: v.id, hide: !!v.hide }); } catch {}
  }, []);
  const set = (p: Partial<ColoringWith>) => setCw((o) => {
    const n = { ...o, ...p };
    try { localStorage.setItem(CW, JSON.stringify(n)); } catch {}
    return n;
  });
  return [cw, set];
}
/** Fewest missing colors first, for the print sheet's picker. */
export const bySetFirst = <T,>(list: T[], colsOf: (x: T) => (LColor | null)[], s: MSet | null) =>
  s ? [...list].sort((a, b) => missingOf(colsOf(a), s).length - missingOf(colsOf(b), s).length) : list;

/** Is this "the table isn't there yet" (its update hasn't been run in Supabase)? */
export const tableMissing = (msg: string) => /does not exist|could not find the table|schema cache/i.test(msg);
