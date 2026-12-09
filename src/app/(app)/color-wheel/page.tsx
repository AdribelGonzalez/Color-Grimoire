'use client';
import { ColorWheelGuide } from '@/components/ColorWheelGuide';
import { PageHead } from '@/components/ui';

export default function ColorWheelPage() {
  return (
    <>
      <PageHead eyebrow="Color theory cheat sheet" title="Color wheel" lede="What primary, tertiary or complementary mean, what each harmony is for, and how to build a palette." back={{ href: '/more', label: 'More' }} />
      <main className="wrap">
        <ColorWheelGuide />
      </main>
    </>
  );
}
