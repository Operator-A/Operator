-- Scoreboard slice 1 (docs/scoreboard.md): each agent's number.
-- score is the one number the owner picked for an agent: a number its runs count (agent_runs.metrics), or one of
-- its own department's goals. It is shape-checked in code (core/scoreboard-rules.ts readScore/planScore) and only
-- the owner sets it (setAgentNumber). It never changes what an agent may do. Null means not picked yet.
-- Additive: until it is applied, the agent page reads no number and shows "Not picked yet".
alter table agents add column if not exists score jsonb;
alter table agents drop constraint if exists agents_score_check;
alter table agents add constraint agents_score_check
  check (score is null or (jsonb_typeof(score) = 'object' and octet_length(score::text) <= 600));
