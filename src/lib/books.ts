'use client';
import { compressImage, compressPage } from './image';
import { encodePage, extFor, lossyBlob } from './pageimage';
import { currentUserId, removeImage, supabase, uploadAt } from './supabase';

export type BookFormat = 'physical' | 'scanned' | 'digital';
export const FORMATS: [BookFormat, string][] = [['physical', 'Physical'], ['scanned', 'Scanned'], ['digital', 'Digital']];

export interface Book {
  id: string; title: string; artist: string | null; series: string | null; year: number | null; isbn: string | null;
  page_count: number | null; paper_notes: string | null; cover_path: string | null;
  /** the paper the printed book is made of (shared); null = unknown */
  paper_id: string | null;
  publisher: string | null; imprint: string | null; description: string | null; pub_date: string | null;
  source_url: string | null; editions: string | null;
}
export const isPRH = (b: Pick<Book, 'publisher'>) => /penguin|random house/i.test(b.publisher ?? '');
export interface MyBook {
  id: string; book_id: string; status: 'owned' | 'wishlist' | 'finished';
  /** the main copy; formats = every copy I have (physical and digital, say) */
  format: BookFormat; formats?: BookFormat[]; drive_url: string | null; notes: string | null;
}
/** Every copy I have of a book, in the usual order (physical, scanned, digital). */
export const myFormats = (m: Pick<MyBook, 'format' | 'formats'>): BookFormat[] =>
  m.formats?.length ? FORMATS.map(([f]) => f).filter((f) => m.formats!.includes(f)) : [m.format];
export const MY_BOOK_COLS = 'id, book_id, status, format, formats, drive_url, notes';
export interface BookPage {
  id: string; book_id: string | null; page_number: number | null; title: string | null; image_path: string; source: 'pdf' | 'photo'; created_at: string; favorite: boolean;
  /** whose page it is: my friend's shared pages show up in the same book (update 037) */
  user_id?: string;
}

/** The seed used to put a "guessed from a file name" warning in paper_notes; it's not a real note, so hide it. */
const GUESSED_NOTE = /^Artist\/title guessed from a file name/i;
export const paperNotes = (b: Pick<Book, 'paper_notes'> | null | undefined) =>
  b?.paper_notes && !GUESSED_NOTE.test(b.paper_notes) ? b.paper_notes : null;

export const BOOK_COLS = 'id, title, artist, series, year, isbn, page_count, paper_notes, paper_id, cover_path, publisher, imprint, description, pub_date, source_url, editions';

/** Every artist in the shared catalog, with how many books each has (for the Artist picker). */
export const loadArtists = () => loadBookValues('artist');

/** Every publisher in the shared catalog (plus the two usual ones), with book counts. */
export const loadPublishers = () => loadBookValues('publisher', ['Penguin Random House', 'Self-published']);

async function loadBookValues(column: 'artist' | 'publisher', always: string[] = []): Promise<{ value: string; label: string; hint: string }[]> {
  const { data, error } = await supabase().from('books').select(column);
  if (error) throw new Error(error.message);
  const n = new Map<string, number>(always.map((a) => [a, 0]));
  for (const r of (data ?? []) as Record<string, string | null>[]) { const a = r[column]?.trim(); if (a) n.set(a, (n.get(a) ?? 0) + 1); }
  return [...n.entries()].sort((a, b) => a[0].localeCompare(b[0]))
    .map(([a, c]) => ({ value: a, label: a, hint: c ? `${c} book${c > 1 ? 's' : ''}` : '' }));
}

/** Put a book on my shelf (physical copy) or on my wishlist in one tap. */
export async function setMyBook(bookId: string, status: MyBook['status'] | null, format: BookFormat = 'physical') {
  const me = await currentUserId();
  if (!status) { await supabase().from('my_books').delete().eq('book_id', bookId).eq('user_id', me); return; }
  const { data } = await supabase().from('my_books').select('id').eq('book_id', bookId).eq('user_id', me).maybeSingle();
  const { error } = data
    ? await supabase().from('my_books').update({ status, ...(status === 'owned' ? { format, formats: [format] } : {}) }).eq('id', data.id)
    : await supabase().from('my_books').insert({ user_id: me, book_id: bookId, status, format, formats: [format] });
  if (error) throw new Error(error.message);
}

