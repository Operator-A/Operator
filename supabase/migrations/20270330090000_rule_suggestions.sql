-- Suggested rules (docs/rules.md, saved rules slice 3, decided 2026-12-22): a rule a finished model step suggested, a send-back
-- note the owner asked to make a rule, or a line of an imported CLAUDE.md or SKILL.md. Each waits on its page (a department's,
-- or a job's) for the owner's Keep, Only for this job or Not this, and does nothing until then: a suggestion is never read by a
-- step. 14 days to decide; 3 waiting per page and 20 per business from runs and notes (an import up to 30 per page), in code
-- (SUGGEST_CAPS). Words only, like every rule. Additive: until it is applied, nothing is suggested and the pages show none.
create table rule_suggestions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id),
  scope text not null check (scope in ('dept', 'job')),
  dept_key text check (dept_key is null or char_length(dept_key) between 1 and 40),
  dept_name text check (dept_name is null or char_length(dept_name) between 1 and 40),
  job_id uuid references job_maps(id) on delete cascade,
  -- the job a run or a note came from, for "Only for <job>" on a department's suggestion
  from_job uuid references job_maps(id) on delete set null,
  source text not null check (source in ('run', 'send_back', 'import')),
  part text not null check (part in ('always', 'never', 'know')),
  text text not null check (char_length(text) between 1 and 240),
  why text not null default '' check (char_length(why) <= 300),
  run_id uuid,
  state text not null default 'waiting' check (state in ('waiting', 'kept', 'dropped', 'expired')),
  made_by text not null check (char_length(made_by) between 1 and 200),
  decided_by text check (decided_by is null or char_length(decided_by) <= 200),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  check ((scope = 'dept' and dept_key is not null and dept_name is not null and job_id is null) or (scope = 'job' and job_id is not null and dept_key is null))
);
create index rule_suggestions_waiting on rule_suggestions (org_id, state, created_at) where state = 'waiting';
alter table rule_suggestions enable row level security;
create policy org_rows on rule_suggestions for all to authenticated using (org_id = (select public.jwt_org_id())) with check (org_id = (select public.jwt_org_id()));
