-- =====================================================================
-- Note: Just color was taken out of the app on 2026-12-30; this table is not used by the code.
-- Color Grimoire — update 046: Just color — run once; safe to re-run
--   • page_plans: for a book page, its parts (scarf, trees, sky…), where each one is on the
--     picture, a target color for each, and the order to color them in
--   • the app matches any of my palettes to those parts, so nothing here holds markers
--   • with my import key, Claude can save plans for my pages and pages shared with me
-- =====================================================================
create table if not exists public.page_plans (
  page_id    uuid primary key references public.book_pages(id) on delete cascade,
  plan       jsonb not null,
  user_id    uuid not null references auth.users(id) on delete cascade,
  updated_at timestamptz not null default now()
);
alter table public.page_plans enable row level security;
-- whoever can see the page can see its plan (the subquery follows book_pages' own rules)
drop policy if exists "page_plans read" on public.page_plans;
create policy "page_plans read" on public.page_plans for select to authenticated
  using (exists (select 1 from public.book_pages p where p.id = page_id));
grant select on public.page_plans to authenticated;

-- [{page: <book_pages id>, plan: {steps: [...], parts: [...]}}]; saving a page again replaces its plan
create or replace function public.import_page_plans(p_key text, p_plans jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := import_key_user(p_key); r jsonb; saved int := 0; missing text[] := '{}';
begin
  for r in select * from jsonb_array_elements(p_plans) loop
    if jsonb_typeof(r->'plan'->'parts') is distinct from 'array' or jsonb_typeof(r->'plan'->'steps') is distinct from 'array' then
      raise exception 'A plan needs steps and parts';
    end if;
    if not exists (select 1 from book_pages where id = (r->>'page')::uuid and (user_id = me or shared)) then
      missing := missing || (r->>'page');
      continue;
    end if;
    insert into page_plans (page_id, plan, user_id) values ((r->>'page')::uuid, r->'plan', me)
    on conflict (page_id) do update set plan = excluded.plan, updated_at = now()
      where page_plans.user_id = me;
    if found then saved := saved + 1; else missing := missing || (r->>'page'); end if;
  end loop;
  return jsonb_build_object('saved', saved, 'missing', to_jsonb(missing));
end $$;
revoke all on function public.import_page_plans(text, jsonb) from public;
grant execute on function public.import_page_plans(text, jsonb) to anon, authenticated;

notify pgrst, 'reload schema';
