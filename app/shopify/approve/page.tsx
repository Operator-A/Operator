// The one step left after a store connects (one-click Shopify connect slice 5b, docs/shopify-connect.md): a business
// billed through Shopify approves its plan on Shopify's own page. The paid layer draws it; the open edition bills nobody.
import { redirect } from "next/navigation";
import { requireSession } from "@/dashboard/data";
import { extensions } from "@/core/extensions";

export const metadata = { title: "Start your free trial · OPERATOR" };

export default async function ShopifyApprove({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const Approve = extensions.shopifyBilling?.Approve;
  if (!Approve) redirect("/");
  await requireSession();
  const query = Object.fromEntries(Object.entries(await searchParams).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  return <Approve query={query} />;
}
