-- =====================================================================
-- Color Grimoire — update 044: tutorials — run once; safe to re-run
--   • tutorials from my tutorial books (How to Color Cozy Things, How to Draw Patterns…):
--     each one keeps two pictures, the book's color steps (for the screen) and its blank
--     practice drawing (for the worksheet card on the print sheet)
--   • they show in Patterns > Tutorials, go on the print sheet as a worksheet card and
--     into a coloring session as steps, worksheet or both
--   • the pictures are scans of a book I own, so a tutorial is only mine (not shared)
--   • with my import key, Claude can save them straight into my library; a tutorial I
--     already have (same book and place in it) is skipped
-- =====================================================================
create table if not exists public.tutorials (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  key           text not null,                      -- 'bogiki-how-to-color-cozy-things/15-0': the book and the tutorial's place in it
  name          text not null,
  book          text not null,                      -- the book's title
  artist        text,
  book_id       uuid references public.books(id) on delete set null,   -- the book in Books, when it's there
  section       text,                               -- the book's own chapter (Nature, Surface texture…)
  page          int,                                -- the book's printed page number
  position      int not null default 0,             -- its order in the book
  swatches      int not null default 0,             -- how many numbered swatches its worksheet gets
  colors        jsonb not null default '[]'::jsonb, -- the book's color for each number, when it prints them: ["#f7d0db", …]
  my_colors     jsonb not null default '[]'::jsonb, -- my marker for each number: [{key, code, hex, name} or null]
  steps_path    text not null,                      -- the color steps picture
  steps_w       int not null default 0,
  steps_h       int not null default 0,
  drawing_path  text not null,                      -- the blank practice drawing
  drawing_w     int not null default 0,
  drawing_h     int not null default 0,
  tags          text[] not null default '{}',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (user_id, key)
);
create index if not exists tutorials_user_idx on public.tutorials(user_id, book, position);

drop trigger if exists tutorials_touch on public.tutorials;
create trigger tutorials_touch before update on public.tutorials
  for each row execute function public.touch_updated_at();

alter table public.tutorials enable row level security;
drop policy if exists "tutorials owner" on public.tutorials;
create policy "tutorials owner" on public.tutorials for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.tutorials to authenticated;

-- ---------------------------------------------------------------- with my import key
-- the tutorials I already have (their keys), so their pictures aren't uploaded again
create or replace function public.import_tutorials_have(p_key text) returns text[]
language sql security definer set search_path = public as $$
  select coalesce(array_agg(t.key), '{}') from tutorials t where t.user_id = import_key_user(p_key);
$$;

-- a one-time upload slot in my tutorials folder (used within 15 minutes, like page pictures)
create or replace function public.import_tutorial_slot(p_key text, p_ext text default 'jpg') returns text
language plpgsql security definer set search_path = public as $$
declare me uuid := import_key_user(p_key); p text;
begin
  if p_ext not in ('png', 'jpg', 'webp') then raise exception 'Use png, jpg or webp'; end if;
  p := me || '/tutorials/import-' || (extract(epoch from clock_timestamp()) * 1000)::bigint
       || '-' || encode(extensions.gen_random_bytes(3), 'hex') || '.' || p_ext;
  delete from import_uploads where expires_at < now();
  insert into import_uploads (path, user_id) values (p, me);
  return p;
end $$;

-- save a tutorial: {key, name, book, artist?, section?, page?, position?, swatches?, colors?: ["#hex"], tags?,
--                   steps_path, steps_px: [w, h], drawing_path, drawing_px: [w, h]}
create or replace function public.import_tutorial(p_key text, p_tutorial jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := import_key_user(p_key);
  t jsonb := p_tutorial; v_steps text := p_tutorial->>'steps_path'; v_draw text := p_tutorial->>'drawing_path';
  v_book uuid; new_id uuid;
begin
  if coalesce(t->>'key', '') = '' or coalesce(t->>'name', '') = '' or coalesce(t->>'book', '') = '' then
    raise exception 'A tutorial needs a key, a name and a book';
  end if;
  if exists (select 1 from tutorials where user_id = me and key = t->>'key') then
    return jsonb_build_object('skipped', true);
  end if;
  if v_steps is null or v_draw is null or v_steps not like me || '/%' or v_draw not like me || '/%' then
    raise exception 'Those pictures are not in your folder';
  end if;
  if not exists (select 1 from storage.objects where bucket_id = 'grimoire' and name = v_steps)
     or not exists (select 1 from storage.objects where bucket_id = 'grimoire' and name = v_draw) then
    raise exception 'Upload the pictures first';
  end if;

  -- the same book in Books, if it's there (my own copy first)
  select b.id into v_book
  from books b left join my_books mb on mb.book_id = b.id and mb.user_id = me
  where lower(b.title) = lower(t->>'book') and (coalesce(t->>'artist', '') = '' or lower(coalesce(b.artist, '')) = lower(t->>'artist'))
  order by (mb.id is null)
  limit 1;

  insert into tutorials (user_id, key, name, book, artist, book_id, section, page, position, swatches, colors,
                         steps_path, steps_w, steps_h, drawing_path, drawing_w, drawing_h, tags)
  values (me, t->>'key', t->>'name', t->>'book', nullif(t->>'artist', ''), v_book, nullif(t->>'section', ''),
          (t->>'page')::int, coalesce((t->>'position')::int, 0), coalesce((t->>'swatches')::int, 0),
          coalesce(t->'colors', '[]'::jsonb),
          v_steps, coalesce((t->'steps_px'->>0)::int, 0), coalesce((t->'steps_px'->>1)::int, 0),
          v_draw, coalesce((t->'drawing_px'->>0)::int, 0), coalesce((t->'drawing_px'->>1)::int, 0),
          coalesce((select array_agg(x) from jsonb_array_elements_text(t->'tags') x), '{}'))
  returning id into new_id;
  delete from import_uploads where path in (v_steps, v_draw);
  return jsonb_build_object('id', new_id);
end $$;

grant execute on function public.import_tutorials_have(text) to anon, authenticated;
grant execute on function public.import_tutorial_slot(text, text) to anon, authenticated;
grant execute on function public.import_tutorial(text, jsonb) to anon, authenticated;
notify pgrst, 'reload schema';
