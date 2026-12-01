// Sign in with Shopify (one-click Shopify connect, slice 1, docs/shopify-connect.md). OPERATOR's Shopify app's
// App URL: Shopify's install link opens it with the store, signed with the app's secret. It may also be opened
// from Connections with no signature, for the store already saved on Settings. Either way an owner of the
// business signed in here is sent straight on to Shopify's permission page (read scopes only); the sign-in's
// state rides in a short-lived sealed cookie. Signed-out visitors go to sign in first (proxy.ts) and come back.
// Slice 3: with `tool` (from a store action on an agent's sheet), the owner of a store connected through the app is
// sent to Shopify's page for that action's write scopes only, and comes `back` to the sheet to turn it on.
import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/dashboard/session";
import { memberFromCookie } from "@/dashboard/data";
import { atLeast, refusal } from "@/core/roles";
import { settings } from "@/core/settings";
import { PENDING_MINUTES, SHOPIFY_PENDING_COOKIE, shopifySignedShop, startShopifyApp, startShopifyScopes } from "@/integrations/mcp";
import { safeBack } from "@/core/shopify-oauth-rules";

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const tool = q.get("tool");
  const backPath = tool ? safeBack(q.get("back")) : null;
  const back = new URL(backPath ?? "/connections?c=shopify", req.url);
  const me = await memberFromCookie(req.cookies.get(SESSION_COOKIE)?.value);
  if (!me) return NextResponse.redirect(new URL(`/login?next=${encodeURIComponent(req.nextUrl.pathname + req.nextUrl.search)}`, req.url));
  // Connections are the owner's (docs/tenancy.md, slice 2)
  if (!atLeast(me.role, "owner")) { back.searchParams.set("problem", refusal(me.role, "owner")); return NextResponse.redirect(back); }
  try {
    const redirectUri = new URL("/shopify/callback", req.url).toString();
    let started: { url: string; pending: string };
    if (tool) {
      const s = await startShopifyScopes(tool, redirectUri, backPath);
      if ("granted" in s) { back.searchParams.set("allowed", "1"); return NextResponse.redirect(back); }
      started = s;
    } else started = startShopifyApp(await installShop(q), redirectUri);
    const res = NextResponse.redirect(started.url);
    res.cookies.set(SHOPIFY_PENDING_COOKIE, started.pending, { httpOnly: true, secure: true, sameSite: "lax", path: "/shopify", maxAge: PENDING_MINUTES * 60 });
    return res;
  } catch (e) {
    back.searchParams.set("problem", `Couldn’t ${tool ? "ask Shopify" : "start Sign in with Shopify"}: ${(e instanceof Error ? e.message : String(e)).slice(0, 200)}`);
    return NextResponse.redirect(back);
  }
}

/** The store to sign in: the one Shopify's signed install link names, or the one saved on Settings. */
async function installShop(q: URLSearchParams): Promise<string> {
  if (!q.has("hmac")) {
    const saved = (await settings()).shopifyDomain;
    if (!saved) throw new Error("save the store’s .myshopify.com address first, or install OPERATOR from Shopify");
    return saved;
  }
  const signed = shopifySignedShop(q);
  if ("problem" in signed) throw new Error(signed.problem);
  return signed.shop;
}
