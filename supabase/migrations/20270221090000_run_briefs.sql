-- Run briefs (docs/run-briefs.md, run summaries slice 1): what a run hands back in fixed parts (one line, found, missing,
-- next steps, a folded write-up) plus code's own notes as chips, kept on the run so the run page shows it at a glance.
-- The parts are a model's words and data, written by code after cleanBrief (core/brief-rules.ts) cut them to the caps.
-- agent_runs already has org_id and its org_rows policy. Additive: null for older runs, which the page lays out from
-- their summary in code. Until this runs, runs end without a brief and the page lays out every summary in code.
alter table agent_runs add column if not exists brief jsonb check (brief is null or (jsonb_typeof(brief) = 'object' and octet_length(brief::text) <= 8000));
