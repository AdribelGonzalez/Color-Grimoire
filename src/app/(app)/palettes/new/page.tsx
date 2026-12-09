'use client';
import { Suspense, useMemo } from 'react';
import { useSearchParams } from 'next/navigation';
import { PaletteEditor } from '@/components/PaletteEditor';
import { ErrorNote, Loading, PageHead, useAsync } from '@/components/ui';
import { HARMONIES, type Harmony } from '@/lib/harmony';
import { paletteFromKeys, paletteFromPage, paletteFromPattern } from '@/lib/paletteFrom';

function NewPalette() {
  const q = useSearchParams();
  const mode = q.get('mode');
  const img = q.get('image');
  // mode=gen: the generator, optionally from a main color (key = a marker, hex) and a harmony
  const h = q.get('harmony');
  const key = q.get('key'), hex = q.get('hex');
  const startGen = useMemo(
    () => (mode === 'gen' ? { key, hex, harmony: h && h in HARMONIES ? (h as Harmony) : null } : null),
    [mode, key, hex, h],
  );
  // page=<id> / pattern=<id> / keys=<marker,marker>: start with the colors planned on that page, the pattern's,
  // or markers picked in my stash (unsaved until I press Save)
  const page = q.get('page'), pattern = q.get('pattern'), keys = q.get('keys');
  const from = page ?? pattern ?? keys;
  const draft = useAsync(
    () => (page ? paletteFromPage(page) : pattern ? paletteFromPattern(pattern) : keys ? paletteFromKeys(keys.split(',').filter(Boolean)) : Promise.resolve(null)),
    [page, pattern, keys],
  );
  return (
    <>
      <PageHead back={{ href: '/palettes', label: 'Palettes' }} eyebrow={page ? 'From a planned page' : pattern ? 'From a pattern' : keys ? 'From my stash' : 'New palette'} title="Brew a palette" />
      <main className="wrap !max-w-[1280px]">
        {from && draft.loading ? <Loading what={page ? "the page's colors" : pattern ? "the pattern's colors" : 'your markers'} /> : from && draft.error ? <ErrorNote error={draft.error} /> : (
          <PaletteEditor
            key={from ?? 'new'}
            startMode={from ? 'codes' : mode === 'manual' ? 'pick' : mode === 'stash' ? 'stash' : mode === 'gen' ? 'gen' : 'shot'}
            startImage={img ? { path: img, name: q.get('name') ?? undefined } : null}
            startGen={startGen}
            startDraft={draft.data}
          />
        )}
      </main>
    </>
  );
}

export default function NewPalettePage() {
  return <Suspense><NewPalette /></Suspense>;
}
