// Copyright Operator Enterprises and Technologies, LLC. Licensed under ee/LICENSE, not the AGPL-3.0.
// Shopify Billing, the pure parts (one-click Shopify connect slice 5a, decided 2026-12-02): the plan as Shopify's
// line items, trial days left, the month's seat charge and its cap, Shopify's status as ours, which purchases are
// credit packs, and when a business's billing job is due. No network and no clock of its own, so
// scripts/check-shopify-billing.ts tests every case.
//
// Paying OPERATOR is not an agent action: no agent reaches Shopify Billing, as none reaches Stripe.
import { PLAN, type SubStatus } from "./plan-rules";
import { isPack, type Pack } from "./credit-rules";
import { isPurchaseGid, isSubscriptionGid, type PurchaseStatus, type SubscriptionStatus } from "@/core/shopify-webhook-rules";
import { validShop } from "@/core/shopify-oauth-rules";

const DAY = 86_400_000;
/** The usage line's monthly cap, approved once on Shopify's page: $250 covers 50 people after the owner. Raising it asks the owner again. */
export const SEAT_CAP_USD = 250;
export const PLAN_NAME = "OPERATOR";
export const SEAT_TERMS = `$${PLAN.seatUsd} a month for each person after the owner, added once a month`;
const usd = (amount: number) => ({ amount, currencyCode: "USD" });

export type BilledBy = "stripe" | "shopify";
export const billedBy = (v: unknown): BilledBy => (v === "shopify" ? "shopify" : "stripe");

/** Days left of the business's own 14-day trial, for Shopify's trialDays: the whole trial with no end yet, never below 0. */
export function trialDaysLeft(trialEndsAt: string | null | undefined, now: number): number {
  const end = trialEndsAt ? Date.parse(trialEndsAt) : NaN;
  if (!Number.isFinite(end)) return PLAN.trialDays;
  return Math.min(PLAN.trialDays, Math.max(0, Math.ceil((end - now) / DAY)));
}

/** The subscription's variables: the plan's base price every 30 days and the seat usage line with its cap. */
export function subscribeVars(o: { trialDays: number; test: boolean; returnUrl: string }) {
  return {
    name: PLAN_NAME, returnUrl: o.returnUrl, test: o.test,
    trialDays: Math.min(PLAN.trialDays, Math.max(0, Math.floor(o.trialDays))),
    base: usd(PLAN.baseUsd), cap: usd(SEAT_CAP_USD), terms: SEAT_TERMS,
  };
}

/** One credit pack's variables. */
export const packVars = (pack: Pack, o: { test: boolean; returnUrl: string }) => ({ name: `OPERATOR credits ($${pack})`, price: usd(pack), returnUrl: o.returnUrl, test: o.test });

/** The month's charge for the people after the owner, worked out in code, never past the cap. */
export function seatChargeUsd(people: number): number {
  const extra = Math.max(0, Math.floor(Number.isFinite(people) ? people : 1) - 1);
  return Math.min(SEAT_CAP_USD, PLAN.seatUsd * extra);
}

/** The seat charge's words on the merchant's Shopify bill. */
export function seatWords(people: number, periodEnd: string): string {
  const extra = Math.max(0, Math.floor(people) - 1);
  return `OPERATOR: ${extra} ${extra === 1 ? "person" : "people"} after the owner at $${PLAN.seatUsd} each, period ending ${periodEnd.slice(0, 10)}`;
}

/** Shopify keeps one usage record per key: one per subscription and period, so a retry never charges twice. */
export function seatKey(subscriptionId: string, periodEnd: string): string {
  const n = subscriptionId.split("/").pop();
  return `operator-seats-${n}-${periodEnd.slice(0, 10)}`;
}

