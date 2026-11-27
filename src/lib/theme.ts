'use client';
export type ThemePref = 'day' | 'night' | 'system';
export function applyTheme(pref: ThemePref) {
  try { localStorage.setItem('cg-theme', pref); } catch {}
  const night = pref === 'night' || (pref === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = night ? 'night' : 'day';
}
export function currentPref(): ThemePref {
  try { return (localStorage.getItem('cg-theme') as ThemePref) || 'system'; } catch { return 'system'; }
}
