-- Projects, slice 2 (docs/projects.md, decided 2026-12-09): Ask me and Go. In those modes the project's owner agent
-- checks in each morning and when a task reaches Check (a `project_checkin` job, one run through withRun with trigger
-- "project"), at most 6 times a day per project. A check-in may plan up to 4 tasks (each checked in code against the
-- chart, the caps and the budget), check a task in Go, and leave one note. In Ask me its plan waits on one card for an
-- approver's Go or Not now and closes after a day; in Go it starts at once. New projects start at Ask me (decision 2).
-- Additive, except the jobs kind check, which is replaced with the same list plus project_checkin.
create table project_checkins (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id),
  project_id uuid not null references projects(id) on delete cascade,
  reason text not null check (reason in ('morning', 'check')),
  day date not null,
  state text not null default 'queued' check (state in ('queued', 'running', 'waiting', 'started', 'skipped', 'expired', 'empty', 'failed')),
  run_id uuid,
  tasks jsonb not null default '[]'::jsonb,
  dropped jsonb not null default '[]'::jsonb,
  note text check (note is null or char_length(note) <= 280),
  cap_usd numeric(10, 4) not null default 0 check (cap_usd >= 0),
  cost_usd numeric(10, 4) not null default 0 check (cost_usd >= 0),
  decided_by text check (decided_by is null or char_length(decided_by) <= 200),
  created_at timestamptz not null default now(),
  ended_at timestamptz,
  decided_at timestamptz
);
create index project_checkins_project on project_checkins (org_id, project_id, day);
create index project_checkins_waiting on project_checkins (org_id, state) where state = 'waiting';
alter table project_checkins enable row level security;
create policy org_rows on project_checkins for all to authenticated using (org_id = (select public.jwt_org_id())) with check (org_id = (select public.jwt_org_id()));

alter table projects alter column mode set default 'ask';

alter table jobs drop constraint jobs_kind_check;
alter table jobs add constraint jobs_kind_check check (kind in ('chain_step', 'report', 'goal_reading', 'shopify_privacy', 'shopify_billing', 'run_continue', 'handoff', 'answer', 'project_task', 'project_checkin'));
