'use client';
import { currentUserId, supabase } from './supabase';

export interface PaletteColor { id: string; hex: string; label: string | null; position: number; source_key: string | null }
export interface Palette {
  id: string;
  name: string;
  tags: string[];
  source_image_path: string | null;
  source_url: string | null;
  notes: string | null;
  created_at: string;
  palette_colors: PaletteColor[];
}
/** A color while editing: hex plus (optionally) the supply it was picked from. */
export interface DraftColor { hex: string; label: string | null; source_key: string | null }

const COLS = 'id, name, tags, source_image_path, source_url, notes, created_at, palette_colors(id, hex, label, position, source_key)';
const sortColors = (p: Palette) => ({ ...p, palette_colors: [...p.palette_colors].sort((a, b) => a.position - b.position) });

export async function loadPalettes(): Promise<Palette[]> {
  const { data, error } = await supabase().from('palettes').select(COLS).order('updated_at', { ascending: false });
  if (error) throw new Error(error.message);
  return ((data ?? []) as Palette[]).map(sortColors);
}

export async function loadPalette(id: string): Promise<Palette | null> {
  const { data, error } = await supabase().from('palettes').select(COLS).eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? sortColors(data as Palette) : null;
}

export interface PaletteFields { name: string; tags: string[]; notes: string | null; source_url: string | null; source_image_path: string | null }

export async function savePalette(id: string | null, fields: PaletteFields, colors: DraftColor[]): Promise<string> {
  const sb = supabase();
  const user_id = await currentUserId();
  let pid = id;
  if (pid) {
    const { error } = await sb.from('palettes').update(fields).eq('id', pid);
    if (error) throw new Error(error.message);
    const { error: delErr } = await sb.from('palette_colors').delete().eq('palette_id', pid);
    if (delErr) throw new Error(delErr.message);
  } else {
    const { data, error } = await sb.from('palettes').insert({ user_id, ...fields }).select('id').single();
    if (error) throw new Error(error.message);
    pid = data.id as string;
  }
  if (colors.length) {
    const { error } = await sb
      .from('palette_colors')
      .insert(colors.map((c, i) => ({ user_id, palette_id: pid, hex: c.hex, label: c.label, source_key: c.source_key, position: i })));
    if (error) throw new Error(error.message);
  }
  return pid!;
}
