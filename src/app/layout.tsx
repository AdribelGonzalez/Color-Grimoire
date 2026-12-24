import type { Metadata, Viewport } from 'next';
import './globals.css';
import { ToastProvider } from '@/components/ui';
import { ServiceWorker } from '@/components/ServiceWorker';

export const metadata: Metadata = {
  title: 'Color Grimoire',
  description: 'Your cozy coloring stash, palettes, page plans and paper lab, synced across devices.',
  applicationName: 'Color Grimoire',
  appleWebApp: { capable: true, title: 'Grimoire', statusBarStyle: 'default' },
  icons: {
    icon: [{ url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
    apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180' }],
  },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#d8ceff' },
    { media: '(prefers-color-scheme: dark)', color: '#2c2242' },
  ],
};

// Applies the saved theme before first paint so there's no flash: day/night, and a saved color theme's colors
// (cg-look, written by lib/themes) on top.
const themeScript = `try{var d=document.documentElement;var t=localStorage.getItem('cg-theme')||'system';var n=t==='system'?(matchMedia('(prefers-color-scheme: dark)').matches?'night':'day'):t;var L=JSON.parse(localStorage.getItem('cg-look')||'null');if(L&&L.props){n=L.base==='night'?'night':'day';for(var k in L.props)if(k.indexOf('--')===0)d.style.setProperty(k,L.props[k]);}d.dataset.theme=n;}catch(e){document.documentElement.dataset.theme='day'}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Gaegu:wght@400;700&family=Mali:wght@400;500;600;700&family=Fredoka:wght@500;600&family=Quicksand:wght@500;600;700&family=Instrument+Serif:ital@0;1&family=Cormorant+Garamond:ital,wght@0,700;1,600&display=swap" />
        <style>{`:root{--font-gaegu:"Gaegu";--font-mali:"Mali"}`}</style>
      </head>
      <body>
        <ToastProvider>{children}</ToastProvider>
        <ServiceWorker />
      </body>
    </html>
  );
}
