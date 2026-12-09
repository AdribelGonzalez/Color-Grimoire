'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Palette, Sparkles, MapPin, BookOpen, Menu, Home, Blend, Shapes, Paintbrush, Printer, Lightbulb } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { applyTheme, currentPref, type ThemePref } from '@/lib/theme';

// Patterns, Templates, Blends and Sessions sit in the side rail on wide screens; the phone's bottom bar has no room for
// them, so there they're reached from More (and Sessions from Home too). On the phone, More shows as the
// current tab while they're open.
const LIB = (p: string) => p.startsWith('/templates') || p.startsWith('/blends') || p.startsWith('/sessions') || p.startsWith('/patterns');
// short: the label on the phone's bottom bar, when the full one doesn't fit
const TABS: { href: string; label: string; short?: string; icon: typeof Home; match?: (p: string, wide: boolean) => boolean; wideOnly?: boolean }[] = [
  { href: '/', label: 'Home', icon: Home, match: (p: string) => p === '/' },
  { href: '/stash', label: 'Stash', icon: Sparkles, match: (p: string) => p.startsWith('/stash') || p.startsWith('/catalog') },
  { href: '/palettes', label: 'Palettes', icon: Palette },
  { href: '/planner', label: 'Planner', icon: MapPin, match: (p: string) => p.startsWith('/planner') || p.startsWith('/finished') },
  { href: '/books', label: 'Books', icon: BookOpen },
  { href: '/inspiration', label: 'Inspiration', short: 'Inspo', icon: Lightbulb, match: (p: string) => p.startsWith('/inspiration') || p.startsWith('/share') },
  { href: '/patterns', label: 'Patterns', icon: Shapes, wideOnly: true },
  { href: '/blends', label: 'Blends', icon: Blend, wideOnly: true },
  { href: '/sessions', label: 'Sessions', icon: Paintbrush, wideOnly: true },
  { href: '/templates', label: 'Templates', icon: Printer, wideOnly: true },
  { href: '/more', label: 'More', icon: Menu, match: (p: string, wide: boolean) => p.startsWith('/more') || p.startsWith('/shared') || p.startsWith('/paper') || p.startsWith('/tags') || (!wide && LIB(p)) },
];

export function AppNav() {
  const path = usePathname();
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const mq = matchMedia('(min-width: 900px)');
    const fn = () => setWide(mq.matches);
    fn();
    mq.addEventListener('change', fn);
    return () => mq.removeEventListener('change', fn);
  }, []);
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
      {TABS.map(({ href, label, short, icon: Icon, match, wideOnly }) => {
        const active = match ? match(path, wide) : path.startsWith(href);
        return (
          <Link key={href} href={href} className={wideOnly ? 'tab wide-only' : 'tab'} aria-current={active ? 'page' : undefined}>
            <Icon size={24} strokeWidth={2.4} />
            <span>{wide || !short ? label : short}</span>
          </Link>
        );
      })}
    </nav>
  );
}
