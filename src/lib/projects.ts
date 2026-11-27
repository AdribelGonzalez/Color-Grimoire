'use client';
import { supabase } from './supabase';
import { useAsync } from '@/components/ui';

export interface Project {
  id: string;
  title: string;
  book_id: string | null;
  book_name: string | null;
  palette_id: string | null;
  paper_id: string | null;
  status: 'planning' | 'in_progress' | 'finished';
  image_path: string | null;
  finished_image_path: string | null;
  notes: string | null;
  books: { title: string; artist: string | null } | null;
}
export const STATUS = [['planning', 'Planning'], ['in_progress', 'In progress'], ['finished', 'Finished']] as const;

export async function loadProjects() {
  const { data, error } = await supabase()
    .from('projects')
    .select('id, title, book_id, book_name, palette_id, paper_id, status, image_path, finished_image_path, notes, books(title, artist)')
    .order('updated_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as Project[];
}

export function useProjectOptions() {
  return useAsync(async () => {
    const sb = supabase();
    const [books, palettes, papers] = await Promise.all([
      sb.from('books').select('id, title, artist').order('artist').order('title'),
      sb.from('palettes').select('id, name').order('name'),
      sb.from('papers').select('id, name, brand').order('name'),
    ]);
    return {
      books: (books.data ?? []) as { id: string; title: string; artist: string | null }[],
      palettes: (palettes.data ?? []) as { id: string; name: string }[],
      papers: (papers.data ?? []) as { id: string; name: string; brand: string | null }[],
    };
  });
}

