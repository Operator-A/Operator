-- Remove a business (docs/tenancy.md "Removing a business", decided 2026-12-16).
-- Two database functions, both on the service role only (an org's own token can't call them). Only core/db.ts calls
-- them, and only core/remove-business.ts calls those (check:remove-business), for an owner of the admin business.
--   business_files(org): the stored files that belong to one business: every object whose name starts with its id,
--     and every object named by a `path` or `*_path` text column on its rows. Code removes these through the storage
--     API first (Supabase doesn't let SQL delete storage objects).
--   remove_business(org, name): deletes every row of that business in every table that has an org_id column, found
--     from the catalog (a table added later is covered with no change here), then its orgs row, in one transaction.
--     It refuses when the name doesn't match the business's own, or while any of its files are still stored. Rows
--     that point at each other go in passes; anything left after 20 passes rolls the whole thing back.
-- No table is added and nothing is deleted by this migration.

create or replace function business_files(p_org uuid)
returns table (bucket text, name text)
language plpgsql stable security definer set search_path = public, storage
as $$
declare r record; got text[]; paths text[] := '{}';
begin
  if p_org is null then return; end if;
  for r in
    select c.table_name, c.column_name
      from information_schema.columns c
      join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE'
      where c.table_schema = 'public' and c.data_type = 'text' and (c.column_name = 'path' or c.column_name like '%\_path' escape '\')
        and exists (select 1 from information_schema.columns o where o.table_schema = c.table_schema and o.table_name = c.table_name and o.column_name = 'org_id')
  loop
    execute format('select array_agg(distinct %I) from %I where org_id = $1 and %I is not null', r.column_name, r.table_name, r.column_name)
      into got using p_org;
    paths := paths || coalesce(got, '{}');
  end loop;
  return query
    select o.bucket_id::text, o.name::text from storage.objects o
      where o.name like p_org::text || '/%' or o.name = any(paths)
      order by 1, 2;
end $$;

revoke all on function business_files(uuid) from public;
revoke all on function business_files(uuid) from anon, authenticated;
grant execute on function business_files(uuid) to service_role;

create or replace function remove_business(p_org uuid, p_name text)
returns table (tbl text, n bigint)
language plpgsql volatile security definer set search_path = public
as $$
declare r record; cnt bigint; pass int := 0; clean boolean; counts jsonb := '{}';
begin
  if p_org is null or not exists (select 1 from orgs where id = p_org) then
    raise exception 'That business doesn''t exist.';
  end if;
  if (select o.name from orgs o where o.id = p_org) is distinct from p_name then
    raise exception 'The name doesn''t match the business.';
  end if;
  if exists (select 1 from business_files(p_org)) then
    raise exception 'Its files are still stored: remove them first.';
  end if;
  -- a sign-up code in another business that this one used keeps its row, without the link
  update signup_codes set used_org_id = null where used_org_id = p_org;
  loop
    pass := pass + 1;
    clean := true;
    for r in
      select c.table_name
        from information_schema.columns c
        join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE'
        where c.table_schema = 'public' and c.column_name = 'org_id' and c.table_name <> 'orgs'
        order by c.table_name
    loop
      begin
        execute format('delete from %I where org_id = $1', r.table_name) using p_org;
        get diagnostics cnt = row_count;
        if cnt > 0 then
          counts := jsonb_set(counts, array[r.table_name::text], to_jsonb(coalesce((counts ->> r.table_name)::bigint, 0) + cnt));
        end if;
      exception when foreign_key_violation then
        clean := false;
      end;
    end loop;
    exit when clean;
    if pass >= 20 then
      raise exception 'Some of its rows couldn''t be removed (tables point at each other). Nothing was removed.';
    end if;
  end loop;
  delete from orgs where id = p_org;
  return query select e.key, e.value::bigint from jsonb_each_text(counts) e order by 1;
end $$;

revoke all on function remove_business(uuid, text) from public;
revoke all on function remove_business(uuid, text) from anon, authenticated;
grant execute on function remove_business(uuid, text) to service_role;
