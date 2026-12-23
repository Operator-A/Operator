-- Goals per department (docs/dept-reports.md, department reports slice 3, decided 2026-12-22): a goal now belongs to a
-- department by its label on jobs (job_maps.department), measured by one number a job of that department saves (the job and
-- the number's key), set by the owner on the department's report. Progress and pace are worked out in code
-- (core/dept-goal-rules.ts). Additive: new columns, and the old org-chart department id is no longer required for a new goal.
alter table goals add column if not exists department text check (department is null or char_length(department) between 1 and 60);
alter table goals add column if not exists job_id uuid;
alter table goals add column if not exists number_key text check (number_key is null or char_length(number_key) between 1 and 140);
alter table goals alter column department_id drop not null;
create index if not exists goals_dept on goals (org_id, department) where state = 'active';
-- an old goal whose department matches a label on the business's own jobs (case aside) takes that label, and its old measure
-- is kept as the number it looks for; it reads "not measured" until a job of that department saves that number
update goals g set department = m.department, number_key = coalesce(g.number_key, g.measure)
  from (select distinct org_id, department from job_maps where department is not null and state = 'ready') m
  where g.department is null and g.org_id = m.org_id and lower(g.department_id) = lower(m.department);
