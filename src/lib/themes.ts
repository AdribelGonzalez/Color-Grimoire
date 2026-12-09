'use client';
// Color themes: the app's own Day and Grimoire night, built-in ones (Hello Dani), and ones I make and tweak.
// A theme sets the app's color variables on top of day or night. Saved themes live in the "themes" table
// (update 036), shared with my friend unless I switch that off; she can use them or copy them to tweak.
import { hexToOklch, oklchToHex } from './harmony';
import { isDark, isHex, mix } from './color';
import { currentUserId, supabase } from './supabase';
import { ownerNames } from './sharing';
import { applyTheme, currentPref, LOOK_KEY, storedLook, type StoredLook } from './theme';

export type Base = 'day' | 'night';
export const VARS = ['ground', 'dot', 'band', 'card', 'field', 'ink', 'ink-soft', 'on-ink', 'shadow', 'lav', 'lav-soft', 'lav-deep', 'accent', 'pink', 'butter', 'mint', 'peach', 'leaf', 'warn'] as const;
export type Var = (typeof VARS)[number];
export type Colors = Record<Var, string>;
export type Pattern = 'dots' | 'plain';
export interface Look { base: Base; colors: Colors; pattern: Pattern }
export interface Theme extends Look {
  id: string;
  name: string;
  /** a built-in theme (not saved anywhere, can't be changed; copy it to tweak) */
  builtIn?: boolean;
  user_id?: string;
  shared?: boolean;
  /** my friend's, shared with me */
  owner_name?: string;
}

// the app's own two (same as globals.css)
export const DAY: Colors = {
  ground: '#f1ecff', dot: '#e1d8ff', band: '#d8ceff', card: '#fffbf3', field: '#ffffff', ink: '#2f2734', 'ink-soft': '#6b6076', 'on-ink': '#fffbf3',
  shadow: '#d6cbfa', lav: '#cdbcff', 'lav-soft': '#ebe4ff', 'lav-deep': '#8f6fe8', accent: '#ff97b4', pink: '#ff97b4', butter: '#ffe2aa', mint: '#8ee3e0',
  peach: '#f7c9a4', leaf: '#b0c571', warn: '#a3335a',
};
export const NIGHT: Colors = {
  ground: '#1d1729', dot: '#3a2f52', band: '#2c2242', card: '#2a2140', field: '#221a35', ink: '#f1e6cc', 'ink-soft': '#b9abcf', 'on-ink': '#1d1729',
  shadow: '#0f0b18', lav: '#6d55b5', 'lav-soft': '#3a2d58', 'lav-deep': '#c3a8ff', accent: '#f2c66d', pink: '#d9779b', butter: '#f2c66d', mint: '#5fb3a8',
  peach: '#d89a6c', leaf: '#8fb48a', warn: '#ff9ab8',
};

/** Hello Dani, from the channel's brand guide: Pale Butter paper, a Butter header like the channel banner, white cards
 *  (the white desk), Ink outlines and Highlighter buttons. The guide has no other colors chosen, so the little extras
 *  (pink, mint, peach, leaf) stay the app's own. */
export const HELLO_DANI: Theme = {
  id: 'hello-dani', name: 'Hello Dani', builtIn: true, base: 'day', pattern: 'dots',
  colors: {
    ...DAY,
    ground: '#fff7cf', dot: '#f9e8a1', band: '#fdec9a', card: '#ffffff', field: '#ffffff', ink: '#1d1a20', 'ink-soft': '#6b6670', 'on-ink': '#ffffff',
    shadow: '#ecd67b', lav: '#fbe57a', 'lav-soft': '#fdf1b8', 'lav-deep': '#8a7414', accent: '#f0e543', butter: '#fdec9a',
  },
};
export const BUILT_IN: Theme[] = [HELLO_DANI];

