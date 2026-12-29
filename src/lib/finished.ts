'use client';
// Finished pages: photos of pages I finished coloring.
// A piece can come from a planned page (it stays linked to that page and its book), or stand on its
// own (something colored outside the app). Like inspiration, each photo is stored twice, both
// compressed on the phone: a viewing copy (longest side 2000px) and a grid preview (480px).
import { fitImage, imageColors, loadBitmap } from './image';
import { currentUserId, removeImage, supabase, uploadImage } from './supabase';
import { loadSharedWithMe, tryShared, type FromFriend } from './sharing';

export interface FinishedPiece {
  id: string;
  user_id: string;
  image_path: string;
  thumb_path: string | null;
  title: string | null;
  note: string | null;
  colors: string[];
  project_id: string | null;
  book_id: string | null;
  finished_on: string;
  created_at: string;
  /** shared with my friend (update 021; undefined before it) */
  shared?: boolean;
  projects?: { id: string; title: string; finished_image_path: string | null } | null;
  books?: { id: string; title: string; artist: string | null } | null;
}

const COLS = 'id, user_id, image_path, thumb_path, title, note, colors, project_id, book_id, finished_on, created_at, books(id, title, artist), projects(id, title, finished_image_path)';

export async function loadFinished(opts: { projectId?: string; bookId?: string } = {}): Promise<FinishedPiece[]> {
  const me = await currentUserId();
  const { data, error } = await tryShared((x) => {
    let q = supabase().from('finished_pieces').select(COLS + x).eq('user_id', me);
    if (opts.projectId) q = q.eq('project_id', opts.projectId);
    if (opts.bookId) q = q.eq('book_id', opts.bookId);
    return q.order('finished_on', { ascending: false }).order('created_at', { ascending: false });
  });
  if (error) throw new Error(friendly(error.message));
  return (data ?? []) as unknown as FinishedPiece[];
}

/** Which pages of a book I've already colored: ids of its pages in the app (none before update 043). */
export async function loadColoredPages(bookId: string): Promise<Set<string>> {
  const { data, error } = await supabase().from('finished_pieces').select('book_page_id')
    .eq('user_id', await currentUserId()).eq('book_id', bookId).not('book_page_id', 'is', null);
  return new Set(error ? [] : ((data ?? []) as { book_page_id: string }[]).map((r) => r.book_page_id));
}

