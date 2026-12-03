'use client';
// Sharing with friends: palettes, blends, patterns, finished pages, inspiration and the print sheet each
// have a "shared" switch (update 021). Friends see what's shared, read-only, and can copy it into their own grimoire.
import { currentUserId, downloadImage, supabase, uploadImage } from './supabase';

export type ShareTable = 'palettes' | 'blends' | 'patterns' | 'finished_pieces' | 'inspirations' | 'print_sheets';

/** True when the error means update 021 hasn't been run yet (no "shared" column). */
export const needsShareUpdate = (msg: string) => /shared.*does not exist|column .*shared|could not find the 'shared' column|schema cache/i.test(msg);
export const SHARE_UPDATE_MSG = 'Sharing needs database update 021 (021_share_everything.sql). Run it once in Supabase, then try again.';

export async function setShared(table: ShareTable, id: string, on: boolean) {
  const key = table === 'print_sheets' ? 'user_id' : 'id';
  const { error } = await supabase().from(table).update({ shared: on }).eq(key, id);
  if (error) throw new Error(needsShareUpdate(error.message) ? SHARE_UPDATE_MSG : error.message);
}

/** Which of my things are shared (id → true). Empty when update 021 isn't there yet. */
export async function sharedIds(table: Exclude<ShareTable, 'print_sheets'>): Promise<Set<string>> {
  const { data, error } = await supabase().from(table).select('id').eq('user_id', await currentUserId()).eq('shared', true);
  if (error) return new Set();
  return new Set(((data ?? []) as { id: string }[]).map((r) => r.id));
}

const names = new Map<string, string>();
/** Friends' display names, for "from Carla". */
export async function ownerNames(ids: string[]): Promise<Map<string, string>> {
  const want = [...new Set(ids)].filter((i) => !names.has(i));
  if (want.length) {
    const { data } = await supabase().from('profiles').select('id, display_name').in('id', want);
    for (const p of (data ?? []) as { id: string; display_name: string | null }[]) names.set(p.id, p.display_name || 'a friend');
  }
  return new Map(ids.map((i) => [i, names.get(i) ?? 'a friend']));
}

export type FromFriend<T> = T & { user_id: string; owner_name: string };

/** Everything friends shared from one table (never my own), each tagged with the friend's name. */
export async function loadSharedWithMe<T>(table: ShareTable, cols: string, order = 'created_at'): Promise<FromFriend<T>[]> {
  const me = await currentUserId();
  const { data, error } = await supabase().from(table).select(cols.includes('user_id') ? cols : `user_id, ${cols}`)
    .eq('shared', true).neq('user_id', me).order(order, { ascending: false });
  if (error) {
    if (needsShareUpdate(error.message)) return [];
    throw new Error(error.message);
  }
  const rows = (data ?? []) as unknown as (T & { user_id: string })[];
  const who = await ownerNames(rows.map((r) => r.user_id));
  return rows.map((r) => ({ ...r, owner_name: who.get(r.user_id) ?? 'a friend' }));
}

/** Copy a friend's picture into my own folder (their file stays theirs). */
export async function copyPicture(path: string | null | undefined, folder: string, name: string): Promise<string | null> {
  if (!path) return null;
  try { return await uploadImage(await downloadImage(path), folder, name); } catch { return null; }
}

/** Run a select with ", shared" added to its columns; if update 021 isn't in yet, run it again without. */
export async function tryShared<R extends { error: { message: string } | null }>(run: (extra: string) => PromiseLike<R>): Promise<R> {
  const r = await run(', shared');
  if (r.error && needsShareUpdate(r.error.message)) return run('');
  return r;
}
