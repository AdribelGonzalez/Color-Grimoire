// My own bookshelves (collections): a name and the books on it, in order. Table from update 029;
// until it's run, loadShelves() returns null and the Books page just doesn't offer them.
import { supabase } from '@/lib/supabase';

export interface BookShelfRow { id: string; name: string; book_ids: string[]; sort_order: number }

export async function loadShelves(): Promise<BookShelfRow[] | null> {
  const { data, error } = await supabase().from('book_shelves').select('id, name, book_ids, sort_order').order('sort_order').order('created_at');
  if (error) return null;
  return (data ?? []) as BookShelfRow[];
}

export async function saveShelf(shelf: { id?: string; name: string; book_ids: string[]; sort_order?: number }) {
  const sb = supabase();
  const row = { name: shelf.name.trim() || 'Shelf', book_ids: shelf.book_ids, ...(shelf.sort_order != null ? { sort_order: shelf.sort_order } : {}) };
  const { error } = shelf.id ? await sb.from('book_shelves').update(row).eq('id', shelf.id) : await sb.from('book_shelves').insert(row);
  if (error) throw new Error(error.message);
}

export async function deleteShelf(id: string) {
  const { error } = await supabase().from('book_shelves').delete().eq('id', id);
  if (error) throw new Error(error.message);
}
