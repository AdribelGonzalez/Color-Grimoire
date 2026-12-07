-- 031: temperature (warm / cool / neutral) and undertone per color, shared like the chart color.
-- Empty = the app's guess from the color's chart group (e.g. "Dusty Purple Blues").
alter table public.catalog_colors
  add column if not exists temperature text check (temperature in ('warm', 'cool', 'neutral')),
  add column if not exists undertone text check (undertone in ('yellow', 'red', 'violet', 'blue', 'green', 'grey'));
notify pgrst, 'reload schema';
