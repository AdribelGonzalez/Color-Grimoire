-- =====================================================================
-- Color Grimoire — update 008: more supply types (run once; safe to re-run)
-- Adds: washable marker, crayon, ink, acrylic paint, permanent marker.
-- =====================================================================
alter table public.product_lines drop constraint if exists product_lines_medium_check;
alter table public.product_lines add constraint product_lines_medium_check check (medium in
  ('alcohol_marker','acrylic_marker','gel_pen','colored_pencil','pastel_pencil','gouache','watercolor','blender',
   'washable_marker','crayon','ink','acrylic_paint','permanent_marker','other'));

-- refresh the API's schema cache so the app sees the changes right away
notify pgrst, 'reload schema';
