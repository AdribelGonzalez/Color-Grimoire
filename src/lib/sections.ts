'use client';
// "Colors used" on a planned page: named sections (Wood, Quilt, Skin…) that each list
// the markers used for that object or area. Stored in page_sections (update 017).
import { currentUserId, supabase } from './supabase';

export interface SectionColor { hex: string; code: string; name?: string | null; line?: string | null }
export interface PageSection { id: string; project_id: string; name: string; colors: SectionColor[]; sort_order: number }

const COLS = 'id, project_id, name, colors, sort_order';
export const colorKey = (c: SectionColor) => `${c.code}|${c.hex}`.toLowerCase();

/** null when update 017 hasn't been run yet, so the page can say so instead of breaking */
export async function loadSections(projectId: string): Promise<PageSection[] | null> {
  const { data, error } = await supabase().from('page_sections').select(COLS).eq('project_id', projectId)
    .order('sort_order').order('created_at');
  if (error) {
    if (/page_sections|schema cache|does not exist/i.test(error.message)) return null;
    throw new Error(error.message);
  }
  return ((data ?? []) as PageSection[]).map((s) => ({ ...s, colors: Array.isArray(s.colors) ? s.colors : [] }));
}

export async function addSection(projectId: string, name: string, sort_order: number, colors: SectionColor[] = []): Promise<PageSection> {
  const user_id = await currentUserId();
  const { data, error } = await supabase().from('page_sections')
    .insert({ user_id, project_id: projectId, name, sort_order, colors }).select(COLS).single();
  if (error) throw new Error(error.message);
  return data as PageSection;
}

export async function updateSection(id: string, patch: Partial<Pick<PageSection, 'name' | 'colors' | 'sort_order'>>) {
  const { error } = await supabase().from('page_sections').update(patch).eq('id', id);
  if (error) throw new Error(error.message);
}

export async function deleteSection(id: string) {
  const { error } = await supabase().from('page_sections').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

/** copy a page's sections onto another page (used by "Plan this page too") */
export async function copySections(sections: PageSection[], projectId: string) {
  if (!sections.length) return;
  const user_id = await currentUserId();
  const { error } = await supabase().from('page_sections')
    .insert(sections.map((s) => ({ user_id, project_id: projectId, name: s.name, colors: s.colors, sort_order: s.sort_order })));
  if (error) throw new Error(error.message);
}
