'use client';
// How a color looks on a paper: the ink multiplied by the paper's tint, a little duller on soft papers.
// Shared by the Paper lab's simulator and coloring sessions ("Paper" at the top of a session).
import { desaturate, isHex, multiply } from './color';
import { supabase } from './supabase';

export interface Preset { id: string; name: string; paper: string; spread: number; grain: number; desat: number }
export const PRESETS: Preset[] = [
  { id: 'white', name: 'Bright white smooth cardstock', paper: '#ffffff', spread: 0, grain: 0, desat: 0 },
  { id: 'cream', name: 'Warm cream coloring book paper', paper: '#f6ecd2', spread: 1.2, grain: 0, desat: 0.04 },
  { id: 'tooth', name: 'Textured tooth / watercolor', paper: '#f8f5ec', spread: 0.4, grain: 1, desat: 0.14 },
];
export const inkOn = (hex: string, p: Pick<Preset, 'paper' | 'desat'>) => desaturate(multiply(hex, p.paper), p.desat);

export interface PaperRow { id: string; brand: string | null; name: string; kind: string | null; surface: string | null; tint_hex: string | null }
export const paperName = (p: Pick<PaperRow, 'brand' | 'name'>) => `${p.brand ? p.brand + ' ' : ''}${p.name}`;
/** One of my papers as a simulator preset (only papers with a tint color can be simulated). */
export const presetOf = (p: PaperRow): Preset => ({
  id: p.id, name: paperName(p), paper: p.tint_hex!,
  spread: p.kind === 'coloring_book' ? 1.2 : 0.2,
  grain: ['watercolor', 'mixed_media', 'sketch'].includes(p.kind ?? '') || /tooth|vellum|cold/i.test(p.surface ?? '') ? 0.7 : 0,
  desat: p.kind === 'coloring_book' ? 0.04 : ['watercolor', 'mixed_media'].includes(p.kind ?? '') ? 0.1 : 0,
});

/** The three standard papers plus my own papers that have a tint color. */
export async function loadPaperPresets(): Promise<Preset[]> {
  const sb = supabase();
  const [papers, mine] = await Promise.all([
    sb.from('papers').select('id, brand, name, kind, surface, tint_hex'),
    sb.from('my_papers').select('paper_id'),
  ]);
  const have = new Set(((mine.data ?? []) as { paper_id: string }[]).map((m) => m.paper_id));
  const own = ((papers.data ?? []) as PaperRow[]).filter((p) => have.has(p.id) && isHex(p.tint_hex)).map(presetOf).sort((a, b) => a.name.localeCompare(b.name));
  return [...PRESETS, ...own];
}
