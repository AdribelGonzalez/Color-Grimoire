'use client';
// My Color Catalog (update 045): palettes from my own PDFs, kept apart from my Palettes and never shared.
import { useSyncExternalStore } from 'react';
import { de00, hexToLab, isHex } from './color';
import { loadLineColors, loadLines, loadStash } from './data';
import { savePalette } from './palettes';
import { copyPicture } from './sharing';
import { currentUserId, fetchAll, supabase } from './supabase';

export interface CompanionCode { code: string; weak?: boolean }
export interface CompanionPalette {
  n: number;
  volume: number;
  collection: string | null;
  keywords: string[];
  names: string[];
  hexes: string[];
  exact: boolean;
  codes: Record<string, (CompanionCode | null)[]>;
  image_path: string | null;
}

/** The pencil brands with a Companion. `prefix`: what my catalog puts before the number (PC903). */
export const COMPANION_BRANDS = [
  { id: 'prismacolor', label: 'Prismacolor', brand: 'Prismacolor', line: /^premier/i, prefix: 'PC' },
  { id: 'polychromos', label: 'Polychromos', brand: 'Faber-Castell', line: /^polychromos/i, prefix: '' },
] as const;
export type CompanionBrand = (typeof COMPANION_BRANDS)[number]['id'];
const brandOf = (id: CompanionBrand) => COMPANION_BRANDS.find((b) => b.id === id)!;

export interface Pencil { code: string; name: string; hex: string | null }
/** A brand's pencils, and which of them I have (null: I haven't said, so nothing is marked). */
export interface BrandPencils { all: Map<string, Pencil>; have: Set<string> | null; /** from my own list, not from my sets */ listed: boolean }

/** I don't have this pencil. One my catalog doesn't know can't be told from my sets, so it isn't marked. */
export const lacks = (b: BrandPencils, code: string) => !!b.have && !b.have.has(code) && (b.listed || b.all.has(code));

// kept while the app is open, so coming back to the list lands where I left it
let palettes: CompanionPalette[] | null = null;
let pencils: Promise<Record<CompanionBrand, BrandPencils>> | null = null;
export const cachedCompanion = () => palettes;

export async function loadCompanion(): Promise<CompanionPalette[]> {
  if (palettes?.length) return palettes;
  palettes = await fetchAll<CompanionPalette>((from, to) =>
    supabase().from('companion_palettes').select('n, volume, collection, keywords, names, hexes, exact, codes, image_path').order('n').range(from, to));
  setHas(palettes.length > 0);
  return palettes;
}

export function loadPencils() {
  pencils ??= readPencils().catch((e) => { pencils = null; throw e; });
  return pencils;
}
async function readPencils(): Promise<Record<CompanionBrand, BrandPencils>> {
  const [lines, stash, have] = await Promise.all([
    loadLines(), loadStash(), supabase().from('companion_have').select('brand, codes'),
  ]);
  if (have.error) throw new Error(have.error.message);
  const listed = new Map((have.data as { brand: string; codes: string[] }[]).map((h) => [h.brand, new Set(h.codes)]));
  const out = {} as Record<CompanionBrand, BrandPencils>;
  await Promise.all(COMPANION_BRANDS.map(async (b) => {
    const strip = (c: string) => (b.prefix && c.startsWith(b.prefix) ? c.slice(b.prefix.length) : c);
    const colors = await loadLineColors(lines.filter((l) => l.brands?.name === b.brand && b.line.test(l.name)).map((l) => l.id));
    const all = new Map<string, Pencil>(colors.map((c) => [strip(c.code), { code: strip(c.code), name: c.name ?? '', hex: c.hex }]));
    const mine = stash.entries.filter((e) => e.brand === b.brand && b.line.test(e.line) && e.status !== 'wishlist' && e.status !== 'empty').map((e) => strip(e.code));
    out[b.id] = { all, have: listed.get(b.id) ?? (mine.length ? new Set(mine) : null), listed: listed.has(b.id) };
  }));
  return out;
}

/** The pencil I have that's closest to this color. */
export function closestPencil(b: BrandPencils, hex: string): Pencil | null {
  if (!isHex(hex)) return null;
  const lab = hexToLab(hex);
  let best: Pencil | null = null, d = Infinity;
  for (const p of b.all.values()) {
    if (!b.have?.has(p.code) || !isHex(p.hex)) continue;
    const x = de00(lab, hexToLab(p.hex));
    if (x < d) { d = x; best = p; }
  }
  return best;
}

/** I have every pencil this palette asks for. */
export const canMake = (p: CompanionPalette, brand: CompanionBrand, b: BrandPencils) => {
  const codes = (p.codes[brand] ?? []).filter((c) => c !== null);
  return codes.length > 0 && !!b.have && codes.every((c) => !lacks(b, c.code));
};

export function matchesSearch(p: CompanionPalette, query: string) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const text = [...p.keywords, ...p.names, p.collection ?? ''].join(' ').toLowerCase();
  const codes = Object.entries(p.codes).flatMap(([id, cs]) => {
    const pre = COMPANION_BRANDS.find((b) => b.id === id)?.prefix.toLowerCase() ?? '';
    return cs.flatMap((c) => (c ? [c.code, pre + c.code] : []));
  });
  return words.every((w) => (/^#?\d+$/.test(w) && +w.replace('#', '') === p.n) || codes.includes(w) || (!/\d/.test(w) && text.includes(w)));
}

const nameOf = (n: number) => `Color Catalog ${n}`;
/** The copy of this palette already in my Palettes, if any. */
export async function savedCopy(n: number): Promise<string | null> {
  const { data, error } = await supabase().from('palettes').select('id').eq('user_id', await currentUserId()).eq('name', nameOf(n)).limit(1);
  if (error) throw new Error(error.message);
  return (data?.[0] as { id: string } | undefined)?.id ?? null;
}

/** Copy one into my Palettes, kept to myself, with its own picture so deleting the copy leaves this one alone. */
export async function addToPalettes(p: CompanionPalette, brand: CompanionBrand): Promise<string> {
  const b = brandOf(brand);
  const source_image_path = await copyPicture(p.image_path, 'palettes', 'catalog');
  return savePalette(null, { name: nameOf(p.n), tags: p.keywords, notes: null, source_url: null, source_image_path, shared: false },
    p.hexes.map((hex, i) => {
      const c = p.codes[brand]?.[i];
      return { hex, label: c ? `${b.label} ${b.prefix}${c.code}` : null, source_key: null };
    }));
}

// ---- does this account have a Color Catalog? (its tab only shows if so) ----
const KEY = 'cg-companion';
const listeners = new Set<() => void>();
function setHas(on: boolean) {
  try { if (on) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); } catch {}
  listeners.forEach((f) => f());
}
const readHas = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };
export const useHasCompanion = () => useSyncExternalStore((f) => { listeners.add(f); return () => { listeners.delete(f); }; }, readHas, () => false);
export async function checkCompanion() {
  const { data, error } = await supabase().from('companion_palettes').select('n').limit(1);
  // offline or a hiccup: keep what this device already knows
  if (!error) setHas(!!data?.length);
}