/** Each piece's blank page (piece id → picture), for Before & after: its page in the book, or else its planned page. */
export async function loadBefores(pieces: Pick<FinishedPiece, 'id' | 'project_id'>[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const sb = supabase();
  const chunk = 100; // keeps the request's address short
  for (let i = 0; i < pieces.length; i += chunk) {
    const part = pieces.slice(i, i + chunk);
    const plans = [...new Set(part.map((p) => p.project_id).filter((x): x is string => !!x))];
    const [byPlan, byPage] = await Promise.all([
      plans.length ? sb.from('projects').select('id, image_path').in('id', plans) : Promise.resolve({ data: [] }),
      sb.from('finished_pieces').select('id, book_pages(image_path)').in('id', part.map((p) => p.id)), // an error before update 043: planned pages only
    ]);
    const plan = new Map(((byPlan.data ?? []) as { id: string; image_path: string | null }[]).map((r) => [r.id, r.image_path]));
    for (const p of part) { const x = p.project_id && plan.get(p.project_id); if (x) out.set(p.id, x); }
    for (const r of (byPage.data ?? []) as unknown as { id: string; book_pages: { image_path: string } | null }[]) if (r.book_pages) out.set(r.id, r.book_pages.image_path);
  }
  return out;
}

/** Finished pieces my friend shared with me. */
export const loadFriendFinished = (): Promise<FromFriend<FinishedPiece>[]> => loadSharedWithMe<FinishedPiece>('finished_pieces', COLS, 'finished_on');

export const VIEW_SIDE = 1600;
export const THUMB_SIDE = 480;

export interface FinishedFields { title?: string | null; note?: string | null; project_id?: string | null; book_id?: string | null; finished_on?: string }
/** The exact page of the book (update 043): its page in the app, and/or its number in the printed book. */
export interface FinishedPageRef { book_page_id?: string | null; page_number?: number | null }

/** Compress + upload one photo. When it belongs to a planned page it also becomes that page's finished photo. */
export async function addFinished(file: File, extra: FinishedFields & FinishedPageRef = {}) {
  const me = await currentUserId();
  const img = await loadBitmap(file);
  const [full, thumb, colors] = await Promise.all([fitImage(img, VIEW_SIDE, 0.8), fitImage(img, THUMB_SIDE, 0.72), imageColors(img, 6)]);
  const image_path = await uploadImage(full, 'finished', 'finished');
  let thumb_path: string | null = null;
  let id = '';
  try {
    thumb_path = await uploadImage(thumb, 'finished', 'thumb');
    const row = {
      user_id: me, image_path, thumb_path, colors,
      title: extra.title?.trim() || null, note: extra.note?.trim() || null,
      project_id: extra.project_id ?? null, book_id: extra.book_id ?? null,
      ...(extra.finished_on ? { finished_on: extra.finished_on } : {}),
    };
    const ref = { ...(extra.book_page_id ? { book_page_id: extra.book_page_id } : {}), ...(extra.page_number != null ? { page_number: extra.page_number } : {}) };
    let r = await supabase().from('finished_pieces').insert({ ...row, ...ref }).select('id').single();
    // before update 043 there's nowhere to keep the page: save the piece without it
    if (r.error && /book_page_id|page_number/.test(r.error.message)) r = await supabase().from('finished_pieces').insert(row).select('id').single();
    const { data, error } = r;
    if (error) throw new Error(friendly(error.message));
    id = (data as { id: string }).id;
  } catch (e) {
    await removeImage(image_path); await removeImage(thumb_path);
    throw e;
  }
  if (extra.project_id) await supabase().from('projects').update({ finished_image_path: image_path }).eq('id', extra.project_id);
  return { id, image_path, original: file.size, stored: full.size + thumb.size };
}

export async function updateFinished(it: FinishedPiece, patch: FinishedFields) {
  const { error } = await supabase().from('finished_pieces').update(patch).eq('id', it.id);
  if (error) throw new Error(friendly(error.message));
  // keep the planned page's "Show finished" photo in step with the link
  if ('project_id' in patch && patch.project_id !== it.project_id) {
    if (it.project_id && it.projects?.finished_image_path === it.image_path) await swapPageCover(it.project_id, it.id);
    if (patch.project_id) await supabase().from('projects').update({ finished_image_path: it.image_path }).eq('id', patch.project_id);
  }
}

export async function deleteFinished(it: FinishedPiece) {
  const { error } = await supabase().from('finished_pieces').delete().eq('id', it.id);
  if (error) throw new Error(friendly(error.message));
  if (it.project_id && it.projects?.finished_image_path === it.image_path) await swapPageCover(it.project_id, it.id);
  await removeImage(it.image_path);
  await removeImage(it.thumb_path);
}

/** The page's finished photo is going away: use its next most recent finished photo, or none. */
async function swapPageCover(projectId: string, leavingId: string) {
  const { data } = await supabase().from('finished_pieces').select('id, image_path').eq('project_id', projectId).neq('id', leavingId)
    .order('finished_on', { ascending: false }).order('created_at', { ascending: false }).limit(1);
  const next = (data ?? [])[0] as { image_path: string } | undefined;
  await supabase().from('projects').update({ finished_image_path: next?.image_path ?? null }).eq('id', projectId);
}

/** Before update 016 is run the table doesn't exist yet: say so plainly. */
function friendly(msg: string) {
  return /finished_pieces/.test(msg) && /(does not exist|schema cache|not find)/i.test(msg)
    ? 'Finished pages needs a database update: run supabase/migrations/016_finished_pages.sql in the Supabase SQL Editor.'
    : msg;
}

export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const prettyDate = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const kb = (b: number) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.round(b / 1024)} KB`);
export const kbSaved = (before: number, after: number) => `${kb(before)} → ${kb(after)}`;
