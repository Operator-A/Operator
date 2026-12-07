-- Handbook slice 2: the brand_sections view kept the app before slice 1 working while it deployed. Nothing reads it
-- now (code reads handbook_sections, and check:handbook fails on any "brand_sections" in app code), so it goes.
drop view if exists brand_sections;
