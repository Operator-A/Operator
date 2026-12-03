// Copyright Operator Enterprises and Technologies, LLC. Licensed under ee/LICENSE, not the AGPL-3.0.
// Invite-only sign-up (card 128 slice 3c). The admin business (ee/admin.ts) makes codes; a code makes one business
// through core/install's newOrg, the same path as npm run org:new: its owner, every agent off duty,
// every action type at Draft, and a 14-day trial. The owner then signs in with the usual emailed link.
import "server-only";
import { db, updateOrgRow } from "@/core/db";
import { withOrg } from "@/core/tenancy";
import { SIGNUP_CLOSED, adminOrgId } from "./admin";
import { newOrg } from "@/core/install";
import { saveSettings } from "@/core/settings";
import { NO_SETTINGS } from "@/core/settings-rules";
import { CODE_DAYS, codeHash, newCode, slugFor, type SignupForm } from "./signup-rules";
import { PLAN } from "./plan-rules";
import { CLAIM_NOTE, claimCodeKey, type ShopifySignupForm } from "./shopify-billing-rules";
import { validShop } from "@/core/shopify-oauth-rules";

/** What a business made in the app costs (business switcher slice 2): its own plan, said from PLAN. */
export const NEW_BUSINESS_PLAN = `Its own plan. ${PLAN.trialDays} days free, then $${PLAN.baseUsd} a month (plus $${PLAN.seatUsd} for each other person), billed on its own Settings › Billing.`;

/**
 * The current business's 14-day trial: one plan row, one seat. Every way a business is made starts here, as that
 * business: a sign-up code, a Shopify claim (billed through Shopify), and New business in the app.
 */
export async function startTrial(billedBy?: "shopify"): Promise<void> {
  const row = { status: "trialing", trial_ends_at: new Date(Date.now() + PLAN.trialDays * 86_400_000).toISOString(), seats: 1, ...(billedBy ? { billed_by: billedBy } : {}) };
  const { error } = await db().from("ee_subscriptions").insert(row);
  if (error) throw new Error(`The business was made, but its trial wasn’t started: ${error.message}`);
}

/** Runs `fn` as the admin business; refused when sign-up is closed. */
function asAdmin<T>(fn: () => Promise<T>): Promise<T> {
  const admin = adminOrgId();
  if (!admin) return Promise.reject(new Error(SIGNUP_CLOSED));
  return withOrg(admin, fn);
}

export interface CodeRow { id: string; note: string; created_by: string; created_at: string; expires_at: string; used_at: string | null; open: boolean }

/** The admin business's codes, newest first. */
export const listCodes = () => asAdmin(async () => {
  const { data, error } = await db().from("ee_signup_codes").select("id, note, created_by, created_at, expires_at, used_at").order("created_at", { ascending: false }).limit(50);
  if (error) throw new Error(/ee_signup_codes|relation|schema cache/.test(error.message) ? "The billing migration (20261212090000_ee_subscriptions.sql) isn’t applied yet." : error.message);
  const now = Date.now();
  return ((data ?? []) as Omit<CodeRow, "open">[]).map((c) => ({ ...c, open: !c.used_at && Date.parse(c.expires_at) > now }));
});

/** A new code from the admin business; returned once, kept only as a hash. */
export const makeCode = (note: string, by: string) => asAdmin(async () => {
  const code = newCode();
  const { error } = await db().from("ee_signup_codes").insert({
    code_hash: codeHash(code.replace(/-/g, "")), note: note.trim().slice(0, 120), created_by: by,
    expires_at: new Date(Date.now() + CODE_DAYS * 86_400_000).toISOString(),
  });
  if (error) throw new Error(error.message);
  return code;
});

/** Ends an unused code now. The row stays as a record. */
export const revokeCode = (id: string) => asAdmin(async () => {
  const { error } = await db().from("ee_signup_codes").update({ expires_at: new Date().toISOString() }).eq("id", id).is("used_at", null);
  if (error) throw new Error(error.message);
});

/**
 * Uses the code (once, while it hasn't expired), then makes the business. A code that can't be used
 * says only that, whether it never existed, expired or was used.
 */
export async function signUpBusiness(f: SignupForm): Promise<{ orgId: string }> {
  const now = new Date().toISOString();
  const claimed = await asAdmin(async () => {
    const { data, error } = await db().from("ee_signup_codes").update({ used_at: now }).eq("code_hash", codeHash(f.code)).is("used_at", null).gt("expires_at", now).select("id");
    if (error) throw new Error(error.message);
    return (data ?? [])[0] as { id: string } | undefined;
  });
  if (!claimed) throw new Error("That sign-up code doesn’t work: it may have been used or expired. Ask for a new one.");
  const { orgId } = await newOrg({ slug: slugFor(f.business), name: f.business, ownerEmail: f.email });
  await updateOrgRow(orgId, { name: f.business, about: null, owner_name: f.ownerName });
  await withOrg(orgId, async () => {
    await saveSettings({ ...NO_SETTINGS, ownerEmail: f.email });
    await startTrial();
  });
  await asAdmin(async () => db().from("ee_signup_codes").update({ used_org_id: orgId }).eq("id", claimed.id));
  return { orgId };
}

/**
 * Slice 5b (decided 2026-12-02): makes a business from a fresh Shopify claim, with no sign-up code. The claim (sealed by
 * our own callback after Shopify's signature) is the check, and it counts as a one-time code for its store: the admin
 * business keeps a used code row under the store's hash, so one store makes at most one business. The business is billed
 * through Shopify from the start (ee/shopify-billing.ts), with the same 14-day trial; its owner signs in with the usual link.
 */
export async function signUpShopifyBusiness(f: ShopifySignupForm & { shop: string }): Promise<{ orgId: string }> {
  if (!validShop(f.shop)) throw new Error("That isn’t a Shopify store.");
  const now = new Date().toISOString();
  const claimed = await asAdmin(async () => {
    const { data, error } = await db().from("ee_signup_codes").insert({ code_hash: codeHash(claimCodeKey(f.shop)), note: CLAIM_NOTE, created_by: f.email, expires_at: now, used_at: now }).select("id");
    if (error) {
      if (/duplicate|unique/i.test(error.message)) throw new Error(`${f.shop} already has an OPERATOR business. Sign in to it instead.`);
      throw new Error(error.message);
    }
    return (data ?? [])[0] as { id: string };
  });
  const { orgId } = await newOrg({ slug: slugFor(f.business), name: f.business, ownerEmail: f.email });
  await updateOrgRow(orgId, { name: f.business, about: null, owner_name: f.ownerName });
  await withOrg(orgId, async () => {
    await saveSettings({ ...NO_SETTINGS, ownerEmail: f.email });
    await startTrial("shopify");
  });
  await asAdmin(async () => db().from("ee_signup_codes").update({ used_org_id: orgId }).eq("id", claimed.id));
  return { orgId };
}
