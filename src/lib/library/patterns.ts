'use client';
// The pattern library: a picture of a pattern (cropped twice, a square for the tall card and a wide box for
// the small one, so either card can be printed, and saved small, like the Inspiration board) or one made here (dots, stripes, gingham, plaid, zigzag, waves, scales, or my shapes).
// A picture keeps the colors found in it, so it can be matched again to another marker set later.
import { rgbToHex, rgbToLab, type Lab, type RGB } from '@/lib/color';
import { currentUserId, removeImage, signedUrl, supabase, uploadImage } from '@/lib/supabase';
import { dE, nearestMarker, type LColor, type Marker } from './markers';
import { copyPicture, loadSharedWithMe, tryShared, type FromFriend } from '@/lib/sharing';

export type PFrom = 'drew' | 'online' | 'book' | 'other' | 'made';
export type PLayout = 'grid' | 'brick' | 'halfdrop' | 'tossed';
export interface PSpec { motif: string; layout: PLayout; size: number; gap: number; turn: number; bg: LColor | null; cols: LColor[] }
export interface Found { hex: string; share: number }
export interface Pattern {
  id: string;
  name: string;
  source: PFrom;
  link: string | null;
  tags: string[];
  /** the square crop: the tall card, thumbnails, planner fills */
  image_path: string | null;
  /** the wide crop, for the small card (update 034; none on older patterns, whose small card uses the middle of the square) */
  wide_path?: string | null;
  found: Found[];
  colors: LColor[];
  spec: PSpec | null;
  updated_at: string;
  /** shared with my friend (update 021; undefined before it) */
  shared?: boolean;
}
export type PatternDraft = Omit<Pattern, 'id' | 'updated_at' | 'image_path' | 'shared'> & { id: string | null; image_path: string | null };

export const SIMPLE: [string, string][] = [['dots', 'Dots'], ['stripes', 'Stripes'], ['gingham', 'Gingham'], ['plaid', 'Plaid'], ['zigzag', 'Zigzag'], ['waves', 'Waves'], ['scales', 'Scales']];
export const LAYOUTS: [PLayout, string][] = [['grid', 'Grid'], ['brick', 'Brick'], ['halfdrop', 'Half-drop'], ['tossed', 'Tossed']];
export const FROM: [Exclude<PFrom, 'made'>, string][] = [['drew', '✏️ I drew it'], ['online', '🌐 From online'], ['book', '📖 From a book'], ['other', 'Other']];
export const FROM_TXT: Record<PFrom, string> = { drew: '✏️ Your drawing', online: '🌐 From online', book: '📖 From a book', other: '📷 A picture', made: '🧩 Made here' };
export const PTAGS = ['florals', 'geometric', 'cute', 'texture', 'seasonal', 'animals', 'practice'];

const COLS = 'id, name, source, link, tags, image_path, found, colors, spec, updated_at';
const isCol = (c: unknown): c is LColor => !!c && typeof c === 'object' && typeof (c as LColor).hex === 'string';
const col = (c: LColor): LColor => ({ key: c.key ?? null, code: String(c.code ?? ''), hex: String(c.hex), name: String(c.name ?? '') });
function fromRow(r: Pattern): Pattern {
  const s = r.spec as PSpec | null;
  const spec = s && typeof s === 'object' && typeof s.motif === 'string'
    ? { motif: s.motif, layout: (['grid', 'brick', 'halfdrop', 'tossed'] as PLayout[]).includes(s.layout) ? s.layout : 'grid', size: +s.size || 14, gap: Number.isFinite(+s.gap) ? +s.gap : 9, turn: +s.turn || 0, bg: isCol(s.bg) ? col(s.bg) : null, cols: (Array.isArray(s.cols) ? s.cols : []).filter(isCol).map(col).slice(0, 3) }
    : null;
  return {
    ...r,
    tags: Array.isArray(r.tags) ? r.tags : [],
    found: (Array.isArray(r.found) ? r.found : []).filter((f) => f && typeof f.hex === 'string').map((f) => ({ hex: f.hex, share: +f.share || 0 })),
    colors: (Array.isArray(r.colors) ? r.colors : []).filter(isCol).map(col),
    spec,
  };
}

