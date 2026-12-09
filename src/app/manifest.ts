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
    // Android's Share menu: pictures and links shared from other apps (Pinterest, Gallery, YouTube…) land on
    // /share/in; the service worker (public/sw.js) keeps them on the phone and opens /share to save them.
    share_target: {
      action: '/share/in',
      method: 'POST',
      enctype: 'multipart/form-data',
      params: { title: 'title', text: 'text', url: 'url', files: [{ name: 'images', accept: ['image/*'] }] },
    },
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
