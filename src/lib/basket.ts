'use client';
// The basket: anything I gather while browsing (planned pages, inspiration, palettes, blends, patterns),
// floating on every screen. From it I print the printable ones or start a coloring session with them.
// Saved with my account (update 030); until that's run, on this device.
import { useSyncExternalStore } from 'react';
import { currentUserId, supabase } from './supabase';
import type { SKind } from './sessions';

/** 'bpage' = a page from my Books library (prints as a mini book); the rest are coloring-session kinds */
export type BKind = SKind | 'bpage';
export interface BItem { t: BKind; id: string; name: string; /** storage path of a picture */ img?: string | null; /** colors to show */ hexes?: string[] }
const LS = 'cg-basket';
const key = (x: Pick<BItem, 't' | 'id'>) => x.t + ':' + x.id;

let items: BItem[] = [];
let loaded = false;
let remote = true;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

function clean(raw: unknown): BItem[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  return raw.filter((x): x is BItem => !!x && typeof x.id === 'string' && ['page', 'insp', 'palette', 'blend', 'pattern', 'tsteps', 'tsheet', 'bpage'].includes(x.t))
    .filter((x) => !seen.has(key(x)) && !!seen.add(key(x)))
    .map((x) => ({ t: x.t, id: x.id, name: String(x.name ?? ''), img: x.img ?? null, hexes: Array.isArray(x.hexes) ? x.hexes.slice(0, 24) : undefined }));
}

async function load() {
  if (loaded) return;
  loaded = true;
  try { items = clean(JSON.parse(localStorage.getItem(LS) ?? '[]')); emit(); } catch {}
  try {
    const { data, error } = await supabase().from('baskets').select('items').eq('user_id', await currentUserId()).maybeSingle();
    if (error) { remote = false; return; }
    if (data) { items = clean(data.items); localStorage.setItem(LS, JSON.stringify(items)); emit(); }
    else if (items.length) save(items); // move this device's basket into the account
  } catch { remote = false; }
}

let timer: ReturnType<typeof setTimeout> | undefined;
function save(next: BItem[]) {
  items = next;
  try { localStorage.setItem(LS, JSON.stringify(items)); } catch {}
  emit();
  if (!remote) return;
  clearTimeout(timer);
  timer = setTimeout(async () => {
    try {
      const { error } = await supabase().from('baskets').upsert({ user_id: await currentUserId(), items, updated_at: new Date().toISOString() });
      if (error) remote = false;
    } catch { remote = false; }
  }, 300);
}

export const basket = {
  has: (t: BKind, id: string) => items.some((x) => x.t === t && x.id === id),
  toggle(it: BItem): boolean {
    if (basket.has(it.t, it.id)) { save(items.filter((x) => key(x) !== key(it))); return false; }
    save([...items, it]);
    return true;
  },
  remove: (list: Pick<BItem, 't' | 'id'>[]) => { const k = new Set(list.map(key)); save(items.filter((x) => !k.has(key(x)))); },
  clear: () => save([]),
  /** moves one item up (-1) or down (+1) among the items of its kind */
  move(it: Pick<BItem, 't' | 'id'>, dir: -1 | 1) {
    const same = items.filter((x) => x.t === it.t);
    const i = same.findIndex((x) => x.id === it.id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= same.length) return;
    [same[i], same[j]] = [same[j], same[i]];
    let k = 0;
    save(items.map((x) => (x.t === it.t ? same[k++] : x)));
  },
};

const subscribe = (f: () => void) => { subs.add(f); load(); return () => { subs.delete(f); }; };
const EMPTY: BItem[] = [];
export function useBasket(): BItem[] {
  return useSyncExternalStore(subscribe, () => items, () => EMPTY);
}
