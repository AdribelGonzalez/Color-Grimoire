'use client';
// Auto-tag book pages: Claude suggests tags from each page picture, I approve them before they're saved.
// Suggestions wait in this browser (localStorage) so leaving the page doesn't lose them.
import { fitImage } from './image';
import { cleanTag, sameTag, tagKey } from './tagMatch';
import { currentUserId, downloadImage, supabase } from './supabase';

export interface TagPage { id: string; book_id: string | null; page_number: number | null; title: string | null; image_path: string; tags: string[]; books: { title: string } | null }

export async function loadTagPages(): Promise<TagPage[]> {
  const me = await currentUserId();
  const { data, error } = await supabase()
    .from('book_pages')
    .select('id, book_id, page_number, title, image_path, tags, books(title)')
    .eq('user_id', me)
    .order('book_id')
    .order('page_number', { nullsFirst: false })
    .order('created_at');
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as TagPage[]).map((p) => ({ ...p, tags: p.tags ?? [] }));
}

export const pageLabel = (p: TagPage) =>
  [p.books?.title, p.page_number != null ? `p. ${p.page_number}` : null, p.title].filter(Boolean).join(' · ');

const KEY = 'cg-autotag';
/** page id → the tags I'll save (old + suggested), and Claude's question when it wasn't sure */
export type Pending = Record<string, { tags: string[]; ask?: string | null }>;
export const loadPending = (): Pending => {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Pending[string] | string[]>;
    return Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Array.isArray(v) ? { tags: v } : v]));
  } catch { return {}; }
};
export const savePending = (p: Pending) => { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* full */ } };

/** Use the spelling I already have ("cosy" → "cozy"), drop repeats. */
export function snapTags(tags: string[], known: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of tags) {
    const c = cleanTag(raw);
    if (!c) continue;
    const k = tagKey(c);
    const hit = known.find((t) => tagKey(t) === k) ?? known.find((t) => sameTag(t, c));
    const t = hit ?? c;
    if (!seen.has(tagKey(t))) { seen.add(tagKey(t)); out.push(t); }
  }
  return out;
}

const toDataUrl = (blob: Blob) =>
  new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result as string); r.onerror = rej; r.readAsDataURL(blob); });

/** Ask Claude for tags on up to 6 pages. Returns one answer per page, in order. */
export async function suggestTags(pages: TagPage[], known: string[], examples: string[][]): Promise<{ tags: string[]; unsure: string | null }[]> {
  const imgs = await Promise.all(pages.map(async (p) => ({ image: await toDataUrl(await fitImage(await downloadImage(p.image_path), 800, 0.8)), label: p.books?.title ?? undefined })));
  const resp = await fetch('/api/tag-pages', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pages: imgs, known, examples }) });
  const json = (await resp.json().catch(() => ({}))) as { pages?: { tags: string[]; unsure: string | null }[]; error?: string };
  if (!resp.ok || !json.pages) throw new Error(json.error === 'not_configured' ? 'Claude isn’t set up' : json.error ?? `Error ${resp.status}`);
  return json.pages.map((p) => ({ tags: snapTags(p.tags, known), unsure: p.unsure }));
}
