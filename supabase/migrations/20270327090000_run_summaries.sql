-- Run summaries (clearer run cards slice 2, decided 2026-12-22; docs/overview.md): a job run's one short summary for its
-- cards, kept once when the run ends: { headline, lines: [{ mark: did|not|gap, text }], model, usd, at }. The model's words,
-- read in code (core/run-summary-rules.ts readStoredSummary); job_map_runs already has org_id and its org_rows policy.
-- Additive: a new nullable column, and the job queue learns the run_summary kind.
alter table job_map_runs add column if not exists summary jsonb;

alter table jobs drop constraint if exists jobs_kind_check;
alter table jobs add constraint jobs_kind_check check (kind in ('report', 'shopify_privacy', 'run_continue', 'answer', 'revise', 'learn', 'jobmap_step', 'run_summary'));
