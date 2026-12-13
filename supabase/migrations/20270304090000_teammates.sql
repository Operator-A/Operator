-- Born teammates (jobs slice 3b, decided 2026-12-13, docs/job-maps.md). Additive: three nullable columns on agents.
-- A teammate is a job step's own hidden doer that the owner named after it came back clean 10 runs in a row. It stays
-- shown = false (no agent pages); teammate_at marks it, born_from keeps where it came from (data), and offer_skip_at is
-- the owner's Not now (the count starts again after it). Nothing here grants a tool or changes a level.
alter table agents add column if not exists teammate_at timestamptz;
alter table agents add column if not exists born_from jsonb;
alter table agents add column if not exists offer_skip_at timestamptz;
create index if not exists agents_teammates on agents (org_id, teammate_at) where teammate_at is not null;
