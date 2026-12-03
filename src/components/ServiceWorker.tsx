'use client';
import { useEffect } from 'react';

const BUILD = process.env.NEXT_PUBLIC_BUILD ?? 'dev';

/** Registers the service worker, and reloads the app when a newer version has been published
 *  (checked when the app comes back to the screen and every few minutes), unless a window is open. */
export function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') return;
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
    if (BUILD === 'dev') return;
    let newer = false;
    const check = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        if (!newer) {
          const r = await fetch('/api/version', { cache: 'no-store' });
          const { build } = await r.json();
          newer = !!build && build !== 'dev' && build !== BUILD;
        }
        if (newer && !document.querySelector('.tp-modal, [role="dialog"]')) location.reload();
      } catch { /* offline: try again later */ }
    };
    check();
    const t = setInterval(check, 3 * 60 * 1000);
    document.addEventListener('visibilitychange', check);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', check); };
  }, []);
  return null;
}
