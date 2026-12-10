-- Skills library, slice 2 (docs/skills.md, decided 2026-12-10): suggestions that wait for the owner's Keep. An agent may
-- suggest one new skill, or a change to the steps of one it opened, at the end of a run that finished; an agent that runs in
-- Claude through finish_run; a member's Claude through draft_skill. A suggestion is a model's words, stored as data: it never
-- loads into a run until the owner keeps it, and keeping it makes a new skill or a new version through the owner's own path.
-- Caps live in code (SKILL_CAPS in core/skill-rules.ts: 2 waiting per agent, 10 per business, 14 days); the checks here
-- only hold the shapes. Additive: nothing existing changes.
create table skill_suggestions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id),
  agent_id text check (agent_id is null or agent_id ~ '^[a-z0-9_]{1,60}$'),
  run_id uuid,
  skill_id uuid references skills(id) on delete cascade,
  base_version integer check (base_version is null or base_version >= 1),
  title text not null check (char_length(title) between 1 and 60),
  use_when text not null check (char_length(use_when) between 1 and 160),
  steps text not null check (char_length(steps) between 1 and 4000),
  why text check (why is null or char_length(why) <= 200),
  source text not null default 'run' check (source in ('run', 'routine', 'mcp')),
  made_by text not null check (char_length(made_by) between 1 and 200),
  outside boolean not null default true,
  state text not null default 'proposed' check (state in ('proposed', 'kept', 'discarded', 'expired')),
  decided_by text check (decided_by is null or char_length(decided_by) <= 200),
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index skill_suggestions_waiting on skill_suggestions (org_id, state, created_at desc);
alter table skill_suggestions enable row level security;
create policy org_rows on skill_suggestions for all to authenticated using (org_id = (select public.jwt_org_id())) with check (org_id = (select public.jwt_org_id()));
