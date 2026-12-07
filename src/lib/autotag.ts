'use client';
// Auto-tag book pages: Claude suggests tags from each page picture, I approve them before they're saved.
// Suggestions wait in this browser (localStorage) so leaving the page doesn't lose them.
import { fitImage } from './image';
import { cleanTag, sameTag, tagKey } from './tagMatch';
import { broaden, isMood } from './tagGroups';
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

/** Use the spelling I already have ("cosy" → "cozy"), drop repeats, add the broad tags (sunflower → flowers). */
export function snapTags(tags: string[], known: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const skip = tags.some((t) => /^(not a page|cover|color test)$/i.test(t.trim()));
  for (const raw of skip ? tags : broaden(tags)) {
    const c = cleanTag(raw);
    if (!c) continue;
    const k = tagKey(c);
    const hit = known.find((t) => tagKey(t) === k) ?? (isMood(c) ? undefined : known.find((t) => sameTag(t, c)));
    const t = hit ?? c;
    if (!seen.has(tagKey(t))) { seen.add(tagKey(t)); out.push(t); }
  }
  return out;
}

/** Tagged pages that would gain broad tags (sunflower → flowers), ready for review. */
export function missingBroad(pages: TagPage[], known: string[]): Pending {
  const out: Pending = {};
  for (const p of pages) {
    if (!p.tags.length) continue;
    const next = snapTags(p.tags, known);
    if (next.length > p.tags.length) out[p.id] = { tags: next };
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

/* ---------- free route: export sheets of pages for Claude in chat, paste its tags back ---------- */

// Each exported page gets a plain number (easy to read on a small picture). The number → page map
// stays in this browser so the pasted answer finds the right pages.
const NUMS = 'cg-autotag-nums';
const loadNums = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(NUMS) ?? '{}') as Record<string, string>; } catch { return {}; } };

const COLS = 4, ROWS = 4, CELL_W = 500, CELL_H = 660, LABEL = 60, PARALLEL = 8;

async function pool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i]); }
  }));
  return out;
}

/** Contact sheets: 16 pages per picture, each numbered underneath. */
export async function exportSheets(pages: TagPage[], onProgress: (done: number) => void): Promise<File[]> {
  const nums: Record<string, string> = {};
  pages.forEach((p, i) => { nums[String(i + 1)] = p.id; });
  try { localStorage.setItem(NUMS, JSON.stringify(nums)); } catch { /* full */ }
  const per = COLS * ROWS;
  const files: File[] = [];
  let done = 0;
  for (let s = 0; s < pages.length; s += per) {
    const chunk = pages.slice(s, s + per);
    const bmps = await pool(chunk, PARALLEL, async (p) => {
      try {
        const b = await createImageBitmap(await downloadImage(p.image_path));
        return b;
      } catch { return null; } finally { onProgress(++done); }
    });
    const rows = Math.ceil(chunk.length / COLS);
    const c = document.createElement('canvas');
    c.width = COLS * CELL_W;
    c.height = rows * CELL_H;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.imageSmoothingQuality = 'high';
    for (const [i, bmp] of bmps.entries()) {
      const x = (i % COLS) * CELL_W, y = Math.floor(i / COLS) * CELL_H;
      if (bmp) {
        const room = { w: CELL_W - 16, h: CELL_H - LABEL - 16 };
        const k = Math.min(room.w / bmp.width, room.h / bmp.height);
        const w = bmp.width * k, h = bmp.height * k;
        ctx.drawImage(bmp, x + (CELL_W - w) / 2, y + 8 + (room.h - h) / 2, w, h);
        bmp.close();
      }
      ctx.strokeStyle = '#888';
      ctx.lineWidth = 3;
      ctx.strokeRect(x + 1.5, y + 1.5, CELL_W - 3, CELL_H - 3);
      ctx.fillStyle = '#000';
      ctx.font = 'bold 50px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`#${s + i + 1}`, x + CELL_W / 2, y + CELL_H - 12);
    }
    const blob = await new Promise<Blob>((r, j) => c.toBlob((b) => (b ? r(b) : j(new Error('Could not make the picture'))), 'image/jpeg', 0.85));
    const pad = (n: number) => String(n).padStart(4, '0');
    files.push(new File([blob], `pages-${pad(s + 1)}-${pad(s + chunk.length)}.jpg`, { type: 'image/jpeg' }));
    c.width = c.height = 0;
  }
  return files;
}

/** Share the sheets (phone: save to Photos), or download them. */
export async function shareFiles(files: File[]) {
  const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
  if (nav.canShare?.({ files })) {
    try { await nav.share({ files }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; }
  }
  for (const f of files) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(f);
    a.download = f.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
}

/**
 * Tags pasted back from Claude, one page per line: `12: tag, tag, tag ? question` (12 = the number on the sheet).
 * Returns page id → {tags, ask} for the numbers it recognizes.
 */
export function parsePasted(text: string, pages: TagPage[], known: string[]): { found: Pending; missed: number } {
  const nums = loadNums();
  const byId = new Map(pages.map((p) => [p.id, p]));
  const found: Pending = {};
  let missed = 0;
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*[-*•]?\s*#?(\d{1,5})\s*[:=.)]\s*(.*)$/);
    if (!m) continue;
    const page = byId.get(nums[String(Number(m[1]))] ?? '');
    if (!page) { missed++; continue; }
    const [tagPart, ...ask] = m[2].split('?');
    const tags = tagPart.split(/[,;]/).map((t) => t.trim()).filter(Boolean);
    found[page.id] = { tags: snapTags([...page.tags, ...tags], known), ask: ask.join('?').trim() || null };
  }
  return { found, missed };
}
