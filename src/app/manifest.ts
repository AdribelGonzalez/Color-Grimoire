import type { MetadataRoute } from 'next';
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Color Grimoire',
    short_name: 'Grimoire',
    description: 'Cozy coloring stash, palettes, page plans and paper lab.',
    start_url: '/',
    display: 'standalone',
    orientation: 'any',
    background_color: '#f1ecff',
    theme_color: '#d8ceff',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
