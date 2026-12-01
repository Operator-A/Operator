// Back from Shopify's permission page (one-click Shopify connect, slice 1, docs/shopify-connect.md): Shopify's
// signature, the state in the sealed cookie and the store are checked, the code is traded for an expiring token
// pair kept in the vault, and the store is saved on Settings when none was. Then back to Connections, or (slice 3)
// to the agent's sheet the owner asked Shopify from for a store action's write scopes.
import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { SESSION_COOKIE } from "@/dashboard/session";
import { memberFromCookie } from "@/dashboard/data";
import { atLeast } from "@/core/roles";
import { settings, saveSettingsFields } from "@/core/settings";
import { SHOPIFY_PENDING_COOKIE, finishShopifyApp } from "@/integrations/mcp";
import { audit } from "@/core/audit";

export async function GET(req: NextRequest) {
  const me = await memberFromCookie(req.cookies.get(SESSION_COOKIE)?.value);
  if (!me) return NextResponse.redirect(new URL("/login", req.url));
  let back = new URL("/connections?c=shopify", req.url);
  if (!atLeast(me.role, "owner")) return NextResponse.redirect(back);
  try {
    const done = await finishShopifyApp(req.cookies.get(SHOPIFY_PENDING_COOKIE)?.value, req.nextUrl.searchParams);
    const shop = done.shop;
    if (done.back) back = new URL(done.back, req.url);
    if (!(await settings()).shopifyDomain) {
      const r = await saveSettingsFields({ shopifyDomain: shop }, ["shopifyDomain"], () => 120);
      if ("problem" in r) throw new Error(r.problem);
    }
    await audit(me, "connect", "shopify");
    back.searchParams.set(done.back ? "allowed" : "connected", "1");
    revalidatePath("/", "layout");
  } catch (e) {
    back.searchParams.set("problem", `Not connected: ${(e instanceof Error ? e.message : String(e)).slice(0, 200)}`);
  }
  const res = NextResponse.redirect(back);
  res.cookies.set(SHOPIFY_PENDING_COOKIE, "", { httpOnly: true, secure: true, sameSite: "lax", path: "/shopify", maxAge: 0 });
  return res;
}
