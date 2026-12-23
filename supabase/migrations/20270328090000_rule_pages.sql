-- Saved rules for departments and jobs (docs/rules.md, saved rules slice 1, decided 2026-12-22): the owner's own rules, like a
-- CLAUDE.md, that every step of a job reads on each run: a department's page (every job with that department label) and a
-- job's own page. Words only: a rule never grants a tool, never changes a cap or what a step may do, and never picks a
-- recipient, URL, product or category. Additive: until it is applied, the rules pages say the migration is needed and steps
-- read no rules.
--
-- One row per version of a page. A department page is keyed by its label in lower case (dept_key), so "Marketing" and
-- "marketing" are one page; a job's page by its job. Exactly one version of a page is live; a save, an added or forgotten
-- rule, and Go back each add a new version.
create table rule_pages (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id),
  scope text not null check (scope in ('dept', 'job')),
  dept_key text check (dept_key is null or char_length(dept_key) between 1 and 40),
  dept_name text check (dept_name is null or char_length(dept_name) between 1 and 40),
  job_id uuid references job_maps(id) on delete cascade,
  version integer not null check (version >= 1),
  live boolean not null default false,
  purpose text not null default '' check (char_length(purpose) <= 300),
  lines jsonb not null default '[]'::jsonb check (jsonb_typeof(lines) = 'array' and jsonb_array_length(lines) <= 30),
  note text check (note is null or char_length(note) <= 120),
  made_by text not null check (char_length(made_by) between 1 and 200),
  created_at timestamptz not null default now(),
  check ((scope = 'dept' and dept_key is not null and dept_name is not null and job_id is null) or (scope = 'job' and job_id is not null and dept_key is null))
);
create unique index rule_pages_dept_version on rule_pages (org_id, dept_key, version) where scope = 'dept';
create unique index rule_pages_job_version on rule_pages (org_id, job_id, version) where scope = 'job';
create unique index rule_pages_dept_live on rule_pages (org_id, dept_key) where scope = 'dept' and live;
create unique index rule_pages_job_live on rule_pages (org_id, job_id) where scope = 'job' and live;
alter table rule_pages enable row level security;
create policy org_rows on rule_pages for all to authenticated using (org_id = (select public.jwt_org_id())) with check (org_id = (select public.jwt_org_id()));
