-- Needs a tool (docs/needs.md, slice 1): what a run named as missing with need_tool, kept on the run (shown on the run
-- page in slice 2) and on a project task until it starts again. Additive: both null when nothing is needed. Each item is
-- {tool, why}: the tool id comes from a menu built in code, the why is a model's words (cut to 140 characters).
alter table agent_runs add column if not exists needs jsonb check (needs is null or (jsonb_typeof(needs) = 'array' and jsonb_array_length(needs) <= 3));
alter table project_tasks add column if not exists needs jsonb check (needs is null or (jsonb_typeof(needs) = 'array' and jsonb_array_length(needs) <= 3));
