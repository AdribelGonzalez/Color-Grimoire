'use client';
// Tutorials from my tutorial books (update 044). Each one is two pictures that travel together: the book's color
// steps, for the screen, and its blank practice drawing, which the worksheet card on the print sheet is drawn
// around. They show in Patterns > Tutorials, print as worksheet cards and open in coloring sessions as steps,
// worksheet or both. The pictures are scans of a book I own, so tutorials are only mine: they aren't shared.
// Tutorials from the web (update 047) sit next to them: a video, a pin or a post, kept as its link and one picture
// (the video's thumbnail, or my screenshot). They have no practice drawing of their own, so the worksheet's drawing
// is a choice, for every tutorial: its own, another tutorial's, one of my practice drawings, an empty box, or none.
import { useEffect, useState } from 'react';
import { BUCKET, currentUserId, downloadImage, removeImage, supabase, uploadImage } from '@/lib/supabase';
import { fitImage, loadBitmap } from '@/lib/image';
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
  /** its own practice drawing: every book tutorial has one, a tutorial from the web doesn't */
  drawing_path: string | null; drawing_w: number; drawing_h: number;
  tags: string[];
  /** found on the web (a video, a pin, a post), not in one of my tutorial books. Then `book` is the site
   *  ("TikTok") and `artist` who made it */
  online: boolean;
  /** where to watch or read it */
  link: string | null;
  /** the drawing its worksheet prints with (see artOf); null = its own, or an empty box when it has none */
  drawing: string | null;
}

export const TUTORIALS_UPDATE = '044_tutorials.sql';
export const WEB_UPDATE = '047_online_tutorials_and_drawings.sql';
const COLS_044 = 'id, key, name, book, artist, section, page, position, swatches, colors, my_colors, steps_path, steps_w, steps_h, drawing_path, drawing_w, drawing_h, tags';
const COLS = COLS_044 + ', online, link, drawing';
const isHex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
/** update 047 hasn't been run yet: its columns or its table aren't there */
const needs047 = (msg: string) => /online|\blink\b|drawing|schema cache/i.test(msg) && /(does not exist|schema cache|not find)/i.test(msg);
let webReady = true;
/** Whether tutorials from the web can be saved yet (false until update 047 is run); known after loadTutorials. */
export const webTutorialsReady = () => webReady;

function fromRow(r: Tutorial): Tutorial {
  return {
    ...r,
    online: !!r.online, link: r.link || null, drawing: r.drawing || null, drawing_path: r.drawing_path || null,
    swatches: Math.max(0, Math.min(24, Math.round(+r.swatches) || 0)),
    colors: (Array.isArray(r.colors) ? r.colors : []).filter(isHex),
    my_colors: (Array.isArray(r.my_colors) ? r.my_colors : []).map((c) => (c && typeof c === 'object' && isHex(c.hex) ? { key: c.key ?? null, code: String(c.code ?? ''), hex: c.hex, name: String(c.name ?? '') } : null)),
    tags: Array.isArray(r.tags) ? r.tags : [],
  };
}

/** My tutorials, in the order of their books. Throws when the table isn't there yet (see tableMissing). */
export async function loadTutorials(): Promise<Tutorial[]> {
  const me = await currentUserId();
  const get = (cols: string) => supabase().from('tutorials').select(cols).eq('user_id', me).order('book').order('position').order('created_at', { ascending: false });
  let { data, error } = await get(COLS);
  webReady = !(error && needs047(error.message));
  if (!webReady) ({ data, error } = await get(COLS_044)); // before update 047: my book tutorials, as they were
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as Tutorial[]).map(fromRow);
}

/** "Bogiki · How to Color Cozy Things" */
export const bookOf = (t: Pick<Tutorial, 'artist' | 'book'>) => (t.artist ? `${t.artist} · ${t.book}` : t.book);
/** "Bogiki · How to Color Cozy Things · p. 12" */
export const whereOf = (t: Pick<Tutorial, 'artist' | 'book' | 'page'>) => bookOf(t) + (t.page != null ? ` · p. ${t.page}` : '');

/** The group every tutorial from the web sits in, next to my tutorial books. */
export const WEB_BOOK = 'From the web';
export interface TBook { name: string; count: number; sections: { name: string; list: Tutorial[] }[] }
/** Tutorials grouped the way the books are: by book, then by its chapters, in the book's order. The ones from
 *  the web are one more "book", last, with a chapter for each site. */
