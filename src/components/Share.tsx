'use client';
// The "Share with friends" switch and the "from Carla" tag, used everywhere something can be shared.
import { useState } from 'react';
import { Lock, Users } from 'lucide-react';
import { setShared, type ShareTable } from '@/lib/sharing';
import { useToast } from './ui';

export function ShareSwitch({ table, id, shared, onChange, what = 'this', className, compact = false }: {
  table: ShareTable; id: string; shared: boolean; onChange: (on: boolean) => void; what?: string; className?: string;
  /** just the icon (for small tiles) */
  compact?: boolean;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <button type="button" className={className ?? (compact ? 'filter' : 'share-txt')} aria-pressed={compact ? shared : undefined} role={compact ? undefined : 'switch'} aria-checked={compact ? undefined : shared} aria-label={shared ? 'Shared with friends' : 'Only me'} title={shared ? 'Tap to keep this just for you' : 'Tap to share with your friend'} disabled={busy}
      onClick={async (e) => {
        e.stopPropagation();
        setBusy(true);
        try {
          await setShared(table, id, !shared);
          onChange(!shared);
          toast(shared ? `Only you can see ${what} now` : `Shared: your friend can see ${what} again`);
        } catch (err) { toast(err instanceof Error ? err.message : 'Could not change sharing'); }
        finally { setBusy(false); }
      }}>
      {compact ? (shared ? <Users size={13} /> : <Lock size={13} />)
        : <><i className="mini-switch" aria-hidden data-on={shared} />Shared</>}
    </button>
  );
}

/** A small on/off switch with gray words (sharing and other quiet settings). */
export function MiniSwitch({ on, onClick, label, disabled }: { on: boolean; onClick: () => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" className="share-txt" role="switch" aria-checked={on} disabled={disabled} onClick={(e) => { e.stopPropagation(); onClick(); }}>
      <i className="mini-switch" aria-hidden data-on={on} />{label}
    </button>
  );
}

/** Small "from Carla" tag on a friend's thing. */
export const FromTag = ({ name }: { name: string }) => <span className="filter text-xs"><Users size={11} className="mr-0.5 inline" />from {name}</span>;

/** "Mine / Shared with me (2)" switch at the top of a library. */
export function MineOrShared({ value, onChange, count, labels = ['Mine', 'Shared with me'] }: { value: 'mine' | 'shared'; onChange: (v: 'mine' | 'shared') => void; count?: number; labels?: [string, string] }) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Whose">
      <button type="button" className="mode" aria-pressed={value === 'mine'} onClick={() => onChange('mine')}>{labels[0]}</button>
      <button type="button" className="mode" aria-pressed={value === 'shared'} onClick={() => onChange('shared')}>
        <Users size={16} className="mr-1 inline" />{labels[1]}{count ? ` (${count})` : ''}
      </button>
    </div>
  );
}
