'use client';
// Things shared to Color Grimoire from another app through Android's Share menu (manifest.ts → public/sw.js):
// pictures (a screenshot, a photo of a finished page) and/or a link (a Pinterest pin, a tutorial…).
// Here they become Inspiration: a link with no picture gets the picture its page shows (via /api/cover).
// The board's "Save a link" opens this page too (?paste=1, and &project=<id> from a planned page).
import { Suspense, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ImagePlus, Sparkles, X } from 'lucide-react';
import { CategoryPicker } from '@/components/InspirationBoard';
import { TagInput } from '@/components/TagInput';
import { ErrorNote, Loading, PageHead, useAsync, useToast } from '@/components/ui';
import { addInspiration, kb, linkInspiration, type LinkKind, type LinkTarget } from '@/lib/inspiration';
import { fetchCover } from '@/lib/books';
import { tagSuggestions } from '@/lib/tags';

const SHARE = 'grimoire-share'; // the service worker's cache (public/sw.js)
interface Got { title: string; text: string; url: string; files: File[]; lost: number; failed: boolean }

async function readShare(q: URLSearchParams): Promise<Got> {
  const base = { title: q.get('title') ?? '', text: q.get('text') ?? '', url: q.get('url') ?? '', files: [] as File[], lost: Number(q.get('lost')) || 0, failed: !!q.get('failed') };
  if (!q.get('got') || !('caches' in window)) return base;
  const c = await caches.open(SHARE);
  const meta = await c.match('/share/meta');
  if (!meta) return base;
  const m = (await meta.json()) as { title: string; text: string; url: string; count: number };
  const files: File[] = [];
  for (let i = 0; i < m.count; i++) {
    const r = await c.match('/share/file/' + i);
    if (!r) continue;
    const b = await r.blob();
    const name = decodeURIComponent(r.headers.get('X-Name') ?? '') || `shared-${i + 1}.${b.type.split('/')[1] || 'jpg'}`;
    files.push(new File([b], name, { type: b.type }));
  }
  return { ...base, title: m.title, text: m.text, url: m.url, files };
}
const forget = () => ('caches' in window ? caches.delete(SHARE).catch(() => false) : Promise.resolve(false));

