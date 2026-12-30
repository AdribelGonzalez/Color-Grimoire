'use client';
// Pasting a picture instead of saving it and picking the file: copy an image anywhere (right-click > Copy image
// on a pin, a screenshot tool, a drawing app), then press Ctrl+V on the page, or use the Paste button.
import { useEffect, useRef } from 'react';
import { ClipboardPaste } from 'lucide-react';

const named = (b: Blob, i: number) => new File([b], `pasted-${Date.now()}-${i + 1}.${b.type.split('/')[1]?.replace('jpeg', 'jpg') || 'png'}`, { type: b.type });

/** Pictures pasted anywhere on the page (Ctrl+V / ⌘V) go to onFiles. With onLink, a pasted link does too, unless
 *  I'm typing in a box (then it pastes there as usual). `on` turns it off while another window is on top. */
export function usePastedPictures(onFiles: (files: File[]) => void, on = true, onLink?: (link: string) => void) {
  const files = useRef(onFiles), link = useRef(onLink);
  useEffect(() => { files.current = onFiles; link.current = onLink; });
  useEffect(() => {
    if (!on) return;
    const h = (e: ClipboardEvent) => {
      const pics = [...(e.clipboardData?.items ?? [])].filter((i) => i.kind === 'file' && i.type.startsWith('image/'))
        .map((i) => i.getAsFile()).filter((f): f is File => !!f);
      if (pics.length) { e.preventDefault(); files.current(pics.map(named)); return; }
      if (!link.current || (e.target as HTMLElement | null)?.closest?.('input, textarea, [contenteditable]')) return;
      const text = e.clipboardData?.getData('text/plain').trim() ?? '';
      if (/^https?:\/\/\S+$/i.test(text)) { e.preventDefault(); link.current(text); }
    };
    window.addEventListener('paste', h);
    return () => window.removeEventListener('paste', h);
  }, [on]);
}

/** A button that pastes the picture on my clipboard. Where the browser won't let a button read it, it says to
 *  press Ctrl+V instead (that always works). */
export function PasteButton({ onFiles, say, label = 'Paste a picture', className = 'btn small' }: { onFiles: (files: File[]) => void; say: (msg: string) => void; label?: string; className?: string }) {
  async function go() {
    try {
      const out: File[] = [];
      for (const it of await navigator.clipboard.read()) {
        const type = it.types.find((t) => t.startsWith('image/'));
        if (type) out.push(named(await it.getType(type), out.length));
      }
      if (out.length) onFiles(out);
      else say('There is no picture on your clipboard yet. Copy one first (right-click the image > Copy image), then paste.');
    } catch {
      say('Press Ctrl+V (⌘V on a Mac) to paste the picture here.');
    }
  }
  return <button type="button" className={className} onClick={go}><ClipboardPaste size={15} /> {label}</button>;
}
