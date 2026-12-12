-- Jobs, slice 1 (docs/job-maps.md, decided 2026-12-12): a job is a map of steps the business would otherwise do by hand.
-- OPERATOR runs it step by step: a step starts only when the steps it waits on are done, its output passes on, done is
-- checked in code, an approval card holds its step until it is applied, and the owner's own steps wait for the owner.
-- A practice run runs the whole job on real data but every send or write is only a preview (nothing reaches the gateway).
-- The word "jobs" is taken by the work queue (core/jobs.ts), so these tables are job_maps, job_map_runs, job_map_steps.
-- Each model or tool step runs as a hidden doer: an agents row with shown = false, through withRun like any run.
-- Additive, except the jobs kind check, which is replaced with the same list plus jobmap_step.
create table job_maps (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id),
  title text not null check (char_length(title) between 1 and 80),
  why text check (why is null or char_length(why) <= 400),
  steps jsonb not null default '[]'::jsonb check (jsonb_typeof(steps) = 'array' and jsonb_array_length(steps) <= 40),
  version integer not null default 1 check (version >= 1),
  budget_usd numeric(10, 2) not null default 5 check (budget_usd > 0 and budget_usd <= 50),
  state text not null default 'ready' check (state in ('ready', 'archived')),
  created_by text not null check (char_length(created_by) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index job_maps_org on job_maps (org_id, state, updated_at desc);
alter table job_maps enable row level security;
create policy org_rows on job_maps for all to authenticated using (org_id = (select public.jwt_org_id())) with check (org_id = (select public.jwt_org_id()));

create table job_map_runs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id),
  job_id uuid not null references job_maps(id) on delete cascade,
  version integer not null,
  practice boolean not null default false,
  state text not null default 'running' check (state in ('running', 'done', 'stopped')),
  steps jsonb not null check (jsonb_typeof(steps) = 'array'),
  budget_usd numeric(10, 2) not null check (budget_usd > 0 and budget_usd <= 50),
  spent_usd numeric(10, 4) not null default 0 check (spent_usd >= 0),
  started_by text not null check (char_length(started_by) <= 200),
  started_at timestamptz not null default now(),
  ended_at timestamptz
);
create index job_map_runs_job on job_map_runs (org_id, job_id, started_at desc);
create index job_map_runs_running on job_map_runs (org_id, state) where state = 'running';
alter table job_map_runs enable row level security;
create policy org_rows on job_map_runs for all to authenticated using (org_id = (select public.jwt_org_id())) with check (org_id = (select public.jwt_org_id()));

create table job_map_steps (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id),
  run_id uuid not null references job_map_runs(id) on delete cascade,
  key text not null check (key ~ '^[a-z0-9_]{1,30}$'),
  idx integer not null check (idx >= 0 and idx < 40),
  state text not null default 'waiting' check (state in ('waiting', 'queued', 'doing', 'holding', 'yours', 'blocked', 'done')),
  output text check (output is null or char_length(output) <= 8000),
  value numeric check (value is null or (value > -1e12 and value < 1e12)),
  previews jsonb check (previews is null or (jsonb_typeof(previews) = 'array' and jsonb_array_length(previews) <= 20)),
  action_ids uuid[] not null default '{}',
  agent_run_id uuid,
  attempts integer not null default 0 check (attempts >= 0 and attempts <= 5),
  why text check (why is null or char_length(why) <= 400),
  cost_usd numeric(10, 4) not null default 0 check (cost_usd >= 0),
  answered_by text check (answered_by is null or char_length(answered_by) <= 200),
  started_at timestamptz,
  ended_at timestamptz,
  unique (run_id, key)
);
create index job_map_steps_run on job_map_steps (org_id, run_id, idx);
create index job_map_steps_holding on job_map_steps (org_id, state) where state in ('holding', 'yours');
alter table job_map_steps enable row level security;
create policy org_rows on job_map_steps for all to authenticated using (org_id = (select public.jwt_org_id())) with check (org_id = (select public.jwt_org_id()));

-- a step's hidden doer: not listed with the business's agents (agents are born from steps in slice 3)
alter table agents add column if not exists shown boolean not null default true;

alter table jobs drop constraint jobs_kind_check;
alter table jobs add constraint jobs_kind_check check (kind in ('chain_step', 'report', 'goal_reading', 'shopify_privacy', 'shopify_billing', 'run_continue', 'handoff', 'answer', 'project_task', 'project_checkin', 'revise', 'learn', 'jobmap_step'));
