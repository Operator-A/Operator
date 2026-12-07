import "server-only";
// The Handbook's Products and prices chapter (handbook slice 2, docs/product-facts.md): the store's collections for the
// picker and the facts agents read now, both live from our Shopify server in one parallel round. Read only; nothing
// is kept. A store that isn't connected (or a read that fails) shows as such, never as an empty store.
import { callMcpTool, mcpStatus } from "@/integrations/mcp";
import { collectionFacts, type CollectionFacts, type ShopifyCollectionResult, type ShopifyCollectionsResult } from "@/core/product-facts-rules";
import type { BusinessSettings } from "@/core/settings-rules";

export type ProductsChapter = { connected: boolean; store: ShopifyCollectionsResult | null; facts: CollectionFacts[]; problem: string | null };

export async function loadProductsChapter(s: Pick<BusinessSettings, "productCollections" | "productFields">): Promise<ProductsChapter> {
  const st = await mcpStatus("shopify");
  if (!st?.connected) return { connected: false, store: null, facts: [], problem: null };
  const [store, ...each] = await Promise.allSettled([
    callMcpTool("shopify", "shopify_collections", {}) as Promise<ShopifyCollectionsResult>,
    ...s.productCollections.map((collection) => callMcpTool("shopify", "shopify_product_facts", { collection }) as Promise<ShopifyCollectionResult>),
  ]);
  const facts = each.flatMap((r) => (r.status === "fulfilled" ? [collectionFacts(r.value, s.productFields)].filter((c): c is CollectionFacts => !!c) : []));
  const failed = store.status === "rejected" ? store.reason : each.find((r) => r.status === "rejected")?.reason;
  if (failed) console.error("[products chapter]", failed instanceof Error ? failed.message.slice(0, 200) : "read failed");
  return {
    connected: true,
    store: store.status === "fulfilled" ? store.value : null,
    facts,
    problem: failed ? "Couldn't read your Shopify store just now. Check it on Connections, then open this page again." : null,
  };
}