export async function loadBookPages(bookId: string): Promise<BookPage[]> {
  const { data, error } = await supabase()
    .from('book_pages')
    .select('id, user_id, book_id, page_number, title, image_path, source, created_at, favorite')
    .eq('book_id', bookId)
    .order('page_number', { nullsFirst: false })
    .order('created_at');
  if (error) throw new Error(error.message);
  return (data ?? []) as BookPage[];
}

const PAGE_WIDTH = 2000; // ~235 dpi across a letter page: crisp line art when printed

const canvasToBlob = (canvas: HTMLCanvasElement, quality = 0.82) => lossyBlob(canvas, quality);

async function storePage(bookId: string, blob: Blob, page: number | null, source: 'pdf' | 'photo', title?: string | null) {
  const uid = await currentUserId();
  const ext = extFor(blob);
  const path = `${uid}/books/${bookId}/${page != null ? `p${String(page).padStart(3, '0')}` : 'photo'}-${Date.now()}.${ext}`;
  await uploadAt(path, blob);
  const { data, error } = await supabase()
    .from('book_pages')
    .insert({ user_id: uid, book_id: bookId, page_number: page, image_path: path, source, title: title ?? null })
    .select('id')
    .single();
  if (error) throw new Error(error.message);
  return data.id as string;
}

/** Add a page to a book's pages, shared with my friend so she sees it when she opens the book (update 037; before
 *  it, the page is still added, just not shared). */
async function insertSharedPage(row: { user_id: string; book_id: string; page_number: number | null; image_path: string; source: 'photo'; title: string | null }) {
  const sb = supabase();
  let r = await sb.from('book_pages').insert({ ...row, shared: true }).select('id').single();
  if (r.error && /shared/i.test(r.error.message)) r = await sb.from('book_pages').insert(row).select('id').single();
  if (r.error) throw new Error(r.error.message);
  return r.data.id as string;
}

/** A page photographed or uploaded in the planner: it goes into the book's pages too. Returns the new page, whose
 *  picture the planned page uses (stored once). */
export async function addPlannedPage(bookId: string, blob: Blob, page: number | null, title: string | null): Promise<{ id: string; image_path: string }> {
  const uid = await currentUserId();
  const path = `${uid}/books/${bookId}/${page != null ? `p${String(page).padStart(3, '0')}` : 'photo'}-${Date.now()}.${extFor(blob)}`;
  await uploadAt(path, blob);
  try {
    return { id: await insertSharedPage({ user_id: uid, book_id: bookId, page_number: page, image_path: path, source: 'photo', title }), image_path: path };
  } catch (e) { await removeImage(path); throw e; }
}

/** A planned page made from a photo before this existed: put it in its book's pages now (same picture, not copied). */
export async function addPlannedToBook(project: { id: string; book_id: string; image_path: string; page_number: number | null; title: string }) {
  const uid = await currentUserId();
  const id = await insertSharedPage({ user_id: uid, book_id: project.book_id, page_number: project.page_number, image_path: project.image_path, source: 'photo', title: project.title });
  const { error } = await supabase().from('projects').update({ book_page_id: id }).eq('id', project.id);
  if (error) throw new Error(error.message);
  return id;
}

/* ---------------- PDF (rendered on this device with PDF.js) ---------------- */
type PdfDoc = { numPages: number; getPage: (n: number) => Promise<PdfPage>; destroy: () => Promise<void> };
type PdfPage = {
  getViewport: (o: { scale: number }) => { width: number; height: number };
  render: (o: { canvasContext: CanvasRenderingContext2D; viewport: unknown }) => { promise: Promise<void> };
  cleanup: () => void;
};

export async function openPdf(file: File): Promise<PdfDoc> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
  const data = new Uint8Array(await file.arrayBuffer());
  return (await pdfjs.getDocument({ data }).promise) as unknown as PdfDoc;
}

export async function renderPdfPage(doc: PdfDoc, n: number, width: number): Promise<HTMLCanvasElement> {
  const page = await doc.getPage(n);
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: width / base.width });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport }).promise;
  page.cleanup();
  return canvas;
}

/** "1-5, 8, 10-12" → [1,2,3,4,5,8,10,11,12] (clamped to the PDF) */
export function parseRange(text: string, max: number): number[] {
  const out = new Set<number>();
  for (const part of text.split(/[,\s]+/).filter(Boolean)) {
    const m = part.match(/^(\d+)(?:-(\d+))?$/);
    if (!m) continue;
    const a = +m[1], b = m[2] ? +m[2] : a;
    for (let i = Math.min(a, b); i <= Math.max(a, b); i++) if (i >= 1 && i <= max) out.add(i);
  }
  return [...out].sort((x, y) => x - y);
}

