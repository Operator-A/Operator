-- Start a job from another app (docs/live-events.md, job starts slice 2, decided 2026-12-19): a job whose saved map has From
-- another app on (job_maps.start.link) starts on a POST to /api/start/<org>/<job>/<start id> carrying that job's own token.
-- Additive: until it is applied, Make a token says the migration is needed and the address answers 404.
--
-- One row per job. Only the token's SHA-256 hash is kept, never the token (it is shown to the owner once); a new token
-- replaces the hash and keeps the address. Turning From another app off and saving forgets the row.
create table job_start_tokens (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id),
  job_id uuid not null references job_maps(id) on delete cascade,
  start_id text not null check (start_id ~ '^st_[A-Za-z0-9_-]{16}$'),
  token_hash text not null check (token_hash ~ '^[0-9a-f]{64}$'),
  made_by text not null check (char_length(made_by) between 1 and 200),
  made_at timestamptz not null default now(),
  last_used_at timestamptz,
  unique (job_id)
);
alter table job_start_tokens enable row level security;
create policy org_rows on job_start_tokens for all to authenticated using (org_id = (select public.jwt_org_id())) with check (org_id = (select public.jwt_org_id()));

-- A request is kept in the event log like an event (source 'api'), so it waits in line, shows on Live events and is pruned
-- after 30 days the same way.
alter table inbound_events drop constraint if exists inbound_events_source_check;
alter table inbound_events add constraint inbound_events_source_check check (source in ('shopify', 'stripe', 'api'));
