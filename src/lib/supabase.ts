'use client';
import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';

let client: SupabaseClient | null = null;

export function supabase(): SupabaseClient {
  if (!client) {
    client = createBrowserClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    );
  }
  return client;
}

export const BUCKET = 'grimoire';

/** Supabase caps a select at 1000 rows; this pages through everything. */
export async function fetchAll<T>(
  build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  pageSize = 1000,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await build(from, from + pageSize - 1);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < pageSize) return out;
  }
}

export async function currentUserId(): Promise<string> {
  const { data } = await supabase().auth.getUser();
  if (!data.user) throw new Error('Not signed in');
  return data.user.id;
}

const urlCache = new Map<string, { url: string; exp: number }>();
export async function signedUrl(path: string | null | undefined): Promise<string | null> {
  if (!path) return null;
  const hit = urlCache.get(path);
  if (hit && hit.exp > Date.now()) return hit.url;
  const { data, error } = await supabase().storage.from(BUCKET).createSignedUrl(path, 60 * 60);
  if (error || !data) return null;
  urlCache.set(path, { url: data.signedUrl, exp: Date.now() + 55 * 60 * 1000 });
  return data.signedUrl;
}

/** Links for many pictures at once (a long grid would otherwise ask one by one). */
export async function signedUrls(paths: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>(), need: string[] = [];
  for (const p of paths) {
    const hit = urlCache.get(p);
    if (hit && hit.exp > Date.now()) out.set(p, hit.url); else need.push(p);
  }
  if (need.length) {
    const { data } = await supabase().storage.from(BUCKET).createSignedUrls(need, 60 * 60);
    for (const d of data ?? []) {
      if (!d.path || !d.signedUrl) continue;
      urlCache.set(d.path, { url: d.signedUrl, exp: Date.now() + 55 * 60 * 1000 });
      out.set(d.path, d.signedUrl);
    }
  }
  return out;
}

export async function uploadImage(blob: Blob, folder: string, name: string): Promise<string> {
  const uid = await currentUserId();
  const ext = blob.type === 'image/webp' ? 'webp' : blob.type === 'image/png' ? 'png' : 'jpg';
  const path = `${uid}/${folder}/${name}-${Date.now()}.${ext}`;
  const { error } = await supabase().storage.from(BUCKET).upload(path, blob, { contentType: blob.type, upsert: true });
  if (error) throw new Error(error.message);
  return path;
}

export async function removeImage(path: string | null | undefined) {
  if (!path) return;
  urlCache.delete(path);
  await supabase().storage.from(BUCKET).remove([path]);
}

/** Upload to an exact path (e.g. shared covers/…). */
export async function uploadAt(path: string, blob: Blob): Promise<string> {
  const { error } = await supabase().storage.from(BUCKET).upload(path, blob, { contentType: blob.type, upsert: true });
  if (error) throw new Error(error.message);
  urlCache.delete(path);
  return path;
}

/** Download a stored image (e.g. to copy a friend's shared page into my own folder). */
export async function downloadImage(path: string): Promise<Blob> {
  const { data, error } = await supabase().storage.from(BUCKET).download(path);
  if (error || !data) throw new Error(error?.message ?? 'Download failed');
  return data;
}

/** How much storage my files use (walks my folder up to 3 levels deep). */
export async function storageUsage(): Promise<{ total: number; byFolder: Record<string, number>; files: number }> {
  const uid = await currentUserId();
  const byFolder: Record<string, number> = {};
  let total = 0, files = 0;
  async function walk(prefix: string, top: string, depth: number) {
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await supabase().storage.from(BUCKET).list(prefix, { limit: 1000, offset });
      if (error || !data) return;
      for (const o of data) {
        const size = (o.metadata as { size?: number } | null)?.size;
        if (o.id && typeof size === 'number') {
          total += size; files++;
          byFolder[top] = (byFolder[top] ?? 0) + size;
        } else if (!o.id && depth < 3) {
          await walk(`${prefix}/${o.name}`, top || o.name, depth + 1);
        }
      }
      if (data.length < 1000) return;
    }
  }
  await walk(uid, '', 0);
  return { total, byFolder, files };
}
