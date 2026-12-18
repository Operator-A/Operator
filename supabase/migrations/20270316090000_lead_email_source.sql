-- Apollo slice 2 (docs/apollo.md, decided 2026-12-17): where a lead's email came from, and when code spent an Apollo
-- credit looking one up for it. Additive only: rows saved before this have no source, and the app saves leads without
-- these columns until it is applied (Apollo lookups wait for it).
alter table public.wholesale_leads
  add column if not exists email_source text,
  add column if not exists apollo_checked_at timestamp with time zone;

alter table public.wholesale_leads drop constraint if exists wholesale_leads_email_source_check;
alter table public.wholesale_leads
  add constraint wholesale_leads_email_source_check check (email_source is null or email_source in ('website', 'apollo'));

-- today's lookups are counted by apollo_checked_at
create index if not exists wholesale_leads_org_apollo_checked on public.wholesale_leads (org_id, apollo_checked_at) where apollo_checked_at is not null;
