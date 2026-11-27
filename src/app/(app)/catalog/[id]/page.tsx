'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import { ArrowLeft, Camera } from 'lucide-react';
import { familyOf, isHex, normalizeHex } from '@/lib/color';
import { lineLabel, loadLineColors, loadLines, loadOwnedLines, setLineOwnership, updateCatalogColor, type CatalogColor, type OwnedLine } from '@/lib/data';
import { currentUserId, supabase } from '@/lib/supabase';
import { ColorEditor } from '@/components/ColorEditor';
import { Flower } from '@/components/Flower';
import { ImageSampler, type SamplerMark } from '@/components/ImageSampler';
import { LineSheet } from '@/components/LineSheet';
import { ErrorNote, Loading, PageHead, PencilButton, Sheet, useAsync, useToast } from '@/components/ui';

async function load(id: string) {
  const [lines, colors, owned] = await Promise.all([loadLines(), loadLineColors([id]), loadOwnedLines()]);
  return { line: lines.find((l) => l.id === id) ?? null, colors, owned: owned.find((o) => o.line_id === id) ?? null };
}

type Tab = 'colors' | 'add' | 'sample';

export default function LinePage() {
  const { id } = useParams<{ id: string }>();
  const toast = useToast();
  const { data, error, loading, reload } = useAsync(() => load(id), [id]);
  const [tab, setTab] = useState<Tab>('colors');
  const [edit, setEdit] = useState<CatalogColor | null>(null);
  const [editLine, setEditLine] = useState(false);

  if (loading && !data) return <main className="wrap"><Loading what="this set" /></main>;
  if (error) return <main className="wrap"><ErrorNote error={error} /></main>;
  if (!data?.line) return <main className="wrap"><p className="empty">Set not found.</p></main>;
  const { line, colors, owned } = data;
  const missing = colors.filter((c) => !c.hex).length;

  async function own(s: OwnedLine['status'] | null) {
    try { await setLineOwnership(line!.id, s); toast(s ? `Marked: ${s}` : 'Removed from my sets'); reload(); }
    catch (e) { toast(e instanceof Error ? e.message : 'Could not save'); }
  }

  return (
    <>
      <PageHead eyebrow={line.brands?.name ?? ''} title={line.name} lede={`${colors.length} colors${line.set_size ? ` of ${line.set_size}` : ''}${missing ? ` · ${missing} need a swatch` : ''}`}>
        <Link href="/catalog" className="btn small"><ArrowLeft size={16} /> Sets</Link>
        <PencilButton label="Edit set" onClick={() => setEditLine(true)} />
      </PageHead>
      <main className="wrap">
        <div className="flex flex-wrap gap-1.5">
          {(['owned', 'incoming', 'wishlist'] as const).map((s) => (
            <button key={s} className="filter" aria-pressed={owned?.status === s} onClick={() => own(owned?.status === s ? null : s)}>
              {s === 'owned' ? 'Own it' : s === 'incoming' ? 'Incoming' : 'Wishlist'}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="mode" aria-pressed={tab === 'colors'} onClick={() => setTab('colors')}>Colors</button>
          <button className="mode" aria-pressed={tab === 'add'} onClick={() => setTab('add')}>Add codes</button>
          <button className="mode" aria-pressed={tab === 'sample'} onClick={() => setTab('sample')}><Camera size={18} className="mr-1 inline" />Swatch card</button>
        </div>

        {tab === 'colors' && (
          <section className="card">
            {colors.length === 0 ? (
              <div className="empty">
                <Flower hex={null} size={80} />
                <p>No colors yet. Add the codes from the box or chart, then fill colors from your swatch card.</p>
                <button className="btn primary" onClick={() => setTab('add')}>Add codes</button>
              </div>
            ) : (
              <div className="swatch-grid">
                {colors.map((c) => (
                  <button key={c.id} className="swatch-btn" onClick={() => setEdit(c)}>
                    <Flower hex={c.hex} size={46} stroke={2.5} tilt={c.id} />
                    <b>{c.code}</b>
                    <small>{c.name ?? c.family ?? ''}</small>
                  </button>
                ))}
              </div>
            )}
          </section>
        )}
        {tab === 'add' && <AddCodes lineId={line.id} existing={colors} onDone={() => { reload(); setTab('colors'); }} />}
        {tab === 'sample' && <SwatchCardSampler colors={colors} onDone={() => { reload(); setTab('colors'); }} />}
      </main>
      {edit && <CatalogColorSheet color={edit} title={`${lineLabel(line)} ${edit.code}`} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
      {editLine && <LineSheet line={line} onClose={() => setEditLine(false)} onSaved={() => { setEditLine(false); reload(); }} />}
    </>
  );
}

function CatalogColorSheet({ color, title, onClose, onSaved }: { color: CatalogColor; title: string; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [code, setCode] = useState(color.code);
  const [alt, setAlt] = useState(color.alt_code ?? '');
  const [name, setName] = useState(color.name ?? '');
  const [hex, setHex] = useState<string | null>(color.hex);
  const [lf, setLf] = useState(color.lightfastness ?? '');
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      await updateCatalogColor(color.id, { code: code.trim(), alt_code: alt.trim() || null, name: name.trim() || null, hex: isHex(hex) ? hex : null, lightfastness: lf.trim() || null, color_family: familyOf(hex) });
      toast('Saved for everyone');
      onSaved();
    } catch (e) { toast(e instanceof Error ? e.message : 'Could not save'); } finally { setBusy(false); }
  }
  async function remove() {
    if (!confirm(`Delete ${color.code} from this set for everyone?`)) return;
    const { error, count } = await supabase().from('catalog_colors').delete({ count: 'exact' }).eq('id', color.id);
    if (error || !count) toast('Only the person who added this color can delete it.');
    else { toast('Deleted'); onSaved(); }
  }
  return (
    <Sheet title={title} onClose={onClose}>
      <div className="grid gap-3">
        <p className="note">This is the shared chart color. To record how it looks on <i>your</i> paper, edit it from your Stash instead.</p>
        <div className="grid grid-cols-2 gap-2">
          <label className="label"><span>Code</span><input className="input" value={code} onChange={(e) => setCode(e.target.value)} /></label>
          <label className="label"><span>Old code</span><input className="input" value={alt} onChange={(e) => setAlt(e.target.value)} /></label>
          <label className="label"><span>Name</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></label>
          <label className="label"><span>Lightfastness</span><input className="input" value={lf} onChange={(e) => setLf(e.target.value)} placeholder="***, LFI…" /></label>
        </div>
        <ColorEditor value={hex} compareTo={color.hex} onChange={setHex} />
        <div className="flex flex-wrap gap-2">
          <button className="btn primary" disabled={busy} onClick={save}>Save for everyone</button>
          {color.hex && <button className="btn small ghost" onClick={() => setHex(null)}>Mark “needs swatch”</button>}
          <button className="btn small ghost" onClick={remove}>Delete</button>
        </div>
      </div>
    </Sheet>
  );
}

function AddCodes({ lineId, existing, onDone }: { lineId: string; existing: CatalogColor[]; onDone: () => void }) {
  const toast = useToast();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const parsed = useMemo(() => {
    const have = new Set(existing.map((c) => c.code.toUpperCase()));
    return text
      .split(/\n+/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const parts = l.split(/\s*[,;\t]\s*/);
        const code = parts[0];
        let hex: string | null = null;
        const rest: string[] = [];
        for (const p of parts.slice(1)) {
          const h = normalizeHex(p);
          if (h && !hex) hex = h; else rest.push(p);
        }
        return { code, name: rest.join(' ') || null, hex, dup: have.has(code.toUpperCase()) };
      });
  }, [text, existing]);
  async function save() {
    const rows = parsed.filter((r) => !r.dup);
    if (!rows.length) return;
    setBusy(true);
    try {
      const created_by = await currentUserId();
      const start = existing.length;
      const { error } = await supabase().from('catalog_colors').insert(
        rows.map((r, i) => ({ line_id: lineId, code: r.code, name: r.name, hex: r.hex, color_family: familyOf(r.hex), sort_order: start + i, created_by })),
      );
      if (error) throw new Error(error.message);
      toast(`Added ${rows.length} colors`);
      onDone();
    } catch (e) { toast(e instanceof Error ? e.message : 'Could not save'); } finally { setBusy(false); }
  }
  return (
    <section className="card grid gap-3">
      <h2>Add codes</h2>
      <p className="sub">One color per line, in the order they appear on your swatch card. Name and hex are optional: <code>A01, Light Blush, #f6d3d0</code></p>
      <textarea className="textarea" style={{ minHeight: '12rem', fontFamily: 'ui-monospace, monospace' }} value={text} onChange={(e) => setText(e.target.value)} placeholder={'A01, Light Blush\nA02, Peach\nA03'} />
      {parsed.length > 0 && (
        <p className="sub">{parsed.filter((r) => !r.dup).length} new · {parsed.filter((r) => r.hex).length} with color{parsed.some((r) => r.dup) ? ` · ${parsed.filter((r) => r.dup).length} already in the set (skipped)` : ''}</p>
      )}
      <button className="btn primary justify-self-start" disabled={busy || !parsed.some((r) => !r.dup)} onClick={save}>Add to set</button>
    </section>
  );
}

function SwatchCardSampler({ colors, onDone }: { colors: CatalogColor[]; onDone: () => void }) {
  const toast = useToast();
  const [src, setSrc] = useState<string | null>(null);
  const [onlyMissing, setOnlyMissing] = useState(colors.some((c) => !c.hex));
  const list = useMemo(() => (onlyMissing ? colors.filter((c) => !c.hex) : colors), [colors, onlyMissing]);
  const [i, setI] = useState(0);
  const [picked, setPicked] = useState<Record<string, { hex: string; x: number; y: number }>>({});
  const [busy, setBusy] = useState(false);
  const cur = list[i];
  const marks: SamplerMark[] = Object.entries(picked).map(([id, p]) => ({ ...p, label: colors.find((c) => c.id === id)?.code }));

  async function save() {
    setBusy(true);
    try {
      for (const [id, p] of Object.entries(picked)) await updateCatalogColor(id, { hex: p.hex });
      toast(`Saved ${Object.keys(picked).length} colors`);
      onDone();
    } catch (e) { toast(e instanceof Error ? e.message : 'Could not save'); } finally { setBusy(false); }
  }

  if (!colors.length) return <section className="card"><p className="empty">Add the codes first, then sample them here.</p></section>;

  return (
    <section className="card grid gap-3">
      <h2>Swatch card sampler</h2>
      <p className="sub">Photograph your swatched card in daylight. The photo stays on this device. For each code, tap its swatch on the photo and it moves to the next one.</p>
      <label className="btn primary justify-self-start">
        <Camera size={18} /> {src ? 'Use another photo' : 'Choose photo'}
        <input type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) setSrc(URL.createObjectURL(f)); }} />
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={onlyMissing} onChange={(e) => { setOnlyMissing(e.target.checked); setI(0); }} /> Only colors that need a swatch
      </label>
      {cur && (
        <div className="flex items-center gap-3 rounded-[18px] p-2" style={{ border: '2.5px solid var(--ink)', background: 'var(--lav-soft)' }}>
          <Flower hex={picked[cur.id]?.hex ?? cur.hex} size={54} />
          <div className="min-w-0 flex-1">
            <p className="sub text-xs">Now sampling {i + 1} of {list.length}</p>
            <p className="font-[family-name:var(--font-display)] text-[1.6rem] leading-none font-bold">{cur.code} <span className="sub text-sm font-normal">{cur.name}</span></p>
          </div>
          <button className="btn small" disabled={i === 0} onClick={() => setI(i - 1)}>Back</button>
          <button className="btn small" disabled={i >= list.length - 1} onClick={() => setI(i + 1)}>Skip</button>
        </div>
      )}
      {src && (
        <ImageSampler
          src={src}
          marks={marks}
          onSample={(hex, x, y) => {
            if (!cur) return;
            setPicked((p) => ({ ...p, [cur.id]: { hex, x, y } }));
            setI((n) => Math.min(list.length - 1, n + 1));
          }}
        />
      )}
      {Object.keys(picked).length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap gap-1">
            {Object.entries(picked).map(([id, p]) => <Flower key={id} hex={p.hex} size={28} stroke={2} />)}
          </div>
          <button className="btn primary" disabled={busy} onClick={save}>Save {Object.keys(picked).length} colors</button>
          <button className="btn small ghost" onClick={() => setPicked({})}>Start over</button>
        </div>
      )}
    </section>
  );
}
