-- Job starts from events (docs/live-events.md, job starts slice 1, decided 2026-12-19): a job the owner saved with an event
-- as one of its starts (job_maps.start.on, in the saved start, so no column here) starts when that event comes in. Additive:
-- until it is applied, events are kept as before and every run reads as started by hand or on its schedule.
--
-- A run says what started it: start_event is the kept event (its named fields are read from inbound_events, so the Shopify
-- privacy redaction there covers them; when the event row is pruned after 30 days the run keeps only its label), and
-- start_label is code's one line for it ("Shopify: new order #1042 · $186.00").
alter table job_map_runs add column if not exists start_event uuid references inbound_events(id) on delete set null;
alter table job_map_runs add column if not exists start_label text
  check (start_label is null or char_length(start_label) <= 160);
create index if not exists job_map_runs_start_event on job_map_runs (org_id, job_id, started_at desc) where start_event is not null;

-- The line of starts waiting for a job that was already running when its event came in (Wait in line). At most 20 per job,
-- in code (START_CAPS); the scheduler and the worker start the oldest once the job's run ends. One row per job and event,
-- so a retried delivery never waits twice. Goes with the job and with the event.
create table job_start_queue (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id),
  job_id uuid not null references job_maps(id) on delete cascade,
  event_id uuid not null references inbound_events(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (job_id, event_id)
);
create index if not exists job_start_queue_job on job_start_queue (org_id, job_id, created_at);
alter table job_start_queue enable row level security;
create policy org_rows on job_start_queue for all to authenticated using (org_id = (select public.jwt_org_id())) with check (org_id = (select public.jwt_org_id()));
