-- Key use (docs/tenancy.md, "Key use", vault hardening slice 2, decided 2026-12-21): how often each saved key of a business
-- was opened and what opened it last, as one row per connection and hour, kept 30 days (the scheduler deletes older rows).
-- A row holds a connection id, a count and who opened it last: never a key, a token or anything a sign-in holds.
-- Additive: until it is applied, keys are opened as before, uses aren't kept, and Settings › System says the table is missing.
create table vault_uses (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id),
  conn text not null check (conn ~ '^(site:[a-z0-9.-]{1,110}|[A-Za-z0-9_-]{1,64})$'),
  hour timestamptz not null check (date_trunc('hour', hour at time zone 'UTC') = hour at time zone 'UTC'),
  uses integer not null check (uses between 1 and 10000000),
  last_by text not null check (last_by in ('run', 'approval', 'event', 'scheduler', 'page')),
  last_run uuid,
  last_at timestamptz not null,
  unique (org_id, conn, hour)
);
create index if not exists vault_uses_hour on vault_uses (org_id, hour desc);
alter table vault_uses enable row level security;
create policy org_rows on vault_uses for all to authenticated using (org_id = (select public.jwt_org_id())) with check (org_id = (select public.jwt_org_id()));
