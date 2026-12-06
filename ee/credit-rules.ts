// Copyright Operator Enterprises and Technologies, LLC. Licensed under ee/LICENSE, not the AGPL-3.0.
// Managed Claude credits (card 128 slice 4, decided on 2026-11-18): a business with no Claude key of
// its own runs on the hosted edition's key and pays for it from prepaid credits, at Anthropic's list
// price plus 20%. Pure: no database, no network and no clock, so ee/check.ts tests every case.
//
// Credits only pay for the model. They never change what the crew may do: caps, budgets, approval
// cards and the hard rules are the same on credits and on a business's own key.
import { CREDITS_MARGIN, type Billing } from "@/core/cost-rules";
import { RETURN_PLACES, type ReturnPlace } from "@/core/extension-types";

/** The packs a business can buy, in dollars, and the balance below which credit runs pause. */
export const PACKS_USD = [10, 25, 50] as const;
export type Pack = (typeof PACKS_USD)[number];
export const MIN_BALANCE_USD = 0.5;
/** The ledger keeps dollars to the millionth, so a run that costs a fraction of a cent is charged exactly. */
const r6 = (n: number) => Math.round(n * 1e6) / 1e6;

export const isPack = (v: unknown): v is Pack => (PACKS_USD as readonly number[]).includes(Number(v)) && String(Number(v)) === String(v).trim();

/**
 * Stripe's tax code for a pack: AI as a service, cloud based, business use. The hosted edition sells
 * through Stripe Managed Payments, which refuses a line item without an eligible tax code.
 */
export const CREDITS_TAX_CODE = "txcd_10105002";

/** The one line of a pack's Checkout page: the pack's price in cents, its name and its tax code. */
export const packLineItem = (pack: Pack) => ({
  quantity: 1,
  price_data: { currency: "usd", unit_amount: pack * 100, product_data: { name: `OPERATOR Claude credits ($${pack})`, tax_code: CREDITS_TAX_CODE } },
});

/** What a run costs on credits: its cost from the price list (worked out in code) times the margin. */
export const runCharge = (costUsd: number): number => (Number.isFinite(costUsd) && costUsd > 0 ? r6(costUsd * CREDITS_MARGIN) : 0);

/** The balance: every ledger row added up (packs in, runs out). */
export const balanceOf = (rows: readonly { amount_usd: number | string }[]): number => r6(rows.reduce((s, r) => s + (Number(r.amount_usd) || 0), 0));

/** Runs that think (call Claude). A gateway apply ("approval") doesn't, so credits never hold up a tapped approval. */
const THINKS = new Set(["cron", "manual", "chain", "setup", "preview"]);

/**
 * Free setup (card 162, decided 2026-11-20): a business on OPERATOR's Claude talks to Avery in setup for
 * free, up to this much model cost (list price, before the margin), so it can set the business up
 * before buying credits. Only setup messages (trigger "setup") and only while the business is still
 * in setup; once setup is done every run needs credits.
 */
export const SETUP_FREE_USD = 3;

/** What is left of the free setup allowance: nothing once setup is done. */
export const setupFreeLeft = (o: { inSetup: boolean; setupSpentUsd: number }): number =>
  o.inSetup ? r6(Math.max(0, SETUP_FREE_USD - (Number.isFinite(o.setupSpentUsd) ? Math.max(0, o.setupSpentUsd) : SETUP_FREE_USD))) : 0;

/** A setup run's charge: only the part of its cost past the free allowance left before it, plus the margin. */
export const setupRunCharge = (costUsd: number, freeLeftBefore: number): number =>
  runCharge((Number.isFinite(costUsd) ? costUsd : 0) - Math.max(0, Number.isFinite(freeLeftBefore) ? freeLeftBefore : 0));

/** Why a run on credits can't start, or null. Only credit runs that call Claude are held to the balance; a setup message with free setup left isn't. */
export function creditBlock(o: { billing: Billing | undefined; trigger: string; balance: number; setupFreeLeft?: number }): string | null {
  if (o.billing !== "credits" || !THINKS.has(o.trigger)) return null;
  if (o.trigger === "setup" && (o.setupFreeLeft ?? 0) > 0) return null;
  if (o.balance >= MIN_BALANCE_USD) return null;
  return `Claude credits are at ${usdWords(o.balance)}, under the ${usdWords(MIN_BALANCE_USD)} a run needs. Runs are paused: buy credits on Settings > Billing, or paste your own Claude key on Connections. Nothing has been deleted.`;
}

