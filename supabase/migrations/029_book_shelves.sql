-- =====================================================================
-- Color Grimoire — update 029: bookshelves (my own book collections) — run once; safe to re-run
--   • each shelf has a name and the books on it, in shelf order
--   • a book can sit on any number of shelves
-- =====================================================================
create table if not exists public.book_shelves (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name        text not null,
  book_ids    uuid[] not null default '{}',
  sort_order  int not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists book_shelves_user_idx on public.book_shelves(user_id, sort_order);

drop trigger if exists book_shelves_touch on public.book_shelves;
create trigger book_shelves_touch before update on public.book_shelves
  for each row execute function public.touch_updated_at();

alter table public.book_shelves enable row level security;
drop policy if exists "book_shelves owner" on public.book_shelves;
create policy "book_shelves owner" on public.book_shelves for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- refresh the API's schema cache so the app sees the changes right away
notify pgrst, 'reload schema';
