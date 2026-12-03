-- =====================================================================
-- Color Grimoire — update 026: my own color for each swatch — run once; safe to re-run
--   • each person keeps their own hex for a catalog color (screens differ),
--     set from More > Color matching
--   • it wins over the shared "on paper" color and the chart color, only for you
-- =====================================================================
create table if not exists public.my_color_hex (
  user_id          uuid not null default auth.uid() references auth.users(id) on delete cascade,
  catalog_color_id uuid not null references public.catalog_colors(id) on delete cascade,
  hex              text not null check (hex ~* '^#[0-9a-f]{6}$'),
  updated_at       timestamptz not null default now(),
  primary key (user_id, catalog_color_id)
);

alter table public.my_color_hex enable row level security;
drop policy if exists "my_color_hex owner" on public.my_color_hex;
create policy "my_color_hex owner" on public.my_color_hex for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- refresh the API's schema cache so the app sees the changes right away
notify pgrst, 'reload schema';
