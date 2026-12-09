'use client';
// A new palette from the colors I planned on a page: every marker on it once (single pins, and the colors of
// each blend), in the order I first dropped them. It opens unsaved in the palette maker
// (/palettes/new?page=<id>), so nothing is made until I press Save. Patterns work the same way (?pattern=<id>),
// mine or my friend's.
import { supabase } from './supabase';
import { loadStash, type StashEntry } from './data';
import { cleanBlend, legendOf, needsBlendUpdate } from './pinBlend';
import { hexToLab, isHex } from './color';
import type { DraftColor } from './palettes';
import { loadFriendPatterns, loadPatterns } from './library/patterns';

export interface PaletteDraft { name: string; notes: string; colors: DraftColor[]; source_url?: string }

type PinRow = { label: string; hex: string; stash_item_id: string | null; blend?: unknown };
type Res = { data: PinRow[] | null; error: { message: string } | null };
const dist = (p: number[], q: number[]) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
const lower = (h: string) => h.toLowerCase();

/** Collects colors as my markers, each once. A color keeps the hex it had when it was saved, which may
 *  differ a little from the marker's color now (recalibrated, dropped from a palette swatch, or my friend's
 *  screen): then it's the marker with that code closest to it, mine first. `theirs`: the colors came from my
 *  friend, so a marker key of theirs that isn't mine is dropped (the code stays). */
function collector(entries: StashEntry[], opts: { theirs?: boolean; itemOf?: Map<string, string> } = {}) {
  const ok = entries.filter((e) => isHex(e.hex));
  const byKey = new Map(ok.map((e) => [e.key, e]));
  const byCode = (code: string, hex: string) => {
    const lab = hexToLab(hex);
    const same = ok.filter((e) => (e.code || e.name) === code);
    const pool = same.some((e) => e.stashItemId) ? same.filter((e) => e.stashItemId) : same;
    return pool.sort((a, b) => dist(hexToLab(a.hex!), lab) - dist(hexToLab(b.hex!), lab))[0];
  };
  const item = (code: string, hex: string) => opts.itemOf?.get(code + '|' + lower(hex));
  const find = (code: string, hex: string, key: string | null): StashEntry | undefined =>
    (key ? byKey.get(key) : undefined)
    ?? ok.find((e) => (e.code || e.name) === code && lower(e.hex!) === lower(hex))
    ?? (item(code, hex) ? ok.find((e) => e.stashItemId === item(code, hex)) : undefined)
    ?? (code ? byCode(code, hex) : undefined);

  const out: DraftColor[] = [];
  const seen = new Set<string>();
  const push = (code: string, hex: string, key: string | null) => {
    if (!isHex(hex)) return;
    const e = find(code, hex, key);
    const c: DraftColor = e
      ? { hex: e.hex!, label: e.code || e.name, source_key: e.key }
      : { hex: lower(hex), label: code && !isHex(code) ? code : null, source_key: opts.theirs ? null : key };
    const id = c.source_key ?? (c.label ?? '') + '|' + c.hex;
    if (seen.has(id)) return;
    seen.add(id);
    out.push(c);
  };
  return { push, out };
}

export async function paletteFromPage(id: string): Promise<PaletteDraft> {
  const sb = supabase();
  const pinsOf = async (cols: string) => (await sb.from('project_pins').select(cols).eq('project_id', id).order('created_at')) as unknown as Res;
  const [proj, stash] = await Promise.all([sb.from('projects').select('title').eq('id', id).maybeSingle(), loadStash()]);
  if (proj.error) throw new Error(proj.error.message);
  if (!proj.data) throw new Error('That page is not there any more');
  // with blends; before update 027, without
  let r = await pinsOf('label, hex, stash_item_id, blend');
  if (r.error && needsBlendUpdate(r.error.message)) r = await pinsOf('label, hex, stash_item_id');
  if (r.error) throw new Error(r.error.message);
  const pins = r.data ?? [];

  const itemOf = new Map(pins.filter((p) => p.stash_item_id).map((p) => [p.label + '|' + lower(p.hex), p.stash_item_id!]));
  const { push, out } = collector(stash.entries, { itemOf });
  for (const it of legendOf(pins.map((p) => ({ label: p.label, hex: p.hex, blend: cleanBlend(p.blend) })))) {
    if (it.kind === 'blend') for (const c of it.colors) push(c.code, c.hex, c.key);
    else push(it.label, it.hex, null);
  }
  const title = (proj.data as { title: string }).title;
  return { name: title, notes: `From the page “${title}”`, colors: out };
}

/** A new palette from one of my patterns, or one my friend shared: its colors, in order. */
export async function paletteFromPattern(id: string): Promise<PaletteDraft> {
  const [mine, stash] = await Promise.all([loadPatterns(), loadStash()]);
  const p = mine.find((x) => x.id === id) ?? (await loadFriendPatterns()).find((x) => x.id === id);
  if (!p) throw new Error('That pattern is not there any more');
  const friend = 'owner_name' in p && p.owner_name ? p.owner_name : null;
  const { push, out } = collector(stash.entries, { theirs: !!friend });
  for (const c of p.colors) push(c.key ? c.code : '', c.hex, c.key);
  return {
    name: p.name, notes: `From ${friend ? `${friend}’s pattern` : 'the pattern'} “${p.name}”`, colors: out,
    ...(p.link && /^https?:/.test(p.link) ? { source_url: p.link } : {}),
  };
}

/** A new palette that starts with these markers of mine (from the stash: a color's sheet, or several picked). */
export async function paletteFromKeys(keys: string[]): Promise<PaletteDraft> {
  const stash = await loadStash();
  const by = new Map(stash.entries.map((e) => [e.key, e]));
  const colors = keys.map((k) => by.get(k)).filter((e): e is StashEntry => !!e && isHex(e.hex))
    .map((e) => ({ hex: e.hex!, label: e.code || e.name, source_key: e.key }));
  return { name: '', notes: '', colors };
}
