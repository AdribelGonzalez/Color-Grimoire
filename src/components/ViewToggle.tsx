'use client';
// Two columns (just the pictures) or one column with the details. Remembered per screen on this device.
import { LayoutGrid, Library, List } from 'lucide-react';
import { useEffect, useState } from 'react';

export type View = 'shelf' | 'grid' | 'list';

export function useView(screen: string, start: View = 'list'): [View, (v: View) => void] {
  const key = 'grimoire-view-' + screen;
  const [v, setV] = useState<View>(start);
  useEffect(() => {
    try { const s = localStorage.getItem(key); if (s === 'grid' || s === 'list' || s === 'shelf') setV(s); } catch {}
  }, [key]);
  const set = (n: View) => { setV(n); try { localStorage.setItem(key, n); } catch {} };
  return [v, set];
}

export function ViewToggle({ value, onChange, shelf }: { value: View; onChange: (v: View) => void; shelf?: boolean }) {
  return (
    <span className="view-toggle" role="group" aria-label="View">
      {shelf && <button type="button" aria-pressed={value === 'shelf'} aria-label="Shelves" title="Shelves" onClick={() => onChange('shelf')}><Library size={16} /></button>}
      <button type="button" aria-pressed={value === 'grid'} aria-label="Two columns" title="Two columns" onClick={() => onChange('grid')}><LayoutGrid size={16} /></button>
      <button type="button" aria-pressed={value === 'list'} aria-label="One column with details" title="One column with details" onClick={() => onChange('list')}><List size={16} /></button>
    </span>
  );
}
