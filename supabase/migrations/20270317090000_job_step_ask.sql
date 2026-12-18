-- Jobs unblock slice 2 (docs/job-maps.md, decided 2026-12-17): a job step's one question to the owner and the gaps it
-- finished with. Both are a model's words cleaned in code (core/job-ask-rules.ts), plus the owner's answer; they grant
-- nothing and the gateway never reads them. job_map_steps already has org_id and its org_rows policy. Additive: until it is
-- applied, a step that asks blocks as Not done (as before) and gaps still reach the next step in its output.
alter table job_map_steps add column if not exists ask jsonb
  check (ask is null or (jsonb_typeof(ask) = 'object' and pg_column_size(ask) <= 4096));
alter table job_map_steps add column if not exists gaps jsonb
  check (gaps is null or (jsonb_typeof(gaps) = 'array' and pg_column_size(gaps) <= 2048));
-- the day's count of questions per business
create index if not exists job_map_steps_asked_at on job_map_steps (org_id, ((ask->>'at'))) where ask is not null;
