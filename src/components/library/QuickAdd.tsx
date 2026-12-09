'use client';
// A small "+" that opens the blend and pattern makers in place (used by the planner's Color to drop).
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAsync } from '@/components/ui';
import { loadMarkers, useColoringWith } from '@/lib/library/markers';
import type { Blend } from '@/lib/library/blends';
import { BlendMaker } from './BlendsView';
import { PatternMaker, PictureImport } from './PatternsView';
import { addCard, useCardStyle, useToastBar } from './common';

type Open = 'blend' | 'pic' | 'make' | null;

/** blendOnly: the button's label, and it opens the blend maker straight away (no menu) */
export default function QuickAdd({ pal, onBlend, onPattern, blendOnly }: { pal?: string; onBlend: (b: Blend) => void; onPattern?: (id: string) => void; blendOnly?: React.ReactNode }) {
  const [menu, setMenu] = useState(false);
  const [open, setOpen] = useState<Open>(null);
  const markers = useAsync(() => (open ? loadMarkers() : Promise.resolve(null)), [!!open]);
  const [cw] = useColoringWith();
  const { ctx, mode } = useCardStyle();
  const { node: toastNode, show: toast } = useToastBar();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const off = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setMenu(false); };
    document.addEventListener('mousedown', off);
    return () => document.removeEventListener('mousedown', off);
  }, [menu]);

  const m = markers.data;
  const set = m?.sets.find((s) => s.id === cw.id) ?? null;
  const go = (o: Open) => { setMenu(false); setOpen(o); };
  const close = () => setOpen(null);
  const nothing = () => {};
  useEffect(() => { if (open && markers.error) { toast(markers.error, undefined, true); setOpen(null); } }, [open, markers.error, toast]);
  const done = (kind: 'myBlend' | 'pattern', id: string, name: string, add: boolean, tall = false) => {
    close();
    if (add) addCard({ kind, ref: id, mode, ...(kind === 'pattern' ? { tall } : {}), ...(set ? { set: set.id } : {}) }, name, toast);
    else toast(<>Saved <b>{name}</b> ✓</>);
  };

  return (
    <div ref={ref} className="relative">
      {blendOnly
        ? <button type="button" className="btn small" onClick={() => go('blend')}>{blendOnly}</button>
        : <button className="btn small" aria-label="Make a blend or pattern" title="Make a blend or pattern" aria-expanded={menu} onClick={() => setMenu(!menu)}>＋</button>}
      {menu && (
        <div className="card absolute right-0 top-full z-20 mt-1 grid w-max gap-1 !p-1.5">
          <button className="btn small" onClick={() => go('blend')}>Blend</button>
          <button className="btn small" onClick={() => go('make')}>Pattern</button>
          <button className="btn small" onClick={() => go('pic')}>Pattern picture</button>
        </div>
      )}
      {createPortal(<>
      {open === 'blend' && m && (
        <BlendMaker compact start={{ blend: null, ...(pal ? { src: 'p:' + pal } : {}) }} m={m} set={set} ctx={ctx} toast={toast} onClose={close} onDelete={nothing}
          onSaved={(b, add) => { onBlend(b); done('myBlend', b.id, b.name, add); }} />
      )}
      {open === 'make' && m && (
        <PatternMaker start={{ kind: 'make', p: null, pal }} m={m} set={set} ctx={ctx} toast={toast} onClose={close} onDelete={nothing}
          onSaved={(p, add, tall) => { onPattern?.(p.id); done('pattern', p.id, p.name, add, tall); }} />
      )}
      {open === 'pic' && m && (
        <PictureImport p={null} pal={pal} m={m} set={set} ctx={ctx} toast={toast} onClose={close} onDelete={nothing}
          onSaved={(p, add, tall) => { onPattern?.(p.id); done('pattern', p.id, p.name, add, tall); }} />
      )}
        {toastNode}
      </>, document.body)}
    </div>
  );
}
