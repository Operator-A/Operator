-- Making a job by talking (docs/job-maps.md, decided 2026-12-14): the turns of the owner's talk with OPERATOR about one job
-- draft. Each owner message, each OPERATOR reply (one answer, at most one question with 2 to 4 answer chips, and the steps it
-- added or changed, worked out in code) and, later, a note of a hand edit. A reply is a model's words and the map it changes
-- is a draft (job_drafts): data that never runs, never grants a tool, and becomes a job only through the owner's own Save
-- map. Additive: until it is applied, the New job chat says the change isn't applied yet and nothing else changes.
create table job_draft_turns (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id),
  draft_id uuid not null references job_drafts(id) on delete cascade,
  role text not null check (role in ('owner', 'operator', 'note')),
  text text not null default '' check (char_length(text) <= 2000),
  ask text not null default '' check (char_length(ask) <= 300),
  chips text[] not null default '{}',
  change jsonb,
  run_id uuid,
  created_at timestamptz not null default now()
);
create index job_draft_turns_draft on job_draft_turns (org_id, draft_id, created_at);
alter table job_draft_turns enable row level security;
create policy org_rows on job_draft_turns for all to authenticated using (org_id = (select public.jwt_org_id())) with check (org_id = (select public.jwt_org_id()));
