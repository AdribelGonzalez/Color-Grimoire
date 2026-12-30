'use client';
import { useState } from 'react';
import { ChevronDown, ChevronUp, Menu, Pin, PinOff, RotateCcw } from 'lucide-react';
import { DEFAULT_PINS, MAX_PINS, openTabs, savePins, tabById, usePins, type NavTab } from '@/lib/navTabs';
import { useHasCompanion } from '@/lib/companion';
import { Sheet } from './ui';

const row = 'flex items-center gap-2 rounded-2xl px-2.5 py-1.5';
const rowStyle = { border: '2px solid var(--ink)', background: 'var(--card)' };

function Name({ t }: { t: NavTab }) {
  const I = t.icon;
  return <><I size={20} className="shrink-0" /><b className="min-w-0 flex-1 truncate font-[family-name:var(--font-display)]">{t.label}</b></>;
}

/** Pick which tabs stay on the bottom bar, and their order. */
export function TabsEditor({ onClose }: { onClose: () => void }) {
  const pins = usePins();
  // false: kept on this device only (update 036 not run yet)
  const [synced, setSynced] = useState<boolean | null>(null);
  const save = (ids: string[]) => { savePins(ids).then(setSynced); };
  const pinned = pins.flatMap((id) => tabById(id) ?? []);
  const rest = openTabs(useHasCompanion()).filter((t) => !pins.includes(t.id));
  const full = pins.length >= MAX_PINS;
  const move = (i: number, d: -1 | 1) => { const n = [...pins]; [n[i], n[i + d]] = [n[i + d], n[i]]; save(n); };
  const usual = pins.join() === DEFAULT_PINS.join();
  return (
    <Sheet title="Edit tabs" onClose={onClose}>
      <p className="sub text-sm">
        Pin up to {MAX_PINS}. They always show on your phone&apos;s bottom bar, in this order, with More last. On a computer
        or tablet, the other tabs fill in after them, as many as fit.
      </p>
      {/* the phone's bar, as it will look */}
      <div className="my-3 flex justify-around gap-1 rounded-2xl px-1 py-1.5" style={{ border: '3px solid var(--ink)', background: 'var(--card)' }} aria-hidden>
        {[...pinned, { id: 'more', label: 'More', icon: Menu } as NavTab].map((t) => {
          const I = t.icon;
          return (
            <span key={t.id} className="grid min-w-0 flex-1 justify-items-center text-[.72rem] font-bold font-[family-name:var(--font-display)]" style={{ color: 'var(--ink-soft)' }}>
              <I size={18} strokeWidth={2.4} /><span className="max-w-full truncate">{t.short ?? t.bar ?? t.label}</span>
            </span>
          );
        })}
      </div>

      <h3 className="mb-1.5 text-[1.2rem]">Pinned · {pins.length} of {MAX_PINS}</h3>
      <ul className="grid gap-1.5">
        {pinned.map((t, i) => (
          <li key={t.id} className={row} style={rowStyle}>
            <span className="w-4 text-center text-xs font-bold" style={{ color: 'var(--ink-soft)' }}>{i + 1}</span>
            <Name t={t} />
            <button className="btn small icon" aria-label={`Move ${t.label} up`} disabled={i === 0} onClick={() => move(i, -1)}><ChevronUp size={16} /></button>
            <button className="btn small icon" aria-label={`Move ${t.label} down`} disabled={i === pinned.length - 1} onClick={() => move(i, 1)}><ChevronDown size={16} /></button>
            <button className="btn small icon" aria-label={`Unpin ${t.label}`} title="Unpin" disabled={pins.length === 1} onClick={() => save(pins.filter((x) => x !== t.id))}><PinOff size={16} /></button>
          </li>
        ))}
      </ul>

      <h3 className="mt-4 mb-1.5 text-[1.2rem]">Not pinned</h3>
      {full && <p className="sub mb-1.5 text-xs">That&apos;s {MAX_PINS}: unpin one to pin another.</p>}
      <ul className="grid gap-1.5 sm:grid-cols-2">
        {rest.map((t) => (
          <li key={t.id} className={row} style={{ ...rowStyle, opacity: full ? 0.6 : 1 }}>
            <Name t={t} />
            <button className="btn small icon" aria-label={`Pin ${t.label}`} title="Pin" disabled={full} onClick={() => save([...pins, t.id])}><Pin size={16} /></button>
          </li>
        ))}
      </ul>

      {synced === false && (
        <p className="note mt-3 text-sm [overflow-wrap:anywhere]">
          Saved on this device. To have your tabs follow you to your other devices, run update 036
          (supabase/migrations/036_tabs_and_themes.sql) once in Supabase.
        </p>
      )}
      <div className="mt-4 flex flex-wrap justify-between gap-2">
        <button className="btn" disabled={usual} onClick={() => save(DEFAULT_PINS)}><RotateCcw size={15} /> Back to the usual</button>
        <button className="btn primary" onClick={onClose}>Done</button>
      </div>
    </Sheet>
  );
}
