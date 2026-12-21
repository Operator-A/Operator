-- Run feed slice 2 (docs/job-maps.md, decided 2026-12-18): the owner's note to a step before it starts, and Pause after this
-- step. A note is the owner's own words, cleaned in code (core/run-feed-rules.ts cleanNote), told to that step fenced as
-- theirs; it grants nothing and the gateway never reads it. pause_after is when an approver asked the run to pause: no new
-- step starts until Carry on clears it. Both tables already have org_id and their org_rows policy. Additive: until it is
-- applied, the feed shows no note box and no Pause button.
alter table job_map_steps add column if not exists note jsonb
  check (note is null or (jsonb_typeof(note) = 'object' and pg_column_size(note) <= 2048));
alter table job_map_runs add column if not exists pause_after text
  check (pause_after is null or length(pause_after) <= 40);
