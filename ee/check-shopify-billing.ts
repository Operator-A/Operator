// Copyright Operator Enterprises and Technologies, LLC. Licensed under ee/LICENSE, not the AGPL-3.0.
// OPERATOR's own Shopify Billing (one-click Shopify connect slice 5a, docs/shopify-connect.md): the plan as Shopify's
// line items, trial days left, the seat charge and its cap, Shopify's status as ours, credit packs from one-time
// purchases, when the billing job is due, and static checks that the billing path is pinned (one file of documents,
// one caller) and that a Stripe-billed business is never moved to Shopify. Slice 5b: the no-code sign-up from a Shopify
// claim (only with a claim, one business per store, made billed through Shopify), which Billing card each business sees,
// the approve step after connecting, and the return from Shopify's page.
// Run: npm run check:shopify-billing. No network, no database. In ee/, since it tests the paid layer (check:open-core).
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { parse } from "graphql";
import { BILLING_DOCS, BILLING_MUTATION_FIELDS, assertBillingDoc, isBillingOp } from "../core/shopify-billing";
import { SHOPIFY_MUTATIONS } from "../core/shopify-actions";
import { JOB_KINDS } from "../core/job-rules";
import { SLOTS } from "../core/extension-types";
import { readPrivacyPayload, readWebhook, isBillingEvent } from "../core/shopify-webhook-rules";
import { PLAN } from "./plan-rules";
import {
  SEAT_CAP_USD, billedBy, billingDue, confirmationOk, endsPlan, ourShopifyStatus, packFromPurchase, packVars, pickSubscription,
  readBillingJob, rowFromShopify, seatChargeUsd, seatKey, seatWords, subTrialEnd, subscribeVars, trialDaysLeft, usageLineId, userErrorWords,
  CLAIM_NOTE, adminBillingUrl, cardState, checkShopifySignup, claimCodeKey, nameFromShop, needsApproval, packsOpen, peopleWords,
  type CardRow, type ShopifySubscription,
} from "./shopify-billing-rules";

const DAY = 86_400_000;
const NOW = Date.parse("2027-01-10T12:00:00Z");
const SHOP = "harbor-candles.myshopify.com";
const SUB = "gid://shopify/AppSubscription/29384756";
const LINE = "gid://shopify/AppSubscriptionLineItem/29384756?v=1&index=1";

// ---- trial days left: what Shopify is told, from the business's own 14 days
assert.equal(trialDaysLeft(null, NOW), 14, "no end yet: the whole trial");
assert.equal(trialDaysLeft(new Date(NOW + 9.2 * DAY).toISOString(), NOW), 10, "part of a day counts");
assert.equal(trialDaysLeft(new Date(NOW + 30 * DAY).toISOString(), NOW), 14, "never more than 14");
assert.equal(trialDaysLeft(new Date(NOW - DAY).toISOString(), NOW), 0, "over: none");
assert.equal(trialDaysLeft("nonsense", NOW), 14);

// ---- the plan as Shopify's line items: amounts from the plan in code
{
  const v = subscribeVars({ trialDays: 9.7, test: false, returnUrl: "https://www.0p3.app/settings/billing?billing=shopify" });
  assert.deepEqual(v.base, { amount: PLAN.baseUsd, currencyCode: "USD" });
  assert.deepEqual(v.cap, { amount: SEAT_CAP_USD, currencyCode: "USD" });
  assert.equal(v.trialDays, 9);
  assert.equal(subscribeVars({ trialDays: 99, test: true, returnUrl: "x" }).trialDays, 14);
  assert.equal(subscribeVars({ trialDays: -3, test: true, returnUrl: "x" }).trialDays, 0);
  assert.match(v.terms, /\$5 a month for each person after the owner/);
  assert.deepEqual(packVars(25, { test: false, returnUrl: "x" }).price, { amount: 25, currencyCode: "USD" });
}

