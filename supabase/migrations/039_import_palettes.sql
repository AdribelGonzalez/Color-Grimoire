-- =====================================================================
-- Color Grimoire — update 039: the import key can save palettes too — run once; safe to re-run
--   • adds only: a palette whose name I already have is skipped
--   • each code links to my own marker, with my "My screen" color when set
-- =====================================================================
-- palettes: [{name, codes: ["B21", {"code":"X1","hex":"#aabbcc"}…], tags?, notes?, source_url?, system?, shared?}]
create or replace function public.import_palettes(p_key text, p_palettes jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := import_key_user(p_key);
  pl jsonb; c jsonb; v_code text; sys text; pid uuid; pos int;
  added int := 0; skipped int := 0; i int := 0; missing text[] := '{}';
  m record; v_hex text; v_key text; v_label text;
begin
  for pl in select * from jsonb_array_elements(p_palettes) loop
    i := i + 1;
    if exists (select 1 from palettes where user_id = me and name = pl->>'name') then
      skipped := skipped + 1; continue;
    end if;
    sys := coalesce(pl->>'system', 'ohuhu-alcohol');
    insert into palettes (user_id, name, tags, notes, source_url, shared, updated_at)
    values (me, coalesce(nullif(pl->>'name', ''), 'Palette'),
            coalesce((select array_agg(t) from jsonb_array_elements_text(pl->'tags') t), '{}'),
            nullif(pl->>'notes', ''), nullif(pl->>'source_url', ''),
            coalesce((pl->>'shared')::boolean, true), now() - (i || ' seconds')::interval)
    returning id into pid;
    pos := 0;
    for c in select * from jsonb_array_elements(coalesce(pl->'codes', '[]'::jsonb)) loop
      v_code := case jsonb_typeof(c) when 'string' then c #>> '{}' when 'object' then c->>'code' end;
      v_hex := null; v_key := null; v_label := v_code;
      select cc.id, cc.code, coalesce(h.hex, cc.hex) as hex into m
      from catalog_colors cc
      join catalog_color_sets s on s.color_id = cc.id
      join product_lines l on l.id = s.line_id and l.color_system = sys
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
      if v_hex ~ '^#[0-9a-f]{6}$' then
        insert into palette_colors (user_id, palette_id, hex, label, source_key, position)
        values (me, pid, v_hex, v_label, v_key, pos);
        pos := pos + 1;
      else
        missing := missing || coalesce(v_code, '?');
      end if;
    end loop;
    added := added + 1;
  end loop;
  return jsonb_build_object('added', added, 'skipped', skipped, 'missing', to_jsonb(missing));
end $$;

grant execute on function public.import_palettes(text, jsonb) to anon, authenticated;
notify pgrst, 'reload schema';
