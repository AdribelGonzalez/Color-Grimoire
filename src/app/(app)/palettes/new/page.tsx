'use client';
import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { PaletteEditor } from '@/components/PaletteEditor';
import { PageHead } from '@/components/ui';

function NewPalette() {
  const mode = useSearchParams().get('mode');
  return (
    <>
      <PageHead back={{ href: '/palettes', label: 'Palettes' }} eyebrow="New palette" title="Brew a palette" lede="Pull colors from a screenshot, pick supplies from your stash, or mix your own." />
      <main className="wrap !max-w-[1280px]">
        <PaletteEditor startMode={mode === 'manual' ? 'pick' : mode === 'stash' ? 'stash' : 'shot'} />
      </main>
    </>
  );
}

export default function NewPalettePage() {
  return <Suspense><NewPalette /></Suspense>;
}
