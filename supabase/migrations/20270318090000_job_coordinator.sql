-- Jobs unblock slice 3, the coordinator (docs/job-maps.md, decided 2026-12-17). job_maps.coordinator is the owner's setting
-- for a job (on or off, and its model), written only by the owner's save. job_map_steps.coord holds a step's looks in one
-- run (the move, the coordinator's words, model and cost) and a suggested change waiting for the owner: a model's words
-- cleaned in code (core/coordinator-rules.ts) that grant nothing, change the map only through the owner's Save changes,
-- and that the gateway never reads. Both tables already have org_id and their org_rows policy. Additive: until it is
-- applied no look runs and stuck steps block as before.
alter table job_maps add column if not exists coordinator jsonb
  check (coordinator is null or (jsonb_typeof(coordinator) = 'object' and pg_column_size(coordinator) <= 512));
alter table job_map_steps add column if not exists coord jsonb
  check (coord is null or (jsonb_typeof(coord) = 'object' and pg_column_size(coord) <= 8192));
-- the day's count of looks per business is read from agent_runs (trigger 'coordinator')
create index if not exists agent_runs_coordinator_day on agent_runs (org_id, started_at) where trigger = 'coordinator';
