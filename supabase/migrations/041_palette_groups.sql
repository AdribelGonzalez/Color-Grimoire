-- =====================================================================
-- Color Grimoire — update 041: groups inside a palette (e.g. "Sky", "Animals") — run once; safe to re-run
--   • palette_colors.section: the group a color sits in (null = no group). The same color can be in two groups.
--   • import key: codes can carry "section", or a palette can give "sections": [{name, codes}]
--     With "append", a color already in the palette without a group is moved into the group it's listed in.
-- =====================================================================
alter table public.palette_colors add column if not exists section text;

create or replace function public.import_palettes(p_key text, p_palettes jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := import_key_user(p_key);
  pl jsonb; c jsonb; v_code text; sys text; pid uuid; pos int; v_section text; v_codes jsonb;
  added int := 0; updated int := 0; skipped int := 0; i int := 0; missing text[] := '{}';
  m record; v_hex text; v_key text; v_label text; v_line text; is_new boolean; v_have uuid;
begin
  for pl in select * from jsonb_array_elements(p_palettes) loop
    i := i + 1;
    select id into pid from palettes where user_id = me and name = pl->>'name' order by updated_at desc limit 1;
    is_new := pid is null;
    if not is_new and not coalesce((pl->>'append')::boolean, false) then
      skipped := skipped + 1; continue;
    end if;
    if is_new then
    insert into palettes (user_id, name, tags, notes, source_url, shared, updated_at)
    values (me, coalesce(nullif(pl->>'name', ''), 'Palette'),
            coalesce((select array_agg(t) from jsonb_array_elements_text(pl->'tags') t), '{}'),
            nullif(pl->>'notes', ''), nullif(pl->>'source_url', ''),
            coalesce((pl->>'shared')::boolean, true), now() - (i || ' seconds')::interval)
    returning id into pid;
    end if;
    select coalesce(max(position) + 1, 0) into pos from palette_colors where palette_id = pid;
    -- "sections": [{name, codes}] flattens to codes that carry their section
    v_codes := coalesce(pl->'codes', '[]'::jsonb) || coalesce((
      select jsonb_agg(case jsonb_typeof(x) when 'object' then x || jsonb_build_object('section', s->>'name')
                                            else jsonb_build_object('code', x #>> '{}', 'section', s->>'name') end
                       order by so, xo)
      from jsonb_array_elements(coalesce(pl->'sections', '[]'::jsonb)) with ordinality as t1(s, so),
           jsonb_array_elements(coalesce(s->'codes', '[]'::jsonb)) with ordinality as t2(x, xo)), '[]'::jsonb);
    for c in select * from jsonb_array_elements(v_codes) loop
      v_code := case jsonb_typeof(c) when 'string' then c #>> '{}' when 'object' then c->>'code' end;
      v_section := case when jsonb_typeof(c) = 'object' then nullif(trim(c->>'section'), '') end;
      v_hex := null; v_key := null; v_label := v_code;
      sys := coalesce(c->>'system', pl->>'system', 'ohuhu-alcohol');
      v_line := case when jsonb_typeof(c) = 'object' then c->>'line' end;
      v_line := coalesce(v_line, pl->>'line');
      select cc.id, cc.code, coalesce(h.hex, cc.hex) as hex into m
      from catalog_colors cc
      join catalog_color_sets s on s.color_id = cc.id
      join product_lines l on l.id = s.line_id and (case when v_line is not null then l.name = v_line else l.color_system = sys end)
      left join owned_lines ol on ol.line_id = s.line_id and ol.user_id = me and ol.status <> 'wishlist'
      left join my_color_hex h on h.catalog_color_id = cc.id and h.user_id = me
      where upper(cc.code) = upper(v_code) and cc.hex is not null
      order by (ol.id is null), cc.created_at
      limit 1;
      if found then
        v_hex := lower(m.hex); v_key := 'c:' || m.id; v_label := m.code;
      elsif jsonb_typeof(c) = 'object' then
        v_hex := lower(c->>'hex');
      end if;
      v_have := null;
      if v_hex ~ '^#[0-9a-f]{6}$' and v_key is not null then
        if exists (select 1 from palette_colors where palette_id = pid and source_key = v_key and section is not distinct from v_section) then
          continue;  -- already in this group
        end if;
        if v_section is not null then
          select id into v_have from palette_colors where palette_id = pid and source_key = v_key and section is null limit 1;
        end if;
      end if;
      if v_have is not null then
        update palette_colors set section = v_section, position = pos where id = v_have;
        pos := pos + 1;
      elsif v_hex ~ '^#[0-9a-f]{6}$' then
        insert into palette_colors (user_id, palette_id, hex, label, source_key, position, section)
        values (me, pid, v_hex, v_label, v_key, pos, v_section);
        pos := pos + 1;
      else
        missing := missing || coalesce(v_code, '?');
      end if;
    end loop;
    if is_new then added := added + 1; else updated := updated + 1; end if;
  end loop;
  return jsonb_build_object('added', added, 'updated', updated, 'skipped', skipped, 'missing', to_jsonb(missing));
end $$;

grant execute on function public.import_palettes(text, jsonb) to anon, authenticated;
notify pgrst, 'reload schema';
