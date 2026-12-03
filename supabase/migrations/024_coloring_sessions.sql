-- =====================================================================
-- Color Grimoire — update 024: coloring sessions — run once; safe to re-run
--   • a session is a companion board to keep open while coloring: the page
--     palette, inspiration photos, palette cards, blend cards and pattern cards,
--     all in one place
--   • it only points at those things (nothing is copied), so editing a palette,
--     blend or pattern changes it in the session too
--   • until this update is run, the app keeps sessions on the device; the next
--     time it opens after the update, it moves them into your account
-- =====================================================================
create table if not exists public.coloring_sessions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name        text not null,
  project_id  uuid references public.projects(id) on delete set null, -- the page being colored
  items       jsonb not null default '[]'::jsonb,  -- [{t: 'page'|'insp'|'palette'|'blend'|'pattern', id}]
  prefs       jsonb not null default '{}'::jsonb,  -- {mode: how cards show, set: the marker set I'm coloring with}
  notes       text,
  opened_at   timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists coloring_sessions_user_idx on public.coloring_sessions(user_id, updated_at desc);

drop trigger if exists coloring_sessions_touch on public.coloring_sessions;
create trigger coloring_sessions_touch before update on public.coloring_sessions
  for each row execute function public.touch_updated_at();

alter table public.coloring_sessions enable row level security;
drop policy if exists "coloring_sessions owner" on public.coloring_sessions;
create policy "coloring_sessions owner" on public.coloring_sessions for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- refresh the API's schema cache so the app sees the changes right away
notify pgrst, 'reload schema';
