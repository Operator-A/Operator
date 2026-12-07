-- Handbook slice 4 (docs/handbook.md): Still true? and handbook_draft.
-- checked_at is when the owner last tapped "Yes, still true" on a kept section or department page. A kept row asks
-- Still true? once the later of kept_at and checked_at is 90 days old, worked out in code (core/handbook-rules.ts).
alter table handbook_sections add column if not exists checked_at timestamptz;
-- The brand_draft tool is now handbook_draft: agents that held it keep it under its new id (core/agent-spec.ts maps
-- the old id too, for a spec or pack saved before the rename).
update agent_defs set spec = replace(spec::text, '"brand_draft"', '"handbook_draft"')::jsonb where spec::text like '%"brand_draft"%';
