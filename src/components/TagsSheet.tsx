'use client';
// Small sheet to tag one thing (a planned page, a book page…). Same tags as colors and palettes.
import { useEffect, useState } from 'react';
import { Tag } from 'lucide-react';
import { setTags, tagSuggestions } from '@/lib/tags';
import { supabase } from '@/lib/supabase';
import { Sheet, useAsync, useToast } from './ui';
import { TagInput } from './TagInput';

export function TagsSheet({ table, id, initial, title = 'Tags', onClose, onSaved }: {
  table: 'projects' | 'book_pages' | 'inspirations'; id: string; initial?: string[]; title?: string; onClose: () => void; onSaved: (tags: string[]) => void;
}) {
  const toast = useToast();
  const [tags, setT] = useState<string[] | null>(initial ?? null);
  useEffect(() => {
    if (initial) return;
    supabase().from(table).select('tags').eq('id', id).maybeSingle().then(({ data, error }) => {
      if (error) toast('Tags need update 015 (run it in Supabase)'); else setT((data as { tags?: string[] } | null)?.tags ?? []);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table, id]);
  const sugg = useAsync(() => tagSuggestions());
  const [busy, setBusy] = useState(false);
  return (
    <Sheet title={title} onClose={onClose}>
      <div className="grid gap-3">
        <p className="sub text-sm">Tag it like your colors and palettes (“coastal”, “cozy”, “glow”…). Every tag gathers everything in <b>More → Tags</b>.</p>
        {tags && <TagInput value={tags} onChange={setT} suggestions={sugg.data ?? []} />}
        <button className="btn primary justify-self-start" disabled={busy || !tags} onClick={async () => {
          if (!tags) return;
          setBusy(true);
          try { await setTags(table, id, tags); toast('Tags saved'); onSaved(tags); } catch (e) { toast(e instanceof Error ? e.message : 'Could not save'); setBusy(false); }
        }}>Save</button>
      </div>
    </Sheet>
  );
}

export function TagsButton({ tags, onClick, label = true }: { tags: string[]; onClick: () => void; label?: boolean }) {
  return (
    <button className="btn" onClick={onClick}>
      <Tag size={16} /> {label ? (tags.length ? tags.map((t) => `#${t}`).join(' ') : 'Tags') : null}
    </button>
  );
}
