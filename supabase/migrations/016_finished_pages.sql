-- =====================================================================
-- Color Grimoire — update 016: Finished pages gallery — run once; safe to re-run
--   • photos of pages you finished coloring (Planner → Finished pages)
--   • one can belong to a planned page (and its book), or stand alone
--     (a piece you colored outside the app, a gift, a sketchbook page…)
--   • finished photos already saved on planned pages are copied in, so nothing is lost
-- =====================================================================
create table if not exists public.finished_pieces (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  image_path   text not null,
  thumb_path   text,
  title        text,
  note         text,
  colors       text[] not null default '{}',
  project_id   uuid references public.projects(id) on delete set null,
  book_id      uuid references public.books(id) on delete set null,
  finished_on  date not null default current_date,
  created_at   timestamptz not null default now()
);
create index if not exists finished_pieces_user_idx on public.finished_pieces(user_id, finished_on desc, created_at desc);
create index if not exists finished_pieces_project_idx on public.finished_pieces(project_id) where project_id is not null;
alter table public.finished_pieces enable row level security;
drop policy if exists "finished owner" on public.finished_pieces;
create policy "finished owner" on public.finished_pieces for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- bring in finished photos already attached to planned pages
insert into public.finished_pieces (user_id, image_path, title, project_id, book_id, finished_on, created_at)
select p.user_id, p.finished_image_path, p.title, p.id, p.book_id, coalesce(p.updated_at, now())::date, coalesce(p.updated_at, now())
  from public.projects p
 where p.finished_image_path is not null
   and not exists (select 1 from public.finished_pieces f where f.image_path = p.finished_image_path);

-- refresh the API's schema cache so the app sees the changes right away
notify pgrst, 'reload schema';
