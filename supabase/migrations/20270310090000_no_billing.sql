-- Free and open source, slice 1 (decided 2026-12-15): OPERATOR charges nobody. The hosted edition's plan, trial and seats
-- (ee_subscriptions), its Claude credits (ee_credit_ledger) and its Shopify Billing job kind go. Destructive: the rows are
-- deleted with the tables (no business paid or held credit when this was written). The app stops reading both tables
-- and stops queueing shopify_billing jobs in the same pull request, so it works the same before and after this runs.

-- queued billing work can no longer run: drop it before narrowing jobs.kind
delete from jobs where kind = 'shopify_billing';
alter table jobs drop constraint jobs_kind_check;
alter table jobs add constraint jobs_kind_check check (kind in ('report', 'shopify_privacy', 'run_continue', 'answer', 'revise', 'learn', 'jobmap_step'));

drop table if exists ee_credit_ledger;
drop table if exists ee_subscriptions;
