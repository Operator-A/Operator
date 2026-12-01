-- Code work (engineering isolation slice 2, docs/engineering.md): the repo an agent that runs in Claude works in,
-- picked by an approver from the repos turned on for GitHub, and how many pull requests it may have open at once
-- (start 1, at most 3; core/code-work-rules.ts). Columns only: agents already has org_id, row level security
-- and its org_rows policy. Until this is applied, no agent has a repo and fires go on as before.
alter table public.agents add column if not exists repo text;
alter table public.agents add column if not exists max_open_prs smallint not null default 1;
alter table public.agents drop constraint if exists agents_max_open_prs_check;
alter table public.agents add constraint agents_max_open_prs_check check (max_open_prs between 1 and 3);
alter table public.agents drop constraint if exists agents_repo_check;
alter table public.agents add constraint agents_repo_check check (repo is null or repo ~ '^[A-Za-z0-9_.-]{1,39}/[A-Za-z0-9_.-]{1,100}$');
