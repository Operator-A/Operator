-- The Handbook (handbook slice 1, docs/handbook.md). The brand book becomes the Voice chapter of the Handbook, so its
-- table is renamed and its section list widened: About us, and five Policies sections (shipping, returns and refunds,
-- discounts, selling to other businesses, customer care), each a fixed shape checked in code (core/handbook-rules.ts). department_id is
-- for department pages (slice 3) and stays empty until then. Rows, ids, the one-kept index and the org_rows policy
-- carry over with the rename.
alter table brand_sections rename to handbook_sections;
alter index brand_sections_one_kept rename to handbook_sections_one_kept;
alter index brand_sections_state rename to handbook_sections_state;
alter table handbook_sections drop constraint if exists brand_sections_section_check;
alter table handbook_sections add constraint handbook_sections_section_check check (section in (
  'about', 'why', 'who', 'story', 'voice', 'topics', 'look', 'shipping', 'returns', 'discounts', 'bulk', 'care'
));
alter table handbook_sections add column department_id uuid;

-- The app before this slice reads brand_sections: this view keeps it working while the new code deploys, held to
-- each org's rows by the table's own policy (security_invoker). Handbook slice 2's migration removes it.
create view brand_sections with (security_invoker = true) as select * from handbook_sections;

-- The brand_book tool is now the handbook tool: agents that held it keep it under its new id.
update agent_defs set spec = replace(spec::text, '"brand_book"', '"handbook"')::jsonb where spec::text like '%"brand_book"%';
