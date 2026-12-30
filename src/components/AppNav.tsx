'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Menu } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { applyTheme, currentPref, type ThemePref } from '@/lib/theme';
import { activeTab, NAV_TABS, openTabs, pinsFromAccount, tabById, usePins } from '@/lib/navTabs';
import { checkCompanion, useHasCompanion } from '@/lib/companion';
import { lookFromAccount } from '@/lib/themes';

// The phone's bottom bar shows the tabs I pinned (More → Edit tabs), in my order, with More last. On a wide screen
// the side rail shows them first, then fills in the other tabs, as many as fit, and More holds the rest. A page
// whose tab isn't on the bar shows More as the current tab.
export function AppNav() {
  const path = usePathname();
  const pins = usePins();
  const companion = useHasCompanion();
  const [wide, setWide] = useState(false);
  const nav = useRef<HTMLElement>(null);
  // how many tabs fit in the side rail above More
  const [room, setRoom] = useState(NAV_TABS.length);
  useEffect(() => {
    const mq = matchMedia('(min-width: 900px)');
    const fn = () => setWide(mq.matches);
    fn();
    mq.addEventListener('change', fn);
    return () => mq.removeEventListener('change', fn);
  }, []);
  useLayoutEffect(() => {
    const el = nav.current;
    if (!wide || !el) return;
    const fit = () => {
      const more = el.querySelector<HTMLElement>('.tab-more');
      if (!more) return;
      const cs = getComputedStyle(el);
      const gap = parseFloat(cs.rowGap) || 6;
      const h = el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      setRoom(Math.max(0, Math.floor((h + gap) / (more.offsetHeight + gap)) - 1));
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [wide]);
  // count in-app page changes so Back buttons know whether there's a previous view
  useEffect(() => {
    try { sessionStorage.setItem('cg-depth', String(+(sessionStorage.getItem('cg-depth') || 0) + 1)); } catch {}
  }, [path]);
  // Pull the theme, color theme and tabs saved on my account so they follow me across devices.
  useEffect(() => {
    supabase().auth.getSession().then(async ({ data: s }) => {
      const me = s.session?.user.id;
      if (!me) return;
      // my own row: my friend's profile is readable too (for her name)
      const { data } = await supabase().from('profiles').select('*').eq('id', me).maybeSingle();
      const t = data?.theme as ThemePref | undefined;
      if (t && t !== currentPref()) applyTheme(t);
      pinsFromAccount(data?.tabs);
      checkCompanion().catch(() => {});
      lookFromAccount(data ? data.look : undefined).catch(() => {});
    });
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const fn = () => currentPref() === 'system' && applyTheme('system');
    mq.addEventListener('change', fn);
    return () => mq.removeEventListener('change', fn);
  }, []);

  const pinned = pins.flatMap((id) => tabById(id) ?? []);
  const shown = wide ? [...pinned, ...openTabs(companion).filter((t) => !pins.includes(t.id)).slice(0, Math.max(0, room - pinned.length))] : pinned;
  const on = activeTab(path, shown);
  return (
    <nav className="tabbar" aria-label="Main" ref={nav}>
      {shown.map(({ id, href, label, bar, short, icon: Icon }) => (
        <Link key={id} href={href} className="tab" aria-current={on === id ? 'page' : undefined}>
          <Icon size={24} strokeWidth={2.4} />
          <span>{wide ? bar ?? label : short ?? bar ?? label}</span>
        </Link>
      ))}
      <Link href="/more" className="tab tab-more" aria-current={on === null ? 'page' : undefined}>
        <Menu size={24} strokeWidth={2.4} />
        <span>More</span>
      </Link>
    </nav>
  );
}
