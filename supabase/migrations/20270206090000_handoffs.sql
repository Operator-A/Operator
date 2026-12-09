-- Hand-offs, slice 1 (docs/handoffs.md): Avery hands work to the agents directly under it on the org chart.
-- An ask is one question a person typed: the chat run that planned it, one budget, one state, one answer at the end.
-- A hand-off is one task in it, from one agent to an agent directly under it, run through withRun as that agent's own
-- run. The Can do row "Hand out work" is stored in trust_levels as the tool hand_out_work; it alone may be 'off' (no
-- row means Ask me, where every new ability starts). The jobs table takes one more kind, handoff. Additive only;
-- until this runs, Avery answers as before and says hand-offs aren't set up yet.
create table asks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id),
  agent_id text not null check (agent_id ~ '^[a-z0-9_]{1,60}$'),
  run_id uuid,
  question text not null check (char_length(question) between 1 and 1000),
  asked_by text not null check (char_length(asked_by) between 1 and 200),
  budget_usd numeric(6, 2) not null check (budget_usd > 0 and budget_usd <= 5),
  state text not null check (state in ('waiting_ok', 'working', 'rolling_up', 'done', 'stopped', 'skipped', 'failed')),
  spent_usd numeric(10, 4) not null default 0 check (spent_usd >= 0),
  answer_run_id uuid,
  decided_by text check (decided_by is null or char_length(decided_by) <= 200),
  created_at timestamptz not null default now(),
  started_at timestamptz,
  ended_at timestamptz
);
create index asks_run on asks (org_id, run_id);
create index asks_open on asks (org_id, state, created_at) where state in ('waiting_ok', 'working', 'rolling_up');
alter table asks enable row level security;
create policy org_rows on asks for all to authenticated using (org_id = (select public.jwt_org_id())) with check (org_id = (select public.jwt_org_id()));

create table handoffs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id),
  ask_id uuid not null references asks(id) on delete cascade,
  depth smallint not null check (depth between 1 and 3),
  from_agent text not null check (from_agent ~ '^[a-z0-9_]{1,60}$'),
  from_run uuid,
  to_agent text not null check (to_agent ~ '^[a-z0-9_]{1,60}$'),
  to_run uuid,
  task text not null check (char_length(task) between 1 and 1000),
  cap_usd numeric(6, 2) not null check (cap_usd >= 0 and cap_usd <= 5),
  state text not null check (state in ('waiting_ok', 'queued', 'working', 'done', 'failed', 'stopped', 'refused')),
  result text check (result is null or char_length(result) <= 2000),
  outside boolean not null default false,
  cost_usd numeric(10, 4) not null default 0 check (cost_usd >= 0),
  created_at timestamptz not null default now(),
  started_at timestamptz,
  ended_at timestamptz
);
create index handoffs_ask on handoffs (org_id, ask_id);
create index handoffs_created on handoffs (org_id, created_at);
alter table handoffs enable row level security;
create policy org_rows on handoffs for all to authenticated using (org_id = (select public.jwt_org_id())) with check (org_id = (select public.jwt_org_id()));

alter table trust_levels drop constraint trust_levels_level_check;
alter table trust_levels add constraint trust_levels_level_check check (level in ('draft', 'act_undo', 'act') or (tool = 'hand_out_work' and level = 'off'));

alter table jobs drop constraint jobs_kind_check;
alter table jobs add constraint jobs_kind_check check (kind in ('chain_step', 'report', 'goal_reading', 'shopify_privacy', 'shopify_billing', 'run_continue', 'handoff'));
