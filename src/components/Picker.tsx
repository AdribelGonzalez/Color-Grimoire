'use client';
// A dropdown that becomes searchable when it's long: up to 10 options it's a normal <select>;
// more than that, tapping it opens a sheet with a search box (type "spooky" → Spooky Cutie).
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Plus, Search, X } from 'lucide-react';

export interface PickerOption { value: string; label: string; group?: string; hint?: string; /** color dots shown next to the name */ dots?: string[] }

/** a row of small color dots; wraps under the name when there's no room beside it */
export function Dots({ hexes, size = 12, max = 24 }: { hexes: string[]; size?: number; max?: number }) {
  if (!hexes.length) return null;
  const more = hexes.length - max;
  return (
    <span className="flex max-w-full flex-wrap items-center gap-[3px]" aria-hidden>
      {hexes.slice(0, max).map((h, i) => <i key={i} className="shrink-0 rounded-full" style={{ width: size, height: size, background: h, border: '1.5px solid var(--ink)' }} />)}
      {more > 0 && <small className="sub text-[.7rem] leading-none">+{more}</small>}
    </span>
  );
}

export function Picker({ value, onChange, options: raw, none, placeholder = 'Choose…', title, className = '', threshold = 10, creatable = false }: {
  value: string;
  onChange: (v: string) => void;
  options: PickerOption[];
  /** label for the empty choice ("None", "Auto"…); omit for no empty choice */
  none?: string;
  placeholder?: string;
  title?: string;
  className?: string;
  threshold?: number;
  /** let people type a new value ("+ Add “Lulu Mayo”"); the value is then the typed text itself */
  creatable?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const options = useMemo(() => raw.filter((o, i) => raw.findIndex((x) => x.value === o.value) === i), [raw]);
  const groups = useMemo(() => [...new Set(options.map((o) => o.group ?? ''))], [options]);

  if (options.length <= threshold && !creatable && !options.some((o) => o.dots?.length)) {
    return (
      <select className={`select ${className}`} value={value} onChange={(e) => onChange(e.target.value)} aria-label={title}>
        {none !== undefined ? <option value="">{none}</option> : !options.some((o) => o.value === value) && <option value="">{placeholder}</option>}
        {groups.map((g) => {
          const list = options.filter((o) => (o.group ?? '') === g);
          const opts = list.map((o) => <option key={o.value} value={o.value}>{o.label}</option>);
          return g ? <optgroup key={g} label={g}>{opts}</optgroup> : opts;
        })}
      </select>
    );
  }

  const current = options.find((o) => o.value === value) ?? (creatable && value ? { value, label: value } : undefined);
  return (
    <>
      <button type="button" className={`select flex items-center justify-between gap-2 text-left ${className}`} onClick={() => setOpen(true)} aria-haspopup="dialog" aria-label={title}>
        <span className="flex min-w-0 items-center gap-2">
          <span className={`truncate ${current ? '' : 'opacity-60'}`}>{current?.label ?? (value === '' && none !== undefined ? none : placeholder)}</span>
          {current && 'dots' in current && current.dots?.length ? <span className="flex min-w-0 overflow-hidden"><Dots hexes={current.dots.slice(0, 8)} size={10} max={8} /></span> : null}
        </span>
        <span className="flex shrink-0 items-center gap-1 opacity-70"><Search size={14} /><ChevronDown size={16} /></span>
      </button>
      {open && createPortal(
        <PickerSheet title={title ?? placeholder} value={[value]} options={options} none={none} creatable={creatable} onClose={() => setOpen(false)}
          onPick={(v) => { onChange(v); setOpen(false); }} />,
        document.body,
      )}
    </>
  );
}

/** Same sheet, but several options can be ticked; [] means the `none` choice. */
export function MultiPicker({ value, onChange, options: raw, none, placeholder = 'Choose…', title, className = '' }: {
  value: string[];
  onChange: (v: string[]) => void;
  options: PickerOption[];
  none?: string;
  placeholder?: string;
  title?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const options = useMemo(() => raw.filter((o, i) => raw.findIndex((x) => x.value === o.value) === i), [raw]);
  const picked = options.filter((o) => value.includes(o.value));
  const text = picked.length ? picked.map((o) => o.label).join(' + ') : (none ?? placeholder);
  return (
    <>
      <button type="button" className={`select flex items-center justify-between gap-2 text-left ${className}`} onClick={() => setOpen(true)} aria-haspopup="dialog" aria-label={title}>
        <span className={`truncate ${picked.length || none !== undefined ? '' : 'opacity-60'}`}>{text}</span>
        <span className="flex shrink-0 items-center gap-1 opacity-70">{picked.length > 1 && <b className="text-xs">{picked.length}</b>}<ChevronDown size={16} /></span>
      </button>
      {open && createPortal(
        <PickerSheet title={title ?? placeholder} value={value} options={options} none={none} multi onClose={() => setOpen(false)}
          onPick={(v) => onChange(v === '' ? [] : value.includes(v) ? value.filter((x) => x !== v) : [...value, v])} />,
        document.body,
      )}
    </>
  );
}

function PickerSheet({ title, value, options, none, creatable, multi, onPick, onClose }: {
  title: string; value: string[]; options: PickerOption[]; none?: string; creatable?: boolean; multi?: boolean; onPick: (v: string) => void; onClose: () => void;
}) {
  const on = (v: string) => (multi && v === '' ? !value.length : value.includes(v));
  const [q, setQ] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); onClose(); } };
    window.addEventListener('keydown', k, true);
    // focus after the sheet is on screen so iOS opens the keyboard
    const t = setTimeout(() => input.current?.focus(), 60);
    return () => { window.removeEventListener('keydown', k, true); clearTimeout(t); };
  }, [onClose]);

  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = options.filter((o) => {
    const hay = `${o.label} ${o.hint ?? ''} ${o.group ?? ''}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
  const groups = [...new Set(shown.map((o) => o.group ?? ''))];
  const typed = q.trim().replace(/\s+/g, ' ');
  const canAdd = creatable && typed && !options.some((o) => o.label.toLowerCase() === typed.toLowerCase());

  const row = (v: string, label: string, hint?: string, dots?: string[]) => (
    <li key={v || '__none'}>
      <button type="button" className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left"
        style={{ background: on(v) ? 'var(--lav-soft)' : undefined }} onClick={() => onPick(v)}>
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
          <span className="min-w-0"><span className="block truncate">{label}</span>{hint && <span className="sub block truncate text-xs">{hint}</span>}</span>
          {dots && <Dots hexes={dots} />}
        </span>
        {on(v) && <Check size={16} className="shrink-0" />}
      </button>
    </li>
  );

  return (
    <div className="sheet-backdrop" style={{ zIndex: 60 }} onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet flex max-h-[85dvh] flex-col !pb-2" role="dialog" aria-modal="true" aria-label={title}>
        <div className="mb-2 flex items-center justify-between gap-3">
          <h2 className="text-[1.6rem]">{title}</h2>
          {multi
            ? <button className="btn small" onClick={onClose}>Done</button>
            : <button className="btn small icon" onClick={onClose} aria-label="Close"><X size={18} /></button>}
        </div>
        <label className="relative mb-2 block">
          <Search size={18} className="absolute top-1/2 left-3 -translate-y-1/2 opacity-60" />
          <input ref={input} type="search" className="input" style={{ paddingLeft: 36, borderRadius: 999 }} placeholder={creatable ? 'Search or type a new one' : 'Search'} value={q} onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              e.preventDefault();
              const exact = options.find((o) => o.label.toLowerCase() === typed.toLowerCase());
              if (exact) onPick(exact.value); else if (shown.length === 1) onPick(shown[0].value); else if (canAdd && !shown.length) onPick(typed);
              if (multi) setQ('');
            }} enterKeyHint={creatable ? 'done' : 'search'} />
        </label>
        <ul className="m-0 min-h-0 flex-1 list-none overflow-y-auto overscroll-contain p-0">
          {none !== undefined && !words.length && row('', none)}
          {groups.map((g) => (
            <li key={g || '__all'}>
              {g && <p className="sub mt-2 mb-0.5 px-3 text-xs font-semibold tracking-wide uppercase">{g}</p>}
              <ul className="m-0 list-none p-0">{shown.filter((o) => (o.group ?? '') === g).map((o) => row(o.value, o.label, o.hint, o.dots))}</ul>
            </li>
          ))}
          {canAdd && (
            <li>
              <button type="button" className="mt-1 flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left font-semibold" style={{ border: '2px dashed var(--ink)' }} onClick={() => onPick(typed)}>
                <Plus size={16} className="shrink-0" /> Add “{typed}”
              </button>
            </li>
          )}
          {!shown.length && !canAdd && <li className="sub px-3 py-4 text-sm">Nothing matches “{q}”.</li>}
        </ul>
      </div>
    </div>
  );
}
