'use client';
import { Suspense, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ImagePlus, Wand2, X } from 'lucide-react';
import { isHex } from '@/lib/color';
import { compressImage, dominantColors } from '@/lib/image';
import { createPalette } from '@/lib/palettes';
import { uploadImage } from '@/lib/supabase';
import { ColorEditor } from '@/components/ColorEditor';
import { Flower } from '@/components/Flower';
import { ImageSampler } from '@/components/ImageSampler';
import { PageHead, TagInput, useToast } from '@/components/ui';

const PALETTE_TAGS = ['cozy', 'autumn', 'spooky', 'spring', 'pastel', 'kitchen', 'cafe', 'botanical', 'winter', 'retro'];

function NewPalette() {
  const router = useRouter();
  const params = useSearchParams();
  const toast = useToast();
  const manual = params.get('mode') === 'manual';
  const [file, setFile] = useState<File | null>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [colors, setColors] = useState<string[]>([]);
  const [name, setName] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [keep, setKeep] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pickHex, setPickHex] = useState<string | null>('#cdbcff');
  const pixels = useRef<ImageData | null>(null);

  const add = (hex: string) => setColors((c) => (c.includes(hex) ? c : [...c, hex]));

  async function save() {
    if (!name.trim()) return toast('Give your palette a name');
    if (!colors.length) return toast('Add at least one color');
    setBusy(true);
    try {
      let path: string | null = null;
      if (keep && file) path = await uploadImage(await compressImage(file), 'palettes', 'shot');
      const id = await createPalette(name.trim(), tags, colors, path);
      toast('Palette saved');
      router.push(`/palettes/${id}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save');
      setBusy(false);
    }
  }

  return (
    <>
      <PageHead eyebrow="New palette" title={manual ? 'Blank palette' : 'Un-chaos a screenshot'} lede={manual ? 'Pick colors one by one.' : 'Tap colors on your screenshot, or let the grimoire find the 5 main ones.'} />
      <main className="wrap">
        {!manual && (
          <section className="card grid gap-3">
            <label className="btn primary justify-self-start">
              <ImagePlus size={18} /> {src ? 'Choose a different screenshot' : 'Choose screenshot'}
              <input type="file" accept="image/*" hidden onChange={(e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                setFile(f);
                setSrc(URL.createObjectURL(f));
              }} />
            </label>
            {src && (
              <>
                <ImageSampler src={src} onSample={(hex) => add(hex)} onReady={(d) => (pixels.current = d)} />
                <button
                  className="btn justify-self-start"
                  onClick={() => {
                    if (!pixels.current) return toast('Image still loading');
                    const found = dominantColors(pixels.current.data, 5);
                    setColors((c) => [...c, ...found.filter((h) => !c.includes(h))]);
                  }}
                ><Wand2 size={18} /> Auto-extract 5 main colors</button>
              </>
            )}
          </section>
        )}
        {manual && (
          <section className="card grid gap-3">
            <ColorEditor value={pickHex} onChange={setPickHex} />
            <button className="btn justify-self-start" onClick={() => isHex(pickHex) && add(pickHex)}>Add this color</button>
          </section>
        )}

        <section className="card grid gap-3">
          <h2>Your palette</h2>
          {colors.length === 0 ? <p className="sub">No colors yet.</p> : (
            <div className="flex flex-wrap gap-2">
              {colors.map((h) => (
                <div key={h} className="grid justify-items-center gap-0.5">
                  <Flower hex={h} size={56} tilt={h} />
                  <span className="text-xs tabular-nums">{h}</span>
                  <button className="btn small icon" aria-label={`Remove ${h}`} onClick={() => setColors((c) => c.filter((x) => x !== h))}><X size={14} /></button>
                </div>
              ))}
            </div>
          )}
          <label className="label"><span>Name</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Matcha & Strawberry" /></label>
          <div className="label"><span>Tags</span><TagInput value={tags} onChange={setTags} suggestions={PALETTE_TAGS} /></div>
          {file && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
              Keep the screenshot with this palette (otherwise only the hex codes are saved)
            </label>
          )}
          <button className="btn primary justify-self-start" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save palette'}</button>
        </section>
      </main>
    </>
  );
}

export default function NewPalettePage() {
  return <Suspense><NewPalette /></Suspense>;
}
