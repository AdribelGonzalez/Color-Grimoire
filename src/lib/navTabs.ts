'use client';
// The app's tabs, and which ones I pinned. Pinned tabs always show on the phone's bottom bar, in my order, with
// More last; on a wide screen the rest fill the side rail after them, as many as fit. Each of us picks our own:
// kept on this device at once, and on my account (update 036) so my other devices follow.
import { useSyncExternalStore } from 'react';
import {
  Aperture, Blend, BookOpen, Boxes, Camera, Home, Layers, Lightbulb, MapPin, Paintbrush, Palette, Printer, Shapes, Sparkles, SwatchBook, Tag, Trophy, Users,
  type LucideIcon,
} from 'lucide-react';
import { supabase } from './supabase';

export interface NavTab {
  id: string;
  href: string;
  /** its full name (settings, More) */
  label: string;
  /** its name on the bar, when the full one is long */
  bar?: string;
  /** its name on the phone's bar, when even that doesn't fit */
  short?: string;
  icon: LucideIcon;
  /** other pages that count as this tab while their own tab isn't on the bar (Finished pages → Planner) */
  also?: string[];
}

export const NAV_TABS: NavTab[] = [
  { id: 'home', href: '/', label: 'Home', icon: Home },
  { id: 'stash', href: '/stash', label: 'Stash', icon: Sparkles, also: ['/catalog'] },
  { id: 'palettes', href: '/palettes', label: 'Palettes', icon: Palette },
  { id: 'planner', href: '/planner', label: 'Planner', icon: MapPin, also: ['/finished'] },
  { id: 'books', href: '/books', label: 'Books', icon: BookOpen },
  { id: 'inspiration', href: '/inspiration', label: 'Inspiration', short: 'Inspo', icon: Lightbulb, also: ['/share'] },
  { id: 'patterns', href: '/patterns', label: 'Patterns', icon: Shapes },
  { id: 'blends', href: '/blends', label: 'Blends', icon: Blend },
  { id: 'sessions', href: '/sessions', label: 'Sessions', icon: Paintbrush },
  { id: 'templates', href: '/templates', label: 'Templates', short: 'Print', icon: Printer },
  { id: 'companion', href: '/companion', label: 'Color Catalog', bar: 'Catalog', icon: SwatchBook },
  { id: 'finished', href: '/finished', label: 'Finished pages', bar: 'Finished', icon: Trophy },
  { id: 'color-wheel', href: '/color-wheel', label: 'Color wheel', bar: 'Wheel', icon: Aperture },
  { id: 'tags', href: '/tags', label: 'Moods', icon: Tag },
  { id: 'shared', href: '/shared', label: 'Shared', icon: Users },
  { id: 'catalog', href: '/catalog', label: 'My sets', icon: Boxes },
  { id: 'paper', href: '/paper', label: 'Paper lab', bar: 'Paper', icon: Layers },
  { id: 'calibrate', href: '/calibrate', label: 'Color matching', bar: 'Matching', short: 'Match', icon: Camera },
];
/** The tabs this account can open: the Color Catalog only shows if I have one. */
export const openTabs = (companion: boolean) => (companion ? NAV_TABS : NAV_TABS.filter((t) => t.id !== 'companion'));
export const tabById = (id: string) => NAV_TABS.find((t) => t.id === id);

/** Six, plus More: what fits on a phone's bottom bar. */
export const MAX_PINS = 6;
export const DEFAULT_PINS: string[] = ['home', 'stash', 'palettes', 'planner', 'books', 'inspiration'];

const under = (path: string, base: string) => (base === '/' ? path === '/' : path === base || path.startsWith(base + '/'));
/** The tab this page belongs to, among the ones on the bar: its own tab first, then one that counts it as its own.
 *  null: none of them (then More is the current tab). */
export function activeTab(path: string, shown: NavTab[]): string | null {
  let best: string | null = null, score = 0;
  for (const t of shown) {
    if (under(path, t.href) && t.href.length + 1 > score) { best = t.id; score = t.href.length + 1; }
    for (const a of t.also ?? []) if (under(path, a) && a.length > score) { best = t.id; score = a.length; }
  }
  return best;
}

// ---- my pins ----
const KEY = 'cg-tabs';
function valid(ids: unknown): string[] | null {
  if (!Array.isArray(ids)) return null;
  const v = [...new Set(ids.filter((x): x is string => typeof x === 'string' && !!tabById(x)))].slice(0, MAX_PINS);
  return v.length ? v : null;
}
let cache: string[] | null = null;
const listeners = new Set<() => void>();
function read(): string[] {
  if (cache) return cache;
  try { cache = valid(JSON.parse(localStorage.getItem(KEY) ?? 'null')) ?? DEFAULT_PINS; } catch { cache = DEFAULT_PINS; }
  return cache;
}
function keep(ids: string[]) {
  cache = ids;
  try { localStorage.setItem(KEY, JSON.stringify(ids)); } catch {}
  listeners.forEach((f) => f());
}
function subscribe(f: () => void) {
  listeners.add(f);
  // changed in another window of the app
  const other = (e: StorageEvent) => { if (e.key === KEY) { cache = null; f(); } };
  window.addEventListener('storage', other);
  return () => { listeners.delete(f); window.removeEventListener('storage', other); };
}
/** The tabs I pinned, in my order. */
export const usePins = () => useSyncExternalStore(subscribe, read, () => DEFAULT_PINS);

/** What my account says (read with my profile when the app opens). */
export function pinsFromAccount(tabs: unknown) {
  const v = valid(tabs);
  if (v && v.join() !== read().join()) keep(v);
}

let timer: ReturnType<typeof setTimeout> | undefined;
/** Pin these tabs, in this order: on this device at once, on my account a moment later (after a few quick taps,
 *  only the last one is sent). Resolves false when only this device could keep it (update 036 not run yet). */
export function savePins(ids: string[]): Promise<boolean> {
  keep(valid(ids) ?? DEFAULT_PINS);
  clearTimeout(timer);
  return new Promise((done) => {
    timer = setTimeout(async () => {
      try {
        const { data } = await supabase().auth.getSession();
        const me = data.session?.user.id;
        if (!me) return done(false);
        const { error } = await supabase().from('profiles').upsert({ id: me, tabs: read() });
        done(!error);
      } catch { done(false); }
    }, 600);
  });
}
