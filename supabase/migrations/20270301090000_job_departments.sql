-- Departments as a label on jobs (decided 2026-12-13, docs/job-maps.md). Additive: one nullable text column. A label is
-- words only; it groups jobs on the Jobs page and never changes what a step may do.
alter table job_maps add column if not exists department text;
alter table job_maps drop constraint if exists job_maps_department_len;
alter table job_maps add constraint job_maps_department_len check (department is null or char_length(department) between 1 and 40);