export async function importPdfPages(
  doc: PdfDoc, bookId: string, pages: number[], onProgress: (done: number) => void, cancelled: () => boolean,
) {
  let done = 0, blank = 0;
  for (const n of pages) {
    if (cancelled()) break;
    const canvas = await renderPdfPage(doc, n, PAGE_WIDTH);
    if (isBlankPage(canvas)) blank++;
    else { await storePage(bookId, await encodePage(canvas), n, 'pdf'); done++; }
    canvas.width = canvas.height = 0; // free memory on iPad
    onProgress(done + blank);
  }
  return { done, blank };
}

const plain = (t: string | null) => (t ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
type BookMatch = Pick<Book, 'id' | 'title' | 'artist' | 'cover_path'>;
export async function loadBookTitles(): Promise<BookMatch[]> {
  const { data, error } = await supabase().from('books').select('id, title, artist, cover_path').order('title');
  if (error) throw new Error(error.message);
  return (data ?? []) as BookMatch[];
}
/** The book already in the catalog with this title: same artist first, then one where either artist is unknown. */
export function sameBook(books: BookMatch[], title: string, artist: string): BookMatch | null {
  const t = plain(title), a = plain(artist);
  if (!t) return null;
  const same = books.filter((b) => plain(b.title) === t);
  return same.find((b) => plain(b.artist) === a) ?? same.find((b) => !a || !plain(b.artist)) ?? null;
}

/** "Cozy_Days (1).pdf" → "Cozy Days" */
export const titleFromFile = (name: string) =>
  name.replace(/\.pdf$/i, '').replace(/\s*\(\d+\)$/, '').replace(/[_\s]+/g, ' ').trim();

/** Add a whole PDF as a book: finds or creates the book, puts it on my shelf as digital, page 1 as the cover, and every
 *  page that isn't blank or already there. Safe to run again after it stops halfway. */
export async function addPdfBook(
  doc: PdfDoc, title: string, artist: string, onProgress: (done: number, total: number) => void, cancelled: () => boolean,
) {
  const sb = supabase(), me = await currentUserId();
  const must = ({ error }: { error: { message: string } | null }) => { if (error) throw new Error(error.message); };
  const found = sameBook(await loadBookTitles(), title, artist);
  let id = found?.id;
  if (!id) {
    const { data, error } = await sb.from('books').insert({ title: title.trim(), artist: artist.trim() || null, page_count: doc.numPages, created_by: me }).select('id').single();
    if (error) throw new Error(error.message);
    id = data.id as string;
  } else if (!found!.artist && artist.trim()) must(await sb.from('books').update({ artist: artist.trim() }).eq('id', id));

  const shelf = await sb.from('my_books').select(MY_BOOK_COLS).eq('book_id', id).eq('user_id', me).maybeSingle();
  must(shelf);
  const mine = shelf.data as MyBook | null;
  if (!mine) must(await sb.from('my_books').insert({ user_id: me, book_id: id, status: 'owned', format: 'digital', formats: ['digital'] }));
  else if (mine.status === 'wishlist') must(await sb.from('my_books').update({ status: 'owned', format: 'digital', formats: ['digital'] }).eq('id', mine.id));
  else if (!myFormats(mine).includes('digital')) must(await sb.from('my_books').update({ formats: [...myFormats(mine), 'digital'] }).eq('id', mine.id));

  if (!found?.cover_path) {
    try { await setCoverFromCanvas(id, await renderPdfPage(doc, 1, 360)); } catch { /* the book keeps its flower */ }
  }
  const have = new Set((await loadBookPages(id)).filter((p) => p.source === 'pdf' && p.user_id === me).map((p) => p.page_number));
  const pages = Array.from({ length: doc.numPages }, (_, i) => i + 1).filter((n) => !have.has(n));
  onProgress(0, pages.length);
  const { done, blank } = await importPdfPages(doc, id, pages, (d) => onProgress(d, pages.length), cancelled);
  return { id, done, blank };
}

/** A page that is (almost) all white: under 0.2% ink once shrunk, ignoring a thin edge where scans pick up shadows. */
export function isBlankPage(canvas: HTMLCanvasElement): boolean {
  const w = 240, h = Math.max(1, Math.round((canvas.height / canvas.width) * w));
  const small = document.createElement('canvas');
  small.width = w; small.height = h;
  const ctx = small.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(canvas, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data;
  const mx = Math.round(w * 0.04), my = Math.round(h * 0.04);
  let ink = 0, total = 0;
  for (let y = my; y < h - my; y++) for (let x = mx; x < w - mx; x++) {
    const i = (y * w + x) * 4;
    total++;
    if (px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114 < 200) ink++;
  }
  small.width = small.height = 0;
  return ink / total < 0.002;
}

export async function setCoverFromCanvas(bookId: string, canvas: HTMLCanvasElement) {
  const small = document.createElement('canvas');
  const scale = 360 / canvas.width;
  small.width = 360;
  small.height = Math.round(canvas.height * scale);
  small.getContext('2d')!.drawImage(canvas, 0, 0, small.width, small.height);
  await setCoverBlob(bookId, await canvasToBlob(small, 0.82));
}

export async function setCoverBlob(bookId: string, blob: Blob) {
  const path = `covers/${bookId}-${Date.now()}.${extFor(blob)}`;
  await uploadAt(path, blob);
  const { error } = await supabase().from('books').update({ cover_path: path }).eq('id', bookId);
  if (error) throw new Error(error.message);
}

export async function setCoverFromFile(bookId: string, file: Blob) {
  await setCoverBlob(bookId, await compressImage(file, 360, 0.82));
}

/** Get a cover from the internet (via /api/cover): a link to an image or a book page, or "find it" by ISBN + the book's page. */
export async function fetchCover(req: { url: string } | { isbn?: string | null; page?: string | null }): Promise<Blob> {
  const r = await fetch('/api/cover', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(req) });
  if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? 'Could not get the cover');
  const b = await r.blob();
  if (!b.type.startsWith('image/')) throw new Error('That link is not a picture');
  return b;
}

