-- Projects, slice 1 (docs/projects.md, decided 2026-12-09): a project is a goal with a finish line, an owner agent (the
-- chief of staff or a department head), a due date, a budget and a board of tasks. In slice 1 a person starts every task
-- (Watch); the owner agent's check-ins (Ask me, Go) come in slice 2. A task goes to the owner agent or an agent directly
-- under it on the org chart, read from the chart again at each start, and runs through withRun as that agent's own run
-- (trigger "project") with its own tools, Can do levels and budgets, capped at what is left of the project's budget.
-- The log is what happened, written by code. The jobs table takes one more kind, project_task. Additive only; until
-- this runs, the Projects page says projects aren't set up yet.
create table projects (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id),
  title text not null check (char_length(title) between 1 and 60),
  done_when text not null check (char_length(done_when) between 1 and 280),
  owner_agent text not null check (owner_agent ~ '^[a-z0-9_]{1,60}$'),
  department_id text,
  due_on date,
  budget_usd numeric(6, 2) not null default 5 check (budget_usd >= 1 and budget_usd <= 50),
  mode text not null default 'watch' check (mode in ('watch', 'ask', 'go')),
  state text not null default 'active' check (state in ('active', 'paused', 'done', 'dropped')),
  goal_id uuid,
  spent_usd numeric(10, 4) not null default 0 check (spent_usd >= 0),
  fail_streak smallint not null default 0 check (fail_streak >= 0),
  created_by text not null check (char_length(created_by) between 1 and 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz
);
create index projects_state on projects (org_id, state, created_at);
alter table projects enable row level security;
create policy org_rows on projects for all to authenticated using (org_id = (select public.jwt_org_id())) with check (org_id = (select public.jwt_org_id()));

create table project_tasks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id),
  project_id uuid not null references projects(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 80),
  done_when text check (done_when is null or char_length(done_when) <= 280),
  agent_id text not null check (agent_id ~ '^[a-z0-9_]{1,60}$'),
  state text not null default 'todo' check (state in ('todo', 'doing', 'check', 'done', 'dropped')),
  due_on date,
  added_by text not null check (char_length(added_by) between 1 and 200),
  by_agent boolean not null default false,
  run_id uuid,
  result text check (result is null or char_length(result) <= 2000),
  outside boolean not null default false,
  cost_usd numeric(10, 4) not null default 0 check (cost_usd >= 0),
  failed boolean not null default false,
  note text check (note is null or char_length(note) <= 280),
  checked_by text check (checked_by is null or char_length(checked_by) <= 200),
  position integer not null default 0,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  ended_at timestamptz,
  done_at timestamptz
);
create index project_tasks_project on project_tasks (org_id, project_id);
alter table project_tasks enable row level security;
create policy org_rows on project_tasks for all to authenticated using (org_id = (select public.jwt_org_id())) with check (org_id = (select public.jwt_org_id()));

create table project_log (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id),
  project_id uuid not null references projects(id) on delete cascade,
  at timestamptz not null default now(),
  who text not null check (char_length(who) between 1 and 60),
  kind text not null check (kind in ('owner', 'agent', 'code')),
  what text not null check (char_length(what) between 1 and 400),
  run_id uuid,
  cost_usd numeric(10, 4) check (cost_usd is null or cost_usd >= 0)
);
create index project_log_project on project_log (org_id, project_id, at);
alter table project_log enable row level security;
create policy org_rows on project_log for all to authenticated using (org_id = (select public.jwt_org_id())) with check (org_id = (select public.jwt_org_id()));

alter table jobs drop constraint jobs_kind_check;
alter table jobs add constraint jobs_kind_check check (kind in ('chain_step', 'report', 'goal_reading', 'shopify_privacy', 'shopify_billing', 'run_continue', 'handoff', 'answer', 'project_task'));
