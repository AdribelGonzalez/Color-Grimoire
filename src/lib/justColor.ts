'use client';
// Just color: a page and one of my palettes picked for me, already colored in, with a plan of small steps.
// What's on the page (its parts, where they are, a target color for each) is saved once per page in
// page_plans (update 045); matching a palette's markers to the parts happens here, so any palette works.
import { hexToRgb, isHex } from './color';
import { loadOwnedPaletteSources } from './data';
import { aimAcross, type FillSpec, type LineArt } from './fill';
import { loadPalettes, type Palette, type PaletteColor } from './palettes';
import type { PinBlend } from './pinBlend';
import { createProject } from './projects';
import { currentUserId, supabase } from './supabase';

/** at = [x, y] points (% of the picture), one inside each area. hex null = leave it paper. up = darker at the top (skies). */
export interface PlanPart { name: string; step: number; hex: string | null; at: [number, number][]; up?: boolean }
export interface PagePlan { steps: string[]; parts: PlanPart[] }
export interface PlanPage {
  id: string; book_id: string | null; page_number: number | null; image_path: string; tags: string[];
  books: { title: string } | null; plan: PagePlan;
}
export interface Marker { code: string; hex: string; key: string | null }
export interface ColoredPart extends PlanPart { base: Marker | null; shade: Marker | null }
export interface JustPalette { id: string; name: string; tags: string[]; colors: Marker[] }

const MIN_COLORS = 6;

function cleanPlan(v: unknown): PagePlan | null {
  const p = v as Partial<PagePlan> | null;
  if (!p || !Array.isArray(p.steps) || !Array.isArray(p.parts)) return null;
  const n = p.steps.length;
  const parts = p.parts.filter((x) => x && Array.isArray(x.at) && x.at.length > 0 && x.step >= 0 && x.step < n && (x.hex === null || isHex(x.hex)));
  return parts.length ? { steps: p.steps.map(String), parts } : null;
}

/** Is any page ready? (false before update 045, so Home just doesn't show the button) */
export async function hasPlans(): Promise<boolean> {
  const { data, error } = await supabase().from('page_plans').select('page_id').limit(1);
  return !error && !!data?.length;
}

export async function loadJustColor(): Promise<{ pages: PlanPage[]; palettes: JustPalette[] }> {
  const [plans, pals, stash] = await Promise.all([
    supabase().from('page_plans').select('plan, book_pages(id, book_id, page_number, image_path, tags, books(title))'),
    loadPalettes(),
    loadOwnedPaletteSources(),
  ]);
  if (plans.error) throw new Error(plans.error.message);
  const pages = ((plans.data ?? []) as unknown as { plan: unknown; book_pages: Omit<PlanPage, 'plan'> | null }[]).flatMap((r) => {
    const plan = cleanPlan(r.plan);
    return plan && r.book_pages ? [{ ...r.book_pages, tags: r.book_pages.tags ?? [], plan }] : [];
  });
  const mine = new Set(stash.map((e) => e.key));
  return { pages, palettes: pals.flatMap((p) => usable(p, mine)) };
}

/** A palette's named colors, only markers I own (one not linked to a supply can't be checked, so it stays). */
function usable(p: Palette, mine: Set<string>): JustPalette[] {
  const ok = (c: PaletteColor) => isHex(c.hex) && !!c.label && (!c.source_key || !mine.size || mine.has(c.source_key));
  const seen = new Set<string>();
  const colors = p.palette_colors.filter(ok).map((c) => ({ code: c.label!, hex: c.hex, key: c.source_key }))
    .filter((c) => !seen.has(c.code) && seen.add(c.code));
  return colors.length >= MIN_COLORS ? [{ id: p.id, name: p.name, tags: p.tags ?? [], colors }] : [];
}

