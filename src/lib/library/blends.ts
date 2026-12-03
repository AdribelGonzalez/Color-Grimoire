'use client';
// The blend library: blends I make (2 to 12 spots, light to dark; an empty spot is a shade added by hand)
// and palette families I save. A blend card on the print sheet only points at its blend, so editing
// the blend changes its cards too.
import { currentUserId, supabase } from '@/lib/supabase';
import { BLEND_MAX } from '@/lib/templates/draw';
import type { LColor } from './markers';

export interface Blend {
  id: string;
  name: string;
  source: 'made' | 'palette';
  palette_id: string | null;
  palette_name: string | null;
  colors: (LColor | null)[];
  card_label: string | null;
  updated_at: string;
}
export type BlendDraft = Omit<Blend, 'id' | 'updated_at'> & { id: string | null };

const COLS = 'id, name, source, palette_id, palette_name, colors, card_label, updated_at';
const cleanCols = (v: unknown): (LColor | null)[] =>
  (Array.isArray(v) ? v : []).slice(0, BLEND_MAX).map((c) => (c && typeof c === 'object' && typeof (c as LColor).hex === 'string'
    ? { key: (c as LColor).key ?? null, code: String((c as LColor).code ?? ''), hex: String((c as LColor).hex), name: String((c as LColor).name ?? '') } : null));
const fromRow = (r: Blend): Blend => ({ ...r, colors: cleanCols(r.colors) });

export async function loadBlends(): Promise<Blend[]> {
  const { data, error } = await supabase().from('blends').select(COLS).eq('user_id', await currentUserId()).order('updated_at', { ascending: false });
  if (error) throw new Error(error.message);
  return ((data ?? []) as Blend[]).map(fromRow);
}

export async function saveBlend(b: BlendDraft): Promise<Blend> {
  const row = { name: b.name, source: b.source, palette_id: b.palette_id, palette_name: b.palette_name, colors: b.colors, card_label: b.card_label };
  const sb = supabase();
  const q = b.id ? sb.from('blends').update(row).eq('id', b.id) : sb.from('blends').insert({ user_id: await currentUserId(), ...row });
  const { data, error } = await q.select(COLS).single();
  if (error) throw new Error(error.message);
  return fromRow(data as Blend);
}

export async function deleteBlend(id: string) {
  const { error } = await supabase().from('blends').delete().eq('id', id);
  if (error) throw new Error(error.message);
}
/** Undo a delete: the same blend back, with the same id (so cards on the print sheet find it again). */
export async function restoreBlend(b: Blend) {
  const { id, name, source, palette_id, palette_name, colors, card_label } = b;
  const { error } = await supabase().from('blends').insert({ id, user_id: await currentUserId(), name, source, palette_id, palette_name, colors, card_label });
  if (error) throw new Error(error.message);
}
