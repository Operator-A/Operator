-- Report to-dos (docs/dept-reports.md, report to-dos slice 1, decided 2026-12-27): each suggestion a department report writes
-- (For you, Change a job, New job) is kept here as a to-do, so it lasts past that one report. An approver ticks it done or
-- skips it on the report page (slice 2: also through a member's connected app); this row keeps who marked it, through which
-- app (null: in OPERATOR) and when, and the app's short note. The next report reads the open and recently closed to-dos
-- fenced as data, so it doesn't write the same one again. A to-do is data: marking one never approves, sends, saves a job or
-- changes a cap. Caps in code (TODO_CAPS in core/report-todo-rules.ts). Additive: until it is applied, reports show their
-- suggestions as before, with nothing to tick.
create table report_todos (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id),
  department text not null check (char_length(department) between 1 and 60),
  kind text not null check (kind in ('you', 'change', 'new')),
  where_label text not null default '' check (char_length(where_label) <= 120),
  title text not null check (char_length(title) between 1 and 120),
  why text not null default '' check (char_length(why) <= 300),
  -- the suggestion's button, built in code from the department's own job ids (an address inside OPERATOR)
  href text not null check (char_length(href) <= 1500 and href like '/%'),
  job_id uuid,
  -- the report that first suggested it
  report_id uuid not null,
  state text not null default 'open' check (state in ('open', 'done', 'skipped')),
  marked_by text check (marked_by is null or char_length(marked_by) <= 200),
  marked_via text check (marked_via is null or char_length(marked_via) <= 80),
  marked_at timestamptz,
  note text check (note is null or char_length(note) <= 280),
  created_at timestamptz not null default now()
);
create index report_todos_dept on report_todos (org_id, department, state, created_at desc);
alter table report_todos enable row level security;
create policy org_rows on report_todos for all to authenticated using (org_id = (select public.jwt_org_id())) with check (org_id = (select public.jwt_org_id()));
