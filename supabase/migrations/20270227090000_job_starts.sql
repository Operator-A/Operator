-- Jobs slice 2, part 2 (docs/job-maps.md, decided 2026-12-12): a job starts by hand or on a schedule, and a saved chain
-- moves into a job. Additive: until it is applied, jobs start by hand only and the Jobs page says so.
alter table job_maps add column start jsonb not null default '{"type": "button"}'::jsonb;
-- the last scheduled start the scheduler claimed, so each one starts once
alter table job_maps add column last_fired_at timestamptz;
-- why the last scheduled start didn't go (preflight), shown on the job's page; cleared by the next start that goes
alter table job_maps add column start_note text check (char_length(start_note) <= 600);
-- the chain a job was moved from (its key in crew_flow), so the Jobs page stops offering it
alter table job_maps add column from_chain text check (char_length(from_chain) <= 60);
create unique index job_maps_from_chain on job_maps (org_id, from_chain) where from_chain is not null;
