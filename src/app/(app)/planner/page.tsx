'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ImagePlus, Plus } from 'lucide-react';
import { compressImage } from '@/lib/image';
import { currentUserId, signedUrl, supabase, uploadImage } from '@/lib/supabase';
import { loadProjects, STATUS, useProjectOptions } from '@/lib/projects';
import { ErrorNote, Loading, PageHead, Sheet, useAsync, useToast } from '@/components/ui';

function Thumb({ path }: { path: string | null }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { signedUrl(path).then(setUrl); }, [path]);
  return (
    <div className="aspect-[4/5] overflow-hidden rounded-2xl" style={{ border: '2.5px solid var(--ink)', background: 'var(--lav-soft)' }}>
      {url && <img src={url} alt="" className="h-full w-full object-cover" />}
    </div>
  );
}

export default function PlannerPage() {
  const { data, error, loading } = useAsync(loadProjects);
  const [status, setStatus] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const shown = (data ?? []).filter((p) => !status || p.status === status);
  return (
    <>
      <PageHead eyebrow="Page planner" title="Works in progress" lede="Upload a blank page, then drop color pins where each marker goes.">
        <button className="btn primary" onClick={() => setCreating(true)}><Plus size={18} /> New page</button>
      </PageHead>
      <main className="wrap">
        <div className="flex flex-wrap gap-2">
          <button className="mode" aria-pressed={!status} onClick={() => setStatus(null)}>All</button>
          {STATUS.map(([s, l]) => <button key={s} className="mode" aria-pressed={status === s} onClick={() => setStatus(s)}>{l}</button>)}
        </div>
        {loading && !data && <Loading what="your pages" />}
        {error && <ErrorNote error={error} />}
        {data && data.length === 0 && (
          <section className="card empty">
            <h2>No pages planned yet</h2>
            <p>Snap a photo of a blank coloring page to start planning.</p>
            <button className="btn primary" onClick={() => setCreating(true)}><ImagePlus size={18} /> Plan a page</button>
          </section>
        )}
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
          {shown.map((p) => (
            <Link key={p.id} href={`/planner/${p.id}`} className="card grid gap-2 !p-3 no-underline" style={{ color: 'var(--ink)' }}>
              <Thumb path={p.finished_image_path ?? p.image_path} />
              <h3 className="text-[1.3rem]">{p.title}</h3>
              <p className="sub text-xs">{p.books ? `${p.books.artist ?? ''} · ${p.books.title}` : p.book_name ?? ''}</p>
              <span className="filter justify-self-start" aria-pressed={p.status === 'finished'}>{STATUS.find((s) => s[0] === p.status)?.[1]}</span>
            </Link>
          ))}
        </div>
      </main>
      {creating && <NewProjectSheet onClose={() => setCreating(false)} />}
    </>
  );
}

function NewProjectSheet({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const { data: opts } = useProjectOptions();
  const [title, setTitle] = useState('');
  const [bookId, setBookId] = useState('');
  const [paletteId, setPaletteId] = useState('');
  const [paperId, setPaperId] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return toast('Give the page a title');
    setBusy(true);
    try {
      const user_id = await currentUserId();
      const image_path = file ? await uploadImage(await compressImage(file), 'projects', 'page') : null;
      const { data, error } = await supabase()
        .from('projects')
        .insert({ user_id, title: title.trim(), book_id: bookId || null, palette_id: paletteId || null, paper_id: paperId || null, image_path })
        .select('id')
        .single();
      if (error) throw new Error(error.message);
      router.push(`/planner/${data.id}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not save');
      setBusy(false);
    }
  }
  return (
    <Sheet title="Plan a page" onClose={onClose}>
      <form onSubmit={save} className="grid gap-3">
        <label className="label"><span>Title</span><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Rainy café window" required /></label>
        <label className="label"><span>Book</span>
          <select className="select" value={bookId} onChange={(e) => setBookId(e.target.value)}>
            <option value="">None</option>
            {opts?.books.map((b) => <option key={b.id} value={b.id}>{b.artist ? `${b.artist}: ` : ''}{b.title}</option>)}
          </select>
        </label>
        <label className="label"><span>Palette</span>
          <select className="select" value={paletteId} onChange={(e) => setPaletteId(e.target.value)}>
            <option value="">None</option>
            {opts?.palettes.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label className="label"><span>Paper</span>
          <select className="select" value={paperId} onChange={(e) => setPaperId(e.target.value)}>
            <option value="">None</option>
            {opts?.papers.map((p) => <option key={p.id} value={p.id}>{p.brand ? `${p.brand} ` : ''}{p.name}</option>)}
          </select>
        </label>
        <label className="btn justify-self-start">
          <ImagePlus size={18} /> {file ? file.name.slice(0, 24) : 'Photo of the blank page'}
          <input type="file" accept="image/*" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
        <p className="sub text-xs">Photos are shrunk to 1600px before uploading, and only you can see them.</p>
        <button className="btn primary" disabled={busy}>{busy ? 'Uploading…' : 'Create page'}</button>
      </form>
    </Sheet>
  );
}
