'use client';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { X, Pencil, ArrowLeft } from 'lucide-react';
import { useRouter } from 'next/navigation';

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
export function Sheet({ title, onClose, children, wide }: { title: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', k);
      document.body.style.overflow = prev;
    };
  }, [onClose]);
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
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    setLoading(true);
    fn()
      .then((d) => live && (setData(d), setError(null)))
      .catch((e) => live && setError(e instanceof Error ? e.message : String(e)))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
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

export function PageHead({ eyebrow, title, lede, children, back }: { eyebrow?: string; title: string; lede?: ReactNode; children?: ReactNode; back?: { href: string; label?: string } }) {
  return (
    <header className="hero">
      <div className="mx-auto max-w-[1080px] px-4">
        {back && <div className="mb-2"><BackButton fallback={back.href} label={back.label} /></div>}
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h1 className="text-[clamp(2.3rem,7vw,3.6rem)] uppercase tracking-wide">{title}</h1>
          {children && <div className="flex flex-wrap gap-2">{children}</div>}
        </div>
        {lede && <p className="mt-1 max-w-[38rem]">{lede}</p>}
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

export function TagInput({ value, onChange, suggestions = [] }: { value: string[]; onChange: (v: string[]) => void; suggestions?: string[] }) {
  const [text, setText] = useState('');
  const add = (t: string) => {
    const c = t.trim().toLowerCase();
    if (c && !value.includes(c)) onChange([...value, c]);
    setText('');
  };
  const left = suggestions.filter((s) => !value.includes(s));
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-1.5">
        {value.map((t) => (
          <button key={t} type="button" className="filter" aria-pressed="true" onClick={() => onChange(value.filter((x) => x !== t))}>{t} ✕</button>
        ))}
      </div>
      <input
        className="input"
        value={text}
        placeholder="Add a tag and press Enter"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(text); }
        }}
        onBlur={() => text && add(text)}
      />
      {left.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {left.slice(0, 12).map((s) => (
            <button key={s} type="button" className="filter" onClick={() => add(s)}>+ {s}</button>
          ))}
        </div>
      )}
    </div>
  );
}

export const STARTER_TAGS = ['skin tones', 'shadows', 'highlights', 'wood textures', 'fur', 'frosting', 'foliage', 'sky', 'pastels', 'muted'];
