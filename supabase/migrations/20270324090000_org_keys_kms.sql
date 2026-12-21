-- The key service (docs/tenancy.md, "The key service", decided 2026-12-21). An org's data key may now be wrapped
-- by AWS KMS (`kms1.` + the key service's ciphertext, bound to the org as encryption context) as well as by
-- MCP_SECRET_KEY (`v3.`). `moved_from` names the MCP_SECRET_KEY wrapper a key was moved off (its id says nothing
-- about the key), so Settings › System can ask for MCP_SECRET_KEY to get a new value once. Still one row per org,
-- never a plain key.
-- Until this is applied, keys stay wrapped by MCP_SECRET_KEY: the move onto the key service is refused by the old
-- rule, logged, and tried again on the next read.
alter table public.org_keys drop constraint if exists org_keys_wrapped_check;
alter table public.org_keys add constraint org_keys_wrapped_check
  check (((wrapped like 'v3.%') or (wrapped like 'kms1.%')) and length(wrapped) <= 1000);
alter table public.org_keys add column if not exists moved_from text check (moved_from is null or length(moved_from) <= 100);
