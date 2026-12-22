-- Department reports (docs/dept-reports.md, department reports slice 1, decided 2026-12-22): an approver asks for a report on
-- one department's jobs (the free-text job_maps.department label) over the last 7 or 30 days. A `report` job writes it in the
-- background as one run of the business's hidden Department reports agent through withRun; this row holds where it stands
-- (writing, ready or failed, and which of the four stages it reached) and, once ready, the report: numbers worked out in code
-- and the model's words, read and checked in code. It is data: it never approves, starts, sends or changes anything.
-- Additive: until it is applied, Write a report says the migration is missing and nothing else changes.
create table dept_reports (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id),
  department text not null check (char_length(department) between 1 and 60),
  days integer not null check (days in (7, 30)),
  state text not null default 'writing' check (state in ('writing', 'ready', 'failed')),
  stage integer not null default 0 check (stage between 0 and 4),
  runs integer not null default 0 check (runs between 0 and 1000),
  body jsonb,
  error text check (char_length(error) <= 400),
  model text check (char_length(model) <= 80),
  cost_usd numeric(10, 4) not null default 0 check (cost_usd >= 0),
  run_id uuid,
  started_by text not null check (char_length(started_by) <= 200),
  created_at timestamptz not null default now(),
  ended_at timestamptz
);
create index if not exists dept_reports_recent on dept_reports (org_id, created_at desc);
create index if not exists dept_reports_dept on dept_reports (org_id, department, created_at desc);
alter table dept_reports enable row level security;
create policy org_rows on dept_reports for all to authenticated using (org_id = (select public.jwt_org_id())) with check (org_id = (select public.jwt_org_id()));
