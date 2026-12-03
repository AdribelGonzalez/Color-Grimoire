'use client';
// Tags across the whole grimoire: colors (stash), palettes, inspiration, planned pages and book pages.
// Everything here is small personal data, so we load it once and group by tag in the browser.
import { loadStash, saveShared, savePersonal, type StashEntry } from './data';
import { cleanTag } from './tagMatch';
import { loadPalettes, type Palette } from './palettes';
import { loadInspirations, type Inspiration } from './inspiration';
import { currentUserId, supabase } from './supabase';
import { STARTER_TAGS } from '@/components/ui';
import type { PSpec } from './library/patterns';

export const CATEGORIES = [
  ['finished_page', 'Finished page'],
  ['effect', 'Effect'],
  ['technique', 'Technique'],
  ['tutorial', 'Tutorial'],
  ['palette', 'Color palette'],
  ['reference', 'Reference'],
] as const;
export type Category = (typeof CATEGORIES)[number][0];
export const categoryLabel = (c: string | null | undefined) => CATEGORIES.find((x) => x[0] === c)?.[1] ?? 'Finished page';

export const INSPIRATION_TAGS = ['coastal', 'cozy', 'autumn', 'glow', 'shading', 'blending', 'texture', 'night sky', 'water', 'gradient'];

export interface TaggedProject { id: string; title: string; image_path: string | null; finished_image_path: string | null; status: string; tags: string[] }
export interface TaggedPage { id: string; book_id: string | null; page_number: number | null; image_path: string; tags: string[]; books: { title: string } | null }

export interface TaggedBook { id: string; book_id: string; tags: string[]; books: { id: string; title: string; artist: string | null; cover_path: string | null } | null }
export interface TaggedBlend { id: string; name: string; colors: ({ hex: string } | null)[]; tags: string[] }
export interface TaggedFinished { id: string; title: string | null; image_path: string; thumb_path: string | null; tags: string[] }

export interface TagIndex {
  /** my whole stash (for color matching in the swatch sheet) */
  stash: StashEntry[];
  colors: StashEntry[];
  palettes: Palette[];
  inspiration: Inspiration[];
  projects: TaggedProject[];
  pages: TaggedPage[];
  patterns: { id: string; name: string; tags: string[]; image_path: string | null; spec: PSpec | null }[];
  books: TaggedBook[];
  blends: TaggedBlend[];
  finished: TaggedFinished[];
  /** tag → how many things carry it, most used first */
  counts: [string, number][];
}

const norm = cleanTag;

