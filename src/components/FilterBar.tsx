'use client';
// The one filter row every list uses (Patterns was the blueprint): "Filter · n" opens a panel of groups,
// Clear when something's picked, and the view switch on the right.
import type { ReactNode } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { ViewToggle, type View } from './ViewToggle';

export function FilterBar({ active, open, onToggle, onClear, view, onView, shelf, children }: {
  active: number; open: boolean; onToggle: () => void; onClear: () => void; view?: View; onView?: (v: View) => void; shelf?: boolean;
  /** the panel's groups, shown when open */
  children?: ReactNode;
}) {
  return (
    <>
      <div className="filter-row">
        <button type="button" className="filter inline-flex items-center gap-1" aria-pressed={open} aria-expanded={open} onClick={onToggle}>
          <SlidersHorizontal size={14} /> Filter{active ? ` · ${active}` : ''}
        </button>
        {active > 0 && <button type="button" className="share-txt" onClick={onClear}>Clear</button>}
        {view && onView && <span className="ml-auto"><ViewToggle value={view} onChange={onView} shelf={shelf} /></span>}
      </div>
      {open && children && <div className="filter-menu">{children}</div>}
    </>
  );
}

/** One group in the filter panel: a small gray title, then its chips. */
export function FilterGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <h4>{title}</h4>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </>
  );
}

/** A card's title with its one main action on the right. */
export function ListHead({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <div className="list-head">
      <h2>{title}</h2>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}
