'use client';
import { copyPicture, tryShared } from './sharing';
import { currentUserId, supabase } from './supabase';

export interface PaletteColor { id: string; hex: string; label: string | null; position: number; source_key: string | null; section?: string | null }
export interface Palette {
  id: string;
  name: string;
  tags: string[];
  source_image_path: string | null;
  source_url: string | null;
  notes: string | null;
  created_at: string;
  user_id?: string;
  shared?: boolean;
  palette_colors: PaletteColor[];
}
/** A color while editing: hex plus (optionally) the supply it was picked from. */
export interface DraftColor { hex: string; label: string | null; source_key: string | null; section?: string | null }

export const PALETTE_COLS = 'id, user_id, name, tags, source_image_path, source_url, notes, created_at, palette_colors(id, hex, label, position, source_key, section)';
const COLS = PALETTE_COLS;
export const sortColors = (p: Palette) => ({ ...p, palette_colors: [...p.palette_colors].sort((a, b) => a.position - b.position) });

/** Colors split into their groups, in palette order (a group starts where its first color is).
 *  A palette without groups is one group with no name. */
export function groupColors<C extends { section?: string | null }>(cs: C[]): { name: string | null; colors: C[] }[] {
  const out: { name: string | null; colors: C[] }[] = [];
  for (const c of cs) {
    const name = c.section?.trim() || null;
    const g = out.find((x) => x.name === name);
    if (g) g.colors.push(c); else out.push({ name, colors: [c] });
  }
  return out;
}

const chunk = <T,>(xs: T[], n = 150) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

/** Today's color for palette colors picked from a supply ('c:<catalog color>' or 's:<stash item>'):
 *  my screen color if I set one, else the chart color. Colors not from a supply keep their own hex. */
export async function liveHexes(keys: (string | null | undefined)[]): Promise<Map<string, string>> {
  const sb = supabase();
  const out = new Map<string, string>();
  const cat = [...new Set(keys.filter((k): k is string => !!k?.startsWith('c:')).map((k) => k.slice(2)))];
  const own = [...new Set(keys.filter((k): k is string => !!k?.startsWith('s:')).map((k) => k.slice(2)))];
  const ok = (h: unknown): h is string => typeof h === 'string' && /^#[0-9a-f]{6}$/i.test(h);
  try {
    await Promise.all([
      ...chunk(cat).map(async (ids) => {
        const [c, m] = await Promise.all([
          sb.from('catalog_colors').select('id, hex').in('id', ids),
          sb.from('my_color_hex').select('catalog_color_id, hex').in('catalog_color_id', ids),
        ]);
        for (const r of (c.data ?? []) as { id: string; hex: string | null }[]) if (ok(r.hex)) out.set('c:' + r.id, r.hex.toLowerCase());
        for (const r of (m.data ?? []) as { catalog_color_id: string; hex: string }[]) if (ok(r.hex)) out.set('c:' + r.catalog_color_id, r.hex.toLowerCase());
      }),
      ...chunk(own).map(async (ids) => {
        const { data } = await sb.from('stash_items').select('id, hex, paper_hex').in('id', ids);
        for (const r of (data ?? []) as { id: string; hex: string | null; paper_hex: string | null }[]) {
          const h = ok(r.paper_hex) ? r.paper_hex : r.hex;
          if (ok(h)) out.set('s:' + r.id, h.toLowerCase());
        }
      }),
    ]);
  } catch { /* fall back to the saved hexes */ }
  return out;
}

/** Palettes with supply colors shown as they are today (a fixed chart color updates every palette). */
export async function withLiveHexes<P extends Palette>(ps: P[]): Promise<P[]> {
  const live = await liveHexes(ps.flatMap((p) => p.palette_colors.map((c) => c.source_key)));
  if (!live.size) return ps;
  return ps.map((p) => ({ ...p, palette_colors: p.palette_colors.map((c) => (c.source_key && live.has(c.source_key) ? { ...c, hex: live.get(c.source_key)! } : c)) }));
}

export async function loadPalettes(): Promise<Palette[]> {
  const me = await currentUserId();
  const { data, error } = await tryShared((x) => supabase().from('palettes').select(PALETTE_COLS + x).eq('user_id', me).order('updated_at', { ascending: false }));
  if (error) throw new Error(error.message);
  return withLiveHexes(((data ?? []) as unknown as Palette[]).map(sortColors));
}

export async function loadPalette(id: string): Promise<Palette | null> {
  const { data, error } = await tryShared((x) => supabase().from('palettes').select(PALETTE_COLS + x).eq('id', id).maybeSingle());
  if (error) throw new Error(error.message);
  return data ? (await withLiveHexes([sortColors(data as unknown as Palette)]))[0] : null;
}

export interface PaletteFields { name: string; tags: string[]; notes: string | null; source_url: string | null; source_image_path: string | null; shared?: boolean }

export async function savePalette(id: string | null, fields: PaletteFields, colors: DraftColor[]): Promise<string> {
  const sb = supabase();
  const user_id = await currentUserId();
  let pid = id;
  if (pid) {
    const { error } = await sb.from('palettes').update(fields).eq('id', pid);
    if (error) throw new Error(error.message);
    const { error: delErr } = await sb.from('palette_colors').delete().eq('palette_id', pid);
    if (delErr) throw new Error(delErr.message);
  } else {
    const { data, error } = await sb.from('palettes').insert({ user_id, ...fields }).select('id').single();
    if (error) throw new Error(error.message);
    pid = data.id as string;
  }
  if (colors.length) {
    const { error } = await sb
      .from('palette_colors')
      .insert(colors.map((c, i) => ({ user_id, palette_id: pid, hex: c.hex, label: c.label, source_key: c.source_key, position: i, section: c.section?.trim() || null })));
    if (error) throw new Error(error.message);
  }
  return pid!;
}

/** One color added to the end of a palette (from a color's sheet: "Add to a palette"). */
export async function addToPalette(paletteId: string, c: DraftColor) {
  const sb = supabase();
  const last = await sb.from('palette_colors').select('position').eq('palette_id', paletteId).order('position', { ascending: false }).limit(1);
  if (last.error) throw new Error(last.error.message);
  const position = ((last.data?.[0] as { position: number } | undefined)?.position ?? -1) + 1;
  const { error } = await sb.from('palette_colors').insert({ user_id: await currentUserId(), palette_id: paletteId, hex: c.hex, label: c.label, source_key: c.source_key, position });
  if (error) throw new Error(error.message);
  // so it comes first in my palettes (the trigger stamps updated_at)
  await sb.from('palettes').update({ updated_at: new Date().toISOString() }).eq('id', paletteId);
}

/** Copy a friend's shared palette (colors, notes, picture) into my own palettes. */
export async function copyPalette(p: Palette, from?: string): Promise<string> {
  const source_image_path = await copyPicture(p.source_image_path, 'palettes', 'palette');
  const notes = [p.notes, from ? `Copied from ${from}` : null].filter(Boolean).join('\n\n') || null;
  return savePalette(null, { name: p.name, tags: p.tags, notes, source_url: p.source_url, source_image_path },
    p.palette_colors.map((c) => ({ hex: c.hex, label: c.label, source_key: c.source_key, section: c.section ?? null })));
}