export function byBook(list: Tutorial[]): TBook[] {
  const books = new Map<string, TBook>();
  for (const t of [...list.filter((x) => !x.online), ...list.filter((x) => x.online)]) {
    const b = t.online ? WEB_BOOK : bookOf(t);
    if (!books.has(b)) books.set(b, { name: b, count: 0, sections: [] });
    const book = books.get(b)!, s = t.online ? t.book : t.section ?? '';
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

// ------------------------------------------------------------------ practice drawings (update 047)
/** A blank drawing to practice on: from one of my practice workbooks, or one I uploaded. */
export interface Drawing {
  id: string;
  key: string;
  name: string;
  /** the workbook's title, or MY_DRAWINGS for one I uploaded */
  book: string;
  artist: string | null;
  /** what it is good for: "Glass, metal & wood", "People"… */
  section: string | null;
  position: number;
  path: string; w: number; h: number;
  tags: string[];
}
export const MY_DRAWINGS = 'My drawings';
const D_COLS = 'id, key, name, book, artist, section, position, path, w, h, tags';
/** My practice drawings, in their groups' order; none before update 047. */
export async function loadDrawings(): Promise<Drawing[]> {
  const { data, error } = await supabase().from('drawings').select(D_COLS).eq('user_id', await currentUserId()).order('position').order('created_at');
  if (error) { if (needs047(error.message) || /drawings/i.test(error.message)) return []; throw new Error(error.message); }
  return ((data ?? []) as Drawing[]).map((d) => ({ ...d, tags: Array.isArray(d.tags) ? d.tags : [] }));
}
/** A picture of mine as a practice drawing (a screenshot of line art, a photo of a sketch), to use again. */
export async function addDrawing(file: Blob, name: string): Promise<Drawing> {
  const img = await loadBitmap(file);
  const blob = await fitImage(img, 1200, 0.9);
  const [w, h] = sizeOf(img, 1200);
  const path = await uploadImage(blob, 'tutorials', 'drawing');
  const { data, error } = await supabase().from('drawings').insert({
    user_id: await currentUserId(), key: 'mine/' + crypto.randomUUID(), name: name.trim() || 'My drawing', book: MY_DRAWINGS, section: MY_DRAWINGS,
    position: 100000 + Math.floor(Date.now() / 1000) % 1000000, path, w, h,
  }).select(D_COLS).single();
  if (error) { await removeImage(path); throw new Error(needs047(error.message) ? WEB_UPDATE_MSG : error.message); }
  return data as Drawing;
}
export async function deleteDrawing(d: Drawing) {
  const { error } = await supabase().from('drawings').delete().eq('id', d.id);
  if (error) throw new Error(error.message);
  await removeImage(d.path);
}
const sizeOf = (img: ImageBitmap | HTMLImageElement, max: number): [number, number] => {
  const [w, h] = 'naturalWidth' in img ? [img.naturalWidth, img.naturalHeight] : [img.width, img.height];
  const k = Math.min(1, max / Math.max(w, h, 1));
  return [Math.round(w * k), Math.round(h * k)];
};

// ------------------------------------------------------------------ the drawing a worksheet prints with
/** 'own' (the tutorial's own practice drawing), 'box' (an empty box to draw in), 'none' (no drawing: more room
 *  for swatches and tests), 't:<tutorial id>' (another tutorial's drawing) or 'd:<drawing id>' (a practice drawing). */
export type ArtPick = string;
export type Art = { kind: 'pic'; path: string; name: string } | { kind: 'box' } | { kind: 'none' };
export interface ArtLib { tutorials: Map<string, Tutorial>; drawings: Map<string, Drawing> }
/** What a tutorial's worksheet draws: the card's own choice first, then the tutorial's, then its own drawing
 *  (an empty box when it has none, or when the chosen drawing is gone). */
export function artOf(t: Tutorial, pick: ArtPick | null | undefined, lib: ArtLib): Art {
  const v = pick || t.drawing || 'own';
  if (v === 'none') return { kind: 'none' };
  if (v.startsWith('d:')) { const d = lib.drawings.get(v.slice(2)); if (d) return { kind: 'pic', path: d.path, name: d.name }; }
  if (v.startsWith('t:')) { const o = lib.tutorials.get(v.slice(2)); if (o?.drawing_path) return { kind: 'pic', path: o.drawing_path, name: o.name }; }
  if (v !== 'box' && t.drawing_path) return { kind: 'pic', path: t.drawing_path, name: 'Its own drawing' };
  return { kind: 'box' };
}
/** The choice in words, for a button: "Mushroom", "An empty box"… */
export function artName(a: Art): string {
  return a.kind === 'pic' ? a.name : a.kind === 'none' ? 'No drawing' : 'An empty box';
}
/** A small picture that stands for the tutorial in lists: the drawing its worksheet uses, else its own picture. */
export const tilePic = (t: Tutorial, lib: ArtLib): string => { const a = artOf(t, null, lib); return a.kind === 'pic' ? a.path : t.steps_path; };

// ------------------------------------------------------------------ tutorials from the web
export const WEB_UPDATE_MSG = `Tutorials from the web need a one-time update in Supabase first: supabase/migrations/${WEB_UPDATE}.`;
/** "TikTok" for a tiktok.com link; the site's address for one I don't know by name; '' for no link. */
export function siteOf(link: string): string {
  let host = '';
  try { host = new URL(link.trim()).hostname.replace(/^(www|m|vm|vt|l)\./, '').toLowerCase(); } catch { return ''; }
  if (/youtu\.?be/.test(host)) return 'YouTube';
  if (/tiktok/.test(host)) return 'TikTok';
  if (/pinterest|pin\.it/.test(host)) return 'Pinterest';
  if (/instagram/.test(host)) return 'Instagram';
  if (/facebook|fb\.watch/.test(host)) return 'Facebook';
  return host;
}
export const isLink = (s: string) => /^https?:\/\/\S+\.\S+/i.test(s.trim());

/** The picture a link shows (a video's thumbnail, a post's picture) and its title, when the site gives them. */
export async function linkPicture(link: string): Promise<{ file: File; title: string; by: string }> {
  const r = await fetch('/api/cover', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: link }) });
  if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? 'Could not get the picture');
  const b = await r.blob();
  if (!b.type.startsWith('image/')) throw new Error('That link is not a picture');
  const head = (k: string) => { try { return decodeURIComponent(r.headers.get(k) ?? ''); } catch { return ''; } };
  return { file: new File([b], `link.${b.type.split('/')[1] || 'jpg'}`, { type: b.type }), title: head('X-Title'), by: head('X-Author') };
}

