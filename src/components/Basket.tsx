'use client';
// The basket on every screen: a basket+ icon on any card, and a floating basket that opens what's in it.
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { BookOpen, Check, Paintbrush, Printer, ShoppingBasket, Trash2, X } from 'lucide-react';
import { basket, useBasket, type BItem, type BKind } from '@/lib/basket';
import { createSession, loadSessions, updateSession, type ColoringSession, type SKind } from '@/lib/sessions';
import { addManyToBasket, type NewItem } from '@/lib/templates/sheet';
import { sizeFor } from '@/lib/templates/draw';
import { Thumb } from './Thumb';
import { Sheet, useAsync, useToast } from './ui';

/** basket+ : puts this thing in the basket (or takes it out). */
export function BasketAdd({ item, className = 'btn small icon' }: { item: BItem; className?: string }) {
  const list = useBasket();
  const toast = useToast();
  const on = list.some((x) => x.t === item.t && x.id === item.id);
  return (
    <button type="button" className={`${className} basket-add`} aria-pressed={on} aria-label={on ? 'In the basket' : 'Add to basket'} title={on ? 'In the basket' : 'Add to basket'}
      onClick={(e) => { e.stopPropagation(); e.preventDefault(); toast(basket.toggle(item) ? 'In the basket' : 'Taken out'); }}>
      <ShoppingBasket size={15} />
      <i aria-hidden>{on ? <Check size={9} strokeWidth={4} /> : '+'}</i>
    </button>
  );
}

const LABEL: Record<BKind, string> = { page: 'Page', bpage: 'Book page', insp: 'Inspiration', palette: 'Palette', blend: 'Blend', pattern: 'Pattern', tsteps: 'Tutorial', tsheet: 'Tutorial worksheet' };
const PRINTABLE: BKind[] = ['page', 'palette', 'blend', 'pattern', 'tsteps', 'tsheet'];
function printCard(x: BItem): Omit<NewItem, 'mode'> | null {
  if (x.t === 'palette') return { kind: 'card', pal: 'p:' + x.id, size: sizeFor(x.hexes?.length || 8) };
  if (x.t === 'page') return { kind: 'page', plan: x.id };
  if (x.t === 'blend') return { kind: 'myBlend', ref: x.id };
  if (x.t === 'pattern') return { kind: 'pattern', ref: x.id };
  if (x.t === 'tsteps' || x.t === 'tsheet') return { kind: 'tutorial', ref: x.id }; // a tutorial prints as its worksheet
  return null;
}

/** The floating basket (only when something's in it). */
export function BasketFloat() {
  const list = useBasket();
  const [open, setOpen] = useState(false);
  if (!list.length && !open) return null;
  return (
    <>
      <button type="button" className="basket-float" aria-label={`Basket, ${list.length}`} onClick={() => setOpen(true)}>
        <ShoppingBasket size={24} />
        <b>{list.length}</b>
      </button>
      {open && <BasketSheet onClose={() => setOpen(false)} />}
    </>
  );
}

function BasketSheet({ onClose }: { onClose: () => void }) {
  const list = useBasket();
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const sessions = useAsync(() => loadSessions().catch(() => ({ list: [] as ColoringSession[], local: false })), []);
  const printable = list.filter((x) => PRINTABLE.includes(x.t));
  const page = list.find((x) => x.t === 'page');
  const bpages = list.filter((x) => x.t === 'bpage');
  // book pages print as a mini book; coloring sessions hold the other kinds
  const items = list.flatMap((x) => (x.t === 'bpage' ? [] : [{ t: x.t as SKind, id: x.id }]));

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    try { await fn(); } catch (e) { toast(e instanceof Error ? e.message : 'Something went wrong'); }
    setBusy(false);
  }
  const print = () => run(async () => {
    await addManyToBasket(printable.map(printCard).filter((c): c is Omit<NewItem, 'mode'> => !!c));
    basket.remove(printable);
    onClose();
    router.push('/templates#print-sheet');
  });
  const startSession = () => run(async () => {
    const id = await createSession({ name: page?.name ?? 'Coloring session', project_id: page?.id ?? null, items });
    basket.remove(list.filter((x) => x.t !== 'bpage'));
    onClose();
    router.push(`/sessions/${id}`);
  });
  const addTo = (s: ColoringSession) => run(async () => {
    const have = new Set(s.items.map((x) => x.t + x.id));
    await updateSession(s.id, { items: [...s.items, ...items.filter((x) => !have.has(x.t + x.id))], ...(s.project_id || !page ? {} : { project_id: page.id }) }, !!sessions.data?.local);
    basket.remove(list.filter((x) => x.t !== 'bpage'));
    onClose();
    router.push(`/sessions/${s.id}`);
  });

  return (
    <Sheet title={<><ShoppingBasket size={24} className="mr-1.5 inline align-[-3px]" />Basket</>} onClose={onClose}>
      {!list.length ? <p className="empty">Empty</p> : (
        <div className="grid gap-3">
          <ul className="basket-list">
            {list.map((x) => (
              <li key={x.t + x.id}>
                <span className="basket-pic">
                  {x.img ? <Thumb path={x.img} ratio="aspect-square" />
                    : <span className="basket-cols">{(x.hexes ?? []).slice(0, 8).map((h, i) => <i key={i} style={{ background: h }} />)}</span>}
                </span>
                <span className="min-w-0">
                  <b className="block truncate">{x.name || LABEL[x.t]}</b>
                  <small className="sub">{LABEL[x.t]}</small>
                </span>
                <button type="button" className="btn small icon" aria-label="Take out" onClick={() => basket.remove([x])}><X size={15} /></button>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            {bpages.length > 0 && <button className="btn primary" disabled={busy} onClick={() => { onClose(); router.push('/print/book'); }}><BookOpen size={17} /> Mini book {bpages.length}</button>}
            <button className={`btn${bpages.length ? '' : ' primary'}`} disabled={busy || !items.length} onClick={startSession}><Paintbrush size={17} /> Start a session</button>
            <button className="btn" disabled={busy || !printable.length} onClick={print}><Printer size={17} /> Print{printable.length && printable.length < list.length ? ` ${printable.length}` : ''}</button>
            <button className="btn small ghost ml-auto" disabled={busy} onClick={() => basket.clear()}><Trash2 size={14} /> Empty</button>
          </div>
          {(sessions.data?.list.length ?? 0) > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="sub text-sm">Add to</span>
              {sessions.data!.list.slice(0, 4).map((s) => <button key={s.id} className="filter" disabled={busy} onClick={() => addTo(s)}>{s.name}</button>)}
            </div>
          )}
        </div>
      )}
    </Sheet>
  );
}
