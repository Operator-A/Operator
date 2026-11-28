-- Packs a business uploaded or exported for itself (packs slice 6, docs/packs.md). One row per pack id: the whole
-- pack file as it passed the same checks as a built-in pack, kept for this business only and read again (and checked
-- again) every time it is listed or installed. Nothing here runs or grants anything: adding one goes through the same
-- install as a built-in pack, with everything off. An id a built-in pack uses is refused in code.
create table org_packs (
  org_id uuid not null references orgs(id),
  id text not null check (id ~ '^[a-z][a-z0-9-]{1,30}$'),
  kind text not null check (kind in ('department', 'agent')),
  version int not null check (version between 1 and 9999),
  name text not null check (char_length(name) between 1 and 60),
  body jsonb not null check (jsonb_typeof(body) = 'object' and pg_column_size(body) <= 262144),
  source text not null default 'upload' check (source in ('upload', 'export')),
  added_by text not null check (char_length(added_by) between 1 and 320),
  added_at timestamptz not null default now(),
  primary key (org_id, id)
);
alter table org_packs enable row level security;
create policy org_rows on org_packs for all to authenticated using (org_id = (select public.jwt_org_id())) with check (org_id = (select public.jwt_org_id()));
