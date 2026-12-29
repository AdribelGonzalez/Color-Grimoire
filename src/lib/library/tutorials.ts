'use client';
// Tutorials from my tutorial books (update 044). Each one is two pictures that travel together: the book's color
// steps, for the screen, and its blank practice drawing, which the worksheet card on the print sheet is drawn
// around. They show in Patterns > Tutorials, print as worksheet cards and open in coloring sessions as steps,
// worksheet or both. The pictures are scans of a book I own, so tutorials are only mine: they aren't shared.
import { useEffect, useState } from 'react';
import { BUCKET, currentUserId, supabase } from '@/lib/supabase';
import type { LColor } from './markers';

export interface Tutorial {
  id: string;
  /** the book and the tutorial's place in it */
  key: string;
  name: string;
  book: string;
  artist: string | null;
  section: string | null;
  /** the book's printed page number */
  page: number | null;
  /** its order in the book */
  position: number;
  /** how many numbered swatches its worksheet gets */
  swatches: number;
  /** the book's color for each number, when it prints them */
  colors: string[];
  /** my marker for each number, once I've picked them */
  my_colors: (LColor | null)[];
  steps_path: string; steps_w: number; steps_h: number;
  drawing_path: string; drawing_w: number; drawing_h: number;
  tags: string[];
}

export const TUTORIALS_UPDATE = '044_tutorials.sql';
const COLS = 'id, key, name, book, artist, section, page, position, swatches, colors, my_colors, steps_path, steps_w, steps_h, drawing_path, drawing_w, drawing_h, tags';
const isHex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);

function fromRow(r: Tutorial): Tutorial {
  return {
    ...r,
    swatches: Math.max(0, Math.min(24, Math.round(+r.swatches) || 0)),
    colors: (Array.isArray(r.colors) ? r.colors : []).filter(isHex),
    my_colors: (Array.isArray(r.my_colors) ? r.my_colors : []).map((c) => (c && typeof c === 'object' && isHex(c.hex) ? { key: c.key ?? null, code: String(c.code ?? ''), hex: c.hex, name: String(c.name ?? '') } : null)),
    tags: Array.isArray(r.tags) ? r.tags : [],
  };
}

/** My tutorials, in the order of their books. Throws when the table isn't there yet (see tableMissing). */
export async function loadTutorials(): Promise<Tutorial[]> {
  const { data, error } = await supabase().from('tutorials').select(COLS).eq('user_id', await currentUserId()).order('book').order('position');
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as Tutorial[]).map(fromRow);
}

/** "Bogiki · How to Color Cozy Things" */
export const bookOf = (t: Pick<Tutorial, 'artist' | 'book'>) => (t.artist ? `${t.artist} · ${t.book}` : t.book);
/** "Bogiki · How to Color Cozy Things · p. 12" */
export const whereOf = (t: Pick<Tutorial, 'artist' | 'book' | 'page'>) => bookOf(t) + (t.page != null ? ` · p. ${t.page}` : '');

export interface TBook { name: string; count: number; sections: { name: string; list: Tutorial[] }[] }
/** Tutorials grouped the way the books are: by book, then by its chapters, in the book's order. */
export function byBook(list: Tutorial[]): TBook[] {
  const books = new Map<string, TBook>();
  for (const t of list) {
    const b = bookOf(t);
    if (!books.has(b)) books.set(b, { name: b, count: 0, sections: [] });
    const book = books.get(b)!, s = t.section ?? '';
    let sec = book.sections.find((x) => x.name === s);
    if (!sec) book.sections.push((sec = { name: s, list: [] }));
    sec.list.push(t);
    book.count++;
  }
  return [...books.values()];
}

// ------------------------------------------------------------------ picture links, many at once
const urls = new Map<string, { url: string; exp: number }>();
/** Links for many pictures in one request (a page of tutorials shows a lot of them). */
export async function pictureUrls(paths: string[]): Promise<Map<string, string>> {
  const now = Date.now(), out = new Map<string, string>();
  const need = [...new Set(paths)].filter((p) => { const hit = urls.get(p); if (hit && hit.exp > now) { out.set(p, hit.url); return false; } return !!p; });
  for (let i = 0; i < need.length; i += 100) {
    const { data } = await supabase().storage.from(BUCKET).createSignedUrls(need.slice(i, i + 100), 60 * 60);
    for (const d of data ?? []) if (d.path && d.signedUrl) { urls.set(d.path, { url: d.signedUrl, exp: now + 55 * 60 * 1000 }); out.set(d.path, d.signedUrl); }
  }
  return out;
}
/** The links for these pictures, filled in once they're known. */
export function usePictureUrls(paths: string[]): Map<string, string> {
  const [map, setMap] = useState<Map<string, string>>(new Map());
  const key = paths.join('|');
  useEffect(() => {
    let live = true;
    if (paths.length) pictureUrls(paths).then((m) => live && setMap(m)).catch(() => {});
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return map;
}
