'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { loadPalette } from '@/lib/palettes';
import { PaletteEditor } from '@/components/PaletteEditor';
import { ErrorNote, Loading, PageHead, useAsync } from '@/components/ui';

export default function EditPalettePage() {
  const { id } = useParams<{ id: string }>();
  const { data, error, loading } = useAsync(() => loadPalette(id), [id]);
  return (
    <>
      <PageHead back={{ href: `/palettes/${id}` }} eyebrow="Edit palette" title={data?.name ?? 'Palette'} />
      <main className="wrap !max-w-[1280px]">
        {loading && !data && <Loading what="this palette" />}
        {error && <ErrorNote error={error} />}
        {data && <PaletteEditor initial={data} startMode="stash" />}
      </main>
    </>
  );
}
