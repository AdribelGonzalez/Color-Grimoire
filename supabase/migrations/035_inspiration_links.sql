-- =====================================================================
-- Color Grimoire — update 035: link inspiration to several things — run once; safe to re-run
--   • one screenshot can be linked to any number of planned pages, blends,
--     patterns and palettes (before this: one planned page each)
--   • the page each screenshot already belongs to is copied in, so nothing moves
--   • what my friend can see follows the screenshot: if it's shared with them,
--     so are its links
--   • until this update is run, the app still links screenshots to one page
-- =====================================================================
create table if not exists public.inspiration_links (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid() references auth.users(id) on delete cascade,
  inspiration_id  uuid not null references public.inspirations(id) on delete cascade,
  kind            text not null check (kind in ('page', 'blend', 'pattern', 'palette')),
  target_id       uuid not null,
  created_at      timestamptz not null default now(),
  unique (inspiration_id, kind, target_id)
);
create index if not exists inspiration_links_target on public.inspiration_links (kind, target_id);

alter table public.inspiration_links enable row level security;
drop policy if exists "inspiration links read" on public.inspiration_links;
create policy "inspiration links read" on public.inspiration_links for select to authenticated
  using (exists (select 1 from public.inspirations i where i.id = inspiration_id));
drop policy if exists "inspiration links add" on public.inspiration_links;
create policy "inspiration links add" on public.inspiration_links for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.inspirations i where i.id = inspiration_id and i.user_id = auth.uid()));
drop policy if exists "inspiration links remove" on public.inspiration_links;
create policy "inspiration links remove" on public.inspiration_links for delete to authenticated
  using (user_id = auth.uid());

-- the page each screenshot was already on
insert into public.inspiration_links (user_id, inspiration_id, kind, target_id)
select user_id, id, 'page', project_id from public.inspirations where project_id is not null
on conflict (inspiration_id, kind, target_id) do nothing;

notify pgrst, 'reload schema';
