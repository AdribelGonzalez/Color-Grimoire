'use client';
import { supabase, fetchAll, currentUserId } from './supabase';
import { familyOf, isHex } from './color';

export const MEDIA = [
  ['alcohol_marker', 'Alcohol marker'],
  ['acrylic_marker', 'Acrylic marker'],
  ['gel_pen', 'Gel pen'],
  ['colored_pencil', 'Colored pencil'],
  ['pastel_pencil', 'Pastel pencil'],
  ['gouache', 'Gouache'],
  ['watercolor', 'Watercolor'],
  ['washable_marker', 'Washable marker'],
  ['crayon', 'Crayon'],
  ['ink', 'Ink'],
  ['acrylic_paint', 'Acrylic paint'],
  ['permanent_marker', 'Permanent marker'],
  ['blender', 'Blender'],
  ['other', 'Other'],
] as const;
export type Medium = (typeof MEDIA)[number][0];
export const mediumLabel = (m: string | null | undefined) => MEDIA.find((x) => x[0] === m)?.[1] ?? m ?? '';

export interface Line {
  id: string;
  brand_id: string;
  name: string;
  medium: Medium;
  core: string | null;
  set_size: number | null;
  source_url: string | null;
  notes: string | null;
  brands: { name: string } | null;
}
export interface CatalogColor {
  id: string;
  line_id: string;
  code: string;
  alt_code: string | null;
  name: string | null;
  hex: string | null;
  family: string | null;
  color_family: string | null;
  lightfastness: string | null;
  sort_order: number | null;
  paper_hex: string | null; // shared "how it looks on paper"
  tags: string[]; // shared tags
}
export interface OwnedLine {
  id: string;
  line_id: string;
  status: 'owned' | 'incoming' | 'wishlist';
  owns_full_set: boolean;
  notes: string | null;
}
export interface StashItem {
  id: string;
  catalog_color_id: string | null;
  medium: string;
  brand: string | null;
  line: string | null;
  code: string | null;
  name: string | null;
  hex: string | null;
  paper_hex: string | null;
  color_family: string | null;
  tags: string[];
  quantity: number;
  status: 'owned' | 'incoming' | 'wishlist' | 'empty';
  notes: string | null;
}

/** One swatch in "My Stash": a catalog color from a set I own and/or a personal stash row. */
export interface StashEntry {
  key: string;
  catalogColorId: string | null;
  stashItemId: string | null;
  lineId: string | null;
  brand: string;
  line: string;
  medium: string;
  code: string;
  altCode: string | null;
  altCodes: string[]; // old codes in every set of mine it's in (Oahu's differ from Honolulu's)
  lineIds: string[]; // every set it's in
  sets: string[]; // my sets it's in, "Ohuhu Honolulu 344" (first = where it's shown)
  allSets: string[]; // every set it's in, mine first
  name: string;
  brandFamily: string | null;
  officialHex: string | null;
  paperHex: string | null;
  myHex: string | null; // my own calibrated color (only mine)
  hex: string | null; // effective: my screen color, else the chart color
  family: string | null;
  tags: string[];
  notes: string | null;
  status: string;
  quantity: number;
  lineStatus: string | null;
  label: string; // "Ohuhu Honolulu 344 R014", used for notes and exports
}

export const lineLabel = (l: Pick<Line, 'name' | 'brands'>) => `${l.brands?.name ?? ''} ${l.name}`.trim();

export async function loadLines(): Promise<Line[]> {
  const { data, error } = await supabase()
    .from('product_lines')
    .select('id, brand_id, name, medium, core, set_size, source_url, notes, brands(name)')
    .order('name');
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as Line[]).sort((a, b) => lineLabel(a).localeCompare(lineLabel(b)));
}

export async function loadOwnedLines(): Promise<OwnedLine[]> {
  const { data, error } = await supabase().from('owned_lines').select('id, line_id, status, owns_full_set, notes');
  if (error) throw new Error(error.message);
  return (data ?? []) as OwnedLine[];
}

const COLOR_COLS = 'id, line_id, code, alt_code, name, hex, family, color_family, lightfastness, sort_order, paper_hex, tags';

/** A color can be in many sets; each set keeps its own old code and chart order. */
export interface ColorSet {
  color_id: string;
  line_id: string;
  alt_code: string | null;
  sort_order: number | null;
}

