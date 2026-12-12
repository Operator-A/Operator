-- Projects start from a number (docs/projects.md, decided 2026-12-11, slice 1). A new project picks one of the business's
-- numbers (a built-in measure or a connector number the goal form lists) to reach by a date, or to push up or bring down
-- by a date. `metric` keeps that pick, worked out in code when the project is made: the number's key, label and unit,
-- the aim (reach, up or down), the target (reach only), and where it stood the day the project started. A project made
-- the old way, from words, has no metric. Code reads the number each morning with the goal readings and keeps one row per
-- project per day; the project's light follows the pace. No model reads or writes any of it.
alter table projects add column if not exists metric jsonb check (metric is null or jsonb_typeof(metric) = 'object');

create table project_readings (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id),
  project_id uuid not null references projects(id) on delete cascade,
  day date not null,
  value numeric not null check (abs(value) <= 1e12),
  read_at timestamptz not null default now(),
  unique (org_id, project_id, day)
);
create index project_readings_line on project_readings (org_id, project_id, day desc);
alter table project_readings enable row level security;
create policy org_rows on project_readings for all to authenticated using (org_id = (select public.jwt_org_id())) with check (org_id = (select public.jwt_org_id()));
