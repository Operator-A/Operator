-- Channels, slice 2 (docs/channels.md, decided 2026-12-11): Approve and Not now on a card that folds, and an answer's
-- options, as buttons in the member's own Telegram chat. Additive only; until this runs cards keep their Open button
-- only and nothing is decided from Telegram.
--   channel_taps: one row per button: only a sha256 of its random token, the card, the member it was made for, what it
--     does, 24 hours, used once (the card's other buttons for that member are spent with it).
--   channel_sends.closed_at: when a card's message was changed to how it ended (its buttons taken away).
--   channel_sends.bundle: the row's message carried several cards (a bundle only opens the Inbox and is never edited).

create table channel_taps (
  org_id uuid not null references orgs(id),
  tap_hash text not null check (tap_hash ~ '^[0-9a-f]{64}$'),
  member_id uuid not null references members(id) on delete cascade,
  kind text not null check (kind in ('telegram')),
  card_key text not null check (char_length(card_key) between 1 and 80),
  act text not null check (act in ('approve', 'not_now', 'answer')),
  choice smallint check (choice is null or choice between 0 and 9),
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (org_id, tap_hash),
  check ((act = 'answer') = (choice is not null))
);
create index channel_taps_card on channel_taps (org_id, member_id, kind, card_key);
alter table channel_taps enable row level security;
create policy org_rows on channel_taps for all to authenticated using (org_id = (select public.jwt_org_id())) with check (org_id = (select public.jwt_org_id()));

alter table channel_sends add column closed_at timestamptz;
alter table channel_sends add column bundle boolean not null default false;