export async function loadColorSets(): Promise<ColorSet[]> {
  return fetchAll<ColorSet>((from, to) =>
    supabase().from('catalog_color_sets').select('color_id, line_id, alt_code, sort_order').order('color_id').order('line_id').range(from, to),
  );
}

/** Every color in these sets, one row per set it's in (line_id, alt_code and sort_order are that set's). */
export async function loadLineColors(lineIds: string[]): Promise<CatalogColor[]> {
  if (!lineIds.length) return [];
  const rows = await fetchAll<ColorSet & { catalog_colors: CatalogColor | null }>((from, to) =>
    supabase()
      .from('catalog_color_sets')
      .select(`color_id, line_id, alt_code, sort_order, catalog_colors(${COLOR_COLS})`)
      .in('line_id', lineIds)
      .order('line_id')
      .order('color_id')
      .range(from, to) as unknown as PromiseLike<{ data: (ColorSet & { catalog_colors: CatalogColor | null })[] | null; error: { message: string } | null }>,
  );
  const order = new Map(lineIds.map((id, i) => [id, i]));
  return rows
    .filter((r) => r.catalog_colors)
    .map((r) => ({ ...r.catalog_colors!, line_id: r.line_id, alt_code: r.alt_code, sort_order: r.sort_order }))
    .sort((a, b) =>
      (order.get(a.line_id) ?? 0) - (order.get(b.line_id) ?? 0) ||
      (a.sort_order ?? 1e9) - (b.sort_order ?? 1e9) ||
      a.code.localeCompare(b.code, undefined, { numeric: true }));
}

/** Merge copies of the same color across sets (runs on the server; safe to call any time). */
export async function mergeSharedColors() {
  await supabase().rpc('merge_shared_colors');
}

export async function loadStashItems(): Promise<StashItem[]> {
  return fetchAll<StashItem>((from, to) => supabase().from('stash_items').select('*').order('created_at').range(from, to));
}

export async function loadStash(): Promise<{ entries: StashEntry[]; lines: Line[]; owned: OwnedLine[] }> {
  const [lines, owned, items, links, myHexes] = await Promise.all([loadLines(), loadOwnedLines(), loadStashItems(), loadColorSets(), loadMyHexes()]);
  const lineById = new Map(lines.map((l) => [l.id, l]));
  const ownedFull = owned.filter((o) => o.owns_full_set && o.status !== 'wishlist');
  const colors = await loadLineColors(ownedFull.map((o) => o.line_id));
  const statusByLine = new Map(owned.map((o) => [o.line_id, o.status]));
  const itemByCatalog = new Map(items.filter((i) => i.catalog_color_id).map((i) => [i.catalog_color_id!, i]));
  const linksByColor = new Map<string, ColorSet[]>();
  for (const k of links) {
    if (!linksByColor.has(k.color_id)) linksByColor.set(k.color_id, []);
    linksByColor.get(k.color_id)!.push(k);
  }
  // the sets a color is in, the ones I own first (owned before incoming), then by name
  const rank = (lineId: string) => ({ owned: 0, incoming: 1 } as Record<string, number>)[statusByLine.get(lineId) ?? ''] ?? 2;
  const setsOf = (c: CatalogColor) => {
    const ls = (linksByColor.get(c.id) ?? [{ color_id: c.id, line_id: c.line_id, alt_code: c.alt_code, sort_order: c.sort_order }])
      .filter((k) => lineById.has(k.line_id));
    return ls.sort((a, b) => rank(a.line_id) - rank(b.line_id) || lineLabel(lineById.get(a.line_id)!).localeCompare(lineLabel(lineById.get(b.line_id)!)));
  };
  const entries: StashEntry[] = [];
  const seen = new Set<string>();

  // one swatch per color, even when it's in several of my sets
  for (const c of colors) {
    if (seen.has(c.id)) continue;
    seen.add(c.id);
    entries.push(merge(c, setsOf(c), lineById, itemByCatalog.get(c.id), statusByLine, myHexes.get(c.id)));
  }
  // personal rows: open stock, custom supplies, or overrides for colors whose set I don't own in full
  const needCatalog = items.filter((i) => i.catalog_color_id && !seen.has(i.catalog_color_id)).map((i) => i.catalog_color_id!);
  let extra: CatalogColor[] = [];
  if (needCatalog.length) {
    const { data } = await supabase()
      .from('catalog_colors')
      .select(COLOR_COLS)
      .in('id', needCatalog);
    extra = (data ?? []) as CatalogColor[];
  }
  const extraById = new Map(extra.map((c) => [c.id, c]));
  for (const it of items) {
    if (it.catalog_color_id && seen.has(it.catalog_color_id)) continue;
    const c = it.catalog_color_id ? extraById.get(it.catalog_color_id) : undefined;
    entries.push(merge(c, c ? setsOf(c) : [], lineById, it, statusByLine, c ? myHexes.get(c.id) : undefined));
  }
  return { entries, lines, owned };
}

