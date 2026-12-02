-- OPERATOR's own Shopify Billing (one-click Shopify connect slice 5a, docs/shopify-connect.md), decided 2026-12-02:
-- a business made from a Shopify install pays OPERATOR through Shopify; every other business keeps Stripe.
-- Additive: new columns with defaults, and two checks widened. No row is changed and nothing is dropped
-- except two check constraints, each put back at once with the new case added.

-- Who bills the business, set once when it is made (stripe unless it came from a Shopify install), the Shopify
-- subscription it approved, when it first started Shopify billing (a one-time purchase older than that is never
-- credited to it: it belonged to an earlier install of the store), and the period whose seat charge is recorded.
alter table ee_subscriptions
  add column billed_by text not null default 'stripe' check (billed_by in ('stripe', 'shopify')),
  add column shopify_subscription_id text unique check (shopify_subscription_id ~ '^gid://shopify/AppSubscription/[1-9][0-9]{0,19}$'),
  add column shopify_since timestamptz,
  add column shopify_seats_period_end timestamptz;

-- A credit pack bought as a Shopify one-time charge: once per purchase, like a Stripe Checkout session.
alter table ee_credit_ledger
  add column shopify_purchase_id text unique check (shopify_purchase_id ~ '^gid://shopify/AppPurchaseOneTime/[1-9][0-9]{0,19}$');
alter table ee_credit_ledger drop constraint ee_credit_ledger_check1;
alter table ee_credit_ledger add constraint ee_credit_ledger_check1 check (
  (kind = 'pack' and run_id is null and ((stripe_session_id is not null and shopify_purchase_id is null) or (stripe_session_id is null and shopify_purchase_id is not null)))
  or (kind = 'run' and run_id is not null and stripe_session_id is null and shopify_purchase_id is null)
);

-- The jobs table takes one more kind, shopify_billing: the install read back from Shopify and the month's seat charge,
-- worked as its business.
alter table jobs drop constraint jobs_kind_check;
alter table jobs add constraint jobs_kind_check check (kind in ('chain_step', 'report', 'goal_reading', 'shopify_privacy', 'shopify_billing'));
