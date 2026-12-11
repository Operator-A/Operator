-- Sites and sign-ins (docs/browser.md, agents browse the web slice 2): the sites a business lists for its agents'
-- browser, and a site's saved sign-in. The owner signs in in a live browser; OPERATOR never sees the password. Only
-- the id of the browser's saved session (a Browserbase Context) is kept, sealed in the vault (`context_sealed`, opened
-- only by integrations/mcp.ts). `agents` are the agents the owner picked to open the site signed in. `can_send` is for
-- slice 3 (sending forms) and stays false until then. Caps live in code (SITE_CAPS in core/browser-site-rules.ts).
-- Additive: until this runs, the Sites tab says it isn't set up yet and every agent looks signed out at any public site.
create table browser_sites (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id),
  host text not null check (char_length(host) between 4 and 253 and host ~ '^[a-z0-9.-]+$'),
  agents text[] not null default '{}' check (cardinality(agents) <= 20),
  status text not null default 'none' check (status in ('none', 'signed_in', 'expired')),
  context_sealed text check (context_sealed is null or char_length(context_sealed) <= 2000),
  pending_session text check (pending_session is null or pending_session ~ '^[A-Za-z0-9_-]{1,80}$'),
  pending_at timestamptz,
  can_send boolean not null default false,
  signed_in_at timestamptz,
  added_by text not null check (char_length(added_by) between 1 and 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, host)
);
alter table browser_sites enable row level security;
create policy org_rows on browser_sites for all to authenticated using (org_id = (select public.jwt_org_id())) with check (org_id = (select public.jwt_org_id()));
