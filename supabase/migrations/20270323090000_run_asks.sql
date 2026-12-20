-- Ask about this run (run feed slice 3, docs/job-maps.md, decided 2026-12-20): an approver's questions about one job run and
-- OPERATOR's answers, kept on the run. Each answer is a model's words, read in code (core/run-ask-rules.ts readAsks) and shown
-- labelled as such; it grants nothing and the gateway never reads it. At most 20 a run (FEED_TALK_CAPS). The table already
-- has org_id and its org_rows policy. Additive: until it is applied, the feed shows no Ask box.
alter table job_map_runs add column if not exists asks jsonb
  check (asks is null or (jsonb_typeof(asks) = 'array' and jsonb_array_length(asks) <= 20 and pg_column_size(asks) <= 65536));
