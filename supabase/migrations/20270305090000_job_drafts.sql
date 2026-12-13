-- Jobs slice 4b (docs/job-maps.md, decided 2026-12-13): a job drafted from the owner's words, or sent by a member's Claude
-- through draft_job, waits here until the owner opens it in the editor. A draft is a model's words, cleaned in code
-- (core/job-draft-rules.ts) and stored as data: it never runs, never grants a tool, and becomes a job only through the
-- owner's own Save map. Additive: until it is applied, Draft the steps and draft_job say the change isn't applied yet and
-- nothing else changes.
create table job_drafts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id),
  source text not null check (source in ('words', 'claude')),
  words text not null default '' check (char_length(words) <= 1500),
  map jsonb not null,
  left_out text[] not null default '{}',
  made_by text not null,
  created_at timestamptz not null default now()
);
create index job_drafts_recent on job_drafts (org_id, created_at desc);
alter table job_drafts enable row level security;
create policy org_rows on job_drafts for all to authenticated using (org_id = (select public.jwt_org_id())) with check (org_id = (select public.jwt_org_id()));
