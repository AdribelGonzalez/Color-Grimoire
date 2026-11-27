'use client';
// Inspiration board: screenshots of finished pages I love.
// Each upload is stored twice, both compressed: a viewing copy (longest side 1600px, WebP ≈0.8,
// typically 150–350 KB) and a grid preview (480px, ≈20–40 KB). The original never leaves the phone.
import { fitImage, imageColors, loadBitmap } from './image';
import { currentUserId, removeImage, supabase, uploadImage } from './supabase';

export interface Inspiration {
  id: string;
  image_path: string;
  thumb_path: string | null;
  note: string | null;
  source: string | null;
  colors: string[];
  book_id: string | null;
  created_at: string;
  books?: { id: string; title: string; artist: string | null } | null;
}

const COLS = 'id, image_path, thumb_path, note, source, colors, book_id, created_at, books(id, title, artist)';

export async function loadInspirations(): Promise<Inspiration[]> {
  const me = await currentUserId();
  const { data, error } = await supabase().from('inspirations').select(COLS).eq('user_id', me).order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as Inspiration[];
}

export const VIEW_SIDE = 1600;
export const THUMB_SIDE = 480;

/** Compress + upload one screenshot. Returns bytes saved vs the original, for a friendly toast. */
export async function addInspiration(file: File, extra: { note?: string; source?: string; book_id?: string | null } = {}) {
  const me = await currentUserId();
  const img = await loadBitmap(file);
  const [full, thumb, colors] = await Promise.all([fitImage(img, VIEW_SIDE, 0.8), fitImage(img, THUMB_SIDE, 0.72), imageColors(img, 6)]);
  const image_path = await uploadImage(full, 'inspiration', 'insp');
  let thumb_path: string | null = null;
  try {
    thumb_path = await uploadImage(thumb, 'inspiration', 'thumb');
    const { error } = await supabase().from('inspirations').insert({
      user_id: me, image_path, thumb_path, colors,
      note: extra.note?.trim() || null, source: extra.source?.trim() || null, book_id: extra.book_id ?? null,
    });
    if (error) throw new Error(error.message);
  } catch (e) {
    await removeImage(image_path); await removeImage(thumb_path);
    throw e;
  }
  return { original: file.size, stored: full.size + thumb.size };
}

export async function updateInspiration(id: string, patch: Partial<Pick<Inspiration, 'note' | 'source' | 'book_id'>>) {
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
