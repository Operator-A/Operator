-- Projects from a number, slice 2 (docs/projects.md, decided 2026-12-11): the head proposes the plan. Leaving New
-- project's Number step saves the project as 'planning' (it counts toward the 10 open projects, has no light and no
-- morning check-in, starts nothing, and is dropped after 7 days) and queues an 'opening' check-in: one run of the head
-- whose department reads the number's tool, holding only Plan a task and Note. Start project moves it to 'active'.
-- Widens two checks; nothing else changes. Until this runs, New project saves the project at Start as in slice 1.
alter table projects drop constraint if exists projects_state_check;
alter table projects add constraint projects_state_check check (state in ('planning', 'active', 'paused', 'done', 'dropped'));
alter table project_checkins drop constraint if exists project_checkins_reason_check;
alter table project_checkins add constraint project_checkins_reason_check check (reason in ('morning', 'check', 'opening'));
