-- =====================================================================
-- Color Grimoire — update 017: colors used, by section — run once; safe to re-run
--   • on a planned page, named sections ("Wood", "Quilt", "Skin"…) that each list
--     the markers used for that object or area, shown as swatch chips with codes
--   • colors are kept in order inside each section as [{hex, code, name, line}]
--   • friends can see the sections of a page you share, like its pins
-- =====================================================================
create table if not exists public.page_sections (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id  uuid not null references public.projects(id) on delete cascade,
  name        text not null,
  colors      jsonb not null default '[]'::jsonb,
  sort_order  int not null default 0,
  created_at  timestamptz not null default now()
);
create index if not exists page_sections_project_idx on public.page_sections(project_id, sort_order, created_at);
alter table public.page_sections enable row level security;

drop policy if exists "page_sections owner" on public.page_sections;
create policy "page_sections owner" on public.page_sections for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and exists (select 1 from public.projects p where p.id = project_id and p.user_id = auth.uid()));

drop policy if exists "page_sections shared read" on public.page_sections;
create policy "page_sections shared read" on public.page_sections for select to authenticated
  using (exists (select 1 from public.projects p where p.id = project_id and p.shared));

-- refresh the API's schema cache so the app sees the changes right away
notify pgrst, 'reload schema';
