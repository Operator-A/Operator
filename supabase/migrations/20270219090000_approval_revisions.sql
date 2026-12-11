-- Approval cards, slice 2 (docs/trust.md, decided 2026-12-11): Send back for a revision. An approver's send-back closes the
-- card as sent_back with their note (owner_note) and queues a `revise` job: one run of the same agent through withRun
-- (trigger "revise") that rewrites only the words the card lets a person edit; the new card links the one it revises and
-- counts its revision (at most 3 per draft). An edit or a send-back also queues a `learn` job (trigger "learn"), one small
-- run that may suggest one lesson waiting for a person's Keep. Additive, except the jobs kind check, which is replaced with
-- the same list plus revise and learn. Until this is applied, Send back says it isn't set up yet and nothing changes.
alter table approvals add column if not exists revises uuid references approvals(id) on delete set null;
alter table approvals add column if not exists revision integer not null default 1 check (revision between 1 and 3);
alter table approvals add column if not exists owner_note text check (owner_note is null or char_length(owner_note) <= 500);
create index if not exists approvals_revises on approvals (org_id, revises) where revises is not null;

alter table jobs drop constraint jobs_kind_check;
alter table jobs add constraint jobs_kind_check check (kind in ('chain_step', 'report', 'goal_reading', 'shopify_privacy', 'shopify_billing', 'run_continue', 'handoff', 'answer', 'project_task', 'project_checkin', 'revise', 'learn'));
