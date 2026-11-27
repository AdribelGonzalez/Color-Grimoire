-- =====================================================================
-- Color Grimoire — update 014: inspiration on planned pages + "continue" on Home — safe to re-run
--   • an inspiration screenshot can belong to a planned page (project)
--   • your friend sees a shared page's inspiration too
--   • projects remember when you last opened them (Home → "Pick up where you left off")
-- =====================================================================
alter table public.inspirations add column if not exists project_id uuid references public.projects(id) on delete set null;
create index if not exists inspirations_project_idx on public.inspirations(project_id) where project_id is not null;

alter table public.projects add column if not exists opened_at timestamptz;

-- shared pages: their inspiration rows + images are readable
drop policy if exists "inspirations shared read" on public.inspirations;
create policy "inspirations shared read" on public.inspirations for select to authenticated
  using (exists (select 1 from public.projects p where p.id = inspirations.project_id and p.shared));

drop policy if exists "grimoire read shared inspiration" on storage.objects;
create policy "grimoire read shared inspiration" on storage.objects for select to authenticated
  using (bucket_id = 'grimoire' and exists (
    select 1 from public.inspirations i join public.projects p on p.id = i.project_id
     where p.shared and (i.image_path = storage.objects.name or i.thumb_path = storage.objects.name)));

-- refresh the API's schema cache so the app sees the changes right away
notify pgrst, 'reload schema';
