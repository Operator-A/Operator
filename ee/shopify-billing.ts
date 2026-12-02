// Copyright Operator Enterprises and Technologies, LLC. Licensed under ee/LICENSE, not the AGPL-3.0.
// Shopify Billing (one-click Shopify connect slice 5a, docs/shopify-connect.md, decided 2026-12-02): a business made
// from a Shopify install pays OPERATOR through Shopify; every other business keeps Stripe (ee/billing.ts). This file
// starts the subscription and returns Shopify's approval page, buys a credit pack the same way, keeps the
// ee_subscriptions row in step from the webhooks and from a read of the install, and adds the month's seat charge.
//
// It is the only caller of integrations/mcp.ts shopifyBilling (check:shopify-billing), which sends one of the fixed
// documents in core/shopify-billing.ts. Paying OPERATOR is never an agent action: no agent, gateway action type or MCP
// tool reaches any of it. Every write is the current org's own row through db(); a webhook reaches here only as the
// store's business (org_for_shop, after Shopify's signature, in the webhook route), and a payload never sets an amount
// or a status by itself: the install is read back from Shopify first. Callers of startShopifySubscription and
// buyShopifyPack check the owner's role first (asRole("owner")).
import "server-only";
import { db } from "@/core/db";
import { enqueue } from "@/core/jobs";
import { listMembers } from "@/core/members";
import type { BillingEvent } from "@/core/shopify-webhook-rules";
import { emailOwner, hasEmail } from "@/integrations/email";
import { shopifyBilling } from "@/integrations/mcp";
import { isPack } from "./credit-rules";
import type { SubStatus } from "./plan-rules";
import {
  billedBy, billingDue, cardState, confirmationOk, needsApproval, packsOpen, endsPlan, packFromPurchase, packVars, pickSubscription, readBillingJob, rowFromShopify,
  seatChargeUsd, seatKey, seatWords, subscribeVars, trialDaysLeft, usageLineId, userErrorWords, type BillingRead,
} from "./shopify-billing-rules";

interface Row {
  status: SubStatus; trial_ends_at: string | null; past_due_since: string | null; current_period_end: string | null;
  billed_by?: string; shopify_subscription_id?: string | null; shopify_since?: string | null; shopify_seats_period_end?: string | null;
}
// "*": before the migration (20270122090000_ee_shopify_billing.sql) the Shopify columns are simply missing, so every business reads as Stripe-billed
async function row(): Promise<Row | null> {
  const { data, error } = await db().from("ee_subscriptions").select("*").maybeSingle();
  if (error) throw new Error(error.message);
  return data as Row | null;
}
const shopifyBilled = (r: Row | null): r is Row => !!r && billedBy(r.billed_by) === "shopify" && r.status !== "comped";
/** Test charges (a development store's, which are free) count only where the deployment says so, for trying the path end to end. */
const testOk = () => process.env.SHOPIFY_BILLING_TEST_OK === "1";
const people = async () => Math.max(1, (await listMembers()).length);
const save = async (patch: Record<string, unknown>) => {
  const { error } = await db().from("ee_subscriptions").update({ ...patch, updated_at: new Date().toISOString() }).eq("billed_by", "shopify");
  if (error) throw new Error(error.message);
};

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
async function tellOwner(subject: string, line: string) {
  try { if (await hasEmail()) await emailOwner(subject, `<p>${esc(line)}</p>`, line); } catch { /* a billing email that can't be sent never changes the row */ }
}

type Created = { confirmationUrl?: string | null; userErrors?: { message?: string }[] };

/**
 * Starts the plan in Shopify for the current business (billed through Shopify, not comped) and returns Shopify's approval
 * page. The trial Shopify shows is what's left of the business's own 14 days. A plan already running needs no new one.
 */
