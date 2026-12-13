-- Jobs slice 5a (docs/job-maps.md, decided 2026-12-13): files between job steps. One row per file a step hands on: a
-- picture a picture step made, a file the owner uploaded on their own step, or the picture they picked from an earlier
-- step (a second row for the same kept file). Files are kept in the private job-files bucket under the business's id and
-- the run's, named by the file's own id, read only through short signed links made on the server, and deleted by the
-- scheduler 90 days on. A file is data: it never picks a recipient, URL, product or category. Additive: until it is
-- applied, picture and upload steps say the change isn't applied yet and every other step runs as before.
insert into storage.buckets (id, name, public) values ('job-files', 'job-files', false) on conflict (id) do nothing;
create table job_files (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id),
  run_id uuid not null references job_map_runs(id) on delete cascade,
  step_key text not null check (char_length(step_key) between 1 and 30),
  path text not null check (char_length(path) between 1 and 200),
  name text not null check (char_length(name) between 1 and 120),
  kind text not null check (kind in ('picture', 'file')),
  mime text not null check (mime in ('image/png', 'image/jpeg', 'image/webp', 'application/pdf')),
  bytes integer not null check (bytes > 0 and bytes <= 20971520),
  made_by text not null check (made_by in ('you', 'model')),
  model text check (char_length(model) <= 60),
  cost_usd numeric(10, 4) not null default 0,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index job_files_run on job_files (org_id, run_id, step_key);
create index job_files_expiry on job_files (org_id, expires_at);
alter table job_files enable row level security;
create policy org_rows on job_files for all to authenticated using (org_id = (select public.jwt_org_id())) with check (org_id = (select public.jwt_org_id()));