export async function loadTagIndex(): Promise<TagIndex> {
  const sb = supabase();
  const me = await currentUserId();
  const [stash, pals, insp, proj, pages, pats, books, blends, fin] = await Promise.allSettled([
    loadStash(),
    loadPalettes(),
    loadInspirations(),
    sb.from('projects').select('id, title, image_path, finished_image_path, status, tags').eq('user_id', me),
    sb.from('book_pages').select('id, book_id, page_number, image_path, tags, books(title)').eq('user_id', me),
    sb.from('patterns').select('id, name, tags, image_path, spec').eq('user_id', me),
    sb.from('my_books').select('id, book_id, tags, books(id, title, artist, cover_path)').eq('user_id', me),
    sb.from('blends').select('id, name, colors, tags').eq('user_id', me),
    sb.from('finished_pieces').select('id, title, image_path, thumb_path, tags').eq('user_id', me),
  ]);
  const rows = <T,>(r: PromiseSettledResult<{ data: unknown }>) => ((r.status === 'fulfilled' ? r.value.data : null) ?? []) as T[];
  const ok = <T,>(r: PromiseSettledResult<T>, d: T) => (r.status === 'fulfilled' ? r.value : d);
  const tagged = <T extends { tags?: string[] | null }>(xs: T[]) => xs.filter((x) => (x.tags ?? []).length > 0);
  const entries = ok(stash, { entries: [] as StashEntry[] } as Awaited<ReturnType<typeof loadStash>>).entries;
  const idx: TagIndex = {
    stash: entries,
    colors: tagged(entries),
    palettes: tagged(ok(pals, [] as Palette[])),
    inspiration: tagged(ok(insp, [] as Inspiration[])),
    projects: tagged(((proj.status === 'fulfilled' ? proj.value.data : null) ?? []) as TaggedProject[]),
    pages: tagged(((pages.status === 'fulfilled' ? pages.value.data : null) ?? []) as unknown as TaggedPage[]),
    patterns: tagged(rows<TagIndex['patterns'][number]>(pats)),
    books: tagged(rows<TaggedBook>(books)),
    blends: tagged(rows<TaggedBlend>(blends)),
    finished: tagged(rows<TaggedFinished>(fin)),
    counts: [],
  };
  const n = new Map<string, number>();
  for (const list of [idx.colors, idx.palettes, idx.inspiration, idx.projects, idx.pages, idx.patterns, idx.books, idx.blends, idx.finished] as { tags?: string[] | null }[][])
    for (const x of list) for (const t of new Set((x.tags ?? []).map(norm))) n.set(t, (n.get(t) ?? 0) + 1);
  idx.counts = [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return idx;
}

/** Everything carrying one tag. */
export const withTag = (idx: TagIndex, tag: string) => withTags(idx, [tag], 'any');

/** Everything carrying any (or all) of these tags, best matches first. */
export function withTags(idx: TagIndex, tags: string[], mode: 'any' | 'all' = 'any') {
  const want = [...new Set(tags.map(norm))];
  const hits = (x: { tags?: string[] | null }) => { const h = new Set((x.tags ?? []).map(norm)); return want.filter((t) => h.has(t)).length; };
  const pick = <T extends { tags?: string[] | null }>(xs: T[]) =>
    xs.map((x) => [x, hits(x)] as const)
      .filter(([, n]) => (mode === 'all' ? n === want.length : n > 0))
      .sort((a, b) => b[1] - a[1])
      .map(([x]) => x);
  return {
    colors: pick(idx.colors),
    palettes: pick(idx.palettes),
    inspiration: pick(idx.inspiration),
    projects: pick(idx.projects),
    pages: pick(idx.pages),
    books: pick(idx.books),
    patterns: pick(idx.patterns),
    blends: pick(idx.blends),
    finished: pick(idx.finished),
  };
}

export type TagTable = 'projects' | 'book_pages' | 'inspirations' | 'my_books' | 'blends' | 'finished_pieces' | 'patterns';

/** Tag suggestions: the ones I already use first, then a few starters. */
export async function tagSuggestions(extra: string[] = []): Promise<string[]> {
  const idx = await loadTagIndex().catch(() => null);
  return [...new Set([...(idx?.counts.map((c) => c[0]) ?? []), ...extra, ...INSPIRATION_TAGS, ...STARTER_TAGS])];
}

export async function setTags(table: TagTable, id: string, tags: string[]) {
  const { error } = await supabase().from(table).update({ tags: [...new Set(tags.map(norm).filter(Boolean))] }).eq('id', id);
  if (error) throw new Error(error.message);
  forgetKnownTags();
}

/* ---------- every tag I already use, for autocomplete in each tag box ---------- */
let known: { at: number; p: Promise<[string, number][]> } | null = null;

/** Tags I already use with how often, most used first. Cached for a minute across all tag boxes. */
export function knownTags(): Promise<[string, number][]> {
  if (!known || Date.now() - known.at > 60_000)
    known = { at: Date.now(), p: loadTagIndex().then((i) => i.counts).catch(() => { known = null; return []; }) };
  return known.p;
}
export const forgetKnownTags = () => { known = null; };
/** A tag just typed into a box: offer it right away in the other boxes too, before the next reload. */
export function rememberTag(tag: string) {
  const t = norm(tag);
  if (!known || !t) return;
  const at = known.at;
  known = { at, p: known.p.then((c) => (c.some(([x]) => x === t) ? c : [...c, [t, 1] as [string, number]])) };
}

/**
 * Merge duplicate tags: every color, palette, inspiration, planned page and book page tagged with
 * one of `from` gets `to` instead. Returns how many things changed.
 */
export async function mergeTags(idx: TagIndex, from: string[], to: string): Promise<number> {
  const gone = new Set(from.map(norm));
  const target = norm(to);
  gone.delete(target);
  const swap = (tags: string[] | null | undefined) => {
    const t = tags ?? [];
    if (!t.some((x) => gone.has(norm(x)))) return null;
    return [...new Set(t.map((x) => (gone.has(norm(x)) ? target : norm(x))))];
  };
  const sb = supabase();
  const jobs: (() => Promise<unknown>)[] = [];
  for (const e of idx.colors) {
    const t = swap(e.tags);
    if (t) jobs.push(() => (e.catalogColorId ? saveShared(e, { tags: t }) : savePersonal(e, { tags: t })));
  }
  const tables: ['palettes' | TagTable, { id: string; tags?: string[] | null }[]][] = [
    ['palettes', idx.palettes], ['inspirations', idx.inspiration], ['projects', idx.projects], ['book_pages', idx.pages], ['patterns', idx.patterns],
    ['my_books', idx.books], ['blends', idx.blends], ['finished_pieces', idx.finished],
  ];
  for (const [table, list] of tables)
    for (const x of list) {
      const t = swap(x.tags);
      if (t) jobs.push(async () => { const { error } = await sb.from(table).update({ tags: t }).eq('id', x.id); if (error) throw new Error(error.message); });
    }
  for (const j of jobs) await j();
  forgetKnownTags();
  return jobs.length;
}
