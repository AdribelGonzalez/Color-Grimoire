'use client';
// What the print templates draw from: my palettes and my page plans, read live (nothing is copied),
// so a card on the print sheet changes when its palette changes.
import { currentUserId, fetchAll, signedUrl, supabase } from '@/lib/supabase';
import { liveHexes } from '@/lib/palettes';
import { isHex } from '@/lib/color';
import { loadStash, type StashEntry } from '@/lib/data';
import { indexEntries, nearest } from '@/lib/match';
import { loadLineArt, renderFills, type Aim, type PatternLook } from '@/lib/fill';
import { withTextures } from '@/lib/patternFill';
import { cleanLines, withLines, type PlanLine } from '@/lib/drawnLines';
import { cleanBlend, legendOf, needsBlendUpdate, usedColors } from '@/lib/pinBlend';
import { loadBlends, type Blend } from '@/lib/library/blends';
import { loadPatterns, type Pattern } from '@/lib/library/patterns';
import { loadMarkers, type Markers } from '@/lib/library/markers';
import { loadDrawings, loadTutorials, type Drawing, type Tutorial } from '@/lib/library/tutorials';
import type { TColor } from './draw';

export interface TPalette {
  /** 'p:<palette id>', or 'j:<project id>' for a page plan's own colors when it has no palette */
  key: string;
  name: string;
  colors: TColor[];
}
/** blend: a blend from the planner (code is then its name, hex its lightest color): which library blend it came from,
 *  the colors its area uses, light to dark, and its aim */
export interface TPin { x: number; y: number; code: string; hex: string; fill: boolean; blend?: { id: string | null; colors: TColor[]; aim: Aim | null; pattern?: PatternLook | null } }
/** A blend on the page, for the card's colors: its name and the colors its areas use, kept together. */
export interface TBlendGroup { name: string; colors: TColor[] }
export interface TPlan {
  id: string;
  /** "Cozy Corner · p.33", or the plan's title */
  name: string;
  sub: string;
  palKey: string;
  pins: TPin[];
  imagePath: string | null;
  /** the page's colors as markers, when its palette has colors with no marker code (see asMarkers) */
  colors?: TColor[];
  /** the blends on the page, each with its colors */
  blends: TBlendGroup[];
  /** lines I drew on the page (update 033): walls for its fills */
  lines?: PlanLine[];
}
export interface Sources {
  palettes: TPalette[];
  plans: TPlan[];
  pal: Map<string, TPalette>;
  plan: Map<string, TPlan>;
  /** my Blends and Patterns libraries */
  blends: Map<string, Blend>;
  patterns: Map<string, Pattern>;
  /** false when the libraries couldn't be read (e.g. their update hasn't been run in Supabase yet) */
  libLoaded: boolean;
  /** my tutorials (update 044); tutLoaded false when they couldn't be read, so their cards aren't treated as gone */
  tutorials: Map<string, Tutorial>;
  tutLoaded: boolean;
  /** my practice drawings (update 047), for the drawing a tutorial's worksheet prints with */
  drawings: Map<string, Drawing>;
  /** my markers and the sets I own, so a card can switch to the set I'm coloring with; null if they couldn't be read */
  markers: Markers | null;
}

interface PalRow { id: string; name: string; palette_colors: { hex: string; label: string | null; position: number; source_key: string | null }[] }
interface ProjRow { id: string; title: string; book_name: string | null; page_number: number | null; palette_id: string | null; image_path: string | null; books: { title: string } | null }
interface PinRow { project_id: string; hex: string; label: string; x: number | string; y: number | string; fill: boolean | null; stash_item_id: string | null; created_at: string; blend?: unknown }
const PIN_COLS = 'project_id, hex, label, x, y, fill, stash_item_id, created_at';
/** My pins, with their blends (update 027); before that update, without. */
async function myPins(me: string): Promise<PinRow[]> {
  const sb = supabase();
  const all = (cols: string) => fetchAll<PinRow>((f, t) => sb.from('project_pins').select(cols).eq('user_id', me).order('created_at').range(f, t) as unknown as PromiseLike<{ data: PinRow[] | null; error: { message: string } | null }>);
  try { return await all(PIN_COLS + ', blend'); } catch (e) {
    if (e instanceof Error && needsBlendUpdate(e.message)) return all(PIN_COLS);
    throw e;
  }
}

