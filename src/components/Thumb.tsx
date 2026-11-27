'use client';
import { useEffect, useState } from 'react';
import { signedUrl } from '@/lib/supabase';

export function Thumb({ path, ratio = 'aspect-[4/5]' }: { path: string | null; ratio?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { signedUrl(path).then(setUrl); }, [path]);
  return (
    <div className={`${ratio} overflow-hidden rounded-2xl`} style={{ border: '2.5px solid var(--ink)', background: '#fff' }}>
      {url && <img src={url} alt="" loading="lazy" className="h-full w-full object-cover" />}
    </div>
  );
}
