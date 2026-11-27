'use client';
import { useEffect, useMemo, useState } from 'react';
import { ImagePlus, Plus } from 'lucide-react';
import { desaturate, isHex, mix, multiply } from '@/lib/color';
import { loadStash, mediumLabel, MEDIA, sortEntries, type StashEntry } from '@/lib/data';
import { compressImage } from '@/lib/image';
import { loadPalettes } from '@/lib/palettes';
import { currentUserId, signedUrl, supabase, uploadImage, removeImage } from '@/lib/supabase';
import { ColorEditor } from '@/components/ColorEditor';
import { Flower } from '@/components/Flower';
import { ErrorNote, Loading, PageHead, PencilButton, Sheet, useAsync, useToast } from '@/components/ui';

interface Paper { id: string; brand: string | null; name: string; kind: string | null; weight_gsm: number | null; surface: string | null; tint_hex: string | null; notes: string | null }
interface MyPaper { id: string; paper_id: string; size: string | null; notes: string | null; best_with: string[] }
interface Test { id: string; paper_id: string | null; stash_item_id: string | null; image_path: string | null; bleeding: number | null; feathering: number | null; vibrancy: number | null; layers: number | null; notes: string | null; created_at: string }

const KINDS = ['cardstock', 'coloring_book', 'bristol', 'mixed_media', 'watercolor', 'sketch', 'marker', 'other'];
const paperName = (p: Paper) => `${p.brand ? p.brand + ' ' : ''}${p.name}`;

async function load() {
  const sb = supabase();
  const [papers, mine, tests, stash, palettes] = await Promise.all([
    sb.from('papers').select('id, brand, name, kind, weight_gsm, surface, tint_hex, notes').order('brand').order('name'),
    sb.from('my_papers').select('id, paper_id, size, notes, best_with'),
    sb.from('paper_tests').select('*').order('created_at', { ascending: false }),
    loadStash(),
    loadPalettes(),
  ]);
  return {
    papers: (papers.data ?? []) as Paper[],
    mine: (mine.data ?? []) as MyPaper[],
    tests: (tests.data ?? []) as Test[],
    entries: stash.entries.filter((e) => isHex(e.hex)).sort(sortEntries),
    palettes,
  };
}

type Tab = 'papers' | 'sim' | 'tests';

export default function PaperLab() {
  const { data, error, loading, reload } = useAsync(load);
  const [tab, setTab] = useState<Tab>('papers');
  return (
    <>
      <PageHead eyebrow="Paper lab" title="Paper lab" lede="Your papers and test notes, a paper simulator, and real photo comparisons." />
      <main className="wrap">
        <div className="flex flex-wrap gap-2">
          <button className="mode" aria-pressed={tab === 'papers'} onClick={() => setTab('papers')}>My papers</button>
          <button className="mode" aria-pressed={tab === 'sim'} onClick={() => setTab('sim')}>Simulator</button>
          <button className="mode" aria-pressed={tab === 'tests'} onClick={() => setTab('tests')}>Photo tests</button>
        </div>
        {loading && !data && <Loading what="the paper lab" />}
        {error && <ErrorNote error={error} />}
        {data && tab === 'papers' && <Papers data={data} reload={reload} />}
        {data && tab === 'sim' && <Simulator data={data} />}
        {data && tab === 'tests' && <Tests data={data} reload={reload} />}
      </main>
    </>
  );
}

type Data = Awaited<ReturnType<typeof load>>;

