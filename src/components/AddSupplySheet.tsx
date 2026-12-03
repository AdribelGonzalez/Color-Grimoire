'use client';
import { useState } from 'react';
import { familyOf, isHex } from '@/lib/color';
import { MEDIA } from '@/lib/data';
import { currentUserId, supabase } from '@/lib/supabase';
import { ColorEditor } from './ColorEditor';
import { Sheet, STARTER_TAGS, useToast } from './ui';
import { TagInput } from './TagInput';

/** Add a single open-stock or custom supply to my stash (private). */
export function AddSupplySheet({ allTags, onClose, onSaved }: { allTags: string[]; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [medium, setMedium] = useState('alcohol_marker');
  const [brand, setBrand] = useState('');
  const [line, setLine] = useState('');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [hex, setHex] = useState<string | null>('#cdbcff');
  const [qty, setQty] = useState(1);
  const [tags, setTags] = useState<string[]>([]);
  const [status, setStatus] = useState('owned');
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const user_id = await currentUserId();
      const { error } = await supabase().from('stash_items').insert({
        user_id, medium, brand: brand.trim() || null, line: line.trim() || null, code: code.trim() || null,
        name: name.trim() || null, hex: isHex(hex) ? hex : null, color_family: familyOf(hex), quantity: qty, tags, status,
      });
      if (error) throw new Error(error.message);
      toast('Added to your stash');
      onSaved();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet title="Add a supply" onClose={onClose}>
      <form onSubmit={save} className="grid gap-3">
        <p className="sub">For single pens and open-stock pencils. To add a whole set, use <b>My sets</b>.</p>
        <label className="label"><span>Medium</span>
          <select className="select" value={medium} onChange={(e) => setMedium(e.target.value)}>
            {MEDIA.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="label"><span>Brand</span><input className="input" value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="Sakura" /></label>
          <label className="label"><span>Line</span><input className="input" value={line} onChange={(e) => setLine(e.target.value)} placeholder="Gelly Roll" /></label>
          <label className="label"><span>Code</span><input className="input" value={code} onChange={(e) => setCode(e.target.value)} placeholder="#50" /></label>
          <label className="label"><span>Name</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="White" /></label>
        </div>
        <ColorEditor value={hex} onChange={setHex} />
        <div className="grid grid-cols-2 gap-2">
          <label className="label"><span>How many</span><input className="input" type="number" min={1} value={qty} onChange={(e) => setQty(Math.max(1, +e.target.value || 1))} /></label>
          <label className="label"><span>Status</span>
            <select className="select" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="owned">Owned</option><option value="incoming">Incoming</option><option value="wishlist">Wishlist</option>
            </select>
          </label>
        </div>
        <div className="label"><span>Tags</span><TagInput value={tags} onChange={setTags} suggestions={[...new Set([...STARTER_TAGS, ...allTags])]} /></div>
        <button className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Add to stash'}</button>
      </form>
    </Sheet>
  );
}
