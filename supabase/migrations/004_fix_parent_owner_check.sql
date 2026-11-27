-- =====================================================================
-- Color Grimoire — update 004: fixes "record new has no field project_id"
-- when saving palette colors. Run once in Supabase → SQL Editor (safe to re-run).
-- The old shared trigger function touched new.project_id even for palette
-- colors; each table now gets its own check.
-- =====================================================================

create or replace function public.check_pin_owner() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from projects where id = new.project_id and user_id = new.user_id) then
    raise exception 'project not owned';
  end if;
  return new;
end $$;

create or replace function public.check_palette_color_owner() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from palettes where id = new.palette_id and user_id = new.user_id) then
    raise exception 'palette not owned';
  end if;
  return new;
end $$;

drop trigger if exists pins_owner on public.project_pins;
create trigger pins_owner before insert or update on public.project_pins
  for each row execute function public.check_pin_owner();

drop trigger if exists palcolors_owner on public.palette_colors;
create trigger palcolors_owner before insert or update on public.palette_colors
  for each row execute function public.check_palette_color_owner();

drop function if exists public.check_parent_owner();

-- refresh the API's schema cache so the app sees the changes right away
notify pgrst, 'reload schema';
