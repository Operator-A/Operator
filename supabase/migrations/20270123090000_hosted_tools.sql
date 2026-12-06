-- Connections at a glance slice 4b (decided 2026-12-05): a hosted server's other tools.
-- tools_listed: every tool the server listed at its last tool check (name, title, description cut,
--   read-only flag, plain inputs, fingerprint), at most 200; its words are the server's, untrusted.
-- tools_on: the extra read-only tools the owner turned on, by name, with the fingerprint each was
--   turned on with. A tool that changes or stops saying it only reads is turned off at the next check.
-- Both live on the business's own mcp_connections row, so tenancy and the org_rows policy already cover them.
alter table public.mcp_connections add column if not exists tools_listed jsonb;
alter table public.mcp_connections add column if not exists tools_on jsonb not null default '{}'::jsonb;