// ---- seats: (people - 1) x $5 a month, never past the cap
assert.equal(seatChargeUsd(1), 0, "the owner is in the base price");
assert.equal(seatChargeUsd(0), 0);
assert.equal(seatChargeUsd(2), 5);
assert.equal(seatChargeUsd(4.9), 15, "whole people");
assert.equal(seatChargeUsd(51), 250, "50 people after the owner is the cap");
assert.equal(seatChargeUsd(400), SEAT_CAP_USD, "never past the cap");
assert.equal(seatChargeUsd(NaN), 0);
assert.equal(seatKey(SUB, "2027-02-09T00:00:00Z"), "operator-seats-29384756-2027-02-09", "one charge per subscription and period");
assert.match(seatWords(3, "2027-02-09T00:00:00Z"), /2 people after the owner at \$5 each, period ending 2027-02-09/);
assert.match(seatWords(2, "2027-02-09T00:00:00Z"), /1 person after/);

// ---- Shopify's status as ours
const sub = (o: Partial<ShopifySubscription> = {}): ShopifySubscription => ({
  id: SUB, status: "ACTIVE", test: false, trialDays: 10, createdAt: new Date(NOW - 2 * DAY).toISOString(), currentPeriodEnd: new Date(NOW + 8 * DAY).toISOString(),
  lineItems: [{ id: "gid://shopify/AppSubscriptionLineItem/29384756?v=1&index=0", plan: { pricingDetails: { __typename: "AppRecurringPricing", price: { amount: "20.0", currencyCode: "USD" } } } },
    { id: LINE, plan: { pricingDetails: { __typename: "AppUsagePricing", cappedAmount: { amount: "250.0", currencyCode: "USD" } } } }],
  ...o,
});
assert.equal(subTrialEnd(sub()), new Date(NOW + 8 * DAY).toISOString(), "the trial ends its days after it started");
assert.equal(subTrialEnd(sub({ trialDays: 0 })), null);
assert.equal(ourShopifyStatus("ACTIVE", new Date(NOW + DAY).toISOString(), NOW), "trialing", "active inside the trial");
assert.equal(ourShopifyStatus("ACTIVE", new Date(NOW - DAY).toISOString(), NOW), "active");
assert.equal(ourShopifyStatus("ACTIVE", null, NOW), "active");
assert.equal(ourShopifyStatus("FROZEN", null, NOW), "past_due", "the store's own Shopify bill is unpaid");
for (const s of ["CANCELLED", "DECLINED", "EXPIRED"]) assert.equal(ourShopifyStatus(s, null, NOW), "canceled", s);
for (const s of ["PENDING", "ACCEPTED", "junk"]) assert.equal(ourShopifyStatus(s, null, NOW), null, `${s}: no change`);
assert.ok(endsPlan("CANCELLED") && endsPlan("EXPIRED") && endsPlan("DECLINED") && !endsPlan("ACTIVE") && !endsPlan("FROZEN") && !endsPlan(null), "a signed status alone only ever ends a plan");

// ---- the row a subscription leaves
{
  const r = rowFromShopify(sub(), null, { now: NOW, testOk: false });
  assert.ok(!("skip" in r));
  assert.equal(r.status, "trialing");
  assert.equal(r.shopify_subscription_id, SUB);
  assert.equal(r.current_period_end, new Date(NOW + 8 * DAY).toISOString());
  const frozen = rowFromShopify(sub({ status: "FROZEN", trialDays: 0 }), null, { now: NOW, testOk: false });
  assert.ok(!("skip" in frozen) && frozen.past_due_since === new Date(NOW).toISOString(), "grace starts now");
  const still = rowFromShopify(sub({ status: "FROZEN", trialDays: 0 }), { status: "past_due", past_due_since: "2027-01-08T00:00:00.000Z", trial_ends_at: null }, { now: NOW, testOk: false });
  assert.ok(!("skip" in still) && still.past_due_since === "2027-01-08T00:00:00.000Z", "and keeps its start");
  assert.deepEqual(rowFromShopify(sub({ test: true }), null, { now: NOW, testOk: false }), { skip: "a test charge doesn't count on this deployment" }, "a development store's free charge never buys a plan in production");
  assert.ok(!("skip" in rowFromShopify(sub({ test: true }), null, { now: NOW, testOk: true })), "unless the deployment allows it, for a test");
  assert.ok("skip" in rowFromShopify(sub({ status: "PENDING" }), null, { now: NOW, testOk: false }), "not approved yet: nothing changes");
  assert.ok("skip" in rowFromShopify(sub({ id: "gid://shopify/Order/1" }), null, { now: NOW, testOk: false }));
}

