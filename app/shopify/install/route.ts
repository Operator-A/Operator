// Sign in with Shopify (one-click Shopify connect, slice 1, docs/shopify-connect.md). OPERATOR's Shopify app's
// App URL: Shopify's install link opens it with the store, signed with the app's secret. It may also be opened
// from Connections with no signature, for the store already saved on Settings. Either way an owner of the
// business signed in here is sent straight on to Shopify's permission page (read scopes only); the sign-in's
// state rides in a short-lived sealed cookie. Signed-out visitors go to sign in first (proxy.ts) and come back.
import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/dashboard/session";
import { memberFromCookie } from "@/dashboard/data";
import { atLeast, refusal } from "@/core/roles";
import { settings } from "@/core/settings";
import { PENDING_MINUTES, SHOPIFY_PENDING_COOKIE, shopifySignedShop, startShopifyApp } from "@/integrations/mcp";

export async function GET(req: NextRequest) {
  const back = new URL("/connections?c=shopify", req.url);
  const me = await memberFromCookie(req.cookies.get(SESSION_COOKIE)?.value);
  if (!me) return NextResponse.redirect(new URL(`/login?next=${encodeURIComponent(req.nextUrl.pathname + req.nextUrl.search)}`, req.url));
  // Connections are the owner's (docs/tenancy.md, slice 2)
  if (!atLeast(me.role, "owner")) { back.searchParams.set("problem", refusal(me.role, "owner")); return NextResponse.redirect(back); }
  const q = req.nextUrl.searchParams;
  try {
    let shop: string;
    if (q.has("hmac")) {
      const signed = shopifySignedShop(q);
      if ("problem" in signed) throw new Error(signed.problem);
      shop = signed.shop;
    } else {
      const saved = (await settings()).shopifyDomain;
      if (!saved) throw new Error("save the store’s .myshopify.com address first, or install OPERATOR from Shopify");
      shop = saved;
    }
    const { url, pending } = startShopifyApp(shop, new URL("/shopify/callback", req.url).toString());
    const res = NextResponse.redirect(url);
    res.cookies.set(SHOPIFY_PENDING_COOKIE, pending, { httpOnly: true, secure: true, sameSite: "lax", path: "/shopify", maxAge: PENDING_MINUTES * 60 });
    return res;
  } catch (e) {
    back.searchParams.set("problem", `Couldn’t start Sign in with Shopify: ${(e instanceof Error ? e.message : String(e)).slice(0, 200)}`);
    return NextResponse.redirect(back);
  }
}
