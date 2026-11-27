// Small round "sticker" with an icon for each medium, in the same ink-outline style as the flowers.
import { Blend, Brush, Droplet, Droplets, Feather, Highlighter, Paintbrush, PaintBucket, PenLine, PenTool, Pencil, PencilLine, Sparkles, type LucideIcon } from 'lucide-react';
import { mediumLabel } from '@/lib/data';

const ICONS: Record<string, { icon: LucideIcon; bg: string }> = {
  alcohol_marker: { icon: Highlighter, bg: '#cdbcff' },
  acrylic_marker: { icon: Paintbrush, bg: '#ffe2aa' },
  gel_pen: { icon: PenLine, bg: '#8ee3e0' },
  colored_pencil: { icon: Pencil, bg: '#b0c571' },
  pastel_pencil: { icon: Pencil, bg: '#f7c9a4' },
  gouache: { icon: Brush, bg: '#ff97b4' },
  watercolor: { icon: Droplet, bg: '#bfe0f2' },
  blender: { icon: Blend, bg: '#e8e2f5' },
  washable_marker: { icon: PencilLine, bg: '#ffd1de' },
  crayon: { icon: Feather, bg: '#ffe2aa' },
  ink: { icon: Droplets, bg: '#e7e7e9' },
  acrylic_paint: { icon: PaintBucket, bg: '#f7c9a4' },
  permanent_marker: { icon: PenTool, bg: '#cfd3d6' },
  other: { icon: Sparkles, bg: '#fffbf3' },
};

export function MediumIcon({ medium, size = 18, title = true }: { medium: string; size?: number; title?: boolean }) {
  const { icon: Icon, bg } = ICONS[medium] ?? ICONS.other;
  return (
    <span
      className="inline-grid shrink-0 place-items-center rounded-full"
      style={{ width: size, height: size, background: bg, border: '1.5px solid #2f2734', color: '#2f2734' }}
      title={title ? mediumLabel(medium) : undefined}
      aria-label={mediumLabel(medium)}
      role="img"
    >
      <Icon size={Math.round(size * 0.62)} strokeWidth={2.5} />
    </span>
  );
}
