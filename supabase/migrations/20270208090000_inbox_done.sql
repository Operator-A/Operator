-- FYIs marked done in the Inbox (docs/inbox.md, decided 2026-12-09): an approver's Done hides an FYI card for everyone in
-- the business until what it says changes. card_key is the card's id plus a short fingerprint of its words
-- (dashboard/inbox-rules.ts doneKey), so a new failed run or a new receipt to find comes back as a new card. Only FYIs:
-- Approve and Answer cards leave when they are decided. Rows older than 30 days are not read. Additive only; until this
-- runs the Inbox shows every FYI and Done says it can't be saved yet.
create table inbox_done (
  org_id uuid not null references orgs(id),
  card_key text not null check (char_length(card_key) between 1 and 160),
  title text not null check (char_length(title) <= 200),
  done_by text check (done_by is null or char_length(done_by) <= 200),
  done_at timestamptz not null default now(),
  primary key (org_id, card_key)
);
create index inbox_done_at on inbox_done (org_id, done_at);
alter table inbox_done enable row level security;
create policy org_rows on inbox_done for all to authenticated using (org_id = (select public.jwt_org_id())) with check (org_id = (select public.jwt_org_id()));
