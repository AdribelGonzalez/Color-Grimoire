'use client';
// Which marker/pencil sets to consider when matching or snapping colors. Remembered on this device.
import { useEffect, useMemo, useState } from 'react';
import type { StashEntry } from '@/lib/data';

const KEY = 'cg-match-sets';
export const setKey = (e: Pick<StashEntry, 'brand' | 'line'>) => `${e.brand} ${e.line}`.trim();
const isDefault = (k: string) => /honolulu|oahu/i.test(k);

/** Returns the chosen set names (all sets if none chosen) and a filter for entries. */
export function useMatchSets(entries: StashEntry[] | null | undefined) {
  const sets = useMemo(() => [...new Set((entries ?? []).map(setKey))].filter(Boolean).sort(), [entries]);
  const [chosen, setChosen] = useState<string[] | null>(null);
  useEffect(() => {
    try { const v = localStorage.getItem(KEY); if (v) setChosen(JSON.parse(v)); } catch {}
  }, []);
  const effective = useMemo(() => {
    const valid = (chosen ?? []).filter((c) => sets.includes(c));
    if (valid.length) return valid;
    const defaults = sets.filter(isDefault);
    return defaults.length ? defaults : sets;
  }, [chosen, sets]);
  const update = (next: string[]) => {
    setChosen(next);
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch {}
  };
  const filter = (e: StashEntry) => effective.includes(setKey(e));
  return { sets, chosen: effective, setChosen: update, filter };
}

export function SetChooser({ sets, chosen, onChange, label = 'Match with' }: { sets: string[]; chosen: string[]; onChange: (v: string[]) => void; label?: string }) {
  if (sets.length < 2) return null;
  const all = chosen.length === sets.length;
  return (
    <div className="grid gap-1">
      <span className="sub text-xs font-semibold">{label}:</span>
      <div className="scroll-x">
        <button type="button" className="filter" aria-pressed={all} onClick={() => onChange(all ? sets.filter(isDefault) : sets)}>All my sets</button>
        {[...chosen, ...sets.filter((x) => !chosen.includes(x))].map((s) => {
          const on = chosen.includes(s);
          return (
            <button key={s} type="button" className="filter" aria-pressed={on}
              onClick={() => { const n = on ? chosen.filter((x) => x !== s) : [...chosen, s]; if (n.length) onChange(n); }}>
              {s}
            </button>
          );
        })}
      </div>
    </div>
  );
}
