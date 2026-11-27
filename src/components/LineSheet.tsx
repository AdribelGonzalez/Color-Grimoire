'use client';
import { useState } from 'react';
import { ensureBrand, MEDIA, mediumLabel, setLineOwnership, type Line } from '@/lib/data';
import { currentUserId, supabase } from '@/lib/supabase';
import { Sheet, useToast } from './ui';

export function LineSheet({ line, onClose, onSaved }: { line: Line | null; onClose: () => void; onSaved: (id: string) => void }) {
  const toast = useToast();
  const [brand, setBrand] = useState(line?.brands?.name ?? '');
  const [name, setName] = useState(line?.name ?? '');
  const [medium, setMedium] = useState<string>(line?.medium ?? 'alcohol_marker');
  const [core, setCore] = useState(line?.core ?? '');
  const [size, setSize] = useState(line?.set_size?.toString() ?? '');
  const [notes, setNotes] = useState(line?.notes ?? '');
  const [source, setSource] = useState(line?.source_url ?? '');
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!brand.trim() || !name.trim()) return toast('Brand and set name are needed');
    setBusy(true);
    try {
      const brand_id = await ensureBrand(brand);
      const row = { brand_id, name: name.trim(), medium, core: core.trim() || null, set_size: size ? +size : null, notes: notes.trim() || null, source_url: source.trim() || null };
      let id = line?.id;
      if (line) {
        const { error } = await supabase().from('product_lines').update(row).eq('id', line.id);
        if (error) throw new Error(error.message);
      } else {
        const created_by = await currentUserId();
        const { data, error } = await supabase().from('product_lines').insert({ ...row, created_by }).select('id').single();
        if (error) throw new Error(error.message);
        id = data.id;
        await setLineOwnership(id!, 'owned');
      }
      toast(line ? 'Set updated' : 'Set added and marked as yours');
      onSaved(id!);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet title={line ? 'Edit set' : 'Add a set'} onClose={onClose}>
      <form onSubmit={save} className="grid gap-3">
        <div className="grid grid-cols-2 gap-2">
          <label className="label"><span>Brand</span><input className="input" value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="Arrtx" required /></label>
          <label className="label"><span>Set name</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Alp 90" required /></label>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="label"><span>Medium</span>
            <select className="select" value={medium} onChange={(e) => setMedium(e.target.value)}>
              {MEDIA.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <label className="label"><span>Colors in set</span><input className="input" type="number" min={1} value={size} onChange={(e) => setSize(e.target.value)} /></label>
        </div>
        <label className="label"><span>Core / ink</span><input className="input" value={core} onChange={(e) => setCore(e.target.value)} placeholder="alcohol, oil, wax, acrylic…" /></label>
        <label className="label"><span>Notes</span><textarea className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
        <label className="label"><span>Where the colors came from (link)</span><input className="input" value={source} onChange={(e) => setSource(e.target.value)} /></label>
        {line && <p className="sub text-xs">{mediumLabel(line.medium)} · changes are shared with everyone.</p>}
        <button className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Save set'}</button>
      </form>
    </Sheet>
  );
}
