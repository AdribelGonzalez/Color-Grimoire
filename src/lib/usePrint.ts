'use client';
import { useEffect, useRef, useState } from 'react';
import { printBlocked } from '@/lib/templates/pdf';

/** True (after mount) in the iPhone/iPad home-screen app, where window.print() does nothing. */
export function usePrintBlocked(): boolean {
  const [blocked, setBlocked] = useState(false);
  useEffect(() => setBlocked(printBlocked()), []);
  return blocked;
}

/** The Print button. Normally the browser's own print window; in the iPhone/iPad home-screen app the sheets go
 *  out as a PDF through the share sheet (which has Print). iOS only opens that sheet straight from a tap, so the
 *  PDF is made ahead, again whenever `deps` change. `make` = null while there's nothing to print yet. */
export function usePrint(title: string, make: (() => Promise<Blob>) | null, deps: unknown[]) {
  const blocked = usePrintBlocked();
  const [file, setFile] = useState<File | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const makeRef = useRef(make);
  makeRef.current = make;
  const ready = !!make;
  useEffect(() => {
    setFile(null); setFailed(false);
    if (!blocked || !ready) return;
    let live = true;
    const t = setTimeout(async () => {
      try {
        const blob = await makeRef.current!();
        if (live) setFile(new File([blob], `${title.replace(/[^\p{L}\p{N} .-]+/gu, ' ').replace(/\s+/g, ' ').trim() || 'Print'}.pdf`, { type: 'application/pdf' }));
      } catch { if (live) setFailed(true); }
    }, 300);
    return () => { live = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocked, ready, retry, ...deps]);

  function print() {
    if (!blocked) { window.print(); return; }
    if (failed) { setRetry((n) => n + 1); return; }
    if (!file) return;
    if (navigator.canShare?.({ files: [file] })) { navigator.share({ files: [file] }).catch(() => { /* share sheet closed */ }); return; }
    const u = URL.createObjectURL(file);
    if (!window.open(u, '_blank')) window.location.href = u;
  }
  return { print, busy: blocked && ready && !file && !failed, failed };
}
