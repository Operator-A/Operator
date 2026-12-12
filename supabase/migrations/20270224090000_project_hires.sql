-- Projects from a number, slice 3 (docs/projects.md, decided 2026-12-11): the head may suggest one hire in its opening
-- plan. Additive only.
--   project_checkins.hire: the suggestion (a built-in pack id, a first name and a why), and the hire card's id once the
--     owner taps Add to plan. It hires no one.
--   project_tasks.hire_id: a step waiting for that hire card. While it is set the step can't start; once an approver hires
--     the agent, code moves the step to the new agent and clears it.
alter table project_checkins add column if not exists hire jsonb;
alter table project_tasks add column if not exists hire_id uuid;
create index if not exists project_tasks_hire on project_tasks (org_id, hire_id) where hire_id is not null;