const chunks = <T,>(a: T[], n = 100) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

/** Marker names for palette colors (source_key 'c:<catalog color>' or 's:<stash item>'). */
async function namesFor(keys: string[]): Promise<Map<string, string>> {
  const sb = supabase();
  const out = new Map<string, string>();
  const cat = [...new Set(keys.filter((k) => k.startsWith('c:')).map((k) => k.slice(2)))];
  const own = [...new Set(keys.filter((k) => k.startsWith('s:')).map((k) => k.slice(2)))];
  await Promise.all([
    ...chunks(cat).map(async (ids) => {
      const { data } = await sb.from('catalog_colors').select('id, name').in('id', ids);
      for (const r of (data ?? []) as { id: string; name: string | null }[]) if (r.name) out.set('c:' + r.id, r.name);
    }),
    ...chunks(own).map(async (ids) => {
      const { data } = await sb.from('stash_items').select('id, name').in('id', ids);
      for (const r of (data ?? []) as { id: string; name: string | null }[]) if (r.name) out.set('s:' + r.id, r.name);
    }),
  ]);
  return out;
}

export async function loadSources(): Promise<Sources> {
  const sb = supabase();
  const me = await currentUserId();
  // the libraries are read alongside; if they can't be, everything else still works
  const lib = Promise.all([loadBlends(), loadPatterns()]).catch(() => null);
  const mks = loadMarkers(true).catch(() => null);
  const tuts = loadTutorials().catch(() => null);
  const draws = loadDrawings().catch(() => []);
  const [pals, projs, pins, drawn] = await Promise.all([
    sb.from('palettes').select('id, name, palette_colors(hex, label, position, source_key)').eq('user_id', me).order('updated_at', { ascending: false }),
    sb.from('projects').select('id, title, book_name, page_number, palette_id, image_path, books(title)').eq('user_id', me).order('updated_at', { ascending: false }),
    myPins(me),
    // the lines drawn on my pages (none before update 033)
    sb.from('projects').select('id, lines').eq('user_id', me).not('lines', 'is', null)
      .then((r) => new Map((r.error ? [] : (r.data ?? []) as { id: string; lines: unknown }[]).map((x) => [x.id, cleanLines(x.lines)]))),
  ]);
  if (pals.error) throw new Error(pals.error.message);
  if (projs.error) throw new Error(projs.error.message);
  const palRows = (pals.data ?? []) as PalRow[];
  const projRows = (projs.data ?? []) as unknown as ProjRow[];
  const [names, live] = await Promise.all([
    namesFor([
      ...palRows.flatMap((p) => p.palette_colors.map((c) => c.source_key ?? '')),
      ...pins.map((p) => (p.stash_item_id ? 's:' + p.stash_item_id : '')),
    ].filter(Boolean)),
    liveHexes(palRows.flatMap((p) => p.palette_colors.map((c) => c.source_key))),
  ]);

  const palettes: TPalette[] = palRows.map((p) => ({
    key: 'p:' + p.id,
    name: p.name,
    colors: [...p.palette_colors].sort((a, b) => a.position - b.position).map((c) => ({
      code: (c.label ?? '').trim(),
      hex: (c.source_key && live.get(c.source_key)) || c.hex,
      name: (c.source_key && names.get(c.source_key)) || (c.label ? '' : c.hex),
      key: c.source_key,
    })),
  }));
  const pal = new Map(palettes.map((p) => [p.key, p]));

  // a palette color with no marker code (from a screenshot, the color picker, a generated palette) gets
  // one the way the planner gives it one; that needs the stash, so it's read only when some page needs it
  const noCode = (c: TColor) => !c.code || isHex(c.code);
  const needStash = projRows.some((r) => r.palette_id && pal.get('p:' + r.palette_id)?.colors.some(noCode));
  const entries = needStash ? await loadStash().then((x) => x.entries).catch(() => null) : null;

  const pinsOf = new Map<string, PinRow[]>();
  for (const p of pins) { if (!pinsOf.has(p.project_id)) pinsOf.set(p.project_id, []); pinsOf.get(p.project_id)!.push(p); }
  const plans: TPlan[] = projRows.map((r) => {
    const book = r.books?.title ?? r.book_name;
    const name = book && r.page_number ? `${book} · p.${r.page_number}` : r.title;
    const rows = pinsOf.get(r.id) ?? [];
    const own = r.palette_id ? pal.get('p:' + r.palette_id) : undefined;
    let palKey = own?.key;
    if (!palKey) {
      // no palette: the page's own pin colors, each once (blends have their own groups)
      const seen = new Map<string, TColor>();
      for (const p of rows) {
        if (cleanBlend(p.blend)) continue;
        const k = (p.label + p.hex).toLowerCase();
        if (!seen.has(k)) seen.set(k, { code: p.label.trim(), hex: p.hex, name: (p.stash_item_id && names.get('s:' + p.stash_item_id)) || '', key: p.stash_item_id ? 's:' + p.stash_item_id : null });
      }
      palKey = 'j:' + r.id;
      pal.set(palKey, { key: palKey, name: r.title, colors: [...seen.values()] });
    }
    const sub = [own ? `Planned with ${own.name}` : rows.length ? `${rows.length} pins, no palette` : 'No palette or pins yet', book && name !== r.title ? r.title : ''].filter(Boolean).join(' · ');
    const colors = own && entries && own.colors.some(noCode) ? asMarkers(own.colors, r.id, entries) : undefined;
    const pinRows = rows.map((p) => ({ ...p, blend: cleanBlend(p.blend) }));
    const pins: TPin[] = pinRows.map((p) => ({
      x: +p.x, y: +p.y, code: p.label.trim(), hex: p.hex, fill: !!p.fill,
      ...(p.blend ? { blend: { id: p.blend.id, colors: usedColors(p.blend).map(tc), aim: p.blend.aim ?? null, ...(p.blend.pattern ? { pattern: p.blend.pattern } : {}) } } : {}),
    }));
    const blends = legendOf(pinRows).flatMap((l) => (l.kind === 'blend' ? [{ name: l.name, colors: l.colors.map(tc) }] : []));
    return { id: r.id, name, sub, palKey, imagePath: r.image_path, pins, colors, blends, lines: drawn.get(r.id) };
  });
  const [libs, markers, tutList, drawList] = await Promise.all([lib, mks, tuts, draws]);
  return {
    palettes, plans, pal, plan: new Map(plans.map((p) => [p.id, p])),
    blends: new Map((libs?.[0] ?? []).map((b) => [b.id, b])), patterns: new Map((libs?.[1] ?? []).map((p) => [p.id, p])), libLoaded: !!libs, markers,
    tutorials: new Map((tutList ?? []).map((t) => [t.id, t])), tutLoaded: !!tutList,
    drawings: new Map(drawList.map((d) => [d.id, d])),
  };
}