// ---- only the business's own subscription, never another install's
assert.equal(pickSubscription([sub({ id: "gid://shopify/AppSubscription/1" }), sub()], SUB)?.id, SUB);
assert.equal(pickSubscription([sub({ id: "gid://shopify/AppSubscription/1" })], SUB), null, "an earlier install's plan isn't this business's");
assert.equal(pickSubscription([sub()], null), null, "nothing started, nothing picked");
assert.equal(usageLineId(sub()), LINE, "the seat charge goes on the usage line");
assert.equal(usageLineId(sub({ lineItems: [] })), null);

// ---- credit packs from one-time purchases
{
  const since = new Date(NOW - 5 * DAY).toISOString();
  const p = (o = {}) => ({ id: "gid://shopify/AppPurchaseOneTime/5566", status: "ACTIVE", test: false, createdAt: new Date(NOW - DAY).toISOString(), price: { amount: "25.0", currencyCode: "USD" }, ...o });
  assert.deepEqual(packFromPurchase(p(), { since, testOk: false }), { id: "gid://shopify/AppPurchaseOneTime/5566", usd: 25 });
  assert.ok("skip" in packFromPurchase(p({ status: "PENDING" }), { since, testOk: false }), "not paid yet");
  assert.ok("skip" in packFromPurchase(p({ price: { amount: "30.0", currencyCode: "USD" } }), { since, testOk: false }), "only the packs");
  assert.ok("skip" in packFromPurchase(p({ price: { amount: "25.0", currencyCode: "CAD" } }), { since, testOk: false }), "US dollars only");
  assert.ok("skip" in packFromPurchase(p({ createdAt: new Date(NOW - 9 * DAY).toISOString() }), { since, testOk: false }), "an earlier install's purchase is never this business's");
  assert.ok("skip" in packFromPurchase(p(), { since: null, testOk: false }), "no Shopify billing started, no credits");
  assert.ok("skip" in packFromPurchase(p({ test: true }), { since, testOk: false }), "a free test charge never buys credits in production");
  assert.ok(!("skip" in packFromPurchase(p({ test: true }), { since, testOk: true })));
  assert.ok("skip" in packFromPurchase(p({ id: "gid://shopify/AppSubscription/1" }), { since, testOk: false }));
}

// ---- Shopify's approval page: on the store or Shopify admin only
assert.ok(confirmationOk(`https://${SHOP}/admin/charges/123/confirm_recurring_application_charge?signature=x`, SHOP));
assert.ok(confirmationOk("https://admin.shopify.com/store/harbor-candles/charges/1/confirm", SHOP));
for (const bad of ["http://admin.shopify.com/x", "https://evil.example/x", `https://other.myshopify.com/admin`, "https://admin.shopify.com:8443/x", "https://u:p@admin.shopify.com/x", "javascript:alert(1)", null, 7]) assert.ok(!confirmationOk(bad, SHOP), String(bad));
assert.equal(userErrorWords([{ message: "Price is too high" }]), "Price is too high");
assert.equal(userErrorWords([]), null);

