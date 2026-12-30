'use client';
// Saving a tutorial I found online (a video, a pin, a post), or changing one. It keeps the link, one picture (the
// video's thumbnail, or a screenshot I upload or paste), a name, where it's from, how many colors it uses, and the
// drawing its worksheet prints with. Used in Patterns > Tutorials, when something is shared to the app, and when
// a tutorial saved earlier as Inspiration moves to Tutorials.
import { useEffect, useMemo, useState } from 'react';
import { ExternalLink, ImagePlus, Pencil, Save, X } from 'lucide-react';
import { TagInput } from '@/components/TagInput';
import { useAsync } from '@/components/ui';
import { PasteButton, usePastedPictures } from '@/components/PasteImage';
import { signedUrl } from '@/lib/supabase';
import { tagSuggestions } from '@/lib/tags';
import {
  addWebTutorial, artName, artOf, isLink, linkPicture, loadDrawings, loadTutorials, siteOf, tutorialFromPicture, updateWebTutorial, usePictureUrls,
  type ArtPick, type Drawing, type Tutorial, type WebTutorial,
} from '@/lib/library/tutorials';
import { DrawingPicker } from './DrawingPicker';

export interface TutorialStart {
  link?: string;
  name?: string;
  by?: string;
  tags?: string[];
  files?: File[];
  /** a picture already in my storage (a tutorial saved as Inspiration): shown, and copied on save */
  path?: string | null;
}

