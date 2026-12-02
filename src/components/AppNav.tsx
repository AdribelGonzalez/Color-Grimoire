'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { Palette, Sparkles, MapPin, BookOpen, Menu, Home, Printer } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { applyTheme, currentPref, type ThemePref } from '@/lib/theme';

const TABS = [
  { href: '/', label: 'Home', icon: Home, match: (p: string) => p === '/' },
  { href: '/stash', label: 'Stash', icon: Sparkles, match: (p: string) => p.startsWith('/stash') || p.startsWith('/catalog') },
  { href: '/palettes', label: 'Palettes', icon: Palette },
  { href: '/planner', label: 'Planner', icon: MapPin, match: (p: string) => p.startsWith('/planner') || p.startsWith('/finished') },
  { href: '/books', label: 'Books', icon: BookOpen },
  { href: '/templates', label: 'Templates', icon: Printer },
  { href: '/more', label: 'More', icon: Menu, match: (p: string) => p.startsWith('/more') || p.startsWith('/paper') || p.startsWith('/tags') },
];

export function AppNav() {
  const path = usePathname();
  // count in-app page changes so Back buttons know whether there's a previous view
  useEffect(() => {
    try { sessionStorage.setItem('cg-depth', String(+(sessionStorage.getItem('cg-depth') || 0) + 1)); } catch {}
  }, [path]);
  // Pull the theme saved on my account so it follows me across devices.
  useEffect(() => {
    supabase()
      .from('profiles')
      .select('theme')
      .maybeSingle()
      .then(({ data }) => {
        const t = data?.theme as ThemePref | undefined;
        if (t && t !== currentPref()) applyTheme(t);
      });
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const fn = () => currentPref() === 'system' && applyTheme('system');
    mq.addEventListener('change', fn);
    return () => mq.removeEventListener('change', fn);
  }, []);
  return (
    <nav className="tabbar" aria-label="Main">
      {TABS.map(({ href, label, icon: Icon, match }) => {
        const active = match ? match(path) : path.startsWith(href);
        return (
          <Link key={href} href={href} className="tab" aria-current={active ? 'page' : undefined}>
            <Icon size={24} strokeWidth={2.4} />
            <span>{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
