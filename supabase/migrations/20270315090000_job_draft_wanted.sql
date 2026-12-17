-- Problems feed slice 2 (docs/problems.md, decided 2026-12-16): what a job draft wanted that OPERATOR has no tool for. A tool
-- or action id a reply named that isn't in the catalog, a step kind OPERATOR doesn't know, or the few words a reply put on an
-- owner's step it made because nothing listed could do it. A model's words, cleaned in code to short names (at most 12 a
-- draft), kept as data and only counted by list_problems. Additive: until it is applied, drafts are kept without it.
alter table job_drafts add column if not exists wanted jsonb not null default '[]'::jsonb
  check (jsonb_typeof(wanted) = 'array' and jsonb_array_length(wanted) <= 12);