export function TutorialForm({ start, edit, onSaved, onCancel, say, saveLabel }: {
  start?: TutorialStart;
  /** a tutorial from the web to change */
  edit?: Tutorial;
  onSaved: (t: Tutorial) => void;
  onCancel: () => void;
  say: (msg: string) => void;
  saveLabel?: string;
}) {
  const [link, setLink] = useState(edit?.link ?? start?.link ?? '');
  const [name, setName] = useState(edit?.name ?? start?.name ?? '');
  const [from, setFrom] = useState(edit?.book ?? '');
  const [by, setBy] = useState(edit?.artist ?? start?.by ?? '');
  const [swatches, setSwatches] = useState(edit?.swatches ?? 6);
  const [tags, setTags] = useState<string[]>(edit?.tags ?? start?.tags ?? []);
  const [drawing, setDrawing] = useState<ArtPick | null>(edit?.drawing ?? null);
  const [file, setFile] = useState<File | null>(start?.files?.[0] ?? null);
  const [fetching, setFetching] = useState<'idle' | 'busy' | 'none'>('idle');
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const sugg = useAsync(() => tagSuggestions());

  // my tutorials and practice drawings, for the worksheet's drawing
  const lib = useAsync(async () => { const [t, d] = await Promise.all([loadTutorials().catch(() => []), loadDrawings()]); return { t, d }; });
  const [drawings, setDrawings] = useState<Drawing[]>([]);
  useEffect(() => { if (lib.data) setDrawings(lib.data.d); }, [lib.data]);
  const tutorials = lib.data?.t ?? [];
  const artLib = useMemo(() => ({ tutorials: new Map(tutorials.map((t) => [t.id, t])), drawings: new Map(drawings.map((d) => [d.id, d])) }), [tutorials, drawings]);

  // the picture: a new one (uploaded, pasted, or the link's own), else the one it has already
  const preview = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  const kept = useAsync(() => signedUrl(edit?.steps_path ?? start?.path ?? null), [edit?.steps_path, start?.path]);
  const shown = preview ?? kept.data ?? null;

  function pictureOf(l: string) {
    if (!isLink(l)) return;
    setFetching('busy');
    linkPicture(l.trim())
      .then((r) => {
        setFile((f) => f ?? r.file);
        setName((n) => n || r.title.slice(0, 80));
        setBy((b) => b || r.by);
        setFetching('idle');
      })
      .catch(() => setFetching('none'));
  }
  // a link that came with no picture: ask its page for one
  useEffect(() => { if (!edit && start?.link && !start.files?.length && !start.path) pictureOf(start.link); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const take = (files: File[]) => { if (files[0]) { setFile(files[0]); setFetching('idle'); } };
  usePastedPictures(take, !picking, (l) => { setLink(l); if (!file && !shown) pictureOf(l); });

  const site = siteOf(link);
  const art = edit ? artOf({ ...edit, drawing }, null, artLib) : artOf({ drawing_path: null, drawing } as Tutorial, null, artLib);
  const artPic = usePictureUrls(art.kind === 'pic' ? [art.path] : []);

  async function save() {
    if (!name.trim()) return say('Give it a name first');
    if (!file && !shown) return say('Add a picture first: the link’s own, a screenshot, or one you paste');
    const v: WebTutorial = { name, link, from: from.trim() || site, by, swatches, tags, drawing };
    setBusy(true);
    try {
      const t = edit ? await updateWebTutorial(edit, v, file)
        : file ? await addWebTutorial(v, file)
        : await tutorialFromPicture(start!.path!, v);
      onSaved(t);
    } catch (e) { say(e instanceof Error ? e.message : 'Could not save it'); setBusy(false); }
  }

  return (
    <div className="grid gap-3">
      <div className="label">
        <span>Link <span className="sub">(a video, a pin, a post; optional)</span></span>
        <div className="flex flex-wrap gap-2">
          <input className="input min-w-0 flex-1" type="url" inputMode="url" value={link} placeholder="https://…"
            onChange={(e) => { setLink(e.target.value); setFetching('idle'); }} onKeyDown={(e) => { if (e.key === 'Enter' && isLink(link)) pictureOf(link); }} />
          <button type="button" className="btn small primary" disabled={!isLink(link) || fetching === 'busy'} onClick={() => pictureOf(link)}>{shown ? 'Get its name' : 'Get its picture'}</button>
          {isLink(link) && <a className="btn small" href={link.trim()} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} /> Open</a>}
        </div>
      </div>

      <div className="label">
        <span>Picture <span className="sub">(the video&apos;s thumbnail, or a screenshot of the tutorial)</span></span>
        <div className="flex flex-wrap items-start gap-2">
          {shown && (
            <div className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={shown} alt="" className="block h-40 w-auto max-w-[70vw] rounded-2xl object-cover" style={{ border: '2px solid var(--ink)' }} />
              {file && <button type="button" className="btn small icon absolute top-1 right-1" aria-label="Take this picture off" onClick={() => setFile(null)}><X size={14} /></button>}
            </div>
          )}
          <div className="grid justify-items-start gap-1.5">
            <label className="btn small">
              <ImagePlus size={15} /> {shown ? 'Use another picture' : 'Upload a picture'}
              <input type="file" accept="image/*" hidden onChange={(e) => { take([...(e.target.files ?? [])]); e.target.value = ''; }} />
            </label>
            <PasteButton onFiles={take} say={say} />
            <small className="sub">Copied an image? Press Ctrl+V anywhere here.</small>
          </div>
        </div>
        {fetching === 'busy' && <p className="sub">Getting the picture from {site || 'the link'}…</p>}
        {fetching === 'none' && !shown && (
          <p className="note">{site || 'That site'} didn&apos;t give a picture for this link. Copy the image (right-click &gt; Copy image) and paste it here, or add a screenshot. The link stays with it.</p>
        )}
      </div>

      <label className="label"><span>Name</span>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Glossy strawberries, soft clouds…" />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="label"><span>From</span>
          <input className="input" value={from} onChange={(e) => setFrom(e.target.value)} placeholder={site || 'Pinterest, TikTok…'} />
        </label>
        <label className="label"><span>By <span className="sub">(optional)</span></span>
          <input className="input" value={by} onChange={(e) => setBy(e.target.value)} placeholder="@artist" />
        </label>
      </div>
      <div className="label"><span>Colors it uses <span className="sub">(numbered swatches on the worksheet)</span></span>
        <div className="flex items-center gap-2">
          <button type="button" className="tp-x" aria-label="Fewer colors" disabled={swatches <= 0} onClick={() => setSwatches((n) => Math.max(0, n - 1))}>−</button>
          <b className="min-w-6 text-center">{swatches}</b>
          <button type="button" className="tp-x" aria-label="More colors" disabled={swatches >= 18} onClick={() => setSwatches((n) => Math.min(18, n + 1))}>＋</button>
        </div>
      </div>
      <div className="label"><span>Worksheet drawing</span>
        <div className="flex flex-wrap items-center gap-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {art.kind === 'pic' && artPic.get(art.path) && <img src={artPic.get(art.path)} alt="" className="h-14 w-14 rounded-lg bg-white object-contain" style={{ border: '2px solid var(--ink)' }} />}
          <b>{artName(art)}</b>
          <button type="button" className="btn small" onClick={() => setPicking(true)}><Pencil size={14} /> Choose</button>
          <small className="sub">You can pick another one for each card on the print sheet.</small>
        </div>
      </div>
      <div className="label"><span>Tags</span><TagInput value={tags} onChange={setTags} suggestions={sugg.data ?? []} /></div>

      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="btn" disabled={busy} onClick={onCancel}>Cancel</button>
        <button type="button" className="btn primary" disabled={busy} onClick={save}><Save size={16} /> {busy ? 'Saving…' : saveLabel ?? (edit ? 'Save' : 'Save to Tutorials')}</button>
      </div>

      {picking && (
        <DrawingPicker tutorial={edit ?? null} value={drawing ?? (edit?.drawing_path ? 'own' : 'box')} drawings={drawings} tutorials={tutorials}
          onPick={(v) => setDrawing(v)} onAdded={(d) => setDrawings((x) => [d, ...x])} onDeleted={(d) => setDrawings((x) => x.filter((y) => y.id !== d.id))}
          onClose={() => setPicking(false)} say={say} />
      )}
    </div>
  );
}
