-- Agent desk, slice 2 (docs/desk.md): files on an agent's desk. The owner adds price lists and plans; a run saves its
-- own work as text. Files are kept in the private `desk` bucket under the business's id, then the agent's, named by the
-- row's id; they are read only on the server (desk_read) or through short signed links. A removed file keeps its row
-- with removed_at for 30 days, then the scheduler deletes the file and the row. Until this runs, the Desk's Files card
-- shows "Files aren't set up yet" and the desk tools say the same.
insert into storage.buckets (id, name, public) values ('desk', 'desk', false) on conflict (id) do nothing;
create table desk_files (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id),
  agent_id text not null check (agent_id ~ '^[a-z0-9_]{1,60}$'),
  name text not null check (char_length(name) between 1 and 120),
  ext text not null check (ext in ('txt', 'md', 'csv', 'tsv', 'json', 'pdf', 'xlsx')),
  path text not null check (char_length(path) between 1 and 200),
  bytes integer not null check (bytes between 0 and 5242880),
  source text not null check (source in ('owner', 'agent')),
  trust text not null default 'note' check (trust in ('note', 'data')),
  run_id uuid,
  added_by text not null check (char_length(added_by) between 1 and 200),
  created_at timestamptz not null default now(),
  removed_at timestamptz
);
create index desk_files_agent on desk_files (org_id, agent_id) where removed_at is null;
create index desk_files_removed on desk_files (org_id, removed_at) where removed_at is not null;
alter table desk_files enable row level security;
create policy org_rows on desk_files for all to authenticated using (org_id = (select public.jwt_org_id())) with check (org_id = (select public.jwt_org_id()));
