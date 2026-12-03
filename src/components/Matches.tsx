'use client';
import { level } from '@/lib/color';
import { mediumLabel, type StashEntry } from '@/lib/data';
import { nearestByMedium, type Indexed } from '@/lib/match';
import { Flower } from './Flower';
import { MediumIcon } from './MediumIcon';
import type { ReactNode } from 'react';

/** show: how a color is drawn (e.g. as it looks on a paper); the matching itself always uses the real colors. */
export function MatchRow({ target, e, de, onOpen, children, show = same }: { target: string; e: StashEntry; de: number; onOpen?: (e: StashEntry) => void; children?: ReactNode; show?: (hex: string) => string }) {
  const [, cls, label] = level(de);
  return (
    <li
      className="grid grid-cols-[52px_minmax(0,1fr)_auto] items-center gap-3 rounded-[18px] px-3 py-2"
      style={{ border: '2.5px solid var(--ink)', background: 'var(--field)' }}
    >
      <Flower hex={e.hex && show(e.hex)} split={show(target)} size={52} />
      <button type="button" className="min-w-0 text-left" onClick={() => onOpen?.(e)}>
        <span className="flex items-center gap-1.5 font-[family-name:var(--font-display)] text-[1.5rem] leading-none font-bold">{e.code || e.name} {e.altCode && <span className="sub font-[family-name:var(--font-body)] text-xs font-semibold">old {e.altCode}</span>} <MediumIcon medium={e.medium} size={20} /></span>
        <span className="sub block truncate">{[e.name, `${e.brand} ${e.line}`.trim()].filter(Boolean).join(' · ')}</span>
      </button>
      <span className="grid justify-items-end gap-0.5">
        <span className={`pill ${cls}`}>{label}</span>
        <span className="sub text-xs tabular-nums">ΔE {de.toFixed(1)}</span>
      </span>
      {children}
    </li>
  );
}

const same = (h: string) => h;
export function MatchesByMedium({ index, hex, onOpen, perMedium = 2, show }: { index: Indexed[]; hex: string; onOpen?: (e: StashEntry) => void; perMedium?: number; show?: (hex: string) => string }) {
  const groups = nearestByMedium(index, hex, perMedium);
  if (!groups.length) return <p className="sub">Nothing in your stash to match yet.</p>;
  return (
    <div className="grid gap-3">
      {groups.map((g) => (
        <div key={g.medium}>
          <h3 className="mb-1 text-[1.3rem]">{mediumLabel(g.medium)}</h3>
          <ul className="m-0 grid list-none gap-2 p-0">
            {g.matches.map((m) => <MatchRow key={m.e.key} target={hex} e={m.e} de={m.de} onOpen={onOpen} show={show} />)}
          </ul>
        </div>
      ))}
    </div>
  );
}

export function Legend() {
  return (
    <p className="sub mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
      <span className="pill twin">Twin</span> hard to tell apart
      <span className="pill close">Close</span> small shift
      <span className="pill far">Stand-in</span> clearly different
    </p>
  );
}