export interface ShopifyMoney { amount: string | number; currencyCode?: string }
export interface ShopifySubscription {
  id: string; name?: string; status: SubscriptionStatus | string; test?: boolean; trialDays?: number | null;
  createdAt?: string | null; currentPeriodEnd?: string | null;
  lineItems?: { id: string; plan?: { pricingDetails?: { __typename?: string; price?: ShopifyMoney; cappedAmount?: ShopifyMoney } } }[];
}
export interface ShopifyPurchase { id: string; name?: string; status: PurchaseStatus | string; test?: boolean; createdAt?: string | null; price?: ShopifyMoney }
export interface BillingRead {
  shop?: { plan?: { partnerDevelopment?: boolean } };
  currentAppInstallation?: { allSubscriptions?: { nodes?: ShopifySubscription[] }; oneTimePurchases?: { nodes?: ShopifyPurchase[] } };
}

/** When the trial Shopify was told about ends: its start plus its days. null with no trial. */
export function subTrialEnd(s: ShopifySubscription): string | null {
  const start = s.createdAt ? Date.parse(s.createdAt) : NaN;
  const days = Number(s.trialDays ?? 0);
  return Number.isFinite(start) && days > 0 ? new Date(start + days * DAY).toISOString() : null;
}

/** Shopify's status as ours. PENDING and ACCEPTED (not approved yet, or approved and not started) change nothing. */
export function ourShopifyStatus(status: string, trialEnd: string | null, now: number): SubStatus | null {
  switch (status) {
    case "ACTIVE": return trialEnd && Date.parse(trialEnd) > now ? "trialing" : "active";
    case "FROZEN": return "past_due";
    case "CANCELLED": case "DECLINED": case "EXPIRED": return "canceled";
    default: return null;
  }
}

/** A status Shopify signed on a webhook may only end a plan by itself, when the install can't be read back (after an uninstall). */
export const endsPlan = (status: unknown) => status === "CANCELLED" || status === "DECLINED" || status === "EXPIRED";

/** The business's own subscription in Shopify's list: only the one it started, never another install's. */
export const pickSubscription = (subs: readonly ShopifySubscription[], storedId: string | null | undefined): ShopifySubscription | null =>
  (storedId && subs.find((s) => s.id === storedId)) || null;

/** The plan's usage line, where the month's seat charge goes. */
export const usageLineId = (s: ShopifySubscription): string | null =>
  s.lineItems?.find((l) => l.plan?.pricingDetails?.__typename === "AppUsagePricing" && /^gid:\/\/shopify\/AppSubscriptionLineItem\/[0-9?=&a-zA-Z_-]{1,120}$/.test(l.id))?.id ?? null;

export interface ShopifyRow {
  status: SubStatus; trial_ends_at: string | null; past_due_since: string | null; current_period_end: string | null; shopify_subscription_id: string;
}

/**
 * The row a Shopify subscription leaves, or a reason it leaves none. `prev` is the row before. A test charge counts only
 * on a deployment that allows it (a development store's charges are free, so production never honors one).
 */
export function rowFromShopify(s: ShopifySubscription, prev: { status: SubStatus; past_due_since: string | null; trial_ends_at: string | null } | null, o: { now: number; testOk: boolean }): ShopifyRow | { skip: string } {
  if (!isSubscriptionGid(s.id)) return { skip: "not a subscription id" };
  if (s.test && !o.testOk) return { skip: "a test charge doesn't count on this deployment" };
  const trialEnd = subTrialEnd(s);
  const status = ourShopifyStatus(s.status, trialEnd, o.now);
  if (!status) return { skip: `waiting for the owner (${String(s.status).toLowerCase()})` };
  const nowIso = new Date(o.now).toISOString();
  const end = s.currentPeriodEnd && Number.isFinite(Date.parse(s.currentPeriodEnd)) ? new Date(s.currentPeriodEnd).toISOString() : null;
  return {
    status,
    trial_ends_at: trialEnd ?? prev?.trial_ends_at ?? null,
    past_due_since: status === "past_due" ? (prev?.status === "past_due" && prev.past_due_since ? prev.past_due_since : nowIso) : null,
    // an approved plan always has a period (slice 5b tells "approved" from this): Shopify's, or the trial's end while it runs
    current_period_end: end ?? trialEnd ?? nowIso,
    shopify_subscription_id: s.id,
  };
}

