-- Change this business's key (docs/tenancy.md, "Changing a business's key", decided 2026-12-21). When the owner
-- changes the key, the new data key goes in key_id/wrapped and the old one is kept, still wrapped, in prev_* until
-- every saved key and sign-in is locked again with the new one; then prev_* is cleared, which destroys the old key.
-- changed_at is when the owner last changed it. Still one row per org, never a plain key.
-- Until this is applied, Change key says so and changes nothing.
alter table public.org_keys add column if not exists prev_key_id text check (prev_key_id is null or length(prev_key_id) <= 100);
alter table public.org_keys add column if not exists prev_wrapped text
  check (prev_wrapped is null or (((prev_wrapped like 'v3.%') or (prev_wrapped like 'kms1.%')) and length(prev_wrapped) <= 1000));
alter table public.org_keys add column if not exists prev_wrap_key_id text check (prev_wrap_key_id is null or length(prev_wrap_key_id) <= 100);
alter table public.org_keys add column if not exists changed_at timestamptz;
-- the old key is whole or gone: all three prev columns are set together or cleared together
alter table public.org_keys drop constraint if exists org_keys_prev_whole;
alter table public.org_keys add constraint org_keys_prev_whole
  check ((prev_key_id is null) = (prev_wrapped is null) and (prev_key_id is null) = (prev_wrap_key_id is null));
