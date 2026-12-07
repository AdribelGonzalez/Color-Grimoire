// My own bookshelves (collections): a name and the books on it, in order. Table from update 029;
// until it's run, loadShelves() returns null and the Books page just doesn't offer them.
// A shelf can also follow a rule (update 032): every book by an artist, with a tag, from a publisher
// or in a series. Without 032 a rule shelf is saved with the books that fit it today.
import { supabase } from '@/lib/supabase';

export type ShelfRuleBy = 'artist' | 'tag' | 'publisher' | 'series';
export interface ShelfRule { by: ShelfRuleBy; value: string }
export interface BookShelfRow { id: string; name: string; book_ids: string[]; sort_order: number; rule?: ShelfRule | null }

export async function loadShelves(): Promise<BookShelfRow[] | null> {
  const sb = supabase();
  const q = (cols: string) => sb.from('book_shelves').select(cols).order('sort_order').order('created_at');
  let { data, error } = await q('id, name, book_ids, sort_order, rule');
  if (error) ({ data, error } = await q('id, name, book_ids, sort_order'));
  if (error) return null;
  return (data ?? []) as unknown as BookShelfRow[];
}

export async function saveShelf(shelf: { id?: string; name: string; book_ids: string[]; sort_order?: number; rule?: ShelfRule | null }) {
  const sb = supabase();
  const base = { name: shelf.name.trim() || 'Shelf', book_ids: shelf.book_ids, ...(shelf.sort_order != null ? { sort_order: shelf.sort_order } : {}) };
  const write = (row: object) => (shelf.id ? sb.from('book_shelves').update(row).eq('id', shelf.id) : sb.from('book_shelves').insert(row));
  let { error } = await write({ ...base, rule: shelf.rule ?? null });
  if (error && /rule/.test(error.message)) ({ error } = await write(base));
  if (error) throw new Error(error.message);
}

export async function deleteShelf(id: string) {
  const { error } = await supabase().from('book_shelves').delete().eq('id', id);
  if (error) throw new Error(error.message);
}
