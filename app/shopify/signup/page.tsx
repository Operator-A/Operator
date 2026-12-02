// Make an account from a Shopify install (one-click Shopify connect slice 5b, docs/shopify-connect.md, decided 2026-12-02):
// while a fresh claim is present (Shopify confirmed this person installed OPERATOR on the store), the hosted edition makes
// the business with no sign-up code, billed through Shopify. It lives under /shopify because the claim cookie does.
// The open edition has no sign-up, so this page is not found there.
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { extensions } from "@/core/extensions";
import { SHOPIFY_CLAIM_COOKIE, readShopifyClaim } from "@/integrations/mcp";

export const metadata = { title: "Make your account · OPERATOR" };

export default async function ShopifySignup({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const Signup = extensions.shopifyBilling?.Signup;
  if (!Signup || !extensions.SignupPage) notFound();
  const [sp, jar] = await Promise.all([searchParams, cookies()]);
  const query = Object.fromEntries(Object.entries(sp).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  const shop = readShopifyClaim(jar.get(SHOPIFY_CLAIM_COOKIE)?.value);
  // the account is made: the sign-in link is on its way, and the claim waits for it
  if (!shop && !query.sent) redirect("/shopify/claim");
  return <Signup shop={shop ?? ""} query={query} />;
}