/** The link in what was shared: apps put it in url, or inside the text ("Check out this Pin! https://pin.it/…"). */
function linkOf(g: Got): string {
  const all = `${g.url} ${g.text} ${g.title}`.match(/https?:\/\/[^\s"'<>]+/i);
  return all?.[0].replace(/[).,!?]+$/, '') ?? '';
}
/** What was said with it, without the link (a pin's title, a video's name). */
function noteOf(g: Got, link: string): string {
  const parts = [g.title, g.text].map((s) => s.replace(link, '')
    .replace(/check out (this|these) (pin|pins|board|idea|video)s?( on \w+)?[!.:]*/gi, '') // apps' stock share wording
    .replace(/\s+/g, ' ').replace(/[\s:–-]+$/, '').trim()).filter(Boolean);
  return [...new Set(parts)].join(' · ').slice(0, 300);
}
const site = (link: string) => { try { return new URL(link).hostname.replace(/^www\./, ''); } catch { return ''; } };

function ShareIn() {
  const q = useSearchParams();
  const router = useRouter();
  const toast = useToast();
  const got = useAsync(() => readShare(new URLSearchParams(q.toString())), [q.toString()]);
  const sugg = useAsync(() => tagSuggestions());
  const [files, setFiles] = useState<File[]>([]);
  const [note, setNote] = useState('');
  const [source, setSource] = useState('');
  const [category, setCategory] = useState('finished_page');
  const [tags, setTags] = useState<string[]>([]);
  const [fetching, setFetching] = useState<'idle' | 'busy' | 'none'>('idle');
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null);
  const paste = !!q.get('paste');
  const project = q.get('project');
  // from a blend, pattern or palette's inspiration strip: link=<kind>:<id>, and back there after saving
  const [lk, lid] = (q.get('link') ?? '').split(':');
  const linkTo: LinkTarget | null = lid && ['blend', 'pattern', 'palette'].includes(lk) ? { kind: lk as LinkKind, id: lid } : null;
  const done = project ? `/planner/${project}` : linkTo?.kind === 'palette' ? `/palettes/${linkTo.id}` : linkTo ? `/${linkTo.kind}s` : '/inspiration';
  const isLink = /^https?:\/\/\S+\.\S+/i.test(source.trim());
  // a link alone: the picture its page shows (a pin's image, a video's thumbnail)
  function pictureOf(link: string) {
    setFetching('busy');
    fetchCover({ url: link })
      .then((b) => { setFiles((fs) => [...fs, new File([b], `${site(link) || 'link'}.${b.type.split('/')[1] || 'jpg'}`, { type: b.type })]); setFetching('idle'); })
      .catch(() => setFetching('none'));
  }

  useEffect(() => {
    const g = got.data;
    if (!g) return;
    const link = linkOf(g);
    setFiles(g.files);
    setNote(noteOf(g, link));
    setSource(link);
    if (/youtu\.?be|tiktok\.com/i.test(link)) setCategory('tutorial');
    if (!g.files.length && link) pictureOf(link);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [got.data]);

  const previews = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews]);

  async function save() {
    if (!files.length) return toast('Add a picture first');
    setBusy({ done: 0, total: files.length });
    let ok = 0, before = 0, after = 0;
    for (const [i, f] of files.entries()) {
      try {
        const r = await addInspiration(f, { note, source, category, tags: tags.length ? tags : undefined, project_id: project });
        if (linkTo) await linkInspiration(r.id, linkTo);
        ok++; before += r.original; after += r.stored;
      } catch (e) { toast(`${f.name}: ${e instanceof Error ? e.message : 'could not save'}`); }
      setBusy({ done: i + 1, total: files.length });
    }
    if (!ok) { setBusy(null); return; }
    await forget();
    toast(`Saved to Inspiration ✨ ${ok > 1 ? `(${ok} pictures) ` : ''}· ${kb(before)} → ${kb(after)}`);
    router.replace(done);
  }
  async function cancel() { await forget(); router.replace(paste ? done : '/'); }

  if (got.loading) return <Loading what="what you shared" />;
  if (got.error) return <ErrorNote error={got.error} />;
  const g = got.data!;
  const nothing = !g.files.length && !linkOf(g) && !g.title && !g.text;
  return (
    <section className="card grid gap-3">
      {g.failed && <p className="note">Something went wrong receiving that share. Try sharing it again.</p>}
      {g.lost > 0 && <p className="note">The {g.lost > 1 ? 'pictures' : 'picture'} didn&apos;t come through this time. Open Color Grimoire once, then share again.</p>}
      {nothing && !g.failed && !paste && <p className="sub">Nothing was shared. Use your phone&apos;s Share button in another app and pick Color Grimoire.</p>}

      {paste && !files.length && (
        <div className="label">
          <span>Link (Pinterest pin, YouTube tutorial, a blog post…)</span>
          <div className="flex flex-wrap gap-2">
            <input className="input min-w-0 flex-1" type="url" inputMode="url" autoFocus value={source} placeholder="https://…"
              onChange={(e) => { setSource(e.target.value); setFetching('idle'); }} onKeyDown={(e) => { if (e.key === 'Enter' && isLink) pictureOf(source.trim()); }} />
            <button type="button" className="btn small primary" disabled={!isLink || fetching === 'busy'} onClick={() => pictureOf(source.trim())}>Get its picture</button>
          </div>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {previews.map((u, i) => (
          <div key={u} className="relative">
            <img src={u} alt="" className="block h-40 w-auto max-w-[70vw] rounded-2xl object-cover" style={{ border: '2px solid var(--ink)' }} />
            <button type="button" className="btn small icon absolute top-1 right-1" aria-label="Leave this picture out" onClick={() => setFiles((fs) => fs.filter((_, j) => j !== i))}><X size={14} /></button>
          </div>
        ))}
        {fetching === 'busy' && <p className="sub">Getting the picture from {site(source) || 'the link'}…</p>}
        <label className="btn small self-start">
          <ImagePlus size={15} /> {files.length ? 'Add another picture' : 'Add a screenshot'}
          <input type="file" accept="image/*" multiple hidden onChange={(e) => { const fs = [...(e.target.files ?? [])]; if (fs.length) setFiles((x) => [...x, ...fs]); e.target.value = ''; }} />
        </label>
      </div>
      {fetching === 'none' && !files.length && (
        <p className="note">
          {/pinterest|pin\.it/i.test(source)
            ? 'Pinterest doesn’t give out the picture for a shared link. Take a screenshot of the pin and add it here (or share the screenshot to Color Grimoire); the link stays with it.'
            : `${site(source) || 'That site'} didn’t give a picture for this link. Add a screenshot of it, and the link will be saved with it.`}
        </p>
      )}

      <CategoryPicker value={category} onChange={setCategory} />
      <div className="label"><span>Tags</span><TagInput value={tags} onChange={setTags} suggestions={sugg.data ?? []} /></div>
      <label className="label"><span>What I love about it</span>
        <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Soft pastel sky, warm skin tones…" />
      </label>
      <label className="label"><span>Where it&apos;s from</span>
        <input className="input" value={source} onChange={(e) => setSource(e.target.value)} placeholder="Pinterest link, @artist…" />
      </label>
      <div className="flex flex-wrap justify-end gap-2">
        <button className="btn" disabled={!!busy} onClick={cancel}>Cancel</button>
        <button className="btn primary" disabled={!!busy || !files.length} onClick={save}>
          <Sparkles size={16} /> {busy ? `Saving ${busy.done}/${busy.total}…` : 'Save to Inspiration'}
        </button>
      </div>
    </section>
  );
}

export default function SharePage() {
  return (
    <>
      <PageHead eyebrow="Inspiration" title="Save to Inspiration" />
      <main className="wrap !max-w-[720px]"><Suspense><ShareIn /></Suspense></main>
    </>
  );
}
