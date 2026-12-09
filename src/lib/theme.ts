'use client';
export type ThemePref = 'day' | 'night' | 'system';

/** A saved color theme in use, kept on this device so it paints before the page shows (see the script in layout).
 *  key: a built-in theme's name or a saved theme's id; props: the CSS variables it sets. */
export interface StoredLook { key: string; base: 'day' | 'night'; props: Record<string, string> }
export const LOOK_KEY = 'cg-look';
export function storedLook(): StoredLook | null {
  try {
    const l = JSON.parse(localStorage.getItem(LOOK_KEY) ?? 'null');
    return l && typeof l.key === 'string' && l.props ? l : null;
  } catch { return null; }
}

/** Day, night or the device's: while a saved color theme is in use, its own day or night wins. */
export function applyTheme(pref: ThemePref) {
  try { localStorage.setItem('cg-theme', pref); } catch {}
  const look = storedLook();
  const night = look ? look.base === 'night' : pref === 'night' || (pref === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = night ? 'night' : 'day';
}
export function currentPref(): ThemePref {
  try { return (localStorage.getItem('cg-theme') as ThemePref) || 'system'; } catch { return 'system'; }
}