/* ---------------- papers ---------------- */
function Papers({ data, reload }: { data: Data; reload: () => void }) {
  const toast = useToast();
  const [show, setShow] = useState<'mine' | 'all'>('mine');
  const [edit, setEdit] = useState<Paper | 'new' | null>(null);
  const mineBy = new Map(data.mine.map((m) => [m.paper_id, m]));
  const list = data.papers.filter((p) => show === 'all' || mineBy.has(p.id));
  async function toggle(p: Paper) {
    const m = mineBy.get(p.id);
    if (m) await supabase().from('my_papers').delete().eq('id', m.id);
    else await supabase().from('my_papers').insert({ user_id: await currentUserId(), paper_id: p.id });
    toast(m ? 'Removed from my papers' : 'Added to my papers');
    reload();
  }
  return (
    <section className="card grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <button className="mode" aria-pressed={show === 'mine'} onClick={() => setShow('mine')}>Mine</button>
        <button className="mode" aria-pressed={show === 'all'} onClick={() => setShow('all')}>All papers</button>
        <button className="btn small ml-auto" onClick={() => setEdit('new')}><Plus size={16} /> Add paper</button>
      </div>
      {list.length === 0 && <p className="empty">No papers here yet.</p>}
      <ul className="m-0 grid list-none gap-3 p-0 md:grid-cols-2">
        {list.map((p) => {
          const m = mineBy.get(p.id);
          return (
            <li key={p.id} className="grid gap-1.5 rounded-[18px] p-3" style={{ border: '2.5px solid var(--ink)', background: p.tint_hex ?? 'var(--field)', color: '#2f2734' }}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <b className="block font-[family-name:var(--font-display)] text-[1.4rem] leading-tight">{paperName(p)}</b>
                  <span className="text-sm opacity-75">{[p.kind?.replace('_', ' '), p.weight_gsm && `${p.weight_gsm} gsm`, p.surface].filter(Boolean).join(' · ')}</span>
                </div>
                <PencilButton label="Edit paper" onClick={() => setEdit(p)} />
              </div>
              {m?.notes && <p className="text-sm">{m.notes}</p>}
              {!m?.notes && p.notes && <p className="text-sm opacity-80">{p.notes}</p>}
              {m && m.best_with.length > 0 && <p className="text-xs">Best with: {m.best_with.map(mediumLabel).join(', ')}</p>}
              <button className="filter justify-self-start" style={{ background: m ? '#ffe2aa' : '#fff', color: '#2f2734', borderColor: '#2f2734' }} onClick={() => toggle(p)}>{m ? '✓ I have this' : 'I have this'}</button>
            </li>
          );
        })}
      </ul>
      {edit && <PaperSheet paper={edit === 'new' ? null : edit} mine={edit !== 'new' ? mineBy.get(edit.id) ?? null : null} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
    </section>
  );
}

function PaperSheet({ paper, mine, onClose, onSaved }: { paper: Paper | null; mine: MyPaper | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [brand, setBrand] = useState(paper?.brand ?? '');
  const [name, setName] = useState(paper?.name ?? '');
  const [kind, setKind] = useState(paper?.kind ?? 'cardstock');
  const [gsm, setGsm] = useState(paper?.weight_gsm?.toString() ?? '');
  const [surface, setSurface] = useState(paper?.surface ?? '');
  const [tint, setTint] = useState<string | null>(paper?.tint_hex ?? '#fbfbf8');
  const [shared, setShared] = useState(paper?.notes ?? '');
  const [notes, setNotes] = useState(mine?.notes ?? '');
  const [size, setSize] = useState(mine?.size ?? '');
  const [best, setBest] = useState<string[]>(mine?.best_with ?? []);
  async function save() {
    try {
      const row = { brand: brand.trim() || null, name: name.trim(), kind, weight_gsm: gsm ? +gsm : null, surface: surface.trim() || null, tint_hex: isHex(tint) ? tint : null, notes: shared.trim() || null };
      if (!row.name) return toast('Name is needed');
      let id = paper?.id;
      if (paper) {
        const { error } = await supabase().from('papers').update(row).eq('id', paper.id);
        if (error) throw new Error(error.message);
      } else {
        const { data, error } = await supabase().from('papers').insert({ ...row, created_by: await currentUserId() }).select('id').single();
        if (error) throw new Error(error.message);
        id = data.id;
      }
      const personal = { notes: notes.trim() || null, size: size.trim() || null, best_with: best };
      if (mine) await supabase().from('my_papers').update(personal).eq('id', mine.id);
      else if (!paper || notes || size || best.length) await supabase().from('my_papers').insert({ user_id: await currentUserId(), paper_id: id, ...personal });
      toast('Paper saved');
      onSaved();
    } catch (e) { toast(e instanceof Error ? e.message : 'Could not save'); }
  }
  return (
    <Sheet title={paper ? 'Edit paper' : 'Add paper'} onClose={onClose}>
      <div className="grid gap-3">
        <p className="sub text-xs">The top part is shared with everyone. Your notes are private.</p>
        <div className="grid grid-cols-2 gap-2">
          <label className="label"><span>Brand</span><input className="input" value={brand} onChange={(e) => setBrand(e.target.value)} /></label>
          <label className="label"><span>Name</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></label>
          <label className="label"><span>Kind</span>
            <select className="select" value={kind} onChange={(e) => setKind(e.target.value)}>{KINDS.map((k) => <option key={k} value={k}>{k.replace('_', ' ')}</option>)}</select>
          </label>
          <label className="label"><span>Weight (gsm)</span><input className="input" type="number" value={gsm} onChange={(e) => setGsm(e.target.value)} /></label>
        </div>
        <label className="label"><span>Surface</span><input className="input" value={surface} onChange={(e) => setSurface(e.target.value)} placeholder="smooth, vellum, hot press, tooth" /></label>
        <div className="label"><span>Paper color (used by the simulator)</span><ColorEditor value={tint} onChange={setTint} /></div>
        <label className="label"><span>Shared notes</span><textarea className="textarea" value={shared} onChange={(e) => setShared(e.target.value)} /></label>
        <hr style={{ border: 0, borderTop: '2.5px dashed var(--ink)' }} />
        <label className="label"><span>My size / pad</span><input className="input" value={size} onChange={(e) => setSize(e.target.value)} placeholder="11x14 pad" /></label>
        <label className="label"><span>My test notes</span><textarea className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Holds 6 layers, Ohuhu bleeds a little…" /></label>
        <div className="label"><span>Works best with</span>
          <div className="flex flex-wrap gap-1.5">
            {MEDIA.map(([m, l]) => <button key={m} type="button" className="filter" aria-pressed={best.includes(m)} onClick={() => setBest(best.includes(m) ? best.filter((x) => x !== m) : [...best, m])}>{l}</button>)}
          </div>
        </div>
        <button className="btn primary justify-self-start" onClick={save}>Save</button>
      </div>
    </Sheet>
  );
}

/* ---------------- simulator ---------------- */
interface Preset { id: string; name: string; paper: string; spread: number; grain: number; desat: number }
const PRESETS: Preset[] = [
  { id: 'white', name: 'Bright white smooth cardstock', paper: '#ffffff', spread: 0, grain: 0, desat: 0 },
  { id: 'cream', name: 'Warm cream coloring book paper', paper: '#f6ecd2', spread: 1.2, grain: 0, desat: 0.04 },
  { id: 'tooth', name: 'Textured tooth / watercolor', paper: '#f8f5ec', spread: 0.4, grain: 1, desat: 0.14 },
];
const inkOn = (hex: string, p: Preset) => desaturate(multiply(hex, p.paper), p.desat);

function Simulator({ data }: { data: Data }) {
  const [picked, setPicked] = useState<string[]>([]);
  const [q, setQ] = useState('');
  const [split, setSplit] = useState(false);
  const [a, setA] = useState('white');
  const [b, setB] = useState('cream');
  const mine = new Set(data.mine.map((m) => m.paper_id));
  const presets: Preset[] = useMemo(
    () => [
      ...PRESETS,
      ...data.papers.filter((p) => mine.has(p.id) && isHex(p.tint_hex)).map((p) => ({
        id: p.id, name: paperName(p), paper: p.tint_hex!,
        spread: p.kind === 'coloring_book' ? 1.2 : 0.2,
        grain: ['watercolor', 'mixed_media', 'sketch'].includes(p.kind ?? '') || /tooth|vellum|cold/i.test(p.surface ?? '') ? 0.7 : 0,
        desat: p.kind === 'coloring_book' ? 0.04 : ['watercolor', 'mixed_media'].includes(p.kind ?? '') ? 0.1 : 0,
      })),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data],
  );
  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return [];
    return data.entries.filter((e) => [e.code, e.name, e.line].some((v) => v?.toLowerCase().includes(s))).slice(0, 40);
  }, [q, data]);
  const pa = presets.find((p) => p.id === a) ?? presets[0];
  const pb = presets.find((p) => p.id === b) ?? presets[1];
  const colors = picked.length ? picked : ['#e3af35', '#bf544c', '#8ee3e0', '#b0c571', '#8f6fe8', '#c8a48f'];

  return (
    <section className="card grid gap-4">
      <div className="grid gap-2">
        <h2>Try colors on paper</h2>
        <p className="sub">Add supplies or a palette. It&apos;s a preview only: swatch on the real paper before a big piece.</p>
        <input className="input max-w-[360px]" type="search" placeholder="Search your stash" value={q} onChange={(e) => setQ(e.target.value)} />
        {results.length > 0 && (
          <div className="scroll-x">
            {results.map((e: StashEntry) => (
              <button key={e.key} className="swatch-btn shrink-0" onClick={() => { setPicked((p) => (p.includes(e.hex!) ? p : [...p, e.hex!])); }}>
                <Flower hex={e.hex} size={34} stroke={2.5} /><b className="!text-[.9rem]">{e.code}</b>
              </button>
            ))}
          </div>
        )}
        {data.palettes.length > 0 && (
          <div className="scroll-x">
            {data.palettes.map((p) => <button key={p.id} className="filter" onClick={() => setPicked(p.palette_colors.map((c) => c.hex))}>{p.name}</button>)}
          </div>
        )}
        {picked.length > 0 && <button className="btn small ghost justify-self-start" onClick={() => setPicked([])}>Clear colors</button>}
      </div>

      <label className="flex items-center gap-2"><input type="checkbox" checked={split} onChange={(e) => setSplit(e.target.checked)} /> Split compare two papers</label>
      {split ? (
        <div className="grid gap-3">
          <div className="grid grid-cols-2 gap-2">
            <select className="select" value={a} onChange={(e) => setA(e.target.value)}>{presets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
            <select className="select" value={b} onChange={(e) => setB(e.target.value)}>{presets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          </div>
          <div className="relative grid grid-cols-2 overflow-hidden rounded-[18px]" style={{ border: '3px solid var(--ink)' }}>
            <PaperSwatches preset={pa} colors={colors} flat />
            <PaperSwatches preset={pb} colors={colors} flat />
            <span className="pointer-events-none absolute inset-y-0 left-1/2" style={{ borderLeft: '3px dashed #2f2734' }} />
          </div>
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {presets.map((p) => <PaperSwatches key={p.id} preset={p} colors={colors} />)}
        </div>
      )}
    </section>
  );
}

function PaperSwatches({ preset, colors, flat }: { preset: Preset; colors: string[]; flat?: boolean }) {
  const fid = `grain-${preset.id}`;
  return (
    <div className="relative overflow-hidden p-3" style={{ background: preset.paper, color: '#2f2734', ...(flat ? {} : { border: '3px solid var(--ink)', borderRadius: 18 }) }}>
      <p className="mb-2 font-[family-name:var(--font-display)] text-[1.15rem] leading-tight font-bold">{preset.name}</p>
      <div className="relative grid grid-cols-3 gap-2">
        {colors.map((h, i) => {
          const ink = inkOn(h, preset);
          return (
            <div key={h + i} className="grid justify-items-center gap-0.5">
              <div
                style={{
                  width: '100%', height: 44, borderRadius: '40% 55% 45% 60% / 60% 45% 55% 40%', background: ink,
                  boxShadow: preset.spread ? `0 0 ${preset.spread * 2}px ${preset.spread}px ${mix(ink, preset.paper, 0.35)}` : undefined,
                  filter: preset.spread > 1 ? 'blur(0.35px)' : undefined,
                }}
              />
              <span className="text-[10px] tabular-nums opacity-70">{h}</span>
            </div>
          );
        })}
        {preset.grain > 0 && (
          <svg className="pointer-events-none absolute inset-0 h-full w-full" style={{ mixBlendMode: 'multiply', opacity: 0.35 * preset.grain }} aria-hidden>
            <filter id={fid}><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="3" seed="4" /><feColorMatrix values="0 0 0 0 0.45  0 0 0 0 0.42  0 0 0 0 0.38  0 0 0 1.6 -0.35" /></filter>
            <rect width="100%" height="100%" filter={`url(#${fid})`} />
          </svg>
        )}
      </div>
    </div>
  );
}

/* ---------------- photo tests ---------------- */
function TestImage({ path }: { path: string | null }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { signedUrl(path).then(setUrl); }, [path]);
  return url ? <img src={url} alt="" className="aspect-square w-full rounded-2xl object-cover" style={{ border: '2.5px solid var(--ink)' }} /> : <div className="aspect-square w-full rounded-2xl" style={{ border: '2.5px dashed var(--ink)' }} />;
}

function Tests({ data, reload }: { data: Data; reload: () => void }) {
  const [adding, setAdding] = useState(false);
  const [supply, setSupply] = useState<string | null>(null);
  const paperBy = new Map(data.papers.map((p) => [p.id, p]));
  const entryByItem = new Map(data.entries.filter((e) => e.stashItemId).map((e) => [e.stashItemId!, e]));
  const supplies = [...new Set(data.tests.map((t) => t.stash_item_id).filter(Boolean))] as string[];
  const shown = data.tests.filter((t) => !supply || t.stash_item_id === supply);
  return (
    <section className="card grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2>Photo tests</h2>
        <button className="btn small ml-auto" onClick={() => setAdding(true)}><ImagePlus size={16} /> Add test</button>
      </div>
      <p className="sub">Swatch the same marker on different papers and compare them side by side.</p>
      {supplies.length > 0 && (
        <div className="scroll-x">
          <button className="filter" aria-pressed={!supply} onClick={() => setSupply(null)}>All</button>
          {supplies.map((s) => { const e = entryByItem.get(s); return <button key={s} className="filter" aria-pressed={supply === s} onClick={() => setSupply(s)}>{e ? `${e.code} ${e.line}` : 'Supply'}</button>; })}
        </div>
      )}
      {shown.length === 0 && <p className="empty">No photo tests yet.</p>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        {shown.map((t) => {
          const p = t.paper_id ? paperBy.get(t.paper_id) : null;
          const e = t.stash_item_id ? entryByItem.get(t.stash_item_id) : null;
          return (
            <div key={t.id} className="grid content-start gap-1">
              <TestImage path={t.image_path} />
              <b className="font-[family-name:var(--font-display)] text-[1.15rem] leading-tight">{p ? paperName(p) : 'Paper?'}</b>
              {e && <span className="sub text-xs">{e.code} {e.name} · {e.line}</span>}
              <span className="text-xs">Bleed {t.bleeding ?? '–'}/5 · Feather {t.feathering ?? '–'}/5 · Vibrancy {t.vibrancy ?? '–'}/5</span>
              {t.notes && <span className="text-xs">{t.notes}</span>}
              <button className="btn small ghost justify-self-start" onClick={async () => { if (!confirm('Delete this test?')) return; await removeImage(t.image_path); await supabase().from('paper_tests').delete().eq('id', t.id); reload(); }}>Delete</button>
            </div>
          );
        })}
      </div>
      {adding && <TestSheet data={data} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); reload(); }} />}
    </section>
  );
}

