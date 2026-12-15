// Make an account from a Shopify install (one-click Shopify connect slice 5b, docs/shopify-connect.md, decided 2026-12-02):
// while a fresh claim is present (Shopify confirmed this person installed OPERATOR on the store), a deployment that hosts many businesses makes
// the business with no sign-up code. It lives under /shopify because the claim cookie does.
// A deployment for one business (no admin business, core/admin-org.ts) has no sign-up, so this page is not found there.
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { hostsManyBusinesses } from "@/core/admin-org";
import { ShopifySignupPage } from "@/dashboard/components/shopifySignupPage";
import { SHOPIFY_CLAIM_COOKIE, readShopifyClaim } from "@/integrations/mcp";

export const metadata = { title: "Make your account · OPERATOR" };

export default async function ShopifySignup({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!hostsManyBusinesses()) notFound();
  const [sp, jar] = await Promise.all([searchParams, cookies()]);
  const query = Object.fromEntries(Object.entries(sp).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  const shop = readShopifyClaim(jar.get(SHOPIFY_CLAIM_COOKIE)?.value);
  // the account is made: the sign-in link is on its way, and the claim waits for it
  if (!shop && !query.sent) redirect("/shopify/claim");
  return <ShopifySignupPage shop={shop ?? ""} query={query} />;
}
