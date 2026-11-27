'use client';
// Heart a page to save it for future coloring (shows up under Planner → Favorites).
import { useState } from 'react';
import { Heart } from 'lucide-react';
import { setFavorite } from '@/lib/books';
import { useToast } from './ui';

export function HeartButton({ pageId, initial, onChange, size = 'small', label = false }: {
  pageId: string; initial: boolean; onChange?: (on: boolean) => void; size?: 'small' | 'big'; label?: boolean;
}) {
  const toast = useToast();
  const [on, setOn] = useState(initial);
  const [busy, setBusy] = useState(false);
  async function toggle(e: React.MouseEvent) {
    e.stopPropagation();
    if (busy) return;
    const next = !on;
    setOn(next); // feels instant; undone if saving fails
    setBusy(true);
    try {
      await setFavorite(pageId, next);
      onChange?.(next);
      toast(next ? 'Saved to Favorites ♥' : 'Removed from Favorites');
    } catch (err) {
      setOn(!next);
      toast(err instanceof Error ? err.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  }
  const px = size === 'big' ? 20 : 15;
  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={on}
      aria-label={on ? 'Remove from favorites' : 'Save to favorites'}
      className={label ? 'btn' : `btn small icon ${size === 'big' ? '' : '!h-8 !min-h-8 !w-8'}`}
      style={{ background: on ? '#ff97b4' : 'var(--field)', color: on ? '#2f2734' : 'var(--ink)' }}
    >
      <Heart size={px} strokeWidth={2.6} fill={on ? 'currentColor' : 'none'} />
      {label && (on ? 'Saved' : 'Save for later')}
    </button>
  );
}