// ---- when the billing job is due
{
  const base = { billed_by: "shopify", status: "active" as const, trial_ends_at: null, current_period_end: new Date(NOW + 8 * DAY).toISOString(), shopify_subscription_id: SUB, shopify_seats_period_end: null };
  assert.deepEqual(billingDue(base, NOW), { why: "seats", key: `shopify-billing:29384756:seats:${new Date(NOW + 8 * DAY).toISOString().slice(0, 10)}` }, "this period's seats");
  assert.equal(billingDue({ ...base, shopify_seats_period_end: base.current_period_end }, NOW), null, "already charged this period");
  assert.equal(billingDue({ ...base, billed_by: "stripe" }, NOW), null, "a Stripe-billed business is never charged through Shopify");
  assert.equal(billingDue({ ...base, billed_by: undefined }, NOW), null, "before the migration, everyone is Stripe-billed");
  assert.equal(billingDue({ ...base, status: "comped" }, NOW), null);
  assert.equal(billingDue({ ...base, status: "canceled" }, NOW), null);
  assert.equal(billingDue({ ...base, shopify_subscription_id: null }, NOW), null, "nothing started yet");
  assert.equal(billingDue(null, NOW), null);
  assert.equal(billingDue({ ...base, current_period_end: new Date(NOW - DAY).toISOString() }, NOW)?.why, "read", "a period ended: read Shopify again");
  assert.equal(billingDue({ ...base, status: "past_due" }, NOW)?.why, "read", "a late payment is read daily");
  assert.equal(billingDue({ ...base, status: "trialing", trial_ends_at: new Date(NOW + DAY).toISOString() }, NOW), null, "inside the trial: nothing");
  assert.equal(billingDue({ ...base, status: "trialing", trial_ends_at: new Date(NOW - DAY).toISOString() }, NOW)?.key, "shopify-billing:29384756:read:2027-01-10", "the trial ran out: one read a day");
  assert.ok(billingDue(base, NOW)!.key.length <= 200, "fits the jobs table's key");
  assert.deepEqual(readBillingJob({ why: "seats" }), { why: "seats" });
  assert.equal(readBillingJob({ why: "pay" }), null);
  assert.equal(readBillingJob(null), null);
}
assert.equal(billedBy("shopify"), "shopify");
for (const v of [undefined, null, "stripe", "SHOPIFY"]) assert.equal(billedBy(v), "stripe");

// ---- billing webhooks: ids and a signed status only, and never a privacy job
{
  const w = readWebhook("app_subscriptions/update", SHOP, { app_subscription: { admin_graphql_api_id: SUB, status: "CANCELLED", name: "OPERATOR", capped_amount: "250.0" } });
  assert.deepEqual(w, { topic: "app_subscriptions/update", shop: SHOP, id: SUB, status: "CANCELLED" });
  assert.ok(w && isBillingEvent(w));
  assert.deepEqual(readWebhook("app_purchases_one_time/update", SHOP, { app_purchase_one_time: { admin_graphql_api_id: "gid://shopify/AppPurchaseOneTime/5566", status: "ACTIVE" } }), { topic: "app_purchases_one_time/update", shop: SHOP, id: "gid://shopify/AppPurchaseOneTime/5566", status: "ACTIVE" });
  assert.equal((readWebhook("app_subscriptions/update", SHOP, { app_subscription: { admin_graphql_api_id: SUB, status: "PAID_IN_FULL" } }) as { status: unknown }).status, null, "an unknown status is no status");
  assert.equal(readWebhook("app_subscriptions/update", SHOP, { app_subscription: { admin_graphql_api_id: "gid://shopify/Order/1" } }), null);
  assert.equal(readWebhook("app_subscriptions/update", "evil.com", { app_subscription: { admin_graphql_api_id: SUB } }), null);
  assert.equal(readPrivacyPayload({ topic: "app_subscriptions/update", shop: SHOP, id: SUB }), null, "a billing change is never a privacy job");
}

// ---- the documents: three mutations and one read, each exactly as fixed, only on the billing path
{
  const docs = Object.values(BILLING_DOCS);
  assert.equal(docs.length, 4);
  const fields = docs.flatMap((d) => {
    const op = parse(d).definitions.filter((x) => x.kind === "OperationDefinition");
    assert.equal(op.length, 1, "one operation per document");
    const o = op[0] as unknown as { operation: string; selectionSet: { selections: { name: { value: string } }[] } };
    return o.operation === "mutation" ? o.selectionSet.selections.map((s) => s.name.value) : [];
  });
  assert.deepEqual(fields.sort(), [...BILLING_MUTATION_FIELDS].sort(), "the three billing mutations, nothing else");
  for (const d of docs) assert.ok(!/Delete|delete|Cancel|cancel|refund|Refund/.test(d), "no delete, cancel or refund");
  for (const d of docs) assert.ok(!Object.values(SHOPIFY_MUTATIONS).includes(d as never), "not a store action");
  for (const d of docs) assert.doesNotThrow(() => assertBillingDoc(d));
  assert.throws(() => assertBillingDoc("mutation M { appSubscriptionCancel(id: \"1\") { userErrors { message } } }"), "any other document is refused");
  assert.throws(() => assertBillingDoc(docs[0] + " "), "even a near copy");
  assert.ok(isBillingOp("seats") && !isBillingOp("toString") && !isBillingOp("cancel"));
}

