// A blend from the Blends library, used in the page planner like one color (update 027): a pin keeps a copy
// of the blend (its name and colors, light to dark), which of those colors its area uses, and, for a fill,
// which way the gradient runs. A copy, so a shared page and the print view show it exactly as planned.
import { isHex } from './color';
import type { Aim, FillSpec, PatternLook } from './fill';

export interface BlendColor { code: string; hex: string; name: string; key: string | null }
export interface PinBlend {
  /** the library blend it came from */
  id: string | null;
  name: string;
  /** all the blend's colors, light to dark */
  colors: BlendColor[];
  /** the ones this area uses (indexes into colors, in order); missing = all of them */
  use?: number[];
  /** fills only: which way the gradient runs (see Aim); null = light at the top, dark at the bottom */
  aim?: Aim | null;
  /** a pattern from my library instead of a blend (its colors are the pattern's colors) */
  pattern?: PatternLook | null;
}

/** True when the error means update 027 hasn't been run yet (no "blend" column on pins). */
export const needsBlendUpdate = (msg: string) => /\bblend\b.*(does not exist|schema cache)|column [\w.]*blend\b/i.test(msg);
export const BLEND_UPDATE_MSG = 'Blends on a page need database update 027 (027_blend_fills.sql). Run it once in Supabase, then try again.';

/** A stored blend, checked (anything odd comes back as null, so a bad value can't break the page). */
export function cleanBlend(v: unknown): PinBlend | null {
  if (!v || typeof v !== 'object') return null;
  const b = v as Partial<PinBlend>;
  const colors = (Array.isArray(b.colors) ? b.colors : [])
    .filter((c): c is BlendColor => !!c && typeof c === 'object' && isHex((c as BlendColor).hex))
    .map((c) => ({ code: String(c.code ?? ''), hex: c.hex.toLowerCase(), name: String(c.name ?? ''), key: c.key ?? null }));
  if (!colors.length) return null;
  const use = Array.isArray(b.use) ? [...new Set(b.use.filter((i) => Number.isInteger(i) && i >= 0 && i < colors.length))].sort((x, y) => x - y) : undefined;
  const aim = Array.isArray(b.aim) && b.aim.length === 4 && b.aim.every((n) => Number.isFinite(n)) ? (b.aim.map(Number) as Aim) : null;
  const pt = b.pattern && typeof b.pattern === 'object' ? b.pattern : null;
  const pattern = pt && (pt.spec || pt.image_path)
    ? { spec: pt.spec && typeof pt.spec === 'object' && typeof pt.spec.motif === 'string' ? pt.spec : null, image_path: typeof pt.image_path === 'string' ? pt.image_path : null, scale: Number.isFinite(+pt.scale) && +pt.scale > 0 ? +pt.scale : 1 }
    : null;
  return { id: typeof b.id === 'string' ? b.id : null, name: String(b.name ?? 'Blend'), colors, ...(use?.length ? { use } : {}), aim, ...(pattern ? { pattern } : {}) };
}

/** The colors this area uses, light to dark. */
export function usedColors(b: PinBlend): BlendColor[] {
  const on = b.use?.length ? b.use.filter((i) => i < b.colors.length) : null;
  return on?.length ? on.map((i) => b.colors[i]) : b.colors;
}
export const isUsed = (b: PinBlend, i: number) => !b.use?.length || b.use.includes(i);
/** Switch one of the blend's colors on or off for this area (the last one stays on). */
export function toggleUse(b: PinBlend, i: number): PinBlend {
  const on = new Set(b.use?.length ? b.use : b.colors.map((_, j) => j));
  if (on.has(i)) { if (on.size === 1) return b; on.delete(i); } else on.add(i);
  const use = [...on].sort((x, y) => x - y);
  return { ...b, use: use.length === b.colors.length ? undefined : use };
}
/** The pin's own hex (what older screens show): the blend's lightest color in use. */
export const blendHex = (b: PinBlend) => usedColors(b)[0]?.hex ?? '#ffffff';
/** CSS for the blend as a bar, light on the left. */
export function blendCss(hexes: string[], deg = 90): string {
  if (hexes.length < 2) return hexes[0] ?? '#fff';
  return `linear-gradient(${deg}deg, ${hexes.map((h, i) => `${h} ${((i * 100) / (hexes.length - 1)).toFixed(1)}%`).join(', ')})`;
}

