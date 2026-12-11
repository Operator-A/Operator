-- Approval cards, slice 3 (docs/trust.md, decided 2026-12-11): Talk to the agent on a card. An approver writes to the
-- agent that wrote a draft, about that draft; each message is one run of that agent through withRun (trigger "chat")
-- with its read tools only, no write tools, at most $0.25, and at most 10 messages from people per card (TALK_CAPS in
-- core/talk-rules.ts). Both sides are kept here: a person's words (who 'person', with their member id) and the agent's
-- reply (who 'agent', its words, shown as such). Revise with this sends the card back with the person's own lines as the
-- note, and the revision run reads this thread as data. Additive only; until this runs, Talk says it isn't set up yet.
create table approval_talk (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id),
  approval_id uuid not null references approvals(id) on delete cascade,
  who text not null check (who in ('person', 'agent')),
  member_id uuid references members(id) on delete set null,
  text text not null check (char_length(text) between 1 and 3000),
  run_id uuid,
  cost_usd numeric(10, 4) not null default 0 check (cost_usd >= 0),
  created_at timestamptz not null default now()
);
create index approval_talk_card on approval_talk (org_id, approval_id, created_at);
alter table approval_talk enable row level security;
create policy org_rows on approval_talk for all to authenticated using (org_id = (select public.jwt_org_id())) with check (org_id = (select public.jwt_org_id()));
