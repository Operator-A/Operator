-- The Brand book (brand book slice 1, docs/brand-book.md). One row per version of one of a business's six brand
-- sections. A version starts as a draft (from the interview, the Edit form, Claude through draft_brand, or an
-- agent's brand_draft) and counts only once the owner keeps it; keeping marks the version it replaces as replaced.
-- Only kept rows reach agents (the brand card in every run, the brand_book tool, get_brand). Fields are checked
-- against the section's shape and caps in code (core/brand-rules.ts) before they are saved and again when read.
create table brand_sections (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs(id),
  section text not null check (section in ('why', 'who', 'story', 'voice', 'topics', 'look')),
  version int not null check (version between 1 and 9999),
  state text not null default 'draft' check (state in ('draft', 'kept', 'replaced', 'discarded')),
  fields jsonb not null check (jsonb_typeof(fields) = 'object' and pg_column_size(fields) <= 65536),
  source text not null check (source in ('interview', 'edit', 'mcp', 'agent')),
  run_id uuid,
  made_by text not null check (char_length(made_by) between 1 and 320),
  kept_by text check (kept_by is null or char_length(kept_by) <= 320),
  kept_at timestamptz,
  created_at timestamptz not null default now(),
  unique (org_id, section, version)
);
-- at most one kept version of a section per business
create unique index brand_sections_one_kept on brand_sections (org_id, section) where state = 'kept';
create index brand_sections_state on brand_sections (org_id, state);
alter table brand_sections enable row level security;
create policy org_rows on brand_sections for all to authenticated using (org_id = (select public.jwt_org_id())) with check (org_id = (select public.jwt_org_id()));
