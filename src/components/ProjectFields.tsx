'use client';
import { Picker } from './Picker';
// Book / palette / paper pickers for a planned page, each with an inline "+ New".
import { useState } from 'react';
import { Plus } from 'lucide-react';
import { quickAddBook, quickAddPalette, quickAddPaper, type ProjectOptions } from '@/lib/projects';
import { useAsync, useToast } from './ui';
import { loadArtists } from '@/lib/books';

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
  const artists = useAsync(loadArtists);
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
              <Picker creatable title="Artist" placeholder="Artist (Coco Wyo…)" value={b} onChange={setB} options={artists.data ?? []} />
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
        <Picker title="Book" none="None" value={value.bookId} onChange={(v) => onChange({ ...value, bookId: v })}
          options={([['owned', 'My shelf'], ['wishlist', 'My wishlist'], [null, 'All other books']] as const).flatMap(([k, label]) =>
            o.books.filter((x) => (x.shelf ?? null) === k).map((x) => ({ value: x.id, label: x.title, hint: x.artist ?? undefined, group: label })))} />
      ))}
      {row('palette', 'Palette', (
        <Picker title="Palette" none="None" value={value.paletteId} onChange={(v) => onChange({ ...value, paletteId: v })}
          options={o.palettes.map((x) => ({ value: x.id, label: x.name }))} />
      ))}
      {row('paper', 'Paper', (
        <Picker title="Paper" none="None" value={value.paperId} onChange={(v) => onChange({ ...value, paperId: v })}
          options={o.papers.map((x) => ({ value: x.id, label: `${x.brand ? `${x.brand} ` : ''}${x.name}` }))} />
      ))}
    </>
  );
}