const tc = (c: { code: string; hex: string; name: string; key: string | null }): TColor => ({ code: c.code, hex: c.hex, name: c.name, key: c.key });

// ------------------------------------------------------------------ a page's palette as markers, like the planner's "Color to drop"
/** The supply set the planner plans this page with (ColorToDrop's SET_KEY, remembered on this device). */
function plannerSet(projectId: string): string {
  try { return localStorage.getItem(`cg-drop-set:${projectId}`) ?? localStorage.getItem('cg-drop-set') ?? ''; } catch { return ''; }
}
const inSet = (e: StashEntry, set: string) => (e.sets?.length ? e.sets : [`${e.brand} ${e.line}`.trim()]).includes(set); // SetChooser's inSet

/** Each color with no marker code becomes the closest marker from the page's set (or all my supplies),
 *  so the card can write its code under the shape, and the code matches the pins on the page. */
function asMarkers(colors: TColor[], projectId: string, entries: StashEntry[]): TColor[] {
  const want = plannerSet(projectId);
  const fromSet = want && entries.some((e) => inSet(e, want)) ? entries.filter((e) => inSet(e, want)) : entries;
  const idx = indexEntries(fromSet);
  const out = new Map<string, TColor>();
  for (const c of colors) {
    let m = c;
    if ((!c.code || isHex(c.code)) && isHex(c.hex)) {
      const best = nearest(idx, c.hex, 1)[0];
      if (best) m = { code: best.e.code || best.e.name, hex: best.e.hex!, name: best.e.name, key: best.e.key };
    }
    const k = (m.code + m.hex).toLowerCase();
    if (!out.has(k)) out.set(k, m); // two colors that turn into one marker show it once, like the planner
  }
  return [...out.values()];
}