/**
 * A paid credit pack, or why a purchase isn't one: approved (ACTIVE), in US dollars, exactly one of the packs, made
 * after this business started Shopify billing (an earlier install's purchases are never its), and not a test charge
 * unless the deployment allows one.
 */
export function packFromPurchase(p: ShopifyPurchase, o: { since: string | null; testOk: boolean }): { id: string; usd: Pack } | { skip: string } {
  if (!isPurchaseGid(p.id)) return { skip: "not a purchase id" };
  if (p.status !== "ACTIVE") return { skip: `not paid (${String(p.status).toLowerCase()})` };
  if (p.test && !o.testOk) return { skip: "a test charge doesn't count on this deployment" };
  const since = o.since ? Date.parse(o.since) : NaN, at = p.createdAt ? Date.parse(p.createdAt) : NaN;
  if (!Number.isFinite(since) || !Number.isFinite(at) || at < since - 60_000) return { skip: "made before this business started Shopify billing" };
  if (p.price?.currencyCode !== "USD") return { skip: "not in US dollars" };
  const n = Number(p.price.amount);
  return isPack(String(n)) ? { id: p.id, usd: n as Pack } : { skip: "not one of the credit packs" };
}

/** Shopify's approval page: https on the store itself or on Shopify admin, never anywhere a reply could point us. */
export function confirmationOk(url: unknown, shop: string): url is string {
  if (typeof url !== "string" || !validShop(shop)) return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && !u.username && !u.password && !u.port && (u.hostname === shop || u.hostname === "admin.shopify.com");
  } catch { return false; }
}

/** Shopify's userErrors in a few words, or null. */
export const userErrorWords = (errs: readonly { message?: string }[] | null | undefined): string | null =>
  errs?.length ? errs.map((e) => e.message ?? "").filter(Boolean).join("; ").slice(0, 200) || "Shopify refused it" : null;

export interface BillingRowState {
  billed_by?: unknown; status: SubStatus; trial_ends_at: string | null; current_period_end: string | null;
  shopify_subscription_id?: string | null; shopify_seats_period_end?: string | null;
}

/**
 * Whether the billing job is due for a business, and its once-only key: a read when Shopify's state may have moved
 * on with no webhook (the trial ran out, a period ended, a payment is late), or the seat charge for a period not yet
 * charged. Only a business billed through Shopify with a subscription it started; a comped or canceled one never.
 */
export function billingDue(r: BillingRowState | null, now: number): { why: "read" | "seats"; key: string } | null {
  if (!r || billedBy(r.billed_by) !== "shopify" || !r.shopify_subscription_id) return null;
  if (r.status === "comped" || r.status === "canceled") return null;
  const sub = r.shopify_subscription_id.split("/").pop();
  const day = new Date(now).toISOString().slice(0, 10);
  const at = (s: string | null) => (s ? Date.parse(s) : NaN);
  if (r.status === "trialing") {
    const end = at(r.trial_ends_at);
    return Number.isFinite(end) && end <= now ? { why: "read", key: `shopify-billing:${sub}:read:${day}` } : null;
  }
  const end = at(r.current_period_end);
  if (r.status === "past_due" || !Number.isFinite(end) || end <= now) return { why: "read", key: `shopify-billing:${sub}:read:${day}` };
  if (r.shopify_seats_period_end && at(r.shopify_seats_period_end) === end) return null;
  return { why: "seats", key: `shopify-billing:${sub}:seats:${new Date(end).toISOString().slice(0, 10)}` };
}

/** The job's payload: why it was queued, nothing else. */
export function readBillingJob(p: unknown): { why: "read" | "seats" } | null {
  if (!p || typeof p !== "object" || Array.isArray(p)) return null;
  const why = (p as Record<string, unknown>).why;
  return why === "read" || why === "seats" ? { why } : null;
}

