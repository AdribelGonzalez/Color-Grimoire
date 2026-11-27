'use client';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { ArrowLeft, Copy, Plus, Trash2, X } from 'lucide-react';
import { isHex, level } from '@/lib/color';
import { loadStash, MEDIA, type StashEntry } from '@/lib/data';
import { indexEntries, nearest } from '@/lib/match';
import { addPaletteColors, loadPalette } from '@/lib/palettes';
import { removeImage, signedUrl, supabase } from '@/lib/supabase';
import { ColorEditor } from '@/components/ColorEditor';
import { Flower } from '@/components/Flower';
import { ImageSampler } from '@/components/ImageSampler';
import { Legend, MatchRow } from '@/components/Matches';
import { ErrorNote, Loading, PageHead, PencilButton, Sheet, TagInput, useAsync, useToast } from '@/components/ui';

async function load(id: string) {
  const [palette, stash] = await Promise.all([loadPalette(id), loadStash()]);
  const img = palette?.source_image_path ? await signedUrl(palette.source_image_path) : null;
  return { palette, entries: stash.entries, img };
}

export default function PalettePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const { data, error, loading, reload } = useAsync(() => load(id), [id]);
  const [medium, setMedium] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [sampling, setSampling] = useState(false);

  const index = useMemo(() => indexEntries(data?.entries ?? []), [data]);
  const media = useMemo(() => MEDIA.filter(([m]) => index.some((x) => x.e.medium === m)), [index]);

  if (loading && !data) return <main className="wrap"><Loading what="this palette" /></main>;
  if (error) return <main className="wrap"><ErrorNote error={error} /></main>;
  if (!data?.palette) return <main className="wrap"><p className="empty">Palette not found.</p></main>;
  const p = data.palette;

  const picks = p.palette_colors.map((c) => ({ c, best: nearest(index, c.hex, 3, (e: StashEntry) => !medium || e.medium === medium) }));

  async function removeColor(colorId: string) {
    await supabase().from('palette_colors').delete().eq('id', colorId);
    reload();
  }
  async function discardShot() {
    if (!confirm('Delete the saved screenshot? The colors stay.')) return;
    await removeImage(p.source_image_path);
    await supabase().from('palettes').update({ source_image_path: null }).eq('id', p.id);
    toast('Screenshot deleted');
    reload();
  }
  async function deletePalette() {
    if (!confirm(`Delete “${p.name}”?`)) return;
    await removeImage(p.source_image_path);
    await supabase().from('palettes').delete().eq('id', p.id);
    router.push('/palettes');
  }
  const codes = picks.map(({ c, best }) => `${c.hex}  →  ${best[0] ? `${best[0].e.code} ${best[0].e.name} (${best[0].e.brand} ${best[0].e.line})` : '—'}`).join('\n');

  return (
    <>
      <PageHead eyebrow="Palette" title={p.name}>
        <Link href="/palettes" className="btn small"><ArrowLeft size={16} /> Palettes</Link>
        <PencilButton label="Edit palette" onClick={() => setEditing(true)} />
      </PageHead>
      <main className="wrap">
        <section className="card">
          <div className="flex flex-wrap gap-2">
            {p.palette_colors.map((c) => <Flower key={c.id} hex={c.hex} size={64} face tilt={c.id} />)}
          </div>
          {p.tags.length > 0 && <div className="mt-2 flex flex-wrap gap-1">{p.tags.map((t) => <span key={t} className="filter">#{t}</span>)}</div>}
          {p.notes && <p className="mt-2 whitespace-pre-wrap">{p.notes}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <button className="btn small" onClick={() => setAdding(true)}><Plus size={16} /> Add color</button>
            {data.img && <button className="btn small" onClick={() => setSampling(!sampling)}>{sampling ? 'Hide screenshot' : 'Sample screenshot'}</button>}
            {data.img && <button className="btn small ghost" onClick={discardShot}>Delete screenshot</button>}
            <button className="btn small" onClick={() => navigator.clipboard.writeText(codes).then(() => toast('Marker list copied'))}><Copy size={16} /> Copy marker list</button>
          </div>
          {sampling && data.img && (
            <div className="mt-3">
              <ImageSampler src={data.img} onSample={async (hex) => { await addPaletteColors(p.id, [hex], p.palette_colors.length); toast(`Added ${hex}`); reload(); }} />
            </div>
          )}
        </section>

        <section className="card">
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
            <h2>Pull from my bag</h2>
            <span className="sub">Closest supplies in your stash</span>
          </div>
          {media.length > 1 && (
            <div className="scroll-x mb-3">
              <button className="filter" aria-pressed={!medium} onClick={() => setMedium(null)}>Everything</button>
              {media.map(([m, l]) => <button key={m} className="filter" aria-pressed={medium === m} onClick={() => setMedium(medium === m ? null : m)}>{l}</button>)}
            </div>
          )}
          <div className="grid gap-5">
            {picks.map(({ c, best }) => (
              <div key={c.id} className="grid gap-2">
                <div className="flex items-center gap-3">
                  <Flower hex={c.hex} size={48} tilt={c.id} />
                  <span className="chip"><b>TARGET</b>{c.hex}</span>
                  {best[0] && <span className={`pill ${level(best[0].de)[1]}`}>{level(best[0].de)[2]}</span>}
                  <button className="btn small icon ml-auto" aria-label="Remove color" onClick={() => removeColor(c.id)}><X size={14} /></button>
                </div>
                {best.length ? (
                  <ul className="m-0 grid list-none gap-2 p-0">
                    {best.map((m) => <MatchRow key={m.e.key} target={c.hex} e={m.e} de={m.de} />)}
                  </ul>
                ) : <p className="sub">No supplies to match yet.</p>}
                {best[0] && best[0].de >= 8 && <p className="note text-sm">Nothing close in your stash: wishlist material ✨</p>}
              </div>
            ))}
          </div>
          <Legend />
        </section>
        <button className="btn small ghost justify-self-start" onClick={deletePalette}><Trash2 size={16} /> Delete palette</button>
      </main>
      {editing && <EditPalette p={p} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); reload(); }} />}
      {adding && <AddColor onClose={() => setAdding(false)} onAdd={async (hex) => { await addPaletteColors(p.id, [hex], p.palette_colors.length); setAdding(false); reload(); }} />}
    </>
  );
}

function EditPalette({ p, onClose, onSaved }: { p: { id: string; name: string; tags: string[]; notes: string | null }; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(p.name);
  const [tags, setTags] = useState(p.tags);
  const [notes, setNotes] = useState(p.notes ?? '');
  return (
    <Sheet title="Edit palette" onClose={onClose}>
      <div className="grid gap-3">
        <label className="label"><span>Name</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></label>
        <div className="label"><span>Tags</span><TagInput value={tags} onChange={setTags} /></div>
        <label className="label"><span>Notes</span><textarea className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
        <button className="btn primary justify-self-start" onClick={async () => { await supabase().from('palettes').update({ name: name.trim() || p.name, tags, notes: notes.trim() || null }).eq('id', p.id); onSaved(); }}>Save</button>
      </div>
    </Sheet>
  );
}

function AddColor({ onClose, onAdd }: { onClose: () => void; onAdd: (hex: string) => void }) {
  const [hex, setHex] = useState<string | null>('#cdbcff');
  return (
    <Sheet title="Add a color" onClose={onClose}>
      <div className="grid gap-3">
        <ColorEditor value={hex} onChange={setHex} />
        <button className="btn primary justify-self-start" disabled={!isHex(hex)} onClick={() => isHex(hex) && onAdd(hex)}>Add</button>
      </div>
    </Sheet>
  );
}
