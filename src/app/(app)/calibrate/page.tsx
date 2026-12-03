'use client';
// Color matching: go through a set one color at a time, snap the real swatch on white paper,
// get a suggested hex (white-balanced against the paper), adjust it by eye and keep it as my own.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Check, ChevronLeft, ChevronRight, RotateCcw, X } from 'lucide-react';
import { loadStash, saveMyHex, type StashEntry } from '@/lib/data';
import { dominantColors } from '@/lib/image';
import { hexToRgb, isHex, rgbToHex, rgbToLab, type RGB } from '@/lib/color';
import { setsOf } from '@/components/SetChooser';
import { ColorEditor } from '@/components/ColorEditor';
import { ImageSampler } from '@/components/ImageSampler';
import { Flower } from '@/components/Flower';
import { ErrorNote, Loading, PageHead, useAsync, useToast } from '@/components/ui';

const LAST = 'cg-calibrate-set';
const toLin = (c: number) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
const toSrgb = (c: number) => 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);

/** Per-channel gains that turn the paper (the brightest tenth of the photo) into pure white. */
function paperGains(d: Uint8ClampedArray): [number, number, number] {
  const step = Math.max(1, Math.floor(d.length / 4 / 40000));
  const px: number[][] = [];
  for (let i = 0; i < d.length; i += 4 * step) px.push([toLin(d[i]), toLin(d[i + 1]), toLin(d[i + 2])]);
  px.sort((a, b) => b[0] + b[1] + b[2] - (a[0] + a[1] + a[2]));
  const top = px.slice(Math.floor(px.length * 0.02), Math.max(2, Math.floor(px.length * 0.12)));
  const w = [0, 1, 2].map((k) => top.reduce((s, p) => s + p[k], 0) / (top.length || 1));
  return w.map((v) => Math.min(4, Math.max(0.6, 1 / Math.max(v, 0.01)))) as [number, number, number];
}
const balance = (rgb: number[], g: number[]) => rgbToHex(rgb.map((c, k) => toSrgb(Math.min(1, toLin(c) * g[k]))));

/** A small white-balanced copy of the photo, for finding the swatch. */
function balancedSample(d: Uint8ClampedArray, g: number[]): Uint8ClampedArray {
  const lut = g.map((gk) => Array.from({ length: 256 }, (_, c) => Math.round(toSrgb(Math.min(1, toLin(c) * gk)))));
  const step = Math.max(1, Math.floor(d.length / 4 / 20000));
  const out = new Uint8ClampedArray(Math.ceil(d.length / 4 / step) * 4);
  let j = 0;
  for (let i = 0; i < d.length; i += 4 * step, j += 4) {
    out[j] = lut[0][d[i]]; out[j + 1] = lut[1][d[i + 1]]; out[j + 2] = lut[2][d[i + 2]]; out[j + 3] = 255;
  }
  return out.subarray(0, j);
}

/** Median color in a small square around a point, so paper texture and specks don't skew it. */
function regionColor(img: ImageData, xPct: number, yPct: number): RGB {
  const r = Math.max(3, Math.round(Math.min(img.width, img.height) * 0.02));
  const cx = Math.round((xPct / 100) * (img.width - 1)), cy = Math.round((yPct / 100) * (img.height - 1));
  const ch: number[][] = [[], [], []];
  for (let y = Math.max(0, cy - r); y <= Math.min(img.height - 1, cy + r); y++)
    for (let x = Math.max(0, cx - r); x <= Math.min(img.width - 1, cx + r); x++) {
      const i = (y * img.width + x) * 4;
      for (let k = 0; k < 3; k++) ch[k].push(img.data[i + k]);
    }
  return ch.map((a) => a.sort((p, q) => p - q)[a.length >> 1] ?? 0) as RGB;
}

