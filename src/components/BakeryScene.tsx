'use client';
// The bakery page from my Books, painted with a palette (see lib/bakery.ts).
import { useEffect, useState } from 'react';
import { BAKERY_RATIO, bakeryPicture, loadBakery, type BakeryPaint } from '@/lib/bakery';

/** Whether the bakery page is in my Books: undefined while looking. */
export function useBakery(): boolean | undefined {
  const [ok, setOk] = useState<boolean>();
  useEffect(() => {
    let on = true;
    loadBakery().then((p) => on && setOk(!!p));
    return () => { on = false; };
  }, []);
  return ok;
}

/** A soft stand-in the picture's size, while the page loads. */
export const BakeryWait = ({ label }: { label?: string }) => (
  <span className="cw-scene cw-wait" style={{ aspectRatio: BAKERY_RATIO }} role="img" aria-label={label} />
);

export function BakeryScene({ p, label }: { p: BakeryPaint; label: string }) {
  const key = Object.values(p).join('');
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let on = true;
    bakeryPicture(p).then((u) => on && setUrl(u));
    return () => { on = false; };
    // the palette is fully described by its key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (!url) return <BakeryWait label={label} />;
  return <img className="cw-scene cw-bakery" src={url} alt={label} style={{ aspectRatio: BAKERY_RATIO }} />;
}
