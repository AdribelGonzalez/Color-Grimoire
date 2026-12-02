'use client';
import { currentUserId, supabase } from './supabase';
import { useAsync } from '@/components/ui';
import { myFormats, type BookFormat } from './books';

export interface Project {
  id: string;
  user_id: string;
  title: string;
  book_id: string | null;
  book_name: string | null;
  palette_id: string | null;
  paper_id: string | null;
  status: 'planning' | 'in_progress' | 'finished';
  image_path: string | null;
  finished_image_path: string | null;
  notes: string | null;
  shared: boolean;
  book_page_id: string | null;
  page_number: number | null;
  /** where I'll color it: in my physical book, or on a printout on my own paper */
  color_on: 'book' | 'print' | null;
  books: { title: string; artist: string | null } | null;
  owner_name?: string;
}
export const STATUS = [['planning', 'Planning'], ['in_progress', 'In progress'], ['finished', 'Finished']] as const;
export const PROJECT_COLS =
  'id, user_id, title, book_id, book_name, palette_id, paper_id, status, image_path, finished_image_path, notes, shared, book_page_id, page_number, color_on, books(title, artist)';

/** My own pages, plus pages friends shared with me (tagged with the friend's name). */
export async function loadProjects(): Promise<{ mine: Project[]; shared: Project[] }> {
  const me = await currentUserId();
  const { data, error } = await supabase().from('projects').select(PROJECT_COLS).order('updated_at', { ascending: false });
  if (error) throw new Error(error.message);
  const all = (data ?? []) as unknown as Project[];
  const shared = all.filter((p) => p.user_id !== me);
  if (shared.length) {
    const { data: people } = await supabase().from('profiles').select('id, display_name').in('id', [...new Set(shared.map((p) => p.user_id))]);
    const name = new Map((people ?? []).map((p: { id: string; display_name: string | null }) => [p.id, p.display_name ?? 'a friend']));
    shared.forEach((p) => (p.owner_name = name.get(p.user_id) ?? 'a friend'));
  }
  return { mine: all.filter((p) => p.user_id === me), shared };
}

export interface ProjectOptions {
  /** pages = how many sheets I've imported for this book (0 = none yet) */
  /**
   * physical = I own a physical copy (its own paper is what I'd color on); digital = I have a scanned or digital copy;
   * paper_id = the paper the printed book is made of (set on the book), null if unknown
   */
  books: {
    id: string; title: string; artist: string | null; publisher?: string | null; imprint?: string | null; paper_id?: string | null;
    shelf?: 'owned' | 'wishlist' | null; pages?: number; physical?: boolean; digital?: boolean;
  }[];
  palettes: { id: string; name: string }[];
  /** mine = it's in my paper stash */
  papers: { id: string; name: string; brand: string | null; kind?: string | null; mine?: boolean }[];
}

export function useProjectOptions() {
  return useAsync<ProjectOptions>(async () => {
    const sb = supabase();
    const me = await currentUserId();
    const [books, palettes, papers, mine, sheets, myPapers] = await Promise.all([
      sb.from('books').select('id, title, artist, publisher, imprint, paper_id').order('artist').order('title'),
      sb.from('palettes').select('id, name').eq('user_id', me).order('name'),
      sb.from('papers').select('id, name, brand, kind').order('name'),
      sb.from('my_books').select('book_id, status, format, formats').eq('user_id', me),
      sb.from('book_pages').select('book_id').eq('user_id', me),
      sb.from('my_papers').select('paper_id').eq('user_id', me),
    ]);
    const pageCount = new Map<string, number>();
    for (const p of (sheets.data ?? []) as { book_id: string | null }[]) if (p.book_id) pageCount.set(p.book_id, (pageCount.get(p.book_id) ?? 0) + 1);
    // books on my shelf first, then my wishlist, then everything else
    const myBooks = (mine.data ?? []) as { book_id: string; status: string; format: BookFormat; formats?: BookFormat[] }[];
    const shelf = new Map(myBooks.map((m) => [m.book_id, m.status === 'wishlist' ? 'wishlist' : 'owned'] as const));
    const copies = new Map(myBooks.filter((m) => m.status !== 'wishlist').map((m) => [m.book_id, myFormats(m)]));
    const stash = new Set((myPapers.data ?? []).map((m: { paper_id: string }) => m.paper_id));
    const rank = (id: string) => (shelf.get(id) === 'owned' ? 0 : shelf.get(id) === 'wishlist' ? 1 : 2);
    const bookRows = ((books.data ?? []) as ProjectOptions['books'])
      .map((b) => ({
        ...b, shelf: shelf.get(b.id) ?? null, pages: pageCount.get(b.id) ?? 0,
        physical: !!copies.get(b.id)?.includes('physical'), digital: !!copies.get(b.id)?.some((f) => f !== 'physical'),
      }))
      .sort((a, b) => rank(a.id) - rank(b.id));
    return {
      books: bookRows,
      palettes: (palettes.data ?? []) as ProjectOptions['palettes'],
      papers: ((papers.data ?? []) as ProjectOptions['papers']).map((p) => ({ ...p, mine: stash.has(p.id) })),
    };
  });
}

export async function createProject(fields: Partial<Project> & { title: string }): Promise<string> {
  const user_id = await currentUserId();
  const { books: _b, owner_name: _o, ...row } = fields as Project;
  void _b; void _o;
  const { data, error } = await supabase().from('projects').insert({ ...row, user_id }).select('id').single();
  if (error) throw new Error(error.message);
  return data.id as string;
}

/* quick-add from the planner */
export async function quickAddBook(title: string, artist: string) {
  const sb = supabase();
  const me = await currentUserId();
  const { data, error } = await sb.from('books').insert({ title: title.trim(), artist: artist.trim() || null, created_by: me }).select('id, title, artist, publisher, imprint, paper_id').single();
  if (error) throw new Error(error.message);
  await sb.from('my_books').insert({ user_id: me, book_id: data.id, status: 'owned', format: 'physical', formats: ['physical'] });
  return { ...(data as ProjectOptions['books'][number]), shelf: 'owned' as const, pages: 0, physical: true, digital: false };
}
export async function quickAddPaper(brand: string, name: string, kind: string) {
  const sb = supabase();
  const me = await currentUserId();
  const { data, error } = await sb.from('papers').insert({ brand: brand.trim() || null, name: name.trim(), kind, created_by: me }).select('id, name, brand, kind').single();
  if (error) throw new Error(error.message);
  await sb.from('my_papers').insert({ user_id: me, paper_id: data.id });
  return { ...(data as ProjectOptions['papers'][number]), mine: true };
}
export async function quickAddPalette(name: string) {
  const me = await currentUserId();
  const { data, error } = await supabase().from('palettes').insert({ user_id: me, name: name.trim() }).select('id, name').single();
  if (error) throw new Error(error.message);
  return data as ProjectOptions['palettes'][number];
}