// ---- Slice 5b: the account made from a Shopify claim, and what Settings > Billing shows ----

/** A Shopify claim counts as a one-time sign-up code for its store: one business per store, kept as a hash in the admin business's codes. */
export const claimCodeKey = (shop: string) => `shopify:${shop.toLowerCase()}`;
export const CLAIM_NOTE = "Made from a Shopify install";

export interface ShopifySignupForm { business: string; ownerName: string; email: string }

/** The no-code form (only while a claim is fresh, checked by the caller): the fields or what to fix. */
export function checkShopifySignup(f: Record<string, unknown>): { ok: ShopifySignupForm } | { problem: string } {
  const business = String(f.business ?? "").trim().replace(/\s+/g, " ");
  const ownerName = String(f.ownerName ?? "").trim().replace(/\s+/g, " ");
  const email = String(f.email ?? "").trim().toLowerCase();
  if (!business || business.length > 120) return { problem: "Enter the business’s name (up to 120 characters)." };
  if (!ownerName || ownerName.length > 80) return { problem: "Enter your name (up to 80 characters)." };
  if (!/^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[a-z]{2,}$/i.test(email) || email.length > 200) return { problem: "Enter your email address." };
  return { ok: { business, ownerName, email } };
}

/** A store's name as a business name to start the form with: "harbor-candles.myshopify.com" is "Harbor Candles". */
export function nameFromShop(shop: string): string {
  const base = shop.toLowerCase().replace(/\.myshopify\.com$/, "").replace(/[^a-z0-9]+/g, " ").trim();
  return base.split(" ").filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(" ").slice(0, 120);
}

export interface CardRow {
  billed_by?: unknown; status: SubStatus; trial_ends_at: string | null; past_due_since: string | null; current_period_end: string | null;
  shopify_subscription_id?: string | null; shopify_since?: string | null;
}
export type CardState = "pending" | "trial" | "active" | "frozen" | "canceled";

/**
 * Which Billing card a business billed through Shopify sees. "pending": the trial runs but the plan isn't approved in
 * Shopify yet (no period recorded); after the trial, runs pause until it is. null: not billed through Shopify, or comped.
 */
export function cardState(r: CardRow | null): CardState | null {
  if (!r || billedBy(r.billed_by) !== "shopify" || r.status === "comped") return null;
  if (r.status === "canceled") return "canceled";
  if (r.status === "past_due") return "frozen";
  if (r.status === "active") return "active";
  return r.shopify_subscription_id && r.current_period_end ? "trial" : "pending";
}

/** Whether the owner still has to approve the plan in Shopify: no plan approved, or the last one canceled (after a reinstall). */
export const needsApproval = (r: CardRow | null) => { const c = cardState(r); return c === "pending" || c === "canceled"; };

/** Credit packs are bought through Shopify only on a plan that's approved and running there. */
export const packsOpen = (r: CardRow | null) => { const c = cardState(r); return c === "trial" || c === "active" || c === "frozen"; };

/** What the month costs, in words: "3: $20 with you, plus 2 × $5 = $30 a month". */
export function peopleWords(people: number): string {
  const n = Math.max(1, Math.floor(Number.isFinite(people) ? people : 1)), extra = n - 1;
  const seats = Math.min(SEAT_CAP_USD, PLAN.seatUsd * extra);
  return extra === 0 ? `1: $${PLAN.baseUsd} a month with you` : `${n}: $${PLAN.baseUsd} with you, plus ${extra} × $${PLAN.seatUsd} = $${PLAN.baseUsd + seats} a month`;
}

/** Shopify admin's page for the app's charges on a store, or null for a name that isn't a store. */
export function adminBillingUrl(shop: string | null | undefined): string | null {
  if (!shop || !validShop(shop)) return null;
  return `https://admin.shopify.com/store/${shop.replace(/\.myshopify\.com$/, "")}/settings/billing/subscriptions`;
}
