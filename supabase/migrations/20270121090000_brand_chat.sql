-- The brand interview (brand book slice 3, docs/brand-book.md). One row per message on a section's interview page:
-- the person's (role owner; kind paste when it is a document they pasted in, which the agent reads as data) or the
-- reply of the agent in the company seat (role agent), with the run that answered it, the lines code added under the
-- reply (what it saved), the question it is on, and the draft version it saved, if any. Read back newest first per
-- section. A draft saved from here still counts only once the owner keeps it (brand_sections).
create table brand_chat (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id),
  section text not null check (section in ('why', 'who', 'story', 'voice', 'topics', 'look')),
  role text not null check (role in ('owner', 'agent')),
  kind text not null default 'say' check (kind in ('say', 'paste')),
  text text not null check (char_length(text) <= 8000),
  run_id uuid,
  notes jsonb not null default '[]'::jsonb,
  step smallint check (step is null or step between 1 and 20),
  draft_id uuid references brand_sections(id) on delete set null,
  made_by text check (made_by is null or char_length(made_by) <= 320),
  created_at timestamptz not null default now()
);
create index brand_chat_at on brand_chat (org_id, section, created_at desc);
alter table brand_chat enable row level security;
create policy org_rows on brand_chat for all to authenticated using (org_id = (select public.jwt_org_id())) with check (org_id = (select public.jwt_org_id()));