/** My own hex per catalog color. Empty until update 026 is run. */
export async function loadMyHexes(): Promise<Map<string, string>> {
  try {
    const rows = await fetchAll<{ catalog_color_id: string; hex: string }>((from, to) =>
      supabase().from('my_color_hex').select('catalog_color_id, hex').range(from, to),
    );
    return new Map(rows.map((r) => [r.catalog_color_id, r.hex]));
  } catch {
    return new Map();
  }
}

/** Fix the brand/chart color for everyone (history keeps the old one). */
export async function saveChartHex(e: StashEntry, hex: string) {
  if (e.catalogColorId) return updateCatalogColor(e.catalogColorId, { hex });
  await savePersonal(e, { hex });
}

/** Catalog colors whose chart hex has been changed at some point: id -> the hexes it had before. */
export async function loadChartEdits(): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  try {
    const rows = await fetchAll<{ row_id: string; old_hex: string | null }>((from, to) =>
      supabase().from('catalog_history').select('row_id, old_hex:old_row->>hex').eq('table_name', 'catalog_colors').eq('action', 'UPDATE').range(from, to),
    );
    for (const r of rows) if (r.old_hex) out.set(r.row_id, [...(out.get(r.row_id) ?? []), r.old_hex.toLowerCase()]);
  } catch { /* history is a nice-to-have here */ }
  return out;
}

/** Save (or clear, with null) my own color for a swatch. */
export async function saveMyHex(e: StashEntry, hex: string | null) {
  if (!e.catalogColorId) {
    await savePersonal(e, { paper_hex: hex });
    return;
  }
  const sb = supabase();
  if (!hex) {
    const { error } = await sb.from('my_color_hex').delete().eq('catalog_color_id', e.catalogColorId);
    if (error) throw new Error(error.message);
    return;
  }
  const user_id = await currentUserId();
  const { error } = await sb
    .from('my_color_hex')
    .upsert({ user_id, catalog_color_id: e.catalogColorId, hex, updated_at: new Date().toISOString() }, { onConflict: 'user_id,catalog_color_id' });
  if (error) throw new Error(/relation|schema cache/i.test(error.message) ? 'Run update 026 first' : error.message);
}

function merge(
  c: CatalogColor | undefined,
  links: ColorSet[],
  lineById: Map<string, Line>,
  it: StashItem | undefined,
  statusByLine: Map<string, string>,
  own?: string,
): StashEntry {
  const home = links[0];
  const l = home ? lineById.get(home.line_id) : undefined;
  const lineStatus = home ? statusByLine.get(home.line_id) ?? null : null;
  const mine = links.filter((k) => statusByLine.has(k.line_id) && statusByLine.get(k.line_id) !== 'wishlist');
  const labelOf = (k: ColorSet) => lineLabel(lineById.get(k.line_id)!);
  const ownSet = `${l?.brands?.name ?? it?.brand ?? ''} ${l?.name ?? it?.line ?? ''}`.trim();
  const sets = mine.length ? mine.map(labelOf) : ownSet ? [ownSet] : [];
  const altCodes = [...new Set((mine.length ? mine : links).map((k) => k.alt_code ?? '').filter(Boolean))];
  const officialHex = c?.hex ?? it?.hex ?? null;
  // catalog colors: paper color + tags are shared; custom supplies keep their own
  const paperHex = c ? c.paper_hex ?? it?.paper_hex ?? null : it?.paper_hex ?? null;
  const tags = c ? [...new Set([...(c.tags ?? []), ...(it?.tags ?? [])])] : it?.tags ?? [];
  const myHex = isHex(own) ? own : c ? null : isHex(it?.paper_hex) ? it!.paper_hex : null;
  // on-paper colors are kept but hidden for now (may come back as per-paper tests)
  const hex = myHex ?? officialHex;
  return {
    key: c ? 'c:' + c.id : 's:' + it!.id,
    catalogColorId: c?.id ?? null,
    stashItemId: it?.id ?? null,
    lineId: home?.line_id ?? null,
    brand: l?.brands?.name ?? it?.brand ?? '',
    line: l?.name ?? it?.line ?? '',
    medium: l?.medium ?? it?.medium ?? 'other',
    code: c?.code ?? it?.code ?? '',
    altCode: home?.alt_code ?? null,
    altCodes,
    lineIds: links.length ? links.map((k) => k.line_id) : c ? [c.line_id] : [],
    sets,
    allSets: links.map(labelOf),
    name: it?.name || c?.name || '',
    brandFamily: c?.family ?? null,
    officialHex,
    paperHex,
    myHex,
    hex,
    family: it?.color_family || c?.color_family || familyOf(hex),
    tags,
    notes: it?.notes ?? null,
    status: it?.status ?? (lineStatus === 'incoming' ? 'incoming' : 'owned'),
    quantity: it?.quantity ?? 1,
    lineStatus,
    label: [l?.brands?.name ?? it?.brand, l?.name ?? it?.line, c?.code ?? it?.code ?? it?.name].filter(Boolean).join(' '),
  };
}

