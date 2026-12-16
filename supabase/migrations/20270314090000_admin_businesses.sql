-- Settings > Businesses (remove a business slice 2, docs/tenancy.md "Removing a business", decided 2026-12-16).
-- Two read-only database functions, both on the service role only (an org's own token can't call them). Only core/db.ts
-- calls them, and only core/remove-business.ts calls those (check:remove-business), for an owner of the admin business.
--   admin_businesses(email): one line per business: its id, name, when it was made, how many people, when it was last
--     active (latest sign-in or run), its first owner's sign-in address, and whether that email is one of its members.
--     Never a row's content beyond that.
--   business_size(org): how many rows one business has in each table with an org_id column (from the catalog), for the
--     confirm page. Counts only.
-- No table is added and nothing is changed.

create or replace function admin_businesses(p_email text)
returns table (id uuid, name text, created_at timestamptz, people bigint, last_active timestamptz, owner_email text, mine boolean)
language sql stable security definer set search_path = public
as $$
  select o.id, o.name, o.created_at,
    (select count(*) from members m where m.org_id = o.id),
    greatest(
      (select max(m.last_sign_in_at) from members m where m.org_id = o.id),
      (select max(r.started_at) from agent_runs r where r.org_id = o.id)
    ),
    (select m.email from members m where m.org_id = o.id and m.role = 'owner' order by m.created_at limit 1),
    exists (select 1 from members m where m.org_id = o.id and m.email = lower(p_email))
  from orgs o
  order by o.created_at;
$$;

revoke all on function admin_businesses(text) from public;
revoke all on function admin_businesses(text) from anon, authenticated;
grant execute on function admin_businesses(text) to service_role;

create or replace function business_size(p_org uuid)
returns table (tbl text, n bigint)
language plpgsql stable security definer set search_path = public
as $$
declare r record; cnt bigint;
begin
  if p_org is null then return; end if;
  for r in
    select c.table_name
      from information_schema.columns c
      join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE'
      where c.table_schema = 'public' and c.column_name = 'org_id' and c.table_name <> 'orgs'
      order by c.table_name
  loop
    execute format('select count(*) from %I where org_id = $1', r.table_name) into cnt using p_org;
    if cnt > 0 then tbl := r.table_name; n := cnt; return next; end if;
  end loop;
end $$;

revoke all on function business_size(uuid) from public;
revoke all on function business_size(uuid) from anon, authenticated;
grant execute on function business_size(uuid) to service_role;