/** The colors in the editor: the main ones first; the rest under "Fine-tune". */
export const ROLES: { key: Var; label: string; hint?: string; main?: boolean }[] = [
  { key: 'ground', label: 'Background', hint: 'behind everything', main: true },
  { key: 'band', label: 'Page header', hint: 'the wavy band at the top', main: true },
  { key: 'card', label: 'Cards', hint: 'boxes, sheets and the tab bar', main: true },
  { key: 'ink', label: 'Outlines & text', main: true },
  { key: 'lav', label: 'Highlight', hint: 'picked chips, the current tab', main: true },
  { key: 'accent', label: 'Buttons', hint: 'the main buttons', main: true },
  { key: 'dot', label: 'Background dots' },
  { key: 'shadow', label: 'Card shadows' },
  { key: 'field', label: 'Text boxes' },
  { key: 'ink-soft', label: 'Soft text' },
  { key: 'on-ink', label: 'Text on dark outlines' },
  { key: 'lav-soft', label: 'Soft highlight' },
  { key: 'lav-deep', label: 'Deep highlight', hint: 'small headings, picked outlines' },
  { key: 'pink', label: 'Pink' },
  { key: 'butter', label: 'Butter' },
  { key: 'mint', label: 'Mint' },
  { key: 'peach', label: 'Peach' },
  { key: 'leaf', label: 'Leaf' },
  { key: 'warn', label: 'Warnings' },
];

const shift = (hex: string, dL: number, cMul = 1, cAdd = 0) => {
  const [L, C, h] = hexToOklch(hex);
  return oklchToHex([Math.min(0.98, Math.max(0.08, L + dL)), Math.max(0, C * cMul + cAdd), h]);
};
/** Change one color; the ones that follow it are worked out again (tweak them after, under Fine-tune). */
export function setColor(look: Look, key: Var, hex: string): Colors {
  const c = { ...look.colors, [key]: hex };
  const day = look.base === 'day';
  if (key === 'ground') { c.dot = day ? shift(hex, -0.045, 1.5, 0.01) : shift(hex, 0.09, 1.2); if (!day) c.shadow = shift(hex, -0.07); }
  if (key === 'card') { c.field = day ? mix(hex, '#ffffff', 0.6) : shift(hex, -0.03); c['on-ink'] = hex; c['ink-soft'] = mix(c.ink, hex, 0.42); }
  if (key === 'ink') c['ink-soft'] = mix(hex, c.card, 0.42);
  if (key === 'lav') {
    c['lav-soft'] = mix(hex, c.card, 0.55);
    const [, C, h] = hexToOklch(hex);
    c['lav-deep'] = oklchToHex([day ? 0.5 : 0.8, Math.max(C, 0.09), h]);
    if (day) c.shadow = mix(hex, c.ground, 0.3);
  }
  return c;
}

/** Only real colors; anything missing or odd comes from plain day or night. */
function clean(colors: unknown, base: Base): Colors {
  const from = base === 'night' ? NIGHT : DAY;
  const c = (colors && typeof colors === 'object' ? colors : {}) as Record<string, unknown>;
  return Object.fromEntries(VARS.map((v) => [v, isHex(c[v] as string) ? (c[v] as string).toLowerCase() : from[v]])) as Colors;
}

/** The CSS variables a look sets. */
export function lookProps(l: Look): Record<string, string> {
  const p: Record<string, string> = {};
  for (const v of VARS) p['--' + v] = l.colors[v];
  p['--on-accent'] = isDark(l.colors.accent) ? '#fffbf3' : '#2f2734';
  p['--ground-image'] = l.pattern === 'plain' ? 'none' : 'radial-gradient(var(--dot) 1.7px, transparent 1.9px)';
  p['--ground-size'] = '26px 26px';
  return p;
}
const ALL_PROPS = Object.keys(lookProps({ base: 'day', colors: DAY, pattern: 'dots' }));

/** The phone's top bar follows the header color. */
function barColor(hex: string | null) {
  for (const m of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    if (!m.dataset.was) m.dataset.was = m.content;
    m.content = hex ?? m.dataset.was;
  }
}

/** Paint a look on the app (null: back to plain day/night). Doesn't save anything: the editor previews with it. */
export function paintLook(l: Look | null) {
  const el = document.documentElement;
  for (const k of ALL_PROPS) el.style.removeProperty(k);
  if (!l) { barColor(null); applyTheme(currentPref()); return; }
  for (const [k, v] of Object.entries(lookProps(l))) el.style.setProperty(k, v);
  el.dataset.theme = l.base;
  barColor(l.colors.band);
}
/** Paint again whatever is in use (after a preview). */
export function repaint() {
  const s = storedLook();
  const el = document.documentElement;
  for (const k of ALL_PROPS) el.style.removeProperty(k);
  if (!s) { barColor(null); applyTheme(currentPref()); return; }
  for (const [k, v] of Object.entries(s.props)) el.style.setProperty(k, v);
  el.dataset.theme = s.base;
  barColor(s.props['--band'] ?? null);
}