// update 034 adds wide_path (the small card's own crop); until it's run, patterns work as before without it
let wideCol: boolean | null = null; // null: not known yet
const noWideCol = (msg: string) => /wide_path/.test(msg);
/** False once we know update 034 isn't in yet (the small card then uses the middle of the square). */
export const canKeepWide = () => wideCol !== false;
async function withWide<R extends { error: { message: string } | null }>(run: (extra: string) => PromiseLike<R>): Promise<R> {
  if (wideCol === false) return run('');
  const r = await run(', wide_path');
  if (r.error && noWideCol(r.error.message)) { wideCol = false; return run(''); }
  if (!r.error) wideCol = true;
  return r;
}

export async function loadPatterns(): Promise<Pattern[]> {
  const me = await currentUserId();
  const { data, error } = await withWide((w) => tryShared((x) => supabase().from('patterns').select(COLS + w + x).eq('user_id', me).order('updated_at', { ascending: false })));
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as Pattern[]).map(fromRow);
}

/** Patterns my friend shared with me. */
export async function loadFriendPatterns(): Promise<FromFriend<Pattern>[]> {
  const go = (w: string) => loadSharedWithMe<Pattern>('patterns', COLS + w, 'updated_at');
  let rows: FromFriend<Pattern>[];
  try { rows = await go(wideCol === false ? '' : ', wide_path'); }
  catch (e) { if (!noWideCol(e instanceof Error ? e.message : String(e))) throw e; wideCol = false; rows = await go(''); }
  return rows.map((p) => ({ ...fromRow(p), user_id: p.user_id, owner_name: p.owner_name }));
}
/** A friend's pattern, copied into my own library (with its own copy of the pictures). */
export async function copyPattern(p: Pattern): Promise<Pattern> {
  const image_path = await copyPicture(p.image_path, 'patterns', 'pattern');
  const wide_path = await copyPicture(p.wide_path, 'patterns', 'pattern');
  return savePattern({ id: null, name: p.name, source: p.source, link: p.link, tags: p.tags, image_path, wide_path, found: p.found, colors: p.colors, spec: p.spec });
}

/** Save a pattern; a new picture (already cropped and made small) replaces the old one: photo the square
 *  crop, wide the small card's wide crop. */
export async function savePattern(p: PatternDraft, photo?: Blob | null, wide?: Blob | null): Promise<Pattern> {
  const oldSq = p.image_path, oldWide = p.wide_path ?? null;
  const image_path = photo ? await uploadImage(photo, 'patterns', 'pattern') : oldSq;
  let newWide = wide && canKeepWide() ? await uploadImage(wide, 'patterns', 'pattern') : null;
  const row = { name: p.name, source: p.source, link: p.link || null, tags: p.tags, image_path, found: p.found, colors: p.colors, spec: p.spec };
  const sb = supabase(), me = p.id ? null : await currentUserId();
  const { data, error } = await withWide((w) => {
    const r = w ? { ...row, wide_path: newWide ?? oldWide } : row;
    return (p.id ? sb.from('patterns').update(r).eq('id', p.id) : sb.from('patterns').insert({ user_id: me, ...r })).select(COLS + w).single();
  });
  // found out just now that update 034 isn't in: the wide picture has nowhere to go
  if (newWide && !canKeepWide()) { await removeImage(newWide); newWide = null; }
  if (error) { if (photo) await removeImage(image_path); if (newWide) await removeImage(newWide); throw new Error(error.message); }
  if (photo && oldSq) await removeImage(oldSq);
  if (newWide && oldWide) await removeImage(oldWide);
  return fromRow(data as unknown as Pattern);
}

/** Only the colors change (e.g. "Match to Bobbie Goods 48", or its Undo). */
export async function setPatternColors(id: string, colors: LColor[]) {
  const { error } = await supabase().from('patterns').update({ colors }).eq('id', id);
  if (error) throw new Error(error.message);
}

