'use client';
// Things shared to Color Grimoire from another app through Android's Share menu (manifest.ts → public/sw.js):
// pictures (a screenshot, a photo of a finished page) and/or a link (a Pinterest pin, a tutorial…).
// What's shared first asks what it is: a page I finished (FinishedShare: its book and page; pictures from my phone
// only), Inspiration, or a tutorial to follow along with (TutorialForm: it goes to Patterns > Tutorials).
// A link with no picture gets the picture its page shows (via /api/cover). A picture can also be pasted (Ctrl+V).
// The board's "Save a link" opens this page too (?paste=1, and &project=<id> from a planned page).
import { Suspense, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { GraduationCap, ImagePlus, Link2, Sparkles, Trophy, X } from 'lucide-react';
import { FinishedShare } from '@/components/FinishedShare';
import { PasteButton, usePastedPictures } from '@/components/PasteImage';
import { TutorialForm } from '@/components/library/TutorialForm';
import { CategoryPicker, LinkPicker } from '@/components/InspirationBoard';
import { TagInput } from '@/components/TagInput';
import { ErrorNote, Loading, PageHead, useAsync, useToast } from '@/components/ui';
import { addInspiration, kb, KIND_NAME, linkInspiration, loadLinks, type LinkKind, type LinkOption, type LinkTarget } from '@/lib/inspiration';
import { fetchCover } from '@/lib/books';
import { tagSuggestions } from '@/lib/tags';

const SHARE = 'grimoire-share'; // the service worker's cache (public/sw.js)
interface Got { title: string; text: string; url: string; files: File[]; lost: number; failed: boolean; why: string }

async function readShare(q: URLSearchParams): Promise<Got> {
  const base = { title: q.get('title') ?? '', text: q.get('text') ?? '', url: q.get('url') ?? '', files: [] as File[], lost: Number(q.get('lost')) || 0, failed: !!q.get('failed'), why: q.get('why') ?? '' };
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
  const [kind, setKind] = useState<'finished' | 'inspiration' | 'tutorial' | null>(null);
  const [links, setLinks] = useState<LinkOption[]>([]);
  const [linking, setLinking] = useState(false);
  const linksReady = useAsync(async () => !!(await loadLinks())); // update 035 has been run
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
    // a link by itself is inspiration unless I say it's a tutorial; pictures from my phone ask first
    if (!g.files.length && !g.lost) setKind('inspiration');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [got.data]);

  const previews = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews]);

  async function save() {
    if (!files.length) return toast('Add a picture first');
    setBusy({ done: 0, total: files.length });
    let ok = 0, before = 0, after = 0, unlinked = '';
    for (const [i, f] of files.entries()) {
      try {
        const r = await addInspiration(f, { note, source, category, tags: tags.length ? tags : undefined, project_id: project });
        // the picture is saved by now: a link that fails is told apart, not counted as a lost picture
        for (const t of linkTo ? [linkTo, ...links] : links) {
          try { await linkInspiration(r.id, t); } catch (e) { unlinked = e instanceof Error ? e.message : 'could not link it'; }
        }
        ok++; before += r.original; after += r.stored;
      } catch (e) { toast(`${f.name}: ${e instanceof Error ? e.message : 'could not save'}`); }
      setBusy({ done: i + 1, total: files.length });
    }
    if (!ok) { setBusy(null); return; }
    await forget();
    toast(`Saved to Inspiration ✨ ${ok > 1 ? `(${ok} pictures) ` : ''}· ${kb(before)} → ${kb(after)}`);
    if (unlinked) toast(`Saved, but not linked: ${unlinked}`);
    router.replace(done);
  }
  async function cancel() { await forget(); router.replace(paste ? done : '/'); }
  // a picture copied somewhere else and pasted here (the tutorial form takes its own)
  const addPasted = (fs: File[]) => { setFiles((x) => [...x, ...fs]); setFetching('idle'); };
  usePastedPictures(addPasted, kind !== 'tutorial' && kind !== 'finished');

  if (got.loading) return <main className="wrap"><Loading what="what you shared" /></main>;
  if (got.error) return <main className="wrap"><ErrorNote error={got.error} /></main>;
  const g = got.data!;
  const nothing = !g.files.length && !linkOf(g) && !g.title && !g.text;
  // only pictures shared from my phone can be a finished page; links and the board's "Save a link" are inspiration
  const canFinish = !paste && !project && !linkTo && (g.files.length > 0 || g.lost > 0);
  // a tutorial goes to Patterns > Tutorials, so it isn't offered when this was opened to add inspiration to something
  const canTutorial = !project && !linkTo;
  const what = kind === 'finished' && !canFinish ? 'inspiration' : kind === 'tutorial' && !canTutorial ? 'inspiration' : kind ?? (canFinish ? null : 'inspiration');
  const flipLink = (o: LinkOption) => setLinks((x) => (x.some((y) => y.kind === o.kind && y.id === o.id) ? x.filter((y) => y.kind !== o.kind || y.id !== o.id)
    : linksReady.data ? [...x, o] : [o])); // before update 035: one planned page only
  return (
    <>
    <PageHead eyebrow={canFinish ? 'Shared with Color Grimoire' : what === 'tutorial' ? 'Tutorials' : 'Inspiration'} title={!what ? 'What is this?' : what === 'finished' ? 'A page I finished' : what === 'tutorial' ? 'Save a tutorial' : 'Save to Inspiration'} />
    <main className="wrap !max-w-[720px]">
    <section className="card grid gap-3">
      {g.failed && <p className="note">Something went wrong receiving that share. Try sharing it again, or add the picture here.{g.why && <span className="sub block break-words">Reason: {g.why}</span>}</p>}
      {g.lost > 0 && <p className="note">The {g.lost > 1 ? 'pictures' : 'picture'} didn&apos;t come through this time. Open Color Grimoire once, then share again.{g.why && <span className="sub block break-words">Reason: {g.why}</span>}</p>}
      {nothing && !g.failed && !paste && <p className="sub">Nothing was shared. Use your phone&apos;s Share button in another app and pick Color Grimoire.</p>}

      {paste && !files.length && what !== 'tutorial' && (
        <div className="label">
          <span>Link (Pinterest pin, YouTube tutorial, a blog post…)</span>
          <div className="flex flex-wrap gap-2">
            <input className="input min-w-0 flex-1" type="url" inputMode="url" autoFocus value={source} placeholder="https://…"
              onChange={(e) => { setSource(e.target.value); setFetching('idle'); }} onKeyDown={(e) => { if (e.key === 'Enter' && isLink) pictureOf(source.trim()); }} />
            <button type="button" className="btn small primary" disabled={!isLink || fetching === 'busy'} onClick={() => pictureOf(source.trim())}>Get its picture</button>
          </div>
        </div>
      )}
      {what !== 'tutorial' && <div className="flex flex-wrap gap-2">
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
        <PasteButton onFiles={addPasted} say={toast} className="btn small self-start" />
        {!files.length && <small className="sub self-center">Copied an image? Press Ctrl+V.</small>}
      </div>}
      {(canFinish || canTutorial) && (
        <div className={`grid gap-2 ${canFinish && canTutorial ? 'grid-cols-3' : 'grid-cols-2'}`} role="group" aria-label="What is this?">
          {canFinish && <button type="button" className="mode" aria-pressed={what === 'finished'} disabled={!!busy} onClick={() => setKind('finished')}><Trophy size={16} className="mr-1 inline" />A page I finished</button>}
          <button type="button" className="mode" aria-pressed={what === 'inspiration'} disabled={!!busy} onClick={() => setKind('inspiration')}><Sparkles size={16} className="mr-1 inline" />Inspiration</button>
          {canTutorial && <button type="button" className="mode" aria-pressed={what === 'tutorial'} disabled={!!busy} onClick={() => setKind('tutorial')}><GraduationCap size={16} className="mr-1 inline" />A tutorial</button>}
        </div>
      )}
      {what === 'tutorial' && (
        <TutorialForm key={files.length ? 'pics' : source} start={{ link: source, name: note.slice(0, 80), files, tags }} say={toast} onCancel={cancel}
          onSaved={async (t) => { await forget(); toast(`Added ${t.name} to your tutorials 🎓`); router.replace('/patterns#tutorials'); }} />
      )}
      {!what && <div className="flex justify-end"><button type="button" className="btn" onClick={cancel}>Cancel</button></div>}
      {what === 'finished' && (
        <FinishedShare files={files} previews={previews} startNote={note} onCancel={cancel}
          onSaved={(f) => setFiles((fs) => fs.filter((x) => x !== f))}
          onDone={async (n) => { await forget(); toast(n > 1 ? `${n} finished pages added 🏆` : 'Added to Finished pages 🏆'); router.replace('/finished'); }} />
      )}
      {what === 'inspiration' && <>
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
      <div className="label"><span>Link it to <span className="sub">(optional)</span></span>
        <div className="flex flex-wrap items-center gap-1.5">
          {links.map((l) => (
            <button key={`${l.kind}:${l.id}`} type="button" className="filter" aria-label={`Don't link to ${l.name}`} onClick={() => flipLink(l)}>{l.name || 'Untitled'} <span className="sub">{KIND_NAME[l.kind]}</span> <X size={12} className="inline" /></button>
          ))}
          <button type="button" className="btn small" disabled={linksReady.loading} onClick={() => setLinking(true)}><Link2 size={14} /> {links.length ? 'Change' : 'A page, palette, blend or pattern'}</button>
        </div>
      </div>
      {linking && <LinkPicker on={new Set(links.map((l) => `${l.kind}:${l.id}`))} ready={!!linksReady.data} onFlip={flipLink} onClose={() => setLinking(false)} />}
      <div className="flex flex-wrap justify-end gap-2">
        <button className="btn" disabled={!!busy} onClick={cancel}>Cancel</button>
        <button className="btn primary" disabled={!!busy || !files.length} onClick={save}>
          <Sparkles size={16} /> {busy ? `Saving ${busy.done}/${busy.total}…` : 'Save to Inspiration'}
        </button>
      </div>
      </>}
    </section>
    </main>
    </>
  );
}

export default function SharePage() {
  return (
    <Suspense><ShareIn /></Suspense>
  );
}
