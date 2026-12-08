-- =====================================================================
-- Color Grimoire — update 033: my own lines on a planned page — run once; safe to re-run
--   • lines drawn in the planner with the Pencil or the Pen: boundaries that split an
--     area of the page, so each part can be filled with its own color or blend
--   • kept on the page as a list of paths: points in % of the page, each with optional
--     curve handles ([{ id, closed, pts: [{ x, y, i: [dx, dy], o: [dx, dy] }] }])
--   • pages are already readable by the friends they're shared with, so shared pages
--     show the lines too; no new policies needed
-- =====================================================================
alter table public.projects add column if not exists lines jsonb;

-- refresh the API's schema cache so the app sees the changes right away
notify pgrst, 'reload schema';
