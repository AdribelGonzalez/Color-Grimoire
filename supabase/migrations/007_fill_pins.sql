-- =====================================================================
-- Color Grimoire — update 007: "fill" pins (paint-bucket fill in the planner)
-- Run once in Supabase → SQL Editor (safe to re-run).
-- A fill pin floods the white area under it with the marker's color; the area
-- itself is recomputed from the line art on the device, so only the pin is stored.
-- =====================================================================
alter table public.project_pins add column if not exists fill boolean not null default false;

-- refresh the API's schema cache so the app sees the changes right away
notify pgrst, 'reload schema';
