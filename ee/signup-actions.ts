"use server";
// Copyright Operator Enterprises and Technologies, LLC. Licensed under ee/LICENSE, not the AGPL-3.0.
// Sign-up (no member yet, like signing in, so no role to check: the sign-up code is the check) and
// the admin business's sign-up codes (ee/admin.ts).
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { SHOPIFY_CLAIM_COOKIE, readShopifyClaim } from "@/integrations/mcp";
import { checkShopifySignup, type ShopifySignupForm } from "./shopify-billing-rules";
import { revalidatePath } from "next/cache";
import { adminOrgId } from "./admin";
import { audit } from "@/core/audit";
import { asRole } from "@/dashboard/data";
import { signIn } from "@/dashboard/authActions";
import { checkSignup } from "./signup-rules";
import { makeCode, revokeCode, signUpBusiness, signUpShopifyBusiness } from "./signup";

const again = (problem: string): never => redirect(`/signup?problem=${encodeURIComponent(problem.slice(0, 200))}`);

/** /signup: uses the code, makes the business, then emails the owner the usual sign-in link. */
export async function signUp(form: FormData): Promise<void> {
  const f = checkSignup(Object.fromEntries(form));
  if ("problem" in f) again(f.problem);
  const ok = (f as { ok: Parameters<typeof signUpBusiness>[0] }).ok;
  try { await signUpBusiness(ok); } catch (e) { again(e instanceof Error ? e.message : String(e)); }
  const link = new FormData(); link.set("email", ok.email); link.set("next", "/");
  const sent = await signIn(undefined, link);
  redirect(sent.error ? `/login?problem=${encodeURIComponent(`Your business is made. ${sent.error}`)}` : `/signup?sent=${encodeURIComponent(ok.email)}`);
}

const adminOnly = { ok: false as const, text: "Sign-up codes are made by the admin business." };

export async function createSignupCode(form: FormData): Promise<void> {
  const { me, no } = await asRole("owner"); if (no) redirect(`/settings/billing?billing_problem=${encodeURIComponent(no.text)}`);
  if (me.orgId !== adminOrgId()) redirect(`/settings/billing?billing_problem=${encodeURIComponent(adminOnly.text)}`);
  const code = await makeCode(String(form.get("note") ?? ""), me.email);
  await audit(me, "signup_code_add", null, { note: String(form.get("note") ?? "").slice(0, 60) });
  redirect(`/settings/billing?new_code=${encodeURIComponent(code)}`);
}

export async function revokeSignupCode(form: FormData): Promise<void> {
  const { me, no } = await asRole("owner"); if (no) redirect(`/settings/billing?billing_problem=${encodeURIComponent(no.text)}`);
  if (me.orgId !== adminOrgId()) redirect(`/settings/billing?billing_problem=${encodeURIComponent(adminOnly.text)}`);
  const id = String(form.get("id") ?? "");
  if (/^[0-9a-f-]{36}$/.test(id)) { await revokeCode(id); await audit(me, "signup_code_revoke", id); }
  revalidatePath("/settings", "layout");
}

/**
 * /shopify/signup (slice 5b, decided 2026-12-02): no member yet and no sign-up code. The check is the Shopify claim our own
 * callback sealed after Shopify's signature, read from its cookie here (never from the form). The business is billed through
 * Shopify; the sign-in link brings the owner back to the claim page, which connects the store.
 */
export async function signUpFromShopify(form: FormData): Promise<void> {
  const shop = readShopifyClaim((await cookies()).get(SHOPIFY_CLAIM_COOKIE)?.value);
  if (!shop) redirect("/shopify/claim");
  const f = checkShopifySignup(Object.fromEntries(form));
  const retry = (problem: string): never => redirect(`/shopify/signup?problem=${encodeURIComponent(problem.slice(0, 200))}`);
  if ("problem" in f) retry(f.problem);
  const ok = (f as { ok: ShopifySignupForm }).ok;
  try { await signUpShopifyBusiness({ ...ok, shop: shop! }); } catch (e) { retry(e instanceof Error ? e.message : String(e)); }
  const link = new FormData(); link.set("email", ok.email); link.set("next", "/shopify/claim");
  const sent = await signIn(undefined, link);
  redirect(sent.error ? `/login?next=%2Fshopify%2Fclaim&problem=${encodeURIComponent(`Your business is made. ${sent.error}`)}` : `/shopify/signup?sent=${encodeURIComponent(ok.email)}`);
}
