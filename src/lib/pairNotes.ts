'use client';
import { currentUserId, supabase } from './supabase';

export interface PairNote {
  id: string;
  key_a: string;
  key_b: string;
  label_a: string | null;
  label_b: string | null;
  note: string;
  created_by: string;
  created_at: string;
  author?: string;
}

const order = (a: string, b: string) => (a < b ? [a, b] : [b, a]);
export const pairId = (a: string, b: string) => order(a, b).join('|');

/** All shared notes that involve this swatch, with author names. */
export async function loadNotesFor(key: string): Promise<PairNote[]> {
  const sb = supabase();
  const { data, error } = await sb
    .from('pair_notes')
    .select('id, key_a, key_b, label_a, label_b, note, created_by, created_at')
    .or(`key_a.eq.${key},key_b.eq.${key}`)
    .order('created_at');
  if (error) throw new Error(error.message);
  const notes = (data ?? []) as PairNote[];
  const ids = [...new Set(notes.map((n) => n.created_by))];
  if (ids.length) {
    const { data: people } = await sb.from('profiles').select('id, display_name').in('id', ids);
    const name = new Map((people ?? []).map((p: { id: string; display_name: string | null }) => [p.id, p.display_name ?? 'someone']));
    notes.forEach((n) => (n.author = name.get(n.created_by) ?? 'someone'));
  }
  return notes;
}

export async function addPairNote(a: { key: string; label: string }, b: { key: string; label: string }, note: string) {
  const [first, second] = a.key < b.key ? [a, b] : [b, a];
  const { error } = await supabase().from('pair_notes').insert({
    key_a: first.key, key_b: second.key, label_a: first.label, label_b: second.label, note: note.trim(), created_by: await currentUserId(),
  });
  if (error) throw new Error(error.message);
}

export async function updatePairNote(id: string, note: string) {
  const { error } = await supabase().from('pair_notes').update({ note: note.trim() }).eq('id', id);
  if (error) throw new Error(error.message);
}

export async function deletePairNote(id: string) {
  const { error } = await supabase().from('pair_notes').delete().eq('id', id);
  if (error) throw new Error(error.message);
}
