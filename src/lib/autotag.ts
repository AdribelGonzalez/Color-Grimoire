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

/* ---------- free route: export sheets of pages for Claude in chat, paste its tags back ---------- */

/** Short code per page (start of its id), long enough to be unique among these pages. */
export function pageCodes(pages: TagPage[]): Map<string, string> {
  for (let n = 5; n <= 36; n++) {
    const codes = pages.map((p) => p.id.replace(/-/g, '').slice(0, n));
    if (new Set(codes).size === codes.length) return new Map(pages.map((p, i) => [p.id, codes[i]]));
  }
  return new Map(pages.map((p) => [p.id, p.id]));
}

const COLS = 3, ROWS = 3, CELL_W = 560, CELL_H = 760, LABEL = 56;

/** Contact sheets: 9 pages per picture, each with its code underneath. */
export async function exportSheets(pages: TagPage[], onProgress: (done: number) => void): Promise<File[]> {
  const codes = pageCodes(pages);
  const per = COLS * ROWS;
  const files: File[] = [];
  let done = 0;
  for (let s = 0; s < pages.length; s += per) {
    const chunk = pages.slice(s, s + per);
    const rows = Math.ceil(chunk.length / COLS);
    const c = document.createElement('canvas');
    c.width = COLS * CELL_W;
    c.height = rows * CELL_H;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    for (const [i, p] of chunk.entries()) {
      const x = (i % COLS) * CELL_W, y = Math.floor(i / COLS) * CELL_H;
      try {
        const bmp = await createImageBitmap(await downloadImage(p.image_path));
        const room = { w: CELL_W - 24, h: CELL_H - LABEL - 24 };
        const k = Math.min(room.w / bmp.width, room.h / bmp.height);
        const w = bmp.width * k, h = bmp.height * k;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(bmp, x + (CELL_W - w) / 2, y + 12 + (room.h - h) / 2, w, h);
        bmp.close();
      } catch { /* leave the cell blank */ }
      ctx.strokeStyle = '#999';
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 1, y + 1, CELL_W - 2, CELL_H - 2);
      ctx.fillStyle = '#000';
      ctx.font = 'bold 40px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(codes.get(p.id)!, x + CELL_W / 2, y + CELL_H - 16);
      onProgress(++done);
    }
    const blob = await new Promise<Blob>((r, j) => c.toBlob((b) => (b ? r(b) : j(new Error('Could not make the picture'))), 'image/jpeg', 0.85));
    files.push(new File([blob], `pages-${String(files.length + 1).padStart(2, '0')}.jpg`, { type: 'image/jpeg' }));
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
 * Tags pasted back from Claude, one page per line: `code: tag, tag, tag ? question`.
 * Returns page id → {tags, ask} for the codes it recognizes.
 */
export function parsePasted(text: string, pages: TagPage[], known: string[]): { found: Pending; missed: number } {
  const byCode = new Map<string, TagPage>();
  for (const [id, code] of pageCodes(pages)) byCode.set(code.toLowerCase(), pages.find((p) => p.id === id)!);
  const found: Pending = {};
  let missed = 0;
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*[-*•]?\s*`?([0-9a-f]{5,36})`?\s*[:=]\s*(.*)$/i);
    if (!m) continue;
    const page = byCode.get(m[1].toLowerCase()) ?? pages.find((p) => p.id.replace(/-/g, '').startsWith(m[1].toLowerCase()));
    if (!page) { missed++; continue; }
    const [tagPart, ...ask] = m[2].split('?');
    const tags = tagPart.split(/[,;]/).map((t) => t.trim()).filter(Boolean);
    found[page.id] = { tags: snapTags([...page.tags, ...tags], known), ask: ask.join('?').trim() || null };
  }
  return { found, missed };
}
