-- Jobs slice 2, clean slate (docs/job-maps.md, decided 2026-12-13): goals are removed. A job's own steps and its
-- code checks say how it went, so the goal pages and the daily goal readings go. Queued goal reading jobs can never
-- run: drop them before narrowing jobs.kind. The goals and goal_readings tables stay for history; nothing reads or
-- writes them any more.
delete from jobs where kind = 'goal_reading';
alter table jobs drop constraint jobs_kind_check;
alter table jobs add constraint jobs_kind_check check (kind in ('report', 'shopify_privacy', 'shopify_billing', 'run_continue', 'answer', 'revise', 'learn', 'jobmap_step'));