export interface WebTutorial {
  name: string;
  link: string;
  /** the site or where I found it ("TikTok", "A friend's blog"); empty = worked out from the link */
  from: string;
  /** who made it */
  by: string;
  swatches: number;
  tags: string[];
  drawing: ArtPick | null;
}
const webRow = (v: WebTutorial) => ({
  name: v.name.trim() || 'Tutorial', link: v.link.trim() || null, book: v.from.trim() || siteOf(v.link) || 'Saved by me', artist: v.by.trim() || null,
  swatches: Math.max(0, Math.min(18, Math.round(v.swatches) || 0)), tags: v.tags, drawing: v.drawing && v.drawing !== 'own' ? v.drawing : null,
});
/** Save a tutorial I found online, with its picture (shrunk first, like inspiration pictures). */
export async function addWebTutorial(v: WebTutorial, picture: Blob): Promise<Tutorial> {
  const img = await loadBitmap(picture);
  const blob = await fitImage(img, 1600, 0.82);
  const [w, h] = sizeOf(img, 1600);
  const steps_path = await uploadImage(blob, 'tutorials', 'web');
  const { data, error } = await supabase().from('tutorials').insert({
    user_id: await currentUserId(), key: 'web/' + crypto.randomUUID(), online: true, position: Math.floor(Math.random() * 1000),
    steps_path, steps_w: w, steps_h: h, ...webRow(v),
  }).select(COLS).single();
  if (error) { await removeImage(steps_path); throw new Error(needs047(error.message) ? WEB_UPDATE_MSG : error.message); }
  return fromRow(data as unknown as Tutorial);
}
/** Change a tutorial from the web; a new picture replaces the old one. */
export async function updateWebTutorial(t: Tutorial, v: WebTutorial, picture?: Blob | null): Promise<Tutorial> {
  let pic: { steps_path: string; steps_w: number; steps_h: number } | null = null;
  if (picture) {
    const img = await loadBitmap(picture);
    const [w, h] = sizeOf(img, 1600);
    pic = { steps_path: await uploadImage(await fitImage(img, 1600, 0.82), 'tutorials', 'web'), steps_w: w, steps_h: h };
  }
  const { data, error } = await supabase().from('tutorials').update({ ...webRow(v), ...(pic ?? {}) }).eq('id', t.id).select(COLS).single();
  if (error) { if (pic) await removeImage(pic.steps_path); throw new Error(error.message); }
  if (pic) await removeImage(t.steps_path);
  return fromRow(data as unknown as Tutorial);
}
/** The drawing a tutorial's worksheet uses from now on (any tutorial, book ones too); 'own' or null = its own. */
export async function setTutorialDrawing(id: string, pick: ArtPick | null) {
  const { error } = await supabase().from('tutorials').update({ drawing: pick && pick !== 'own' ? pick : null }).eq('id', id);
  if (error) throw new Error(needs047(error.message) ? WEB_UPDATE_MSG : error.message);
}
/** Remove a tutorial from the web, and its picture. (Book tutorials come and go with their book's import.) */
export async function deleteWebTutorial(t: Tutorial) {
  const { error } = await supabase().from('tutorials').delete().eq('id', t.id).eq('online', true);
  if (error) throw new Error(error.message);
  await removeImage(t.steps_path);
}
/** A tutorial saved earlier as Inspiration becomes a tutorial: its picture is copied, so the two don't share a file. */
export async function tutorialFromPicture(path: string, v: WebTutorial): Promise<Tutorial> {
  return addWebTutorial(v, await downloadImage(path));
}
