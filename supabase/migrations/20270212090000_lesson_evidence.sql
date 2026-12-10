-- Learning loop, slice 2 (docs/learning.md): a lesson an agent suggests keeps the evidence it rests on, in code's words.
-- agent_memory.evidence holds { by: the agent it is for, items: the cited lines with their links, kept: where a person
-- kept it, head: the lead whose send-back it came from }. Code writes it (core/memory.ts saveLesson, sendBack); a model
-- never does. Additive: one nullable column, no new table (agent_memory already has org_id and its org_rows policy).
-- Until this runs, a run's suggested lesson is noted in its summary as not saved and the Desk shows no lessons.
alter table agent_memory add column if not exists evidence jsonb;
-- the Desk finds an agent's lessons, waiting or kept anywhere, by who they are for
create index if not exists agent_memory_lesson_by on agent_memory (org_id, (evidence->>'by')) where evidence is not null;