function TestSheet({ data, onClose, onSaved }: { data: Data; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [paperId, setPaperId] = useState('');
  const [q, setQ] = useState('');
  const [entry, setEntry] = useState<StashEntry | null>(null);
  const [r, setR] = useState({ bleeding: 0, feathering: 0, vibrancy: 3, layers: 1 });
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const results = q.trim() ? data.entries.filter((e) => [e.code, e.name, e.line].some((v) => v?.toLowerCase().includes(q.trim().toLowerCase()))).slice(0, 30) : [];
  async function save() {
    setBusy(true);
    try {
      const user_id = await currentUserId();
      let stash_item_id = entry?.stashItemId ?? null;
      if (entry && !stash_item_id) {
        const { savePersonal } = await import('@/lib/data');
        stash_item_id = await savePersonal(entry, {});
      }
      const image_path = file ? await uploadImage(await compressImage(file), 'paper-tests', 'test') : null;
      const { error } = await supabase().from('paper_tests').insert({ user_id, paper_id: paperId || null, stash_item_id, image_path, ...r, notes: notes.trim() || null });
      if (error) throw new Error(error.message);
      toast('Test saved');
      onSaved();
    } catch (e) { toast(e instanceof Error ? e.message : 'Could not save'); setBusy(false); }
  }
  return (
    <Sheet title="New paper test" onClose={onClose}>
      <div className="grid gap-3">
        <label className="btn justify-self-start"><ImagePlus size={18} /> {file ? 'Photo chosen ✓' : 'Photo of the swatch'}
          <input type="file" accept="image/*" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
        <label className="label"><span>Paper</span>
          <select className="select" value={paperId} onChange={(e) => setPaperId(e.target.value)}>
            <option value="">Choose…</option>
            {data.papers.map((p) => <option key={p.id} value={p.id}>{paperName(p)}</option>)}
          </select>
        </label>
        <div className="label"><span>Supply</span>
          {entry ? (
            <div className="flex items-center gap-2"><Flower hex={entry.hex} size={30} stroke={2} /> <b>{entry.code}</b> {entry.line} <button className="btn small ghost" onClick={() => setEntry(null)}>Change</button></div>
          ) : (
            <>
              <input className="input" type="search" placeholder="Search your stash" value={q} onChange={(e) => setQ(e.target.value)} />
              <div className="scroll-x">{results.map((e) => <button key={e.key} className="swatch-btn shrink-0" onClick={() => setEntry(e)}><Flower hex={e.hex} size={30} stroke={2} /><b className="!text-[.85rem]">{e.code}</b></button>)}</div>
            </>
          )}
        </div>
        {(['bleeding', 'feathering', 'vibrancy'] as const).map((k) => (
          <label key={k} className="label"><span>{k[0].toUpperCase() + k.slice(1)}: {r[k]}/5</span>
            <input type="range" min={0} max={5} value={r[k]} onChange={(e) => setR({ ...r, [k]: +e.target.value })} />
          </label>
        ))}
        <label className="label"><span>Layers it held</span><input className="input max-w-[120px]" type="number" min={0} value={r.layers} onChange={(e) => setR({ ...r, layers: +e.target.value })} /></label>
        <label className="label"><span>Notes</span><textarea className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
        <button className="btn primary justify-self-start" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save test'}</button>
      </div>
    </Sheet>
  );
}