const listeners = new Set<() => void>();
export function onLookChange(f: () => void) { listeners.add(f); return () => { listeners.delete(f); }; }
/** The theme in use: a built-in name or a saved theme's id; null for plain day/night. */
export const activeKey = () => storedLook()?.key ?? null;

function keep(t: Theme | null) {
  try {
    if (t) localStorage.setItem(LOOK_KEY, JSON.stringify({ key: t.id, base: t.base, props: lookProps(t) } satisfies StoredLook));
    else localStorage.removeItem(LOOK_KEY);
  } catch {}
  repaint();
  listeners.forEach((f) => f());
}
/** Use a theme (null: plain day/night), here at once and on my account so my other devices follow. */
export async function selectTheme(t: Theme | null) {
  keep(t);
  try {
    const { data } = await supabase().auth.getSession();
    const me = data.session?.user.id;
    if (me) await supabase().from('profiles').upsert({ id: me, look: t?.id ?? null });
  } catch {}
}
/** What my account says I use (read with my profile when the app opens). undefined: update 036 isn't in. */
export async function lookFromAccount(key: unknown) {
  if (key === undefined) return;
  if (key === null || typeof key !== 'string') { if (storedLook()) keep(null); return; }
  const built = BUILT_IN.find((t) => t.id === key);
  if (built) { if (activeKey() !== key) keep(built); return; }
  // a saved theme: fetch it each time, so edits made on another device show up
  const { data } = await supabase().from('themes').select('*').eq('id', key).maybeSingle();
  if (data) keep(fromRow(data as Row));
}

// ---- saved themes ----
interface Row { id: string; user_id: string; name: string; base: string; colors: unknown; pattern: string; shared: boolean }
function fromRow(r: Row): Theme {
  const base: Base = r.base === 'night' ? 'night' : 'day';
  return { id: r.id, user_id: r.user_id, name: r.name || 'My theme', base, colors: clean(r.colors, base), pattern: r.pattern === 'plain' ? 'plain' : 'dots', shared: r.shared };
}
export const THEMES_UPDATE_MSG = 'Saving your own themes needs update 036 (supabase/migrations/036_tabs_and_themes.sql), run once in Supabase.';
const missing = (msg: string) => /themes/i.test(msg) && /(does not exist|schema cache|not find)/i.test(msg);

/** My themes and the ones my friend shared; null before update 036. */
export async function loadThemes(): Promise<{ mine: Theme[]; friends: Theme[] } | null> {
  const me = await currentUserId();
  const { data, error } = await supabase().from('themes').select('*').order('updated_at', { ascending: false });
  if (error) { if (missing(error.message)) return null; throw new Error(error.message); }
  const rows = ((data ?? []) as Row[]).map(fromRow);
  const theirs = rows.filter((t) => t.user_id !== me);
  const who = await ownerNames(theirs.map((t) => t.user_id!));
  return { mine: rows.filter((t) => t.user_id === me), friends: theirs.map((t) => ({ ...t, owner_name: who.get(t.user_id!) ?? 'a friend' })) };
}

/** Save a theme of mine (new when it has no id, or isn't mine). */
export async function saveTheme(t: { id?: string; name: string; base: Base; colors: Colors; pattern: Pattern; shared: boolean }): Promise<Theme> {
  const sb = supabase();
  const row = { name: t.name.trim() || 'My theme', base: t.base, colors: t.colors, pattern: t.pattern, shared: t.shared, updated_at: new Date().toISOString() };
  const r = t.id ? await sb.from('themes').update(row).eq('id', t.id).select('*').single() : await sb.from('themes').insert(row).select('*').single();
  if (r.error) throw new Error(missing(r.error.message) ? THEMES_UPDATE_MSG : r.error.message);
  const saved = fromRow(r.data as Row);
  if (activeKey() === saved.id) keep(saved);
  return saved;
}

export async function deleteTheme(id: string) {
  const { error } = await supabase().from('themes').delete().eq('id', id);
  if (error) throw new Error(error.message);
  if (activeKey() === id) await selectTheme(null);
}

/** A new theme to tweak, starting from another one (or from what's on screen now). */
export function draftFrom(t: Theme | null, name?: string): Theme {
  if (t) return { id: '', name: name ?? `${t.name} (my copy)`, base: t.base, colors: { ...t.colors }, pattern: t.pattern, shared: true };
  const night = document.documentElement.dataset.theme === 'night';
  return { id: '', name: name ?? 'My theme', base: night ? 'night' : 'day', colors: { ...(night ? NIGHT : DAY) }, pattern: 'dots', shared: true };
}
