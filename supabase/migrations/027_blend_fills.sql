-- =====================================================================
-- Color Grimoire — update 027: blends in the page planner — run once; safe to re-run
--   • a pin (or fill) can be a blend from the Blends library instead of one marker
--   • the pin keeps a copy of the blend: its name, its colors light to dark
--     ({key, code, hex, name}), which of them this area uses, and which way the
--     gradient runs across the area
--   • a copy, not a link, so a shared page and the print view show it as planned
-- =====================================================================
alter table public.project_pins add column if not exists blend jsonb;

-- refresh the API's schema cache so the app sees the changes right away
notify pgrst, 'reload schema';
