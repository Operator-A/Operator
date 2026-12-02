// Sign in with Shopify (one-click Shopify connect, slice 1, docs/shopify-connect.md). OPERATOR's Shopify app's
// App URL: Shopify's install link opens it with the store, signed with the app's secret. It may also be opened
// from Connections with no signature, for the store already saved on Settings (or named by `shop`). An owner of the
// business signed in here is sent straight on to Shopify's permission page (read scopes only); the sign-in's
// state rides in a short-lived sealed cookie.
// Slice 3: with `tool` (from a store action on an agent's sheet), the owner of a store connected through the app is
// sent to Shopify's page for that action's write scopes only, and comes `back` to the sheet to turn it on.
// Slice 4: installs that start on Shopify. Opened inside Shopify admin (`embedded=1`, signed), it answers the small
// page that says whether the store is connected. With nobody signed in, OAuth still runs first (Shopify's rule) and
// the callback keeps only a claim; the owner finishes on /shopify/claim after signing in.
import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/dashboard/session";
import { memberFromCookie } from "@/dashboard/data";
import { atLeast, refusal } from "@/core/roles";
import { settings } from "@/core/settings";
import { orgForShop } from "@/core/db";
import { withOrg } from "@/core/tenancy";
import { loadBusiness } from "@/core/business";
import { PENDING_MINUTES, SHOPIFY_PENDING_COOKIE, shopifyAppClientId, shopifySignedShop, startShopifyApp, startShopifyScopes } from "@/integrations/mcp";
import { embeddedFrameAncestors, embeddedHtml, safeBack, validShop } from "@/core/shopify-oauth-rules";

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const tool = q.get("tool");
  const backPath = tool ? safeBack(q.get("back")) : null;
  const back = new URL(backPath ?? "/connections?c=shopify", req.url);
  // inside Shopify admin: Shopify's signed request names the store; no OPERATOR sign-in there (a third-party frame)
  if (q.get("embedded") === "1" && q.has("hmac") && !tool) return embedded(req, q);
  const me = await memberFromCookie(req.cookies.get(SESSION_COOKIE)?.value);
  const redirectUri = new URL("/shopify/callback", req.url).toString();
  try {
    if (!me) {
      // an install started on Shopify (signed) or from the page inside Shopify admin (`shop`): OAuth first, claim after
      const shop = q.has("hmac") ? signedShop(q) : validShop(q.get("shop")) ? q.get("shop")! : null;
      if (!shop || tool) return NextResponse.redirect(new URL(`/login?next=${encodeURIComponent(req.nextUrl.pathname + req.nextUrl.search)}`, req.url));
      return toShopify(startShopifyApp(shop, redirectUri, { claim: true }));
    }
    // Connections are the owner's (docs/tenancy.md, slice 2)
    if (!atLeast(me.role, "owner")) { back.searchParams.set("problem", refusal(me.role, "owner")); return NextResponse.redirect(back); }
    if (tool) {
      const s = await startShopifyScopes(tool, redirectUri, backPath);
      if ("granted" in s) { back.searchParams.set("allowed", "1"); return NextResponse.redirect(back); }
      return toShopify(s);
    }
    return toShopify(startShopifyApp(await installShop(q), redirectUri));
  } catch (e) {
    back.searchParams.set("problem", `Couldn’t ${tool ? "ask Shopify" : "start Sign in with Shopify"}: ${(e instanceof Error ? e.message : String(e)).slice(0, 200)}`);
    return NextResponse.redirect(back);
  }
}

function toShopify(started: { url: string; pending: string }) {
  const res = NextResponse.redirect(started.url);
  res.cookies.set(SHOPIFY_PENDING_COOKIE, started.pending, { httpOnly: true, secure: true, sameSite: "lax", path: "/shopify", maxAge: PENDING_MINUTES * 60 });
  return res;
}

function signedShop(q: URLSearchParams): string {
  const signed = shopifySignedShop(q);
  if ("problem" in signed) throw new Error(signed.problem);
  return signed.shop;
}

/**
 * The store to sign in: the one Shopify's signed install link names, else one named by `shop` (the page inside
 * Shopify admin links here with it), else the one saved on Settings. The callback still refuses a store that isn't
 * the one on Settings when one is saved.
 */
async function installShop(q: URLSearchParams): Promise<string> {
  if (q.has("hmac")) return signedShop(q);
  const named = q.get("shop");
  if (validShop(named)) return named;
  const saved = (await settings()).shopifyDomain;
  if (!saved) throw new Error("save the store’s .myshopify.com address first, or install OPERATOR from Shopify");
  return saved;
}

/** The page inside Shopify admin (slice 4): connected or not, the business's name, and a way into OPERATOR. No numbers. */
async function embedded(req: NextRequest, q: URLSearchParams) {
  const signed = shopifySignedShop(q);
  if ("problem" in signed) return new NextResponse("Open OPERATOR from Shopify admin, Apps.", { status: 401, headers: { "content-type": "text/plain; charset=utf-8" } });
  const shop = signed.shop;
  let business: string | null = null;
  try {
    const org = await orgForShop(shop);
    if (org) business = await withOrg(org, async () => (await loadBusiness()).name || "your business");
  } catch (e) { console.error("[shopify app page]", e instanceof Error ? e.message : e); }
  const openUrl = new URL(business ? "/" : `/shopify/install?shop=${encodeURIComponent(shop)}`, req.url).toString();
  return new NextResponse(embeddedHtml({ shop, clientId: shopifyAppClientId(), business, openUrl }), {
    headers: { "content-type": "text/html; charset=utf-8", "content-security-policy": embeddedFrameAncestors(shop), "cache-control": "no-store", "referrer-policy": "no-referrer" },
  });
}
