-- Which saved rules a step read (docs/rules.md, saved rules slice 2, decided 2026-12-22): the department's and the job's page
-- versions and how many rules each held, written by code when the step starts. The run feed shows it ("Read the Handbook, 6
-- Marketing rules and 1 of this job's rules") and the rules pages count the runs that read each rule this month. Additive:
-- until it is applied, steps run as before and nothing shows what they read.
alter table job_map_steps add column if not exists rules_read jsonb;
create index if not exists job_map_steps_rules_dept on job_map_steps (org_id, ((rules_read -> 'dept' ->> 'key')), started_at) where rules_read is not null;
create index if not exists job_map_steps_rules_job on job_map_steps (org_id, ((rules_read -> 'job' ->> 'id')), started_at) where rules_read is not null;
