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

export async function uploadImage(blob: Blob, folder: string, name: string): Promise<string> {
  const uid = await currentUserId();
  const ext = blob.type === 'image/webp' ? 'webp' : 'jpg';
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
