-- =====================================================================
-- Color Grimoire — update 036: my tabs and themes — run once; safe to re-run
--   • each of us picks which tabs stay on the bottom bar (More → Edit tabs),
--     kept on the account so the phone and the computer match
--   • saved color themes (More → Theme): make your own, tweak them, and share
--     them with your friend, who can use them or copy them to tweak
--   • the theme I'm using is kept on the account too, so it follows me
--   • until this is run: tabs and the built-in themes work, kept on each device;
--     saving your own themes needs it
-- =====================================================================
alter table public.profiles add column if not exists tabs text[];
alter table public.profiles add column if not exists look text;

create table if not exists public.themes (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name        text not null default 'My theme',
  base        text not null default 'day' check (base in ('day', 'night')),
  colors      jsonb not null default '{}'::jsonb,
  pattern     text not null default 'dots' check (pattern in ('dots', 'plain')),
  shared      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

alter table public.themes enable row level security;
drop policy if exists "themes owner" on public.themes;
create policy "themes owner" on public.themes for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "themes shared read" on public.themes;
create policy "themes shared read" on public.themes for select to authenticated using (shared);

notify pgrst, 'reload schema';
