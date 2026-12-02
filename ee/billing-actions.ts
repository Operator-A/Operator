"use server";
// Copyright Operator Enterprises and Technologies, LLC. Licensed under ee/LICENSE, not the AGPL-3.0.
// The Billing card's buttons. Owners only; each sends the owner to Stripe's own page, or (slice 5b) for a business billed
// through Shopify, to Shopify's own approval page.
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { env } from "@/core/env";
import { asRole } from "@/dashboard/data";
import { checkoutUrl, portalUrl } from "./billing";
import { creditCheckoutUrl } from "./credits";
import { packProblem, packReturn } from "./credit-rules";
import { billedThroughShopify, buyShopifyPack, startShopifySubscription } from "./shopify-billing";

async function base() {
  if (env.dashboardUrl) return env.dashboardUrl;
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  return host ? `https://${host}` : "";
}
const back = (problem: string): never => redirect(`/settings/billing?billing_problem=${encodeURIComponent(problem.slice(0, 200))}`);

export async function addCard(): Promise<void> {
  const { no } = await asRole("owner"); if (no) back(no.text);
  let url = "";
  try { url = await checkoutUrl(await base()); } catch (e) { back(e instanceof Error ? e.message : String(e)); }
  redirect(url);
}

export async function manageBilling(): Promise<void> {
  const { no } = await asRole("owner"); if (no) back(no.text);
  let url = "";
  try { url = await portalUrl(await base()); } catch (e) { back(e instanceof Error ? e.message : String(e)); }
  redirect(url);
}

/** Buy a credit pack: owners only, one Stripe Checkout payment for the pack picked; back is a page from a fixed list (packReturn). */
export async function buyCredits(form: FormData): Promise<void> {
  const ret = packReturn(form.get("back"));
  const fail = (problem: string): never => redirect(packProblem(ret.place, problem));
  const { no } = await asRole("owner"); if (no) fail(no.text);
  let url = "";
  try {
    // a business billed through Shopify buys the same packs as Shopify one-time charges (decided 2026-12-02)
    url = await billedThroughShopify() ? await buyShopifyPack(form.get("pack"), await base()) : await creditCheckoutUrl(Number(form.get("pack")), await base(), ret.place);
  } catch (e) { fail(e instanceof Error ? e.message : String(e)); }
  redirect(url);
}

/** Slice 5b: start (or start again) the plan in Shopify. Owners only; Shopify's own page shows the plan, the price and the trial. */
export async function approveShopifyPlan(form: FormData): Promise<void> {
  const from = form.get("from") === "approve" ? "/shopify/approve" : "/settings/billing";
  const fail = (problem: string): never => redirect(`${from}?billing_problem=${encodeURIComponent(problem.slice(0, 200))}`);
  const { no } = await asRole("owner"); if (no) fail(no.text);
  let url = "";
  try { url = await startShopifySubscription(await base()); } catch (e) { fail(e instanceof Error ? e.message : String(e)); }
  redirect(url);
}
