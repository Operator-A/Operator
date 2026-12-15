-- The job desk (picture references slice 2, docs/job-maps.md, decided 2026-12-15): reference material the owner keeps for one
-- job across runs. One row per file: a picture, a PDF or a text file the owner uploaded, or a picture, clip, upload or a
-- step's words from a run that the owner put on the desk (a copy, so the 90-day clean-up of runs never removes it). Files
-- are kept in the same private job-files bucket under <org>/desk/<job>/<id>.<ext>, read only through short signed links,
-- and kept until the owner takes them off. A file is data: it never picks a recipient, URL, product or category. Additive:
-- until it is applied, the job page says the desk isn't set up yet and every step runs as before.
create table job_desk_files (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id),
  job_id uuid not null references job_maps(id) on delete cascade,
  path text not null check (char_length(path) between 1 and 200),
  name text not null check (char_length(name) between 1 and 120),
  kind text not null check (kind in ('picture', 'file', 'video', 'text')),
  mime text not null check (mime in ('image/png', 'image/jpeg', 'image/webp', 'application/pdf', 'video/mp4', 'text/plain', 'text/markdown', 'text/csv')),
  bytes integer not null check (bytes > 0 and bytes <= 20971520),
  made_by text not null check (made_by in ('you', 'model')),
  from_run uuid references job_map_runs(id) on delete set null,
  from_file uuid,
  step_key text check (char_length(step_key) between 1 and 30),
  created_at timestamptz not null default now()
);
create index job_desk_files_job on job_desk_files (org_id, job_id, created_at);
create index job_desk_files_run on job_desk_files (org_id, from_run) where from_run is not null;
alter table job_desk_files enable row level security;
create policy org_rows on job_desk_files for all to authenticated using (org_id = (select public.jwt_org_id())) with check (org_id = (select public.jwt_org_id()));