/** A pin as the fill renderer wants it. */
export function fillSpec(p: { x: number; y: number; hex: string; blend?: PinBlend | null }, aim?: Aim | null): FillSpec {
  if (!p.blend) return { x: p.x, y: p.y, hex: p.hex };
  if (p.blend.pattern) return { x: p.x, y: p.y, hex: p.hex, pattern: p.blend.pattern };
  return { x: p.x, y: p.y, hex: p.hex, blend: { hexes: usedColors(p.blend).map((c) => c.hex), aim: aim === undefined ? p.blend.aim : aim } };
}

// ------------------------------------------------------------------ the legend: single markers, and each blend as a group
export type LegendItem =
  | { kind: 'color'; key: string; label: string; hex: string; count: number }
  | { kind: 'blend'; key: string; name: string; colors: BlendColor[]; count: number; pattern?: boolean };
const colorKey = (c: { code: string; hex: string }) => (c.code + '|' + c.hex).toLowerCase();

/** Each marker once (with how many pins use it), and each blend once under its name, with the colors its
 *  areas use, light to dark. In the order they were first dropped. */
export function legendOf(pins: { label: string; hex: string; blend?: PinBlend | null }[]): LegendItem[] {
  const out = new Map<string, LegendItem>();
  const order = new Map<string, BlendColor[]>(); // each blend's colors, for putting the used ones in order
  for (const p of pins) {
    if (p.blend) {
      const key = 'b:' + (p.blend.id ?? p.blend.name);
      const it = out.get(key);
      const ref = order.get(key) ?? [];
      for (const c of p.blend.colors) if (!ref.some((r) => colorKey(r) === colorKey(c))) ref.push(c);
      order.set(key, ref);
      if (it?.kind === 'blend') {
        it.count++;
        for (const c of usedColors(p.blend)) if (!it.colors.some((x) => colorKey(x) === colorKey(c))) it.colors.push(c);
      } else {
        // each marker once, even when the blend passes through it twice
        const colors = usedColors(p.blend).filter((c, i, a) => a.findIndex((x) => colorKey(x) === colorKey(c)) === i);
        out.set(key, { kind: 'blend', key, name: p.blend.name, colors, count: 1, ...(p.blend.pattern ? { pattern: true } : {}) });
      }
    } else {
      const key = 'c:' + p.label + p.hex;
      const it = out.get(key);
      if (it) it.count++;
      else out.set(key, { kind: 'color', key, label: p.label, hex: p.hex, count: 1 });
    }
  }
  for (const it of out.values()) {
    if (it.kind !== 'blend') continue;
    const ref = order.get(it.key)!.map(colorKey);
    it.colors.sort((a, b) => ref.indexOf(colorKey(a)) - ref.indexOf(colorKey(b)));
  }
  return [...out.values()];
}
/** Every marker on the page, each once: single pins and the colors of each blend. */
export function legendColors(items: LegendItem[]): { code: string; hex: string }[] {
  const out = new Map<string, { code: string; hex: string }>();
  for (const it of items) {
    for (const c of it.kind === 'blend' ? it.colors : [{ code: it.label, hex: it.hex }]) if (!out.has(colorKey(c))) out.set(colorKey(c), { code: c.code, hex: c.hex });
  }
  return [...out.values()];
}

/** Pattern sizes to pick from (× its printed size). */
export const PATTERN_SCALES = [0.5, 0.75, 1, 1.5, 2];
