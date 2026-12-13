-- Overview map, slice 2 (docs/overview.md, decided 2026-12-13): "Jobs change over time". Once a day the scheduler counts
-- who does each step of the business's saved job maps (AI does it, AI drafts and you check, you, code) and keeps one row
-- per business per day, so the Overview can draw today's bar beside the one from 4 weeks ago. Counts only, worked out in
-- code; no model reads or writes it, and nothing here changes what a step may do. Additive: until it is applied the
-- Overview shows only today's bar and the scheduler skips the count.
create table handoff_days (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id),
  day date not null,
  by_ai integer not null default 0 check (by_ai between 0 and 10000),
  by_check integer not null default 0 check (by_check between 0 and 10000),
  by_you integer not null default 0 check (by_you between 0 and 10000),
  by_code integer not null default 0 check (by_code between 0 and 10000),
  counted_at timestamptz not null default now(),
  unique (org_id, day)
);
create index handoff_days_recent on handoff_days (org_id, day desc);
alter table handoff_days enable row level security;
create policy org_rows on handoff_days for all to authenticated using (org_id = (select public.jwt_org_id())) with check (org_id = (select public.jwt_org_id()));
