-- Picking a job chat up again (docs/job-maps.md, decided 2026-12-14): a chat knows the saved job it belongs to, when the owner
-- last saved from it, and when it last changed, so New job can list the chats never saved and a saved job's page can reopen
-- its own chat. Additive: until it is applied, New job lists no chats and Talk to OPERATOR says the change isn't applied yet.
alter table job_drafts
  add column job_id uuid references job_maps(id) on delete set null,
  add column saved_at timestamptz,
  add column updated_at timestamptz not null default now();
update job_drafts set updated_at = created_at;
create index job_drafts_open on job_drafts (org_id, updated_at desc) where saved_at is null;
create index job_drafts_job on job_drafts (org_id, job_id) where job_id is not null;
