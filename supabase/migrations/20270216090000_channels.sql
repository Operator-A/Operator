-- Channels, slice 1 (docs/channels.md, decided 2026-12-11): a member links a Telegram chat to themselves in one business,
-- and OPERATOR sends that chat the member's own new Approve and Answer cards, in words written by code, with an
-- Open in OPERATOR button. Additive only; until this runs Settings › Channels says it can't link yet and nothing is sent.
--   member_channels: one linked chat per member, per kind, per business; what the member wants sent and their quiet hours.
--   channel_codes:   one-time link codes (only a sha256 of each is kept), 10 minutes, used once.
--   channel_sends:   which card went to which member and when (caps, bundling, and editing the message after a decision).
--   member_for_chat(kind, chat): which members in which businesses a chat is linked to. Returns only org ids and member
--     ids, on the service role only, like org_for_shop: the one Telegram bot serves every business, so a message from a
--     chat (/stop) is matched to its businesses this way, then handled as each through withOrg.

create table member_channels (
  org_id uuid not null references orgs(id),
  member_id uuid not null references members(id) on delete cascade,
  kind text not null check (kind in ('telegram')),
  chat_id text not null check (chat_id ~ '^-?[0-9]{1,20}$'),
  handle text check (handle is null or handle ~ '^[A-Za-z0-9_]{1,64}$'),
  wants jsonb not null default '{"approve": true, "answer": true, "fix": false, "brief": false}'::jsonb check (jsonb_typeof(wants) = 'object'),
  quiet_from smallint not null default 21 check (quiet_from between 0 and 23),
  quiet_to smallint not null default 8 check (quiet_to between 0 and 23),
  linked_at timestamptz not null default now(),
  primary key (org_id, member_id, kind),
  unique (org_id, kind, chat_id)
);
create index member_channels_chat on member_channels (kind, chat_id);
alter table member_channels enable row level security;
create policy org_rows on member_channels for all to authenticated using (org_id = (select public.jwt_org_id())) with check (org_id = (select public.jwt_org_id()));

create table channel_codes (
  org_id uuid not null references orgs(id),
  code_hash text not null check (code_hash ~ '^[0-9a-f]{64}$'),
  member_id uuid not null references members(id) on delete cascade,
  kind text not null check (kind in ('telegram')),
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (org_id, code_hash)
);
create index channel_codes_member on channel_codes (org_id, member_id, created_at);
alter table channel_codes enable row level security;
create policy org_rows on channel_codes for all to authenticated using (org_id = (select public.jwt_org_id())) with check (org_id = (select public.jwt_org_id()));

create table channel_sends (
  org_id uuid not null references orgs(id),
  member_id uuid not null references members(id) on delete cascade,
  kind text not null check (kind in ('telegram')),
  card_key text not null check (char_length(card_key) between 1 and 80),
  message_id bigint,
  sent_at timestamptz not null default now(),
  primary key (org_id, member_id, kind, card_key)
);
create index channel_sends_at on channel_sends (org_id, member_id, sent_at);
alter table channel_sends enable row level security;
create policy org_rows on channel_sends for all to authenticated using (org_id = (select public.jwt_org_id())) with check (org_id = (select public.jwt_org_id()));

create or replace function member_for_chat(p_kind text, p_chat text)
returns table (org_id uuid, member_id uuid)
language sql stable security definer set search_path = public, pg_temp
as $$
  select c.org_id, c.member_id from member_channels c
  where p_kind = 'telegram' and p_chat ~ '^-?[0-9]{1,20}$' and c.kind = p_kind and c.chat_id = p_chat
  limit 20
$$;

revoke all on function member_for_chat(text, text) from public;
revoke all on function member_for_chat(text, text) from anon, authenticated;
grant execute on function member_for_chat(text, text) to service_role;