export async function deletePattern(id: string) {
  const { error } = await supabase().from('patterns').delete().eq('id', id);
  if (error) throw new Error(error.message);
}
/** Undo a delete: the same pattern back, with the same id. */
export async function restorePattern(p: Pattern) {
  const { id, name, source, link, tags, image_path, wide_path, found, colors, spec } = p;
  const { error } = await supabase().from('patterns').insert({ id, user_id: await currentUserId(), name, source, link, tags, image_path, found, colors, spec, ...(wide_path ? { wide_path } : {}) });
  if (error) throw new Error(error.message);
}
export const forgetPicture = (path: string | null) => removeImage(path);

// ------------------------------------------------------------------ the picture, as a local copy (so it shows, and prints, after the signed link expires)
const photos = new Map<string, string | null>();
const loading = new Map<string, Promise<void>>();
/** The picture's local URL if ready; undefined while loading (onReady fires when done); null if it can't be had. */
export function photoUrl(path: string | null, onReady: () => void): string | null | undefined {
  if (!path) return null;
  if (photos.has(path)) return photos.get(path);
  if (!loading.has(path)) {
    loading.set(path, (async () => {
      try {
        const url = /^(https?:|blob:|data:|\/)/.test(path) ? path : await signedUrl(path);
        photos.set(path, url ? URL.createObjectURL(await (await fetch(url)).blob()) : null);
      } catch { photos.set(path, null); }
      loading.delete(path);
      onReady();
    })());
  }
  return undefined;
}

// ------------------------------------------------------------------ a picture: crop to the pattern, find its colors, match them to my markers
/** The crop box: its middle, its height (side) and its shape (ar = width ÷ height: 1 for the tall card's
 *  square, wider for the small card's box, so what's in the box is exactly what the card shows). */
export interface Crop { cx: number; cy: number; side: number; ar: number }
type Img = HTMLImageElement | ImageBitmap;
export const dims = (img: Img) => ('naturalWidth' in img ? [img.naturalWidth, img.naturalHeight] : [img.width, img.height]);
/** The crop, drawn with its longer side S pixels. */
export function cropCanvas(img: Img, c: Crop, S = 640): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = Math.round(c.ar >= 1 ? S : S * c.ar);
  cv.height = Math.round(c.ar >= 1 ? S / c.ar : S);
  const g = cv.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  const w = c.side * c.ar;
  g.drawImage(img as CanvasImageSource, c.cx - w / 2, c.cy - c.side / 2, w, c.side, 0, 0, cv.width, cv.height);
  return cv;
}
/** The tallest crop of this shape that fits the picture. */
export const maxSide = (img: Img, ar: number) => { const [W, H] = dims(img); return Math.min(H, W / ar); };
export const wholeCrop = (img: Img, part = 0.7, ar = 1): Crop => { const [W, H] = dims(img); return { cx: W / 2, cy: H / 2, side: maxSide(img, ar) * part, ar }; };
export function clampCrop(img: Img, c: Crop): Crop {
  const [W, H] = dims(img), side = Math.min(c.side, maxSide(img, c.ar)), w = side * c.ar;
  return { side, ar: c.ar, cx: Math.max(w / 2, Math.min(W - w / 2, c.cx)), cy: Math.max(side / 2, Math.min(H - side / 2, c.cy)) };
}
/** The cropped picture, small (WebP, JPEG where WebP isn't there), ready to upload. */
export function cropBlob(cv: HTMLCanvasElement): Promise<Blob> {
  const to = (type: string) => new Promise<Blob | null>((res) => cv.toBlob(res, type, 0.84));
  return to('image/webp').then((b) => (b && b.type === 'image/webp' ? b : to('image/jpeg'))).then((b) => { if (!b) throw new Error('Could not save the picture'); return b; });
}

/**
 * Up to k main colors of the square, biggest first. Leaves out the white paper, and black lines with the
 * blurry pixels right next to them. k-means in Lab, started from spread-out picks so the same picture always
 * gives the same colors; near-twins are merged and specks (edges, glare) dropped.
 */