// ---- wiring
const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const files = (d: string): string[] => readdirSync(new URL(`../${d}`, import.meta.url), { withFileTypes: true }).flatMap((e) => e.isDirectory() ? (e.name === "node_modules" || e.name.startsWith(".") ? [] : files(`${d}/${e.name}`)) : /\.tsx?$/.test(e.name) ? [`${d}/${e.name}`] : []);
const all = ["app", "core", "dashboard", "integrations", "agents", "ee", "packs"].flatMap((d) => { try { return files(d); } catch { return []; } }).filter((f) => f !== "ee/check-shopify-billing.ts");
const users = (re: RegExp, except: string[] = []) => all.filter((f) => !except.includes(f) && re.test(read(f)));
assert.deepEqual(users(/\bshopifyBilling(<[^>]*>)?\(/, ["integrations/mcp.ts"]), ["ee/shopify-billing.ts"], "only the paid layer's Shopify Billing calls shopifyBilling");
assert.deepEqual(users(/\bshopifyBillingRequest\b/, ["integrations/shopify-server.ts"]), ["integrations/mcp.ts"], "only integrations/mcp.ts reaches the billing request");
assert.deepEqual(users(/\bshopifyBillingCall\b/, ["integrations/shopify-api.ts"]), ["integrations/shopify-server.ts"]);
assert.deepEqual(users(/from "@\/core\/shopify-billing"/), ["integrations/mcp.ts", "integrations/shopify-api.ts", "integrations/shopify-server.ts"], "the documents are read only on the billing path");
assert.ok(!/BILLING_|shopifyBilling/.test(read("core/gateway/index.ts") + read("core/operator-mcp.ts")), "no gateway action or OPERATOR MCP tool reaches billing");
const gql = read("scripts/validate-graphql.mjs");
assert.match(gql, /const BILLING = "core\/shopify-billing\.ts"/);
assert.match(gql, new RegExp(`const BILLING_FIELDS = ${JSON.stringify([...BILLING_MUTATION_FIELDS]).replace(/[[\]]/g, "\\$&").replace(/,/g, ", ")}`), "validate-graphql allows exactly the same three mutations");
const api = read("integrations/shopify-api.ts");
assert.match(api, /export async function shopifyBillingCall[\s\S]*assertBillingDoc\(doc\)[\s\S]*parseAppKey\(key\)/, "a fixed document, with an app sign-in only");
const mcp = read("integrations/mcp.ts");
const fn = mcp.slice(mcp.indexOf("export async function shopifyBilling<"), mcp.indexOf("let localSeq = 0;"));
assert.match(fn, /settings\?\.via !== "app"/, "only a store connected through OPERATOR's app");
assert.match(fn, /scrubSecrets\(/, "errors carry no token");
assert.ok(JOB_KINDS.includes("shopify_billing"));
assert.ok((SLOTS as readonly string[]).includes("shopifyBilling"));
assert.match(read("core/extensions/none.ts"), /shopifyBilling: null/, "the open edition bills nobody");
assert.match(read("ee/index.ts"), /shopifyBilling: \{ \.\.\.shopifyBillingSlot, Signup: ShopifySignupPage, Approve: ShopifyApprovePage \}/);
const route = read("app/api/shopify/webhooks/route.ts");
assert.ok(route.indexOf("shopifyWebhookSigned(raw") < route.indexOf("shopifyBillingEvent(w)") && route.indexOf("withOrg(org") < route.indexOf("shopifyBillingEvent(w)"), "billing webhooks run after the signature, as the store's business");
assert.match(read("app/api/jobs/[id]/route.ts"), /job\.kind === "shopify_billing"[\s\S]*shopifyBillingJob\(job\.payload\)/);
assert.match(read("app/api/dispatch/route.ts"), /billingDue\(now\)/);
const ee = read("ee/shopify-billing.ts");
assert.match(ee, /if \(!readBillingJob\(payload\)\)/, "the job reads its payload again");
assert.match(ee, /endsPlan\(e\.status\) && r\.status !== "canceled"/, "a signed status alone only ends this business's own plan");
assert.match(ee, /e\.id === r\.shopify_subscription_id/);
assert.ok(!/upsert|insert\(\{ org_id/.test(ee.replace(/ee_credit_ledger"\)\.insert/, "")), "the Shopify path never makes a billing row: only sign-up does");
// a Stripe-billed business is never moved to Shopify: billed_by "shopify" is written only once, when a claim makes a new business
assert.deepEqual(users(/startTrial\("shopify"\)/), ["ee/signup.ts"], "only sign-up from a Shopify claim bills through Shopify");
assert.deepEqual(users(/billed_by:\s*"shopify"/), [], "billed_by is never written as \"shopify\" outright, only through startTrial(\"shopify\") (business switcher slice 2)");
{
  const su = read("ee/signup.ts");
  const fn = su.slice(su.indexOf("export async function signUpShopifyBusiness"));
  assert.ok(fn.includes('startTrial("shopify")') && fn.indexOf("newOrg(") < fn.indexOf('startTrial("shopify")'), "set on the new business's first row, never on an existing one");
  const trial = su.slice(su.indexOf("export async function startTrial"), su.indexOf("/** Runs `fn` as the admin business"));
  assert.match(trial, /\.\.\.\(billedBy \? \{ billed_by: billedBy \} : \{\}\)/, "billed_by is set only when asked");
  const codeFn = su.slice(su.indexOf("export async function signUpBusiness"), su.indexOf("export async function signUpShopifyBusiness"));
  assert.ok(codeFn.includes("startTrial()") && !codeFn.includes("billed_by") && !codeFn.includes('startTrial("shopify")'), "the code sign-up stays on Stripe");
}
const stripe = read("ee/billing.ts");
assert.match(stripe, /if \(shopifyHolds\(r\)\) throw/, "Stripe Checkout refuses a business that pays through Shopify");
assert.match(stripe, /if \(shopifyHolds\(prev\)\) return/, "Stripe's webhook never writes over a Shopify-billed business");
assert.match(stripe, /billed_by: "stripe"/, "after its Shopify plan ends, a card moves the business to Stripe");
assert.match(read("ee/credits.ts"), /pays through Shopify: buy credits there/);
const mig = read("supabase/migrations/20270122090000_ee_shopify_billing.sql");
assert.match(mig, /billed_by text not null default 'stripe' check \(billed_by in \('stripe', 'shopify'\)\)/, "every business is Stripe-billed unless made from a Shopify install");
assert.match(mig, /shopify_purchase_id text unique/, "a purchase is credited once");
assert.match(mig, /'shopify_privacy', 'shopify_billing'/);
assert.ok(!/drop (table|column)|delete from|truncate/i.test(mig), "additive: nothing dropped or deleted");
assert.match(read("CLAUDE.md"), /hosted edition's own Shopify Billing/, "the hard rules name OPERATOR's own Shopify Billing");
assert.match(read("docs/shopify-connect.md"), /Shopify Billing/);

// ---- slice 5b: sign-up from a Shopify claim, with no code
assert.deepEqual(checkShopifySignup({ business: "  Harbor   Candles ", ownerName: "Sam", email: "Sam@Example.com " }), { ok: { business: "Harbor Candles", ownerName: "Sam", email: "sam@example.com" } });
assert.ok("problem" in checkShopifySignup({ business: "", ownerName: "Sam", email: "sam@example.com" }));
assert.ok("problem" in checkShopifySignup({ business: "B", ownerName: "", email: "sam@example.com" }));
assert.ok("problem" in checkShopifySignup({ business: "B", ownerName: "Sam", email: "not an email" }));
assert.ok("problem" in checkShopifySignup({ business: "x".repeat(121), ownerName: "Sam", email: "sam@example.com" }));
assert.ok(!("code" in (checkShopifySignup({ business: "B", ownerName: "S", email: "s@e.co", code: "AAAA" }) as { ok: object }).ok), "no code field at all");
assert.equal(claimCodeKey("Harbor-Candles.myshopify.com"), "shopify:harbor-candles.myshopify.com", "one key per store, whatever its case");
assert.equal(nameFromShop(SHOP), "Harbor Candles");
assert.equal(nameFromShop("a1--b.myshopify.com"), "A1 B");
{
  const su = read("ee/signup.ts");
  const fn = su.slice(su.indexOf("export async function signUpShopifyBusiness"));
  assert.match(fn, /if \(!validShop\(f\.shop\)\) throw/, "only a store's name");
  assert.ok(fn.indexOf("codeHash(claimCodeKey(f.shop))") < fn.indexOf("newOrg("), "the store's one-time code is used before the business is made");
  assert.match(fn, /already has an OPERATOR business/, "a second business from the same store is refused (code_hash is unique)");
  assert.match(fn, /note: CLAIM_NOTE/);
  assert.equal(CLAIM_NOTE.length <= 120, true);
  const act = read("ee/signup-actions.ts");
  const a = act.slice(act.indexOf("export async function signUpFromShopify"));
  assert.ok(a.indexOf("readShopifyClaim(") < a.indexOf("signUpShopifyBusiness("), "the claim is read first; no claim, no business");
  assert.match(a, /if \(!shop\) redirect\("\/shopify\/claim"\)/);
  assert.ok(!/form\.get\("shop"\)/.test(a) && /signUpShopifyBusiness\(\{ \.\.\.ok, shop: shop! \}\)/.test(a), "the store comes from the sealed claim, never from the form");
  assert.match(a, /link\.set\("next", "\/shopify\/claim"\)/, "the sign-in link comes back to the claim, which connects the store");
  const page = read("app/shopify/signup/page.tsx");
  assert.match(page, /readShopifyClaim\(jar\.get\(SHOPIFY_CLAIM_COOKIE\)/);
  assert.match(page, /if \(!shop && !query\.sent\) redirect\("\/shopify\/claim"\)/, "no claim, no form");
  assert.match(page, /if \(!Signup \|\| !extensions\.SignupPage\) notFound\(\)/, "the open edition has no sign-up");
  assert.match(read("app/shopify/claim/page.tsx"), /href="\/shopify\/signup"/, "the claim page's Make my account needs no code");
  // the code sign-up still needs its code
  assert.match(read("ee/signup-rules.ts"), /if \(!code\) return \{ problem/);
}

// ---- slice 5b: which Billing card a business sees
{
  const base: CardRow = { billed_by: "shopify", status: "trialing", trial_ends_at: new Date(NOW + 5 * DAY).toISOString(), past_due_since: null, current_period_end: null, shopify_subscription_id: null };
  assert.equal(cardState(null), null);
  assert.equal(cardState({ ...base, billed_by: "stripe" }), null, "Stripe-billed: Stripe's card, unchanged");
  assert.equal(cardState({ ...base, billed_by: undefined }), null, "before the migration: Stripe's card");
  assert.equal(cardState({ ...base, status: "comped" }), null, "comped stays comped");
  assert.equal(cardState(base), "pending", "made, nothing started in Shopify");
  assert.equal(cardState({ ...base, shopify_subscription_id: SUB }), "pending", "started but not approved: no period yet");
  assert.equal(cardState({ ...base, shopify_subscription_id: SUB, current_period_end: base.trial_ends_at }), "trial", "approved inside the trial");
  assert.equal(cardState({ ...base, status: "active", shopify_subscription_id: SUB, current_period_end: base.trial_ends_at }), "active");
  assert.equal(cardState({ ...base, status: "past_due", shopify_subscription_id: SUB }), "frozen");
  assert.equal(cardState({ ...base, status: "canceled", shopify_subscription_id: SUB }), "canceled");
  assert.equal(needsApproval(base), true);
  assert.equal(needsApproval({ ...base, status: "canceled" }), true, "after a reinstall the plan is approved again");
  assert.equal(needsApproval({ ...base, shopify_subscription_id: SUB, current_period_end: base.trial_ends_at }), false);
  assert.equal(needsApproval({ ...base, billed_by: "stripe" }), false, "a Stripe-billed business never goes to the approve step");
  assert.equal(packsOpen(base), false, "no packs before approval");
  assert.equal(packsOpen({ ...base, status: "canceled" }), false);
  assert.equal(packsOpen({ ...base, status: "active", shopify_subscription_id: SUB, current_period_end: base.trial_ends_at }), true);
  // an approved plan always records a period, even if Shopify's is missing, so it reads as approved
  const approved = rowFromShopify({ id: SUB, status: "ACTIVE", trialDays: 14, createdAt: new Date(NOW - DAY).toISOString(), currentPeriodEnd: null }, { status: "trialing", past_due_since: null, trial_ends_at: null }, { now: NOW, testOk: false });
  assert.ok(!("skip" in approved) && approved.current_period_end, "approved: a period");
  assert.equal(cardState({ ...base, ...(approved as object) }), "trial");
}
assert.equal(peopleWords(1), `1: $${PLAN.baseUsd} a month with you`);
assert.equal(peopleWords(3), "3: $20 with you, plus 2 × $5 = $30 a month", "the mockup's numbers");
assert.equal(peopleWords(80), `80: $20 with you, plus 79 × $5 = $${20 + SEAT_CAP_USD} a month`, "the cap holds in the words too");
assert.equal(adminBillingUrl(SHOP), "https://admin.shopify.com/store/harbor-candles/settings/billing/subscriptions");
assert.equal(adminBillingUrl("evil.com"), null);
assert.equal(adminBillingUrl(null), null);

// ---- slice 5b: wiring
{
  const card = read("ee/billing-card.tsx");
  assert.ok(card.indexOf("if (shopify) return <ShopifyBillingSection") > 0 && card.indexOf("if (shopify) return") < card.indexOf("manageBilling : addCard") , "a Shopify-billed business never sees Stripe's buttons");
  const acts = read("ee/billing-actions.ts");
  for (const fn of ["approveShopifyPlan", "buyCredits", "addCard", "manageBilling"]) {
    const body = acts.slice(acts.indexOf(`export async function ${fn}`));
    assert.match(body.slice(0, body.indexOf("\n}")), /asRole\("owner"\)/, `${fn} is the owner's`);
    assert.ok(body.indexOf('asRole("owner")') < Math.max(body.indexOf("startShopifySubscription("), body.indexOf("buyShopifyPack("), body.indexOf("Url(")), `${fn} checks the role first`);
  }
  const ee = read("ee/shopify-billing.ts");
  assert.match(ee, /returnUrl: `\$\{base\}\/shopify\/billed` \}\)\);/, "a pack comes back to the read-once route");
  assert.match(ee, /returnUrl: `\$\{base\}\/shopify\/billed` \}\);/, "the plan comes back to the read-once route");
  assert.match(ee, /needsApproval\(await row\(\)\) \? "\/shopify\/approve" : null/);
  assert.match(ee, /!packsOpen\(r\)\) throw/, "packs only on an approved plan");
  const billed = read("app/shopify/billed/route.ts");
  assert.ok(billed.indexOf("memberFromCookie(") < billed.indexOf("withOrg(me.orgId"), "the return runs as the signed-in member's business");
  assert.ok(!/searchParams/.test(billed), "nothing in Shopify's return address is read");
  const cb = read("app/shopify/callback/route.ts");
  assert.match(cb, /const next = done\.back \? null : await afterShopifyConnect\(\)/, "after connecting: the approve step when the plan waits");
  assert.match(read("app/shopify/approve/page.tsx"), /await requireSession\(\)/);
  const screens = read("ee/shopify-billing-screens.tsx");
  assert.ok(!/router\.refresh/.test(screens));
  assert.match(screens, /action=\{approveShopifyPlan\}/);
  assert.match(screens, /action=\{signUpFromShopify\}/);
  assert.ok(!/name="code"/.test(screens), "no sign-up code on the Shopify form");
  assert.match(read("core/extensions/none.ts"), /shopifyBilling: null/, "the open edition: no pages, no approve step");
}

console.log("check:shopify-billing ok");