export async function startShopifySubscription(base: string): Promise<string> {
  const r = await row();
  if (!shopifyBilled(r)) throw new Error("This business isn’t billed through Shopify.");
  const read = await readInstall();
  const live = pickSubscription(read.subs, r.shopify_subscription_id);
  if (live && (live.status === "ACTIVE" || live.status === "FROZEN")) throw new Error("This business’s plan is already running in Shopify.");
  const now = Date.now();
  const vars = subscribeVars({ trialDays: r.status === "trialing" ? trialDaysLeft(r.trial_ends_at, now) : 0, test: read.devStore, returnUrl: `${base}/shopify/billed` });
  const { shop, data } = await shopifyBilling<{ appSubscriptionCreate: Created & { appSubscription?: { id: string } | null } }>("subscribe", vars);
  const out = data.appSubscriptionCreate;
  const refused = userErrorWords(out.userErrors);
  if (refused) throw new Error(`Shopify refused the plan: ${refused}`);
  const id = out.appSubscription?.id;
  if (!id || !confirmationOk(out.confirmationUrl, shop)) throw new Error("Shopify didn’t return its approval page.");
  await save({ shopify_subscription_id: id, ...(r.shopify_since ? {} : { shopify_since: new Date(now).toISOString() }) });
  return out.confirmationUrl;
}

/** Buys one credit pack as a Shopify one-time charge and returns Shopify's approval page. Credited when the webhook or a read sees it paid. */
export async function buyShopifyPack(pack: unknown, base: string): Promise<string> {
  if (!isPack(pack)) throw new Error("Pick one of the credit packs.");
  const r = await row();
  if (!shopifyBilled(r) || !packsOpen(r)) throw new Error("Credits are bought through Shopify once the plan is approved there.");
  const read = await readInstall();
  const { shop, data } = await shopifyBilling<{ appPurchaseOneTimeCreate: Created }>("pack", packVars(Number(pack) as never, { test: read.devStore, returnUrl: `${base}/shopify/billed` }));
  const out = data.appPurchaseOneTimeCreate;
  const refused = userErrorWords(out.userErrors);
  if (refused) throw new Error(`Shopify refused the purchase: ${refused}`);
  if (!confirmationOk(out.confirmationUrl, shop)) throw new Error("Shopify didn’t return its approval page.");
  return out.confirmationUrl;
}

async function readInstall() {
  const { data } = await shopifyBilling<BillingRead>("read", {});
  const inst = data.currentAppInstallation;
  return { devStore: data.shop?.plan?.partnerDevelopment === true, subs: inst?.allSubscriptions?.nodes ?? [], purchases: inst?.oneTimePurchases?.nodes ?? [] };
}

/**
 * Reads the install back from Shopify and records what it says: the business's own subscription on its row, and each
 * paid credit pack once in the ledger. Used by the webhooks, the billing job, and the return from Shopify's page.
 */
export async function syncShopifyBilling(now = Date.now()): Promise<string> {
  const r = await row();
  if (!shopifyBilled(r)) return "not billed through Shopify";
  const read = await readInstall();
  const notes: string[] = [];
  const sub = pickSubscription(read.subs, r.shopify_subscription_id);
  if (sub) {
    const next = rowFromShopify(sub, r, { now, testOk: testOk() });
    if ("skip" in next) notes.push(next.skip);
    else {
      await save({ ...next });
      notes.push(`recorded ${next.status}`);
      await told(r.status, next.status);
    }
  } else notes.push("no subscription started yet");
  let added = 0;
  for (const p of read.purchases) {
    const pack = packFromPurchase(p, { since: r.shopify_since ?? null, testOk: testOk() });
    if ("skip" in pack) continue;
    const { error } = await db().from("ee_credit_ledger").insert({ kind: "pack", amount_usd: pack.usd, shopify_purchase_id: pack.id });
    if (error && !/duplicate|unique/i.test(error.message)) throw new Error(error.message);
    if (!error) added += pack.usd;
  }
  if (added) notes.push(`added $${added} of credits`);
  return notes.join("; ");
}

async function told(before: SubStatus, after: SubStatus) {
  if (after === "past_due" && before !== "past_due") await tellOwner("OPERATOR: Shopify paused the plan", "Shopify froze this business’s OPERATOR plan because the store’s Shopify bill is unpaid. Settle it in Shopify admin within 7 days, or runs pause until you do. Nothing is deleted.");
  if (after === "canceled" && before !== "canceled") await tellOwner("OPERATOR: the plan was canceled", "This business’s OPERATOR plan in Shopify was canceled, so runs are paused. Nothing is deleted: start the plan again on Settings > Billing to pick up where you left off.");
}

