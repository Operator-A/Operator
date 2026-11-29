-- A copy of each community pack a business added (packs slice 7, docs/packs.md): kept in org_packs with source
-- 'community', so the department keeps its newer-version offers and Reset even if the pack later leaves the community
-- repo. Like every own pack it is checked again on every read and grants nothing.
alter table org_packs drop constraint if exists org_packs_source_check;
alter table org_packs add constraint org_packs_source_check check (source in ('upload', 'export', 'community'));
