-- =====================================================================
-- Color Grimoire — update 019: Templates print sheet — run once; safe to re-run
--   • the print sheet in the Templates tab: which cards are on it, where they sit,
--     and the template settings (shapes, print mode, font, paper)
--   • one per person, saved with the account so it follows you across devices
--   • cards only point at palettes and page plans (nothing is copied), so the
--     whole sheet is one small JSON value
-- =====================================================================
create table if not exists public.print_sheets (
  user_id    uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  data       jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
drop trigger if exists print_sheets_touch on public.print_sheets;
create trigger print_sheets_touch before update on public.print_sheets
  for each row execute function public.touch_updated_at();

alter table public.print_sheets enable row level security;
drop policy if exists "print_sheets owner" on public.print_sheets;
create policy "print_sheets owner" on public.print_sheets for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- refresh the API's schema cache so the app sees the changes right away
notify pgrst, 'reload schema';
