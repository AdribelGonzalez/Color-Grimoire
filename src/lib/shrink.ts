'use client';
// Re-save book pages that were stored before the line-art format (see pageimage.ts).
// Each file is overwritten at the SAME path, so every page, plan and friend's link keeps working.
import { loadBitmap } from './image';
import { encodePage } from './pageimage';
import { currentUserId, downloadImage, supabase, uploadAt } from './supabase';

export interface ShrinkProgress { done: number; total: number; saved: number; changed: number }

export async function shrinkBookPages(onProgress: (p: ShrinkProgress) => void, stopped: () => boolean): Promise<ShrinkProgress> {
  const me = await currentUserId();
  const { data, error } = await supabase().from('book_pages').select('image_path').eq('user_id', me);
  if (error) throw new Error(error.message);
  const paths = [...new Set((data ?? []).map((r) => r.image_path as string).filter((p) => p && p.startsWith(`${me}/`)))];
  const p: ShrinkProgress = { done: 0, total: paths.length, saved: 0, changed: 0 };
  onProgress({ ...p });
  for (const path of paths) {
    if (stopped()) break;
    try {
      const old = await downloadImage(path);
      if (old.type !== 'image/png') {
        const img = await loadBitmap(old);
        const c = document.createElement('canvas');
        c.width = 'naturalWidth' in img ? img.naturalWidth : img.width;
        c.height = 'naturalHeight' in img ? img.naturalHeight : img.height;
        c.getContext('2d')!.drawImage(img as CanvasImageSource, 0, 0);
        if ('close' in img) img.close();
        const next = await encodePage(c);
        c.width = c.height = 0;
        // only line art (lossless gray PNG) and only when it's clearly smaller: never re-compress a photo
        if (next.type === 'image/png' && next.size < old.size * 0.85) {
          await uploadAt(path, next);
          p.saved += old.size - next.size;
          p.changed++;
        }
      }
    } catch { /* leave that page as it is */ }
    p.done++;
    onProgress({ ...p });
  }
  return p;
}
