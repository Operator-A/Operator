// Back from Shopify's permission page (one-click Shopify connect, slice 1, docs/shopify-connect.md): Shopify's
// signature, the state in the sealed cookie and the store are checked, the code is traded for an expiring token
// pair kept in the vault, and the store is saved on Settings when none was. Then back to Connections, or (slice 3)
// to the agent's sheet the owner asked Shopify from for a store action's write scopes.
// Slice 5b: a business billed through Shopify whose plan isn't approved yet goes on to /shopify/approve.
// Slice 4: an install started on Shopify with nobody signed in keeps no token: only a claim (the store's name, sealed,
// CLAIM_MINUTES) for /shopify/claim, where an owner who signs in connects it to their business.
import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { SESSION_COOKIE } from "@/dashboard/session";
import { memberFromCookie } from "@/dashboard/data";
import { atLeast } from "@/core/roles";
import { settings, saveSettingsFields } from "@/core/settings";
import { SHOPIFY_CLAIM_COOKIE, SHOPIFY_PENDING_COOKIE, finishShopifyApp, finishShopifyClaim, shopifyPendingIsClaim } from "@/integrations/mcp";
import { CLAIM_MINUTES } from "@/core/shopify-oauth-rules";
import { audit } from "@/core/audit";
import { afterShopifyConnect } from "@/core/extensions";

const COOKIE = { httpOnly: true, secure: true, sameSite: "lax", path: "/shopify" } as const;

export async function GET(req: NextRequest) {
  const pending = req.cookies.get(SHOPIFY_PENDING_COOKIE)?.value;
  if (shopifyPendingIsClaim(pending)) return claim(req, pending);
  const me = await memberFromCookie(req.cookies.get(SESSION_COOKIE)?.value);
  if (!me) return NextResponse.redirect(new URL("/login", req.url));
  let back = new URL("/connections?c=shopify", req.url);
  let connected = false;
  if (!atLeast(me.role, "owner")) return NextResponse.redirect(back);
  try {
    const done = await finishShopifyApp(pending, req.nextUrl.searchParams);
    const shop = done.shop;
    if (done.back) back = new URL(done.back, req.url);
    if (!(await settings()).shopifyDomain) {
      const r = await saveSettingsFields({ shopifyDomain: shop }, ["shopifyDomain"], () => 120);
      if ("problem" in r) throw new Error(r.problem);
    }
    await audit(me, "connect", "shopify");
    // slice 5b: a business billed through Shopify whose plan isn't approved yet goes on to the approve step
    const next = done.back ? null : await afterShopifyConnect();
    if (next) back = new URL(next, req.url);
    back.searchParams.set(done.back ? "allowed" : "connected", "1");
    connected = true;
    revalidatePath("/", "layout");
  } catch (e) {
    back.searchParams.set("problem", `Not connected: ${(e instanceof Error ? e.message : String(e)).slice(0, 200)}`);
  }
  const res = NextResponse.redirect(back);
  res.cookies.set(SHOPIFY_PENDING_COOKIE, "", { ...COOKIE, maxAge: 0 });
  // a claim this sign-in finished is used up
  if (connected) res.cookies.set(SHOPIFY_CLAIM_COOKIE, "", { ...COOKIE, maxAge: 0 });
  return res;
}

/** An install started on Shopify with nobody signed in: checked, no token kept, a claim for /shopify/claim. */
function claim(req: NextRequest, pending: string | undefined) {
  const to = new URL("/shopify/claim", req.url);
  let sealed: string | null = null;
  try { sealed = finishShopifyClaim(pending, req.nextUrl.searchParams).claim; }
  catch (e) { to.searchParams.set("problem", (e instanceof Error ? e.message : String(e)).slice(0, 200)); }
  const res = NextResponse.redirect(to);
  res.cookies.set(SHOPIFY_PENDING_COOKIE, "", { ...COOKIE, maxAge: 0 });
  if (sealed) res.cookies.set(SHOPIFY_CLAIM_COOKIE, sealed, { ...COOKIE, maxAge: CLAIM_MINUTES * 60 });
  return res;
}
