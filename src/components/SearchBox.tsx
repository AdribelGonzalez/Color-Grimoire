'use client';
import { Search } from 'lucide-react';

/** The search box (Home and this page): a code, name, mood, tag, book, author… */
export function SearchBox({ value, onChange, onSubmit, autoFocus, placeholder = 'Code, name, mood, tag, book, author…' }: { value: string; onChange: (v: string) => void; onSubmit?: () => void; autoFocus?: boolean; placeholder?: string }) {
  return (
    <form role="search" className="relative block w-full" onSubmit={(e) => { e.preventDefault(); onSubmit?.(); (document.activeElement as HTMLElement | null)?.blur(); }}>
      <Search size={20} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 opacity-60" />
      <input type="search" className="input search-input" enterKeyHint="search" autoFocus={autoFocus} autoCapitalize="none" autoCorrect="off" spellCheck={false}
        placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} aria-label="Search" />
    </form>
  );
}