/** Paper color + tags: shared on catalog colors (everyone sees them), private on custom supplies. */
export async function saveShared(e: StashEntry, patch: { paper_hex?: string | null; tags?: string[] }) {
  if (e.catalogColorId) {
    await updateCatalogColor(e.catalogColorId, patch);
    // clear any older private copy so it can't shadow the shared value
    if (e.stashItemId) await supabase().from('stash_items').update({ paper_hex: null, tags: [] }).eq('id', e.stashItemId);
    return;
  }
  await savePersonal(e, patch);
}

/** Save my personal layer (paper hex, tags, notes, status) for a stash entry. */
export async function savePersonal(
  e: StashEntry,
  patch: Partial<Pick<StashItem, 'paper_hex' | 'tags' | 'notes' | 'status' | 'quantity' | 'name' | 'hex' | 'color_family' | 'code'>>,
): Promise<string> {
  const sb = supabase();
  if (e.stashItemId) {
    const { error } = await sb.from('stash_items').update(patch).eq('id', e.stashItemId);
    if (error) throw new Error(error.message);
    return e.stashItemId;
  }
  const user_id = await currentUserId();
  const { data, error } = await sb
    .from('stash_items')
    .insert({
      user_id,
      catalog_color_id: e.catalogColorId,
      medium: e.medium,
      brand: e.brand,
      line: e.line,
      code: e.code,
      hex: e.officialHex,
      ...patch,
    })
    .select('id')
    .single();
  if (error) throw new Error(error.message);
  return data.id as string;
}

export async function updateCatalogColor(id: string, patch: Partial<CatalogColor>) {
  if ('hex' in patch && patch.hex && !('color_family' in patch)) patch.color_family = familyOf(patch.hex);
  const { error } = await supabase().from('catalog_colors').update(patch).eq('id', id);
  if (error) throw new Error(error.message);
}

export async function setLineOwnership(lineId: string, status: OwnedLine['status'] | null) {
  const sb = supabase();
  if (!status) {
    const { error } = await sb.from('owned_lines').delete().eq('line_id', lineId);
    if (error) throw new Error(error.message);
    return;
  }
  const user_id = await currentUserId();
  const { error } = await sb
    .from('owned_lines')
    .upsert({ user_id, line_id: lineId, status, owns_full_set: true }, { onConflict: 'user_id,line_id' });
  if (error) throw new Error(error.message);
}

export async function ensureBrand(name: string): Promise<string> {
  const sb = supabase();
  const clean = name.trim();
  const { data } = await sb.from('brands').select('id').eq('name', clean).maybeSingle();
  if (data) return data.id as string;
  const created_by = await currentUserId();
  const { data: ins, error } = await sb.from('brands').insert({ name: clean, created_by }).select('id').single();
  if (error) throw new Error(error.message);
  return ins.id as string;
}

export async function loadOwnedPaletteSources(): Promise<StashEntry[]> {
  return (await loadStash()).entries.filter((e) => isHex(e.hex) && e.status !== 'wishlist');
}

export const sortEntries = (a: StashEntry, b: StashEntry) =>
  `${a.brand} ${a.line}`.localeCompare(`${b.brand} ${b.line}`) || a.code.localeCompare(b.code, undefined, { numeric: true });