export default function CalibratePage() {
  const toast = useToast();
  const { data, error, loading, reload } = useAsync(loadStash);
  const [set, setSet] = useState<string | null>(null);
  const [todo, setTodo] = useState(true);
  const [idx, setIdx] = useState(0);
  const [draft, setDraft] = useState<string | null>(null);
  const [suggest, setSuggest] = useState<string | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<Record<string, string | null>>({});
  const imgRef = useRef<ImageData | null>(null);
  const gainsRef = useRef<[number, number, number]>([1, 1, 1]);
  const fileRef = useRef<HTMLInputElement>(null);

  const sets = useMemo(() => [...new Set((data?.entries ?? []).filter((e) => e.status !== 'wishlist').flatMap(setsOf))].filter(Boolean).sort(), [data]);
  useEffect(() => {
    if (set || !sets.length) return;
    let last: string | null = null;
    try { last = localStorage.getItem(LAST); } catch {}
    setSet(last && sets.includes(last) ? last : sets.find((s) => /honolulu|oahu/i.test(s)) ?? sets[0]);
  }, [sets, set]);

  const mine = (e: StashEntry) => (e.key in saved ? saved[e.key] : e.myHex);
  const all = useMemo(() => (data?.entries ?? []).filter((e) => setsOf(e).includes(set ?? '') && e.status !== 'wishlist'), [data, set]);
  // the to-do list is fixed when the set or filter changes, so saving doesn't make colors jump
  const list = useMemo(
    () => (todo ? all.filter((e) => !mine(e)) : all),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [all, todo],
  );
  const done = all.filter((e) => mine(e)).length;
  const entry = list[Math.min(idx, list.length - 1)] ?? null;
  const current = entry ? mine(entry) ?? (isHex(entry.paperHex) ? entry.paperHex : entry.officialHex) : null;

  useEffect(() => {
    setDraft(current);
    setSuggest(null);
    clearPhoto();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry?.key]);
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo); }, [photo]);

  function clearPhoto() {
    setPhoto(null);
    imgRef.current = null;
  }
  function pickSet(s: string) {
    setSet(s);
    setIdx(0);
    try { localStorage.setItem(LAST, s); } catch {}
  }
  function onPhoto(f: File | undefined) {
    if (!f) return;
    setPhoto(URL.createObjectURL(f));
  }
  function onReady(img: ImageData) {
    imgRef.current = img;
    const g = paperGains(img.data);
    gainsRef.current = g;
    // the swatch is the biggest colored area once the paper is set aside
    const hex = dominantColors(balancedSample(img.data, g), 3)[0];
    if (!hex) return;
    const lab = rgbToLab(hexToRgb(hex));
    if (lab[0] > 96 && Math.hypot(lab[1], lab[2]) < 4) return; // only paper found: tap the swatch instead
    setSuggest(hex);
    setDraft(hex);
  }
  function onTap(_hex: string, x: number, y: number) {
    if (!imgRef.current) return;
    const hex = balance(regionColor(imgRef.current, x, y), gainsRef.current);
    setSuggest(hex);
    setDraft(hex);
  }
  function go(d: number) {
    setIdx((i) => Math.max(0, Math.min(list.length - 1, i + d)));
  }
  async function save(hex: string | null) {
    if (!entry) return;
    setBusy(true);
    try {
      await saveMyHex(entry, hex);
      setSaved((s) => ({ ...s, [entry.key]: hex }));
      if (hex) {
        if (idx < list.length - 1) go(1);
        else toast('Set done');
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  }

  if (loading && !data) return <Loading what="your sets" />;
  if (error) return <ErrorNote error={error} />;

  return (
    <>
      <PageHead eyebrow="More" title="Color matching" back={{ href: '/more' }} />
      <main className="wrap grid gap-4">
        <div className="scroll-x">
          {sets.map((s) => (
            <button key={s} type="button" className="filter" aria-pressed={s === set} onClick={() => pickSet(s)}>{s}</button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button type="button" className="filter" aria-pressed={todo} onClick={() => { setTodo(true); setIdx(0); reload(); }}>To do</button>
          <button type="button" className="filter" aria-pressed={!todo} onClick={() => { setTodo(false); setIdx(0); }}>All</button>
          <span className="sub ml-auto text-sm">{done}/{all.length}</span>
        </div>

        {!entry ? (
          <p className="sub text-center">{all.length ? 'All matched' : 'No colors'}</p>
        ) : (
          <section className="card grid gap-3">
            <div className="flex items-center gap-2">
              <button type="button" className="btn small ghost" aria-label="Previous" disabled={idx === 0} onClick={() => go(-1)}><ChevronLeft size={18} /></button>
              <div className="min-w-0 flex-1 text-center">
                <b style={{ fontFamily: 'var(--font-display)', fontSize: '1.4rem' }}>{entry.code}</b>
                {entry.name && <span className="sub"> {entry.name}</span>}
                <div className="sub text-xs">{Math.min(idx, list.length - 1) + 1} / {list.length}{mine(entry) ? ' · ✓' : ''}</div>
              </div>
              <button type="button" className="btn small ghost" aria-label="Next" disabled={idx >= list.length - 1} onClick={() => go(1)}><ChevronRight size={18} /></button>
            </div>

            <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { onPhoto(e.target.files?.[0]); e.target.value = ''; }} />
            {photo ? (
              <div className="grid gap-2">
                <ImageSampler src={photo} onReady={onReady} onSample={onTap} maxHeight="40dvh" />
                <div className="flex justify-center gap-2">
                  <button type="button" className="btn small" onClick={() => fileRef.current?.click()}><Camera size={16} /> Again</button>
                  <button type="button" className="btn small ghost" onClick={clearPhoto}><X size={16} /></button>
                </div>
              </div>
            ) : (
              <button type="button" className="btn justify-self-center" onClick={() => fileRef.current?.click()}><Camera size={18} /> Photo</button>
            )}

            {suggest && (
              <div className="flex items-center justify-center gap-2 text-sm">
                <Flower hex={suggest} size={26} stroke={2} />
                <span className="sub">{suggest}</span>
                {draft !== suggest && <button type="button" className="btn small ghost" onClick={() => setDraft(suggest)}>Use</button>}
              </div>
            )}

            <ColorEditor value={draft} compareTo={current} onChange={setDraft} />

            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="btn primary" disabled={busy || !isHex(draft)} onClick={() => save(draft)}><Check size={18} /> Save</button>
              {current && draft !== current && <button type="button" className="btn small ghost" onClick={() => setDraft(current)}><RotateCcw size={16} /></button>}
              {mine(entry) && <button type="button" className="btn small ghost ml-auto" disabled={busy} onClick={() => save(null)}>Use chart color</button>}
            </div>
          </section>
        )}
      </main>
    </>
  );
}
