'use client';
// Full-screen page viewer: swipe or use the arrows to browse pages, then Plan or Print from here.
// A finished page that knows its blank page (before) can show the two side by side.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Columns2, X } from 'lucide-react';
import { signedUrl } from '@/lib/supabase';
import { lockScroll } from './ui';

export interface LightboxItem { id: string; path: string; caption: string; /** the blank page's picture, for Before & after */ before?: string | null }

export function Lightbox({ items, index, onIndex, onClose, actions }: {
  items: LightboxItem[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
  actions?: (item: LightboxItem) => ReactNode;
}) {
  const item = items[index];
  const [url, setUrl] = useState<string | null>(null);
  const [both, setBoth] = useState(false); // stays on while browsing
  const [before, setBefore] = useState<string | null>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const go = (d: number) => onIndex((index + d + items.length) % items.length);

  useEffect(() => {
    let live = true;
    setUrl(null);
    signedUrl(item?.path).then((u) => live && setUrl(u));
    // warm the neighbours so swiping feels instant
    [index - 1, index + 1].forEach((i) => { const it = items[(i + items.length) % items.length]; if (it) signedUrl(it.path).then((u) => { if (u) { const im = new Image(); im.src = u; } }); });
    return () => { live = false; };
  }, [item?.path, index, items]);

  useEffect(() => {
    let live = true;
    setBefore(null);
    if (both && item?.before) signedUrl(item.before).then((u) => live && setBefore(u));
    return () => { live = false; };
  }, [both, item?.before]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft') go(-1);
      if (e.key === 'ArrowRight') go(1);
    };
    window.addEventListener('keydown', k);
    const unlock = lockScroll();
    return () => { window.removeEventListener('keydown', k); unlock(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);

  if (!item) return null;
  return (
    <div
      className="fixed inset-0 z-50 grid grid-rows-[auto_minmax(0,1fr)_auto]"
      style={{ background: 'rgba(20,14,30,.92)', paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}
      role="dialog"
      aria-modal="true"
      aria-label={item.caption}
      onTouchStart={(e) => { touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }}
      onTouchEnd={(e) => {
        const t = touch.current; touch.current = null;
        if (!t) return;
        const dx = e.changedTouches[0].clientX - t.x, dy = e.changedTouches[0].clientY - t.y;
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) go(dx < 0 ? 1 : -1);
        else if (dy > 90 && Math.abs(dy) > Math.abs(dx)) onClose();
      }}
    >
      <div className="flex items-center justify-between gap-2 px-3 py-2" style={{ color: '#fffbf3' }}>
        <span className="font-[family-name:var(--font-display)] text-[1.3rem] font-bold">{item.caption} <span className="text-sm font-normal opacity-70">{index + 1} / {items.length}</span></span>
        <button className="btn small icon" onClick={onClose} aria-label="Close"><X size={18} /></button>
      </div>
      <div className="relative grid min-h-0 place-items-center px-2" onClick={(e) => e.target === e.currentTarget && onClose()}>
        {both && item.before ? (
          <div className="absolute inset-0 grid grid-cols-2 gap-2 px-2">
            {([['Before', before], ['After', url]] as const).map(([label, src]) => (
              <figure key={label} className="m-0 grid min-h-0 grid-rows-[auto_minmax(0,1fr)] gap-1 text-center font-bold" style={{ color: '#fffbf3' }}>
                <figcaption>{label}</figcaption>
                <div className="relative min-h-0">
                  {src ? <img src={src} alt={`${label}: ${item.caption}`} className="absolute inset-0 m-auto max-h-full max-w-full rounded-xl bg-white object-contain" draggable={false} /> : 'Loading…'}
                </div>
              </figure>
            ))}
          </div>
        ) : url ? (
          <img src={url} alt={item.caption} className="absolute inset-0 m-auto max-h-full max-w-[calc(100%-1rem)] rounded-xl bg-white object-contain" style={{ boxShadow: '0 8px 0 rgba(0,0,0,.35)' }} draggable={false} />
        ) : <span style={{ color: '#fffbf3' }}>Loading…</span>}
        {items.length > 1 && (
          <>
            <button className="btn icon absolute top-1/2 left-2 -translate-y-1/2" onClick={() => go(-1)} aria-label="Previous page"><ChevronLeft size={22} /></button>
            <button className="btn icon absolute top-1/2 right-2 -translate-y-1/2" onClick={() => go(1)} aria-label="Next page"><ChevronRight size={22} /></button>
          </>
        )}
      </div>
      {(actions || item.before) && (
        <div className="flex flex-wrap justify-center gap-2 px-3 py-3">
          {item.before && <button type="button" className="btn" aria-pressed={both} onClick={() => setBoth(!both)}><Columns2 size={16} /> {both ? 'Just the finished page' : 'Before & after'}</button>}
          {actions?.(item)}
        </div>
      )}
    </div>
  );
}