export function photoColors(cv: HTMLCanvasElement, k: number, white: boolean, black: boolean): (Found & { lab: Lab })[] {
  const S = 72, t = document.createElement('canvas');
  t.width = t.height = S;
  const x = t.getContext('2d', { willReadFrequently: true })!;
  x.drawImage(cv, 0, 0, S, S);
  const d = x.getImageData(0, 0, S, S).data;
  const labs: Lab[] = [];
  for (let i = 0; i < d.length; i += 4) labs.push(rgbToLab([d[i], d[i + 1], d[i + 2]]));
  const dark = labs.map(([L, a, b]) => L < 40 && Math.hypot(a, b) < 20);
  const nearLine = (j: number) => {
    const x0 = j % S, y0 = (j / S) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x0 + dx, yy = y0 + dy; if (xx >= 0 && yy >= 0 && xx < S && yy < S && dark[yy * S + xx]) return true; }
    return false;
  };
  const px: { rgb: RGB; lab: Lab }[] = [];
  labs.forEach((lab, j) => {
    const ch = Math.hypot(lab[1], lab[2]);
    if (white && lab[0] > 84 && ch < 13) return;
    if (black && (nearLine(j) || (lab[0] < 28 && ch < 16))) return;
    px.push({ rgb: [d[j * 4], d[j * 4 + 1], d[j * 4 + 2]], lab });
  });
  if (!px.length) return [];
  const cent: Lab[] = [px[Math.floor(px.length / 2)].lab];
  while (cent.length < Math.min(k + 2, px.length)) {
    let far: Lab | null = null, fd = -1;
    for (let i = 0; i < px.length; i += 3) { const md = Math.min(...cent.map((c) => dE(c, px[i].lab))); if (md > fd) { fd = md; far = px[i].lab; } }
    if (fd < 4 || !far) break;
    cent.push(far);
  }
  let groups: { rgb: RGB; lab: Lab }[][] = [];
  for (let it = 0; it < 12; it++) {
    groups = cent.map(() => []);
    px.forEach((p) => { let bi = 0, bd = Infinity; cent.forEach((c, j) => { const dd = dE(c, p.lab); if (dd < bd) { bd = dd; bi = j; } }); groups[bi].push(p); });
    groups.forEach((g, j) => { if (g.length) cent[j] = [0, 1, 2].map((m) => g.reduce((a, p) => a + p.lab[m], 0) / g.length) as Lab; });
  }
  const avg = (g: { rgb: RGB; lab: Lab }[], key: 'rgb' | 'lab') => [0, 1, 2].map((m) => g.reduce((a, p) => a + p[key][m], 0) / g.length);
  const found = groups.filter((g) => g.length).map((g) => ({ hex: rgbToHex(avg(g, 'rgb')), lab: avg(g, 'lab') as Lab, share: g.length / px.length })).sort((a, b) => b.share - a.share);
  const out: (Found & { lab: Lab })[] = [];
  for (const c of found) { const twin = out.find((o) => dE(o.lab, c.lab) < 9); if (twin) twin.share += c.share; else if (c.share > 0.03) out.push(c); }
  return out.slice(0, k);
}

export type Pick = LColor & { d: number; exact: boolean };
/** Each found color matched to my closest marker (each marker used once), or kept as the exact color. */
export function matchAll(found: Found[], snap: boolean, pool: Marker[]): (Pick | null)[] {
  const used = new Set<string>();
  return found.map((f) => {
    if (!snap) return { key: null, code: f.hex.toUpperCase(), hex: f.hex, name: 'from the picture', exact: true, d: 0 };
    const { c, d } = nearestMarker(rgbToLab([1, 3, 5].map((i) => parseInt(f.hex.slice(i, i + 2), 16)) as RGB), used, pool);
    if (!c) return null;
    used.add(c.key);
    return { key: c.key, code: c.code, hex: c.hex, name: c.name, exact: false, d };
  });
}
