'use client';
import { currentUserId, supabase } from './supabase';

export interface Palette {
  id: string;
  name: string;
  tags: string[];
  source_image_path: string | null;
  notes: string | null;
  created_at: string;
  palette_colors: PaletteColor[];
}
export interface PaletteColor { id: string; hex: string; label: string | null; position: number }

export async function loadPalettes(): Promise<Palette[]> {
  const { data, error } = await supabase()
    .from('palettes')
    .select('id, name, tags, source_image_path, notes, created_at, palette_colors(id, hex, label, position)')
    .order('updated_at', { ascending: false });
  if (error) throw new Error(error.message);
  return ((data ?? []) as Palette[]).map((p) => ({ ...p, palette_colors: p.palette_colors.sort((a, b) => a.position - b.position) }));
}

export async function loadPalette(id: string): Promise<Palette | null> {
  const { data, error } = await supabase()
    .from('palettes')
    .select('id, name, tags, source_image_path, notes, created_at, palette_colors(id, hex, label, position)')
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const p = data as Palette;
  p.palette_colors.sort((a, b) => a.position - b.position);
  return p;
}

export async function createPalette(name: string, tags: string[], hexes: string[], source_image_path: string | null, notes?: string | null) {
  const user_id = await currentUserId();
  const { data, error } = await supabase().from('palettes').insert({ user_id, name, tags, source_image_path, notes: notes ?? null }).select('id').single();
  if (error) throw new Error(error.message);
  if (hexes.length) await addPaletteColors(data.id, hexes, 0);
  return data.id as string;
}

export async function addPaletteColors(paletteId: string, hexes: string[], startAt: number) {
  const user_id = await currentUserId();
  const { error } = await supabase()
    .from('palette_colors')
    .insert(hexes.map((hex, i) => ({ user_id, palette_id: paletteId, hex, position: startAt + i })));
  if (error) throw new Error(error.message);
}
