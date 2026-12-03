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
    <button type="button" className={className ?? (compact ? 'filter' : 'share-txt')} aria-pressed={shared} aria-label={shared ? 'Shared with friends' : 'Only me'} title={shared ? 'Tap to keep this just for you' : 'Tap to share with your friend'} disabled={busy}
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
        : shared ? <><Users size={13} className="mr-1 inline" />Shared with friends</> : <><Lock size={13} className="mr-1 inline" />Only me · tap to share</>}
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
