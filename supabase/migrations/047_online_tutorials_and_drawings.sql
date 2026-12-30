-- =====================================================================
-- Color Grimoire — update 047: tutorials from the web, and practice drawings — run once; safe to re-run
--   • a tutorial can now be one I found online (a video, a pin, a post): it keeps its link and
--     a picture (the video's thumbnail or my screenshot), and needs no practice drawing of its own
--   • every tutorial can choose the drawing its worksheet prints with: its own, one from another
--     tutorial, one of my practice drawings, an empty box to draw in, or none
--   • practice drawings: blank drawings from my practice workbooks (and ones I upload), to pick
--     for a worksheet. They are scans of books I own, so they are only mine (not shared)
--   • with my import key, Claude can save practice drawings straight into my library
--   • the tutorials I already have are not changed
-- =====================================================================
alter table public.tutorials add column if not exists online  boolean not null default false;   -- found on the web, not in one of my tutorial books
alter table public.tutorials add column if not exists link    text;                             -- where to watch or read it
alter table public.tutorials add column if not exists drawing text;                             -- the worksheet's drawing: null = its own, 'box', 'none', 't:<tutorial id>', 'd:<drawing id>'
alter table public.tutorials alter column drawing_path drop not null;                            -- an online tutorial has no practice drawing of its own

create table if not exists public.drawings (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  key         text not null,                      -- 'anna-rose-coloring-practice-the-basics/29-b': the book and the drawing's place in it; 'mine/<id>' for one I uploaded
  name        text not null,
  book        text not null,                      -- the workbook's title, or 'My drawings'
  artist      text,
  section     text,                               -- what it is good for: 'Glass, metal & wood', 'People'…
  page        int,
  position    int not null default 0,
  path        text not null,                      -- the picture
  w           int not null default 0,
  h           int not null default 0,
  tags        text[] not null default '{}',
  created_at  timestamptz not null default now(),
  unique (user_id, key)
);
create index if not exists drawings_user_idx on public.drawings(user_id, position);

alter table public.drawings enable row level security;
drop policy if exists "drawings owner" on public.drawings;
create policy "drawings owner" on public.drawings for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.drawings to authenticated;

-- ---------------------------------------------------------------- with my import key
-- the practice drawings I already have (their keys), so their pictures aren't uploaded again
create or replace function public.import_drawings_have(p_key text) returns text[]
language sql security definer set search_path = public as $$
  select coalesce(array_agg(d.key), '{}') from drawings d where d.user_id = import_key_user(p_key);
$$;

-- save a practice drawing: {key, name, book, artist?, section?, page?, position?, tags?, path, px: [w, h]}
-- (its picture goes up first, into a slot from import_tutorial_slot)
create or replace function public.import_drawing(p_key text, p_drawing jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := import_key_user(p_key);
  d jsonb := p_drawing; v_path text := p_drawing->>'path'; new_id uuid;
begin
  if coalesce(d->>'key', '') = '' or coalesce(d->>'name', '') = '' or coalesce(d->>'book', '') = '' then
    raise exception 'A drawing needs a key, a name and a book';
  end if;
  if exists (select 1 from drawings where user_id = me and key = d->>'key') then
    return jsonb_build_object('skipped', true);
  end if;
  if v_path is null or v_path not like me || '/%' then raise exception 'That picture is not in your folder'; end if;
  if not exists (select 1 from storage.objects where bucket_id = 'grimoire' and name = v_path) then
    raise exception 'Upload the picture first';
  end if;
  insert into drawings (user_id, key, name, book, artist, section, page, position, path, w, h, tags)
  values (me, d->>'key', d->>'name', d->>'book', nullif(d->>'artist', ''), nullif(d->>'section', ''),
          (d->>'page')::int, coalesce((d->>'position')::int, 0), v_path,
          coalesce((d->'px'->>0)::int, 0), coalesce((d->'px'->>1)::int, 0),
          coalesce((select array_agg(x) from jsonb_array_elements_text(d->'tags') x), '{}'))
  returning id into new_id;
  delete from import_uploads where path = v_path;
  return jsonb_build_object('id', new_id);
end $$;

grant execute on function public.import_drawings_have(text) to anon, authenticated;
grant execute on function public.import_drawing(text, jsonb) to anon, authenticated;
notify pgrst, 'reload schema';
