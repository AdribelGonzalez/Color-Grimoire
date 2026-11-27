-- =====================================================================
-- Color Grimoire — update 011: favorite pages ("save for later") — run once; safe to re-run
-- A heart on any book page puts it on your Favorites list in the planner.
-- =====================================================================
alter table public.book_pages add column if not exists favorite boolean not null default false;
alter table public.book_pages add column if not exists favorited_at timestamptz;
create index if not exists book_pages_favorite_idx on public.book_pages(user_id) where favorite;

-- refresh the API's schema cache so the app sees the changes right away
notify pgrst, 'reload schema';
