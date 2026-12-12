-- Jobs slice 2, part 1 (docs/job-maps.md, decided 2026-12-12): projects and hand-offs are replaced by job maps, so their
-- tables go. Destructive: the rows in them are deleted with the tables. The app stops reading every one of these tables in
-- the same pull request, so it works the same before and after this runs.

-- queued work of the removed kinds can no longer run: drop it before narrowing jobs.kind
delete from jobs where kind in ('handoff', 'project_task', 'project_checkin');
alter table jobs drop constraint jobs_kind_check;
alter table jobs add constraint jobs_kind_check check (kind in ('chain_step', 'report', 'goal_reading', 'shopify_privacy', 'shopify_billing', 'run_continue', 'answer', 'revise', 'learn', 'jobmap_step'));

-- the Hand out work row on Can do is gone
delete from trust_levels where tool = 'hand_out_work';

drop table if exists project_readings;
drop table if exists project_checkins;
drop table if exists project_log;
drop table if exists project_tasks;
drop table if exists projects;
drop table if exists handoffs;
drop table if exists asks;
