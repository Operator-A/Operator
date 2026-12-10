-- Projects slice 3 (docs/projects.md, "A task that runs a chain"): a task may run one of the business's saved chains
-- instead of one agent's run. chain_key names the chain in the saved crew flow (read again when it starts); chain_id is
-- the chain run it started, so the chain's end moves the task to Check (or back to To do). Additive: both start empty.
alter table project_tasks add column if not exists chain_key text check (chain_key is null or chain_key ~ '^[a-z0-9_-]{1,40}$');
alter table project_tasks add column if not exists chain_id uuid;
create index if not exists project_tasks_chain on project_tasks (org_id, chain_id) where chain_id is not null;
