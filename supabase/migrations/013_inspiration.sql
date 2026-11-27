-- =====================================================================
-- Color Grimoire — update 013: inspiration board — run once; safe to re-run
-- Screenshots of finished pages you love (Planner → Inspiration). Images are stored
-- compressed (≈1400px) with a small preview (≈480px) for the grid.
-- =====================================================================
create table if not exists public.inspirations (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  image_path  text not null,
  thumb_path  text,
  note        text,
  source      text,                    -- where it's from (@artist, Pinterest, a book…)
  colors      text[] not null default '{}',   -- main colors, picked on upload
  book_id     uuid references public.books(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists inspirations_user_idx on public.inspirations(user_id, created_at desc);
alter table public.inspirations enable row level security;
drop policy if exists "inspirations owner" on public.inspirations;
create policy "inspirations owner" on public.inspirations for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- refresh the API's schema cache so the app sees the changes right away
notify pgrst, 'reload schema';
