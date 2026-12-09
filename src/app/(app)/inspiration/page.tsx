'use client';
// My inspiration library: screenshots and links I want to try (finished pages, tutorials, effects, palettes…),
// linkable to planned pages, blends, patterns and palettes. Its own tab (it used to sit inside the Planner).
import { useState } from 'react';
import { InspirationBoard } from '@/components/InspirationBoard';
import { PageHead } from '@/components/ui';

export default function InspirationPage() {
  const [count, setCount] = useState<number | null>(null);
  return (
    <>
      <PageHead eyebrow={count ? `Your library · ${count}` : 'Your library'} title="Inspiration" />
      <main className="wrap"><InspirationBoard onCount={setCount} /></main>
    </>
  );
}
