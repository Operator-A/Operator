-- Jobs slice 2, part 3c (docs/job-maps.md): the chains engine is removed, so queued chain steps can never run.
-- Drop them before narrowing jobs.kind. The old chain tables (crew_flow, chain_fires, chain_oks, chain_images,
-- chain_drafts) stay for history; nothing reads or writes them any more.
delete from jobs where kind = 'chain_step';
alter table jobs drop constraint jobs_kind_check;
alter table jobs add constraint jobs_kind_check check (kind in ('report', 'goal_reading', 'shopify_privacy', 'shopify_billing', 'run_continue', 'answer', 'revise', 'learn', 'jobmap_step'));