/** A signed billing webhook, as the store's business: read Shopify back; only when that can't be done may Shopify's signed status end the plan. */
async function event(e: BillingEvent): Promise<string> {
  const r = await row();
  if (!shopifyBilled(r)) return "not billed through Shopify";
  try {
    return await syncShopifyBilling();
  } catch (err) {
    // after an uninstall the store's token is gone: a signed cancel of this business's own subscription still ends the plan
    if (e.topic === "app_subscriptions/update" && e.id === r.shopify_subscription_id && endsPlan(e.status) && r.status !== "canceled") {
      await save({ status: "canceled", past_due_since: null });
      await told(r.status, "canceled");
      return "recorded canceled from Shopify's signed webhook (the install can't be read)";
    }
    throw err;
  }
}

/** Once per scheduler round, as each business: queues the billing job when a read or the month's seat charge is due. */
async function due(now: number): Promise<string | null> {
  const d = billingDue(await row(), now);
  if (!d) return null;
  const id = await enqueue("shopify_billing", { why: d.why }, d.key);
  return id ? `queued ${d.why}` : null;
}

/** The shopify_billing job: read the install back, then add this period's seat charge once (Shopify keeps one per key). */
async function job(payload: unknown): Promise<{ ok: boolean; text: string }> {
  if (!readBillingJob(payload)) return { ok: false, text: "Bad Shopify billing payload." };
  const synced = await syncShopifyBilling();
  const r = await row();
  if (!shopifyBilled(r) || r.status !== "active" || !r.shopify_subscription_id || !r.current_period_end) return { ok: true, text: synced };
  if (r.shopify_seats_period_end && Date.parse(r.shopify_seats_period_end) === Date.parse(r.current_period_end)) return { ok: true, text: synced };
  const n = await people();
  const charge = seatChargeUsd(n);
  if (charge > 0) {
    const read = await readInstall();
    const sub = pickSubscription(read.subs, r.shopify_subscription_id);
    const line = sub ? usageLineId(sub) : null;
    if (!line) return { ok: false, text: `${synced}; the plan has no seat line in Shopify` };
    const { data } = await shopifyBilling<{ appUsageRecordCreate: { userErrors?: { message?: string }[] } }>("seats", {
      line, price: { amount: charge, currencyCode: "USD" }, description: seatWords(n, r.current_period_end), key: seatKey(r.shopify_subscription_id, r.current_period_end),
    });
    const refused = userErrorWords(data.appUsageRecordCreate.userErrors);
    if (refused) return { ok: false, text: `${synced}; Shopify refused the seat charge: ${refused}` };
  }
  await save({ shopify_seats_period_end: r.current_period_end, seats: Math.min(1000, n) });
  return { ok: true, text: `${synced}; ${charge > 0 ? `charged $${charge} for ${n - 1} more ${n - 1 === 1 ? "person" : "people"}` : "no one after the owner, nothing to charge"}` };
}

/** Slice 5b: what Settings > Billing and the approve step show for the current business, or null when it isn't billed through Shopify. */
export async function shopifyCard(now = Date.now()): Promise<{ row: Row; state: NonNullable<ReturnType<typeof cardState>>; now: number } | null> {
  const r = await row();
  const state = cardState(r);
  return r && state ? { row: r, state, now } : null;
}

/** Whether the current business is billed through Shopify (and not comped): Stripe's buttons step aside for it. */
export const billedThroughShopify = async () => shopifyBilled(await row());

/** Right after an owner connects a store: the approve step while the plan isn't approved in Shopify. */
async function afterConnect(): Promise<string | null> {
  return needsApproval(await row()) ? "/shopify/approve" : null;
}

/** Back from Shopify's approval page: read the install once, then Settings > Billing says what happened. */
async function returned(): Promise<string> {
  const r = await row();
  if (!shopifyBilled(r)) return "/settings/billing";
  await syncShopifyBilling();
  const after = await row();
  return needsApproval(after) ? "/settings/billing?billing=shopify_waiting" : "/settings/billing?billing=shopify";
}

/** The shopifyBilling slot (core/extension-types.ts), less its two pages, which ee/index.ts adds from ee/shopify-billing-screens.tsx. */
export const shopifyBillingSlot = { event, due, job, afterConnect, returned };
