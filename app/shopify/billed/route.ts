// Back from Shopify's approval page for OPERATOR's own plan or a credit pack (one-click Shopify connect slice 5b,
// docs/shopify-connect.md). Nothing in the address is trusted (Shopify adds a charge id we never read): the paid layer
// reads the install back from Shopify once, as the signed-in member's business, and we go on to Settings > Billing.
import { NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { SESSION_COOKIE } from "@/dashboard/session";
import { memberFromCookie } from "@/dashboard/data";
import { withOrg } from "@/core/tenancy";
import { shopifyBillingReturned } from "@/core/extensions";

export async function GET(req: NextRequest) {
  const me = await memberFromCookie(req.cookies.get(SESSION_COOKIE)?.value);
  if (!me) return NextResponse.redirect(new URL("/login?next=%2Fsettings%2Fbilling", req.url));
  let to: string;
  try { to = await withOrg(me.orgId, () => shopifyBillingReturned()); }
  catch (e) { to = `/settings/billing?billing_problem=${encodeURIComponent(`Couldn’t read the plan from Shopify: ${(e instanceof Error ? e.message : String(e)).slice(0, 160)}`)}`; }
  revalidatePath("/", "layout");
  return NextResponse.redirect(new URL(to.startsWith("/") && !to.startsWith("//") ? to : "/settings/billing", req.url));
}
