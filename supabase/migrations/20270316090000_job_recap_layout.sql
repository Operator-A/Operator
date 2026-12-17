-- Run recaps slice 2 (docs/run-recaps.md, decided 2026-12-17): the owner's layout for a job's recap, saved with the map. It
-- only arranges what the steps make (block order, hidden blocks, the headline step, numbers on tiles and trend lines) and
-- grants nothing; cleaned in code (core/recap-layout-rules.ts cleanRecap). Null leaves the recap to code. Additive: until it
-- is applied, recaps use code's layout and a save without a layout still works.
alter table job_maps add column if not exists recap jsonb
  check (recap is null or (jsonb_typeof(recap) = 'object' and pg_column_size(recap) <= 8192));
