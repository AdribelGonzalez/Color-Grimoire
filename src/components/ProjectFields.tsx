'use client';
// Book / palette / paper pickers for a planned page, each with an inline "+ New".
import { useState } from 'react';
import { Plus } from 'lucide-react';
import { quickAddBook, quickAddPalette, quickAddPaper, type ProjectOptions } from '@/lib/projects';
import { useToast } from './ui';

export interface ProjectLinks { bookId: string; paletteId: string; paperId: string }

export function ProjectFields({
  opts, value, onChange, onOptions,
}: {
  opts: ProjectOptions | null;
  value: ProjectLinks;
  onChange: (v: ProjectLinks) => void;
  onOptions: (o: ProjectOptions) => void;
}) {
  const toast = useToast();
  const [adding, setAdding] = useState<null | 'book' | 'palette' | 'paper'>(null);
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [kind, setKind] = useState('coloring_book');
  const [busy, setBusy] = useState(false);
  const o = opts ?? { books: [], palettes: [], papers: [] };

  async function create() {
    if (!a.trim()) return toast(adding === 'book' ? 'Title is needed' : 'Name is needed');
    setBusy(true);
    try {
      if (adding === 'book') {
        const row = await quickAddBook(a, b);
        onOptions({ ...o, books: [row, ...o.books] });
        onChange({ ...value, bookId: row.id });
      } else if (adding === 'palette') {
        const row = await quickAddPalette(a);
        onOptions({ ...o, palettes: [...o.palettes, row] });
        onChange({ ...value, paletteId: row.id });
        toast('Palette created: add its colors from Palettes');
      } else if (adding === 'paper') {
        const row = await quickAddPaper(b, a, kind);
        onOptions({ ...o, papers: [...o.papers, row] });
        onChange({ ...value, paperId: row.id });
      }
      setAdding(null); setA(''); setB('');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not add');
    } finally {
      setBusy(false);
    }
  }

  const row = (key: 'book' | 'palette' | 'paper', label: string, select: React.ReactNode) => (
    <div className="grid gap-1.5">
      <div className="label">
        <span>{label}</span>
        <div className="flex gap-1.5">
          {select}
          <button type="button" className="btn small shrink-0" aria-pressed={adding === key} onClick={() => { setAdding(adding === key ? null : key); setA(''); setB(''); }}>
            <Plus size={14} /> New
          </button>
        </div>
      </div>
      {adding === key && (
        <div className="grid gap-1.5 rounded-2xl p-2" style={{ border: '2px dashed var(--ink)', background: 'var(--lav-soft)' }}>
          {key === 'book' && (
            <div className="grid grid-cols-2 gap-1.5">
              <input className="input" autoFocus placeholder="Title" value={a} onChange={(e) => setA(e.target.value)} />
              <input className="input" placeholder="Artist (Coco Wyo…)" value={b} onChange={(e) => setB(e.target.value)} />
            </div>
          )}
          {key === 'palette' && <input className="input" autoFocus placeholder="Palette name" value={a} onChange={(e) => setA(e.target.value)} />}
          {key === 'paper' && (
            <div className="grid grid-cols-2 gap-1.5">
              <input className="input" placeholder="Brand" value={b} onChange={(e) => setB(e.target.value)} />
              <input className="input" autoFocus placeholder="Paper name" value={a} onChange={(e) => setA(e.target.value)} />
              <select className="select col-span-2" value={kind} onChange={(e) => setKind(e.target.value)}>
                {['coloring_book', 'cardstock', 'bristol', 'mixed_media', 'watercolor', 'sketch', 'marker', 'other'].map((k) => <option key={k} value={k}>{k.replace('_', ' ')}</option>)}
              </select>
            </div>
          )}
          <button type="button" className="btn small primary justify-self-start" disabled={busy} onClick={create}>{busy ? 'Adding…' : `Add ${key}`}</button>
        </div>
      )}
    </div>
  );

  return (
    <>
      {row('book', 'Book', (
        <select className="select" value={value.bookId} onChange={(e) => onChange({ ...value, bookId: e.target.value })}>
          <option value="">None</option>
          {([['owned', 'My shelf'], ['wishlist', 'My wishlist'], [null, 'All other books']] as const).map(([k, label]) => {
            const list = o.books.filter((x) => (x.shelf ?? null) === k);
            return list.length ? (
              <optgroup key={label} label={label}>
                {list.map((x) => <option key={x.id} value={x.id}>{x.artist ? `${x.artist}: ` : ''}{x.title}</option>)}
              </optgroup>
            ) : null;
          })}
        </select>
      ))}
      {row('palette', 'Palette', (
        <select className="select" value={value.paletteId} onChange={(e) => onChange({ ...value, paletteId: e.target.value })}>
          <option value="">None</option>
          {o.palettes.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
      ))}
      {row('paper', 'Paper', (
        <select className="select" value={value.paperId} onChange={(e) => onChange({ ...value, paperId: e.target.value })}>
          <option value="">None</option>
          {o.papers.map((x) => <option key={x.id} value={x.id}>{x.brand ? `${x.brand} ` : ''}{x.name}</option>)}
        </select>
      ))}
    </>
  );
}
