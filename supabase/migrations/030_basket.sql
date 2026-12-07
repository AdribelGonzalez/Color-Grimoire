-- =====================================================================
-- Color Grimoire — update 030: the basket — run once; safe to re-run
--   • one basket per person, floating on every screen: pages, inspiration,
--     palettes, blends and patterns I gather to print or to color with
--   • it only points at those things (nothing is copied)
--   • until this update is run, the app keeps the basket on the device
-- =====================================================================
create table if not exists public.baskets (
  user_id     uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  items       jsonb not null default '[]'::jsonb,  -- [{t: 'page'|'insp'|'palette'|'blend'|'pattern', id, name, img, n}]
  updated_at  timestamptz not null default now()
);

alter table public.baskets enable row level security;
drop policy if exists "baskets owner" on public.baskets;
create policy "baskets owner" on public.baskets for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

notify pgrst, 'reload schema';
