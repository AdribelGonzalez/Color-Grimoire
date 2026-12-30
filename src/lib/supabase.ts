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
  // from the session on this device (no request); the database checks who I am on every query anyway
  const { data } = await supabase().auth.getSession();
  if (!data.session) throw new Error('Not signed in');
  return data.session.user.id;
}

// Picture links, good for a day and remembered on this device: a picture keeps the same link, so it isn't downloaded
// again (the service worker keeps the pictures themselves, see public/sw.js).
const LINK_LIFE = 24 * 60 * 60;
const LINKS = 'cg-links';
let links: Map<string, { url: string; exp: number }> | null = null;
function urlCache() {
  if (links) return links;
  links = new Map();
  try {
    const now = Date.now();
    for (const [p, v] of JSON.parse(localStorage.getItem(LINKS) ?? '[]') as [string, { url: string; exp: number }][]) if (v.exp > now) links.set(p, v);
  } catch { /* start fresh */ }
  return links;
}
let saving: ReturnType<typeof setTimeout> | undefined;
function saveLinks() {
  clearTimeout(saving);
  saving = setTimeout(() => { try { localStorage.setItem(LINKS, JSON.stringify([...urlCache()].slice(-1500))); } catch { /* storage full */ } }, 500);
}
/** The picture at this path changed or is gone: drop its link and the copy on this device. */
async function forgetPicture(path: string) {
  urlCache().delete(path);
  saveLinks();
  try {
    if (!('caches' in window)) return;
    const u = new URL(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/sign/${BUCKET}/${path}`);
    await (await caches.open('grimoire-pics')).delete(u.href);
  } catch { /* it ages out */ }
}

/** Links for many pictures at once (a long grid would otherwise ask one by one). */
export async function signedUrls(paths: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>(), need: string[] = [];
  const cache = urlCache(), now = Date.now();
  for (const p of new Set(paths)) {
    const hit = cache.get(p);
    if (hit && hit.exp > now) out.set(p, hit.url); else if (p) need.push(p);
  }
  await Promise.all(Array.from({ length: Math.ceil(need.length / 100) }, async (_, i) => {
    const { data } = await supabase().storage.from(BUCKET).createSignedUrls(need.slice(i * 100, i * 100 + 100), LINK_LIFE);
    for (const d of data ?? []) {
      if (!d.path || !d.signedUrl) continue;
      cache.set(d.path, { url: d.signedUrl, exp: now + (LINK_LIFE - 3600) * 1000 });
      out.set(d.path, d.signedUrl);
    }
  }));
  if (need.length) saveLinks();
  return out;
}

// pictures that show up together ask for their links together
let waiting: { paths: string[]; links: Promise<Map<string, string>> } | null = null;
export async function signedUrl(path: string | null | undefined): Promise<string | null> {
  if (!path) return null;
  const hit = urlCache().get(path);
  if (hit && hit.exp > Date.now()) return hit.url;
  if (!waiting) {
    const paths: string[] = [];
    waiting = { paths, links: new Promise((ok) => setTimeout(ok, 5)).then(() => { waiting = null; return signedUrls(paths); }) };
  }
  waiting.paths.push(path);
  try { return (await waiting.links).get(path) ?? null; } catch { return null; }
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
  await forgetPicture(path);
  await supabase().storage.from(BUCKET).remove([path]);
}

/** Upload to an exact path (e.g. shared covers/…). */
export async function uploadAt(path: string, blob: Blob): Promise<string> {
  const { error } = await supabase().storage.from(BUCKET).upload(path, blob, { contentType: blob.type, upsert: true });
  if (error) throw new Error(error.message);
  await forgetPicture(path);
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