/** Fill in covers for books that have an ISBN or a shop/publisher link but no cover yet. */
export async function findMissingCovers(books: Pick<Book, 'id' | 'isbn' | 'source_url' | 'cover_path'>[], onProgress: (done: number, found: number) => void) {
  const todo = books.filter((b) => !b.cover_path && (b.isbn || b.source_url));
  let found = 0;
  for (const [i, b] of todo.entries()) {
    try {
      await setCoverFromFile(b.id, await fetchCover({ isbn: b.isbn, page: b.source_url }));
      found++;
    } catch { /* skip: the book keeps its flower */ }
    onProgress(i + 1, found);
  }
  return { tried: todo.length, found };
}

/* ---------------- photos / images ---------------- */
/** prepared = the images are already cleaned up and sized (see PagePhotoSheet), so upload them as they are. */
export async function importPhotoPages(bookId: string, files: Blob[], startAt: number | null, onProgress: (done: number) => void, prepared = false) {
  let done = 0;
  const ids: string[] = [];
  for (const f of files) {
    const blob = prepared ? f : await compressPage(f, PAGE_WIDTH);
    ids.push(await storePage(bookId, blob, startAt != null ? startAt + done : null, 'photo'));
    onProgress(++done);
  }
  return ids;
}

/* ---------------- favorites: pages saved for future coloring ---------------- */
export async function setFavorite(pageId: string, favorite: boolean) {
  const { error } = await supabase().from('book_pages').update({ favorite, favorited_at: favorite ? new Date().toISOString() : null }).eq('id', pageId);
  if (error) throw new Error(error.message);
}

export interface FavoritePage extends BookPage { books: { id: string; title: string; artist: string | null } | null }
export async function loadFavoritePages(): Promise<FavoritePage[]> {
  const me = await currentUserId();
  const { data, error } = await supabase()
    .from('book_pages')
    .select('id, book_id, page_number, title, image_path, source, created_at, favorite, books(id, title, artist)')
    .eq('user_id', me)
    .eq('favorite', true)
    .order('favorited_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as FavoritePage[];
}

// When I last opened each book on this device, for the Books "Recent" tab
const OPENED_KEY = 'books:opened';
export function bookOpenedTimes(): Record<string, number> {
  try { return JSON.parse(localStorage.getItem(OPENED_KEY) ?? '{}') ?? {}; } catch { return {}; }
}
export function markBookOpened(id: string) {
  try {
    const all = { ...bookOpenedTimes(), [id]: Date.now() };
    const keep = Object.entries(all).sort((a, b) => b[1] - a[1]).slice(0, 60);
    localStorage.setItem(OPENED_KEY, JSON.stringify(Object.fromEntries(keep)));
  } catch { /* storage off */ }
}
