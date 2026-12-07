'use client';
// Inspiration board: screenshots of finished pages I love.
// Each upload is stored twice, both compressed: a viewing copy (longest side 1600px, WebP ≈0.8,
// typically 150–350 KB) and a grid preview (480px, ≈20–40 KB). The original never leaves the phone.
import { fitImage, imageColors, loadBitmap } from './image';
import { currentUserId, removeImage, supabase, uploadImage } from './supabase';
import { copyPicture, loadSharedWithMe, tryShared, type FromFriend } from './sharing';

export interface Inspiration {
  id: string;
  image_path: string;
  thumb_path: string | null;
  note: string | null;
  source: string | null;
  colors: string[];
  category: string;
  tags: string[];
  book_id: string | null;
  project_id: string | null;
  created_at: string;
  /** shared with my friend (update 021; undefined before it) */
  shared?: boolean;
  projects?: { id: string; title: string } | null;
  books?: { id: string; title: string; artist: string | null; publisher?: string | null } | null;
}

const COLS = 'id, image_path, thumb_path, note, source, colors, category, tags, book_id, project_id, created_at, books(id, title, artist, publisher), projects(id, title)';

/** My inspiration board (everything), one planned page's inspiration, or the latest few. */
export async function loadInspirations(opts: { projectId?: string; limit?: number } = {}): Promise<Inspiration[]> {
  const me = opts.projectId ? null : await currentUserId();
  const { data, error } = await tryShared((x) => {
    let q = supabase().from('inspirations').select(COLS + x);
    // a page's inspiration may be my friend's (shared page): RLS decides; the board is only mine
    q = opts.projectId ? q.eq('project_id', opts.projectId) : q.eq('user_id', me!);
    q = q.order('created_at', { ascending: false });
    return opts.limit ? q.limit(opts.limit) : q;
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as Inspiration[];
}

/** My friend's shared inspiration (their board). */
export const loadFriendInspirations = (): Promise<FromFriend<Inspiration>[]> => loadSharedWithMe<Inspiration>('inspirations', COLS);

/** Save a friend's screenshot to my own board (with my own copy of the pictures). */
export async function copyInspiration(it: Inspiration) {
  const [image_path, thumb_path] = await Promise.all([copyPicture(it.image_path, 'inspiration', 'insp'), copyPicture(it.thumb_path, 'inspiration', 'insp-thumb')]);
  if (!image_path) throw new Error('Could not copy the picture');
  const { error } = await supabase().from('inspirations').insert({
    user_id: await currentUserId(), image_path, thumb_path, note: it.note, source: it.source, colors: it.colors,
    category: it.category, tags: it.tags, book_id: it.book_id,
  });
  if (error) throw new Error(error.message);
}

/** Attach a board screenshot to a planned page (or detach it: back to the board only). */
export async function setInspirationProject(id: string, projectId: string | null) {
  const { error } = await supabase().from('inspirations').update({ project_id: projectId }).eq('id', id);
  if (error) throw new Error(error.message);
}

export const VIEW_SIDE = 1600;
export const THUMB_SIDE = 480;

/** Compress + upload one screenshot. Returns bytes saved vs the original, for a friendly toast. */
export async function addInspiration(file: File, extra: { note?: string; source?: string; book_id?: string | null; project_id?: string | null; category?: string; tags?: string[] } = {}) {
  const me = await currentUserId();
  const img = await loadBitmap(file);
  const [full, thumb, colors] = await Promise.all([fitImage(img, VIEW_SIDE, 0.8), fitImage(img, THUMB_SIDE, 0.72), imageColors(img, 6)]);
  const image_path = await uploadImage(full, 'inspiration', 'insp');
  let thumb_path: string | null = null;
  let id = '';
  try {
    thumb_path = await uploadImage(thumb, 'inspiration', 'thumb');
    const { data, error } = await supabase().from('inspirations').insert({
      user_id: me, image_path, thumb_path, colors,
      note: extra.note?.trim() || null, source: extra.source?.trim() || null, book_id: extra.book_id ?? null, project_id: extra.project_id ?? null,
      ...(extra.category ? { category: extra.category } : {}), ...(extra.tags?.length ? { tags: extra.tags } : {}),
    }).select('id').single();
    if (error) throw new Error(error.message);
    id = (data as { id: string }).id;
  } catch (e) {
    await removeImage(image_path); await removeImage(thumb_path);
    throw e;
  }
  return { id, original: file.size, stored: full.size + thumb.size };
}

export async function updateInspiration(id: string, patch: Partial<Pick<Inspiration, 'note' | 'source' | 'book_id' | 'category' | 'tags'>>) {
  const { error } = await supabase().from('inspirations').update(patch).eq('id', id);
  if (error) throw new Error(error.message);
}

export async function deleteInspiration(it: Inspiration) {
  const { error } = await supabase().from('inspirations').delete().eq('id', it.id);
  if (error) throw new Error(error.message);
  await removeImage(it.image_path);
  await removeImage(it.thumb_path);
}

export const kb = (b: number) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.round(b / 1024)} KB`);
