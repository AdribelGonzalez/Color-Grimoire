-- =====================================================================
-- Color Grimoire — update 020: Blends and Patterns libraries — run once; safe to re-run
--   • blends: blends you make (2 to 12 spots, light to dark; an empty spot is a
--     shade you add by hand), or a palette's color family you saved
--   • patterns: a picture of a pattern (cropped to a square, saved small in your
--     own storage folder like the Inspiration board) or one made in the app
--     (dots, stripes, gingham, your shapes…)
--   • each color keeps its marker (code, name, hex and which stash color it is),
--     so a card on the print sheet changes when you edit the blend or pattern
--   • a picture also keeps the colors found in it, so it can be matched again
--     to a different marker set later
-- =====================================================================
create table if not exists public.blends (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name          text not null,
  source        text not null default 'made' check (source in ('made', 'palette')),
  palette_id    uuid references public.palettes(id) on delete set null,
  palette_name  text,                               -- the palette a saved family came from
  colors        jsonb not null default '[]'::jsonb, -- [{key, code, hex, name} or null (an empty spot)]
  card_label    text,                               -- what the card says at the bottom (a palette, or one marker set)
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists blends_user_idx on public.blends(user_id, updated_at desc);

create table if not exists public.patterns (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name          text not null,
  source        text not null default 'made' check (source in ('drew', 'online', 'book', 'other', 'made')),
  link          text,                               -- where it's from: a link, or a book and page
  tags          text[] not null default '{}',
  image_path    text,                               -- the cropped picture (pictures only)
  found         jsonb not null default '[]'::jsonb, -- colors found in the picture: [{hex, share}]
  colors        jsonb not null default '[]'::jsonb, -- its colors as markers: [{key, code, hex, name}]
  spec          jsonb,                              -- a made pattern: motif, layout, size, space, turn, colors
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists patterns_user_idx on public.patterns(user_id, updated_at desc);

drop trigger if exists blends_touch on public.blends;
create trigger blends_touch before update on public.blends
  for each row execute function public.touch_updated_at();
drop trigger if exists patterns_touch on public.patterns;
create trigger patterns_touch before update on public.patterns
  for each row execute function public.touch_updated_at();

alter table public.blends enable row level security;
alter table public.patterns enable row level security;
drop policy if exists "blends owner" on public.blends;
create policy "blends owner" on public.blends for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "patterns owner" on public.patterns;
create policy "patterns owner" on public.patterns for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- refresh the API's schema cache so the app sees the changes right away
notify pgrst, 'reload schema';
