'use client';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { X, Pencil, ArrowLeft } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { keep, peek, recall } from '@/lib/store';

/* ---------- toast ---------- */
const ToastCtx = createContext<(msg: string) => void>(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const show = useCallback((m: string) => {
    setMsg(m);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setMsg(null), 2400);
  }, []);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {msg && <div className="toast" role="status">{msg}</div>}
    </ToastCtx.Provider>
  );
}

/* ---------- sheet (drawer/dialog) ---------- */
// open sheets, newest last: Escape closes only the top one (a sheet can open over another, like the color
// wheel guide over a color's sheet)
/** Stop the page behind a pop-up from scrolling; the returned function lets go. Counted, so the page scrolls again
 *  only once every pop-up has closed, whatever order they close in (a sheet inside a sheet closing together used to
 *  leave the page stuck). */
let scrollLocks = 0;
export function lockScroll(): () => void {
  if (scrollLocks++ === 0) document.body.style.overflow = 'hidden';
  let done = false;
  return () => {
    if (done) return;
    done = true;
    if (--scrollLocks === 0) document.body.style.overflow = '';
  };
}

const openSheets: number[] = [];
let sheetSeq = 0;
export function Sheet({ title, onClose, children, wide }: { title: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    const id = ++sheetSeq;
    openSheets.push(id);
    const k = (e: KeyboardEvent) => e.key === 'Escape' && openSheets[openSheets.length - 1] === id && close.current();
    window.addEventListener('keydown', k);
    const unlock = lockScroll();
    return () => {
      window.removeEventListener('keydown', k);
      openSheets.splice(openSheets.indexOf(id), 1);
      unlock();
    };
  }, []);
  return (
    <div className="sheet-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet" role="dialog" aria-modal="true" style={wide ? { maxWidth: 900 } : undefined}>
        <div className="mb-3 flex items-start justify-between gap-3">
          <h2 className="text-[1.9rem]">{title}</h2>
          <button className="btn small icon" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

/* ---------- async data hook ---------- */
/** With a key, what was shown last time comes up right away and is replaced once the fresh data is in. Give keys to
 *  lists; not to editors that copy the data into their own state. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[] = [], key?: string) {
  const [data, setRaw] = useState<T | null>(() => (key ? peek<T>(key) : null));
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const edits = useRef(0); // changes made here while fresh data was on its way
  const setData = useCallback<Dispatch<SetStateAction<T | null>>>((v) => { edits.current++; setRaw(v); }, []);
  useEffect(() => {
    let live = true, fresh = false;
    const before = edits.current;
    setLoading(true);
    if (key && !peek(key)) recall<T>(key).then((d) => { if (live && !fresh && d != null && edits.current === before) setRaw((cur) => cur ?? d); });
    fn()
      .then((d) => {
        if (!live) return;
        setError(null);
        // it may be from before my change: keep mine (the next visit asks again)
        if (key && edits.current !== before) return;
        fresh = true;
        setRaw(d);
      })
      .catch((e) => live && setError(e instanceof Error ? e.message : String(e)))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  useEffect(() => { if (key && data != null) keep(key, data); }, [key, data]);
  return { data, setData, error, loading, reload: () => setTick((t) => t + 1) };
}

export function Loading({ what = 'your grimoire' }: { what?: string }) {
  return <p className="empty">Opening {what}…</p>;
}
export function ErrorNote({ error }: { error: string }) {
  return <p className="note" style={{ borderColor: 'var(--warn)' }}>Something went wrong: {error}</p>;
}

export function PencilButton({ onClick, label = 'Edit' }: { onClick: () => void; label?: string }) {
  return (
    <button type="button" className="pencil" onClick={onClick} aria-label={label} title={label}>
      <Pencil size={15} strokeWidth={2.6} />
    </button>
  );
}

/** Back to the previous view; falls back to the parent section when opened from a link. */
export function BackButton({ fallback, label = 'Back' }: { fallback: string; label?: string }) {
  const router = useRouter();
  return (
    <button
      type="button"
      className="btn small"
      onClick={() => {
        let depth = 0;
        try { depth = +(sessionStorage.getItem('cg-depth') || 0); } catch {}
        if (depth > 1) router.back();
        else router.push(fallback);
      }}
    >
      <ArrowLeft size={16} /> {label}
    </button>
  );
}

export function PageHead({ eyebrow, title, lede, children, back, below, corner }: { eyebrow?: ReactNode; title: string; lede?: ReactNode; children?: ReactNode; back?: { href: string; label?: string }; below?: ReactNode; corner?: ReactNode }) {
  return (
    <header className="hero">
      <div className="mx-auto max-w-[1080px] px-4">
        {back && <div className="mb-2"><BackButton fallback={back.href} label={back.label} /></div>}
        {corner ? (
          <div className="flex items-center justify-between gap-2"><p className="eyebrow">{eyebrow}</p><div className="flex gap-1.5">{corner}</div></div>
        ) : eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h1 className="text-[clamp(2.3rem,7vw,3.6rem)] uppercase tracking-wide">{title}</h1>
          {children && <div className="flex flex-wrap gap-2">{children}</div>}
        </div>
        {lede && <p className="mt-2.5 max-w-[38rem]">{lede}</p>}
        {below && <div className="mt-3">{below}</div>}
      </div>
    </header>
  );
}

export function Toggle<T extends string>({ value, options, onChange, label }: { value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label={label}>
      {options.map(([v, l]) => (
        <button key={v} type="button" className="mode" aria-pressed={value === v} onClick={() => onChange(v)}>{l}</button>
      ))}
    </div>
  );
}

export const STARTER_TAGS = ['skin tones', 'shadows', 'highlights', 'wood textures', 'fur', 'frosting', 'foliage', 'sky', 'pastels', 'muted'];