// ------------------------------------------------------------------ page pictures: the line art, and the page with its fills
export interface TArt { lineUrl: string; fillUrl: string; aspect: number }
const arts = new Map<string, TArt | null>();
const loading = new Map<string, Promise<TArt | null>>();
/** Plan id + its fills, so a changed plan gets a fresh picture. */
const artKey = (p: TPlan) => p.id + '|' + p.imagePath + '|' + p.pins.filter((x) => x.fill)
  .map((x) => `${x.x},${x.y},${x.hex}${x.blend ? `,${x.blend.colors.map((c) => c.hex).join('-')},${x.blend.aim ?? ''}${x.blend.pattern ? ',' + JSON.stringify(x.blend.pattern) : ''}` : ''}`).join(';')
  + (p.lines?.length ? '|' + JSON.stringify(p.lines) : '');

async function makeArt(p: TPlan): Promise<TArt | null> {
  // a stored picture gets a signed link; a full link (or a local one) is used as it is
  const url = /^(https?:|blob:|data:|\/)/.test(p.imagePath ?? '') ? p.imagePath : await signedUrl(p.imagePath);
  if (!url) return null;
  // keep a local copy so printing still works after the signed link expires
  const blob = await (await fetch(url)).blob();
  const lineUrl = URL.createObjectURL(blob);
  const img = new Image();
  img.src = lineUrl;
  await img.decode();
  const aspect = img.naturalWidth / Math.max(1, img.naturalHeight);
  const fills = p.pins.filter((x) => x.fill);
  if (!fills.length) return { lineUrl, fillUrl: lineUrl, aspect };
  const art = withLines(await loadLineArt(lineUrl), p.lines ?? []);
  const paint = renderFills(art, await withTextures(art, fills.map((f) => (f.blend?.pattern ? { x: f.x, y: f.y, hex: f.hex, pattern: f.blend.pattern } : { x: f.x, y: f.y, hex: f.hex, blend: f.blend ? { hexes: f.blend.colors.map((c) => c.hex), aim: f.blend.aim } : null }))));
  const c = document.createElement('canvas');
  c.width = art.w; c.height = art.h;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, art.w, art.h);
  g.drawImage(paint, 0, 0);
  g.globalCompositeOperation = 'multiply'; // the lines stay on top of the colors, like in the planner
  g.drawImage(img, 0, 0, art.w, art.h);
  const out = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/png'));
  return { lineUrl, fillUrl: out ? URL.createObjectURL(out) : lineUrl, aspect };
}

/** The plan's pictures if ready; undefined while loading (onReady fires when done); null if there's no picture. */
export function planArt(p: TPlan, onReady: () => void): TArt | null | undefined {
  if (!p.imagePath) return null;
  const k = artKey(p);
  if (arts.has(k)) return arts.get(k);
  if (!loading.has(k)) {
    loading.set(k, makeArt(p).catch(() => null).then((a) => { arts.set(k, a); loading.delete(k); onReady(); return a; }));
  }
  return undefined;
}