// ------------------------------------------------------------------ matching a palette to the parts
type V3 = [number, number, number];
/** OKLab: distances in it look even, which keeps a part's color family when the exact color isn't there. */
function oklab(hex: string): V3 {
  const [r, g, b] = hexToRgb(hex).map((v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  const l = Math.cbrt(0.4122 * r + 0.5363 * g + 0.0515 * b), m = Math.cbrt(0.2119 * r + 0.6807 * g + 0.1074 * b), s = Math.cbrt(0.0883 * r + 0.2817 * g + 0.63 * b);
  return [0.2105 * l + 0.7936 * m - 0.0041 * s, 1.978 * l - 2.4286 * m + 0.4506 * s, 0.0259 * l + 0.7828 * m - 0.8087 * s];
}
// the color family matters more than how light it is
const far = (a: V3, b: V3) => Math.hypot((a[0] - b[0]) * 0.7, (a[1] - b[1]) * 1.6, (a[2] - b[2]) * 1.6);

export function colorParts(plan: PagePlan, colors: Marker[]): { parts: ColoredPart[]; off: number } {
  const P = colors.map((c) => ({ c, l: oklab(c.hex) }));
  let sum = 0, n = 0;
  const parts = plan.parts.map((part): ColoredPart => {
    if (!part.hex) return { ...part, base: null, shade: null };
    const want = oklab(part.hex);
    const base = P.reduce((a, b) => (far(b.l, want) < far(a.l, want) ? b : a));
    sum += far(base.l, want);
    n++;
    // a shadow: a little darker, close in color
    let shade: Marker | null = null, best = 0.055;
    for (const p of P) {
      const down = base.l[0] - p.l[0];
      if (down <= 0.04 || down >= 0.26) continue;
      const k = 1.5 * Math.hypot(p.l[1] - base.l[1], p.l[2] - base.l[2]) + Math.abs(down - 0.11) * 0.3;
      if (k < best) { best = k; shade = p.c; }
    }
    return { ...part, base: base.c, shade };
  });
  return { parts, off: n ? sum / n : 1 };
}

const any = <T,>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];

/** A page (not the one just shown) and one of the palettes that suit it best. */
export function pick(pages: PlanPage[], palettes: JustPalette[], not?: { page: string; palette: string }): { page: PlanPage; palette: JustPalette } | null {
  if (!pages.length || !palettes.length) return null;
  const page = any(pages.length > 1 ? pages.filter((p) => p.id !== not?.page) : pages);
  const pool = palettes.length > 1 ? palettes.filter((p) => p.id !== not?.palette) : palettes;
  const score = (p: JustPalette) => colorParts(page.plan, p.colors).off - 0.015 * Math.min(2, p.tags.filter((t) => page.tags.includes(t)).length);
  const best = pool.map((p) => ({ p, s: score(p) })).sort((a, b) => a.s - b.s).slice(0, 6);
  return { page, palette: any(best).p };
}

/** The gradient of a part: mostly its own color, the shadow at the end. */
const run = (p: ColoredPart) => (p.shade ? [p.base!, p.base!, p.shade] : [p.base!]);

export function partFills(art: LineArt, parts: ColoredPart[]): FillSpec[] {
  return parts.flatMap((p) => (p.base ? p.at.map(([x, y]) => ({
    x, y, hex: p.base!.hex,
    blend: p.shade ? { hexes: run(p).map((m) => m.hex), aim: p.up ? aimAcross(art, x, y, 180) : null } : null,
  })) : []));
}

/** Keep it: the page in my planner, filled in as shown. */
export async function saveToPlanner(art: LineArt, page: PlanPage, palette: JustPalette, parts: ColoredPart[]): Promise<string> {
  const user_id = await currentUserId();
  const id = await createProject({
    title: `${page.books?.title ?? 'Page'}${page.page_number ? ` p.${page.page_number}` : ''}`,
    book_id: page.book_id, image_path: page.image_path, book_page_id: page.id, page_number: page.page_number, palette_id: palette.id,
  });
  const pins = parts.flatMap((p) => (p.base ? p.at.map(([x, y]) => {
    const blend: PinBlend | null = p.shade ? {
      id: null, name: `${p.base!.code} + ${p.shade.code}`,
      colors: run(p).map((m) => ({ code: m.code, hex: m.hex, name: '', key: m.key })),
      aim: p.up ? aimAcross(art, x, y, 180) : null,
    } : null;
    return { user_id, project_id: id, hex: p.base!.hex, label: p.base!.code, x, y, fill: true, blend };
  }) : []));
  const { error } = await supabase().from('project_pins').insert(pins);
  if (error) {
    await supabase().from('projects').delete().eq('id', id); // no half-made page left behind
    throw new Error(error.message);
  }
  return id;
}

// ------------------------------------------------------------------ where I was (this device)
export interface Spot { page: string; palette: string; step: number }
const KEY = 'cg-just-color';
export function savedSpot(): Spot | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Spot | null;
    return s && typeof s.page === 'string' && typeof s.palette === 'string' && Number.isInteger(s.step) ? s : null;
  } catch { return null; }
}
export function saveSpot(s: Spot | null) {
  try { if (s) localStorage.setItem(KEY, JSON.stringify(s)); else localStorage.removeItem(KEY); } catch { /* private mode */ }
}