/** The pooled key may be used only for a business on credits with enough balance and a plan that allows runs. */
export const mayUsePooledKey = (o: { balance: number; planBlocked: boolean; keySet: boolean; setupFreeLeft?: number }) =>
  o.keySet && !o.planBlocked && (o.balance >= MIN_BALANCE_USD || (o.setupFreeLeft ?? 0) > 0);

/** A Stripe Checkout session that paid for a pack, from the signed webhook. */
export interface PaidSession { mode?: unknown; payment_status?: unknown; amount_subtotal?: unknown; amount_total?: unknown; currency?: unknown; metadata?: Record<string, unknown> | null; id?: unknown; client_reference_id?: unknown }
const SESSION = /^cs_(test|live)_[A-Za-z0-9]{6,200}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * The credit a paid Checkout session adds, or why it adds none. It must be a paid one-time payment we
 * started ourselves (kind "credits"), for one of our packs, in dollars, with the amount before tax
 * exactly the pack and the total no less: the pack named in metadata alone never decides how much is
 * added. Stripe Managed Payments may add sales tax on top, which the business pays and we never credit.
 */
export function creditFromSession(s: PaidSession): { org: string; session: string; usd: Pack } | { skip: string } {
  if (s.mode !== "payment") return { skip: "not a one-time payment" };
  if (s.metadata?.kind !== "credits") return { skip: "not a credit pack" };
  if (s.payment_status !== "paid") return { skip: "not paid yet" };
  const org = s.metadata?.org_id;
  if (typeof org !== "string" || !UUID.test(org) || (s.client_reference_id != null && s.client_reference_id !== org)) return { skip: "no org on the session" };
  if (typeof s.id !== "string" || !SESSION.test(s.id)) return { skip: "no session id" };
  if (s.currency !== "usd") return { skip: "not in dollars" };
  const pack = Number(s.metadata?.pack);
  if (!isPack(pack) || s.amount_subtotal !== pack * 100 || typeof s.amount_total !== "number" || s.amount_total < s.amount_subtotal) return { skip: "the amount isn’t one of the packs" };
  return { org, session: s.id, usd: pack };
}

/** Dollars as words: cents shown, and a fraction of a cent rounded up to one. */
export function usdWords(n: number): string {
  const sign = n < 0 ? "-" : "";
  const a = Math.abs(n);
  return `${sign}$${(a > 0 && a < 0.01 ? 0.01 : a).toFixed(2)}`;
}

/** One line for the Billing card. */
export function creditWords(o: { billing: Billing; balance: number }): string {
  if (o.billing === "own_key") return "Runs use your own Claude key, billed by Anthropic. Credits are only used if you remove it.";
  const low = o.balance < MIN_BALANCE_USD;
  return `Claude credits: ${usdWords(o.balance)}. Each run is charged its model cost plus ${Math.round((CREDITS_MARGIN - 1) * 100)}%.${low ? " Runs are paused until you buy credits." : ""}`;
}

/**
 * Where Stripe Checkout comes back to after a pack (card 162): a page from the fixed list, never an
 * address from the form. Anything else comes back to Settings > Billing.
 */
export function packReturn(raw: unknown): { place: ReturnPlace; success: string; cancel: string } {
  const place: ReturnPlace = (RETURN_PLACES as readonly unknown[]).includes(raw) ? (raw as ReturnPlace) : "settings";
  if (place === "start") return { place, success: "/start?claude=hosted&credits=added", cancel: "/start?claude=hosted" };
  if (place === "connections") return { place, success: "/connections/ai/claude?credits=added", cancel: "/connections/ai/claude" };
  return { place, success: "/settings/billing?credits=added", cancel: "/settings/billing" };
}

/** The page a failed pack purchase goes back to, with the problem shown there (cut to 200 characters). */
export function packProblem(place: ReturnPlace, problem: string): string {
  const q = `credits_problem=${encodeURIComponent(problem.slice(0, 200))}`;
  if (place === "start") return `/start?claude=hosted&${q}`;
  if (place === "connections") return `/connections/ai/claude?${q}`;
  return `/settings/billing?billing_problem=${encodeURIComponent(problem.slice(0, 200))}`;
}
