// What agents may say about the business's products (docs/product-facts.md): the only facts about
// products, lots, origins or certifications that an outside message may claim. Pure, so
// check:product-facts can test it. The facts come from Shopify (core/shopify-rules.ts
// shopify_product_facts) and the business's own offer terms (Handbook › Products and prices), never from a model.
import { MAX_COLLECTIONS, MAX_PRODUCT_FIELDS } from "@/core/settings-rules";

/** One product as our Shopify server returns it. */
export interface ShopifyProductNode {
  handle: string; title: string; description: string | null; productType: string | null; vendor: string | null; tags: string[];
  status: string; tracksInventory: boolean; totalInventory: number | null;
  priceRangeV2: { minVariantPrice: { amount: string; currencyCode: string }; maxVariantPrice: { amount: string; currencyCode: string } } | null;
  metafields: { nodes: { namespace: string; key: string; value: string | null }[] } | null;
}
export interface ShopifyCollectionResult { collectionByIdentifier: { handle: string; title: string; products: { nodes: ShopifyProductNode[] } } | null }

/** One product, as an agent sees it: plain facts, every value from Shopify. */
export interface ProductFact {
  name: string; handle: string; about: string; type: string | null; vendor: string | null; tags: string[];
  price: { from: number; to: number; currency: string } | null;
  fields: Record<string, string>;
}
export interface CollectionFacts { collection: string; title: string; products: ProductFact[] }

const ABOUT_MAX = 600, FIELD_MAX = 300, TAGS_MAX = 20;
const clip = (s: string | null | undefined, n: number) => {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

/**
 * The facts in one collection: active products only, not tracked products that are sold out, and
 * only the fields the business chose (checked again here, whatever Shopify sent back).
 */
export function collectionFacts(r: ShopifyCollectionResult, chosenFields: readonly string[]): CollectionFacts | null {
  const c = r.collectionByIdentifier;
  if (!c) return null;
  const allowed = new Set(chosenFields);
  const products = c.products.nodes
    .filter((p) => p.status === "ACTIVE" && !(p.tracksInventory && (p.totalInventory ?? 0) <= 0))
    .map((p): ProductFact => {
      const fields: Record<string, string> = {};
      for (const m of p.metafields?.nodes ?? []) {
        const k = `${m.namespace}.${m.key}`;
        if (allowed.has(k) && m.value != null && m.value !== "") fields[k] = clip(m.value, FIELD_MAX);
      }
      const min = Number(p.priceRangeV2?.minVariantPrice.amount), max = Number(p.priceRangeV2?.maxVariantPrice.amount);
      return {
        name: clip(p.title, 200), handle: p.handle, about: clip(p.description, ABOUT_MAX),
        type: clip(p.productType, 100) || null, vendor: clip(p.vendor, 100) || null, tags: p.tags.slice(0, TAGS_MAX).map((t) => clip(t, 60)),
        price: p.priceRangeV2 && Number.isFinite(min) && Number.isFinite(max) ? { from: min, to: max, currency: p.priceRangeV2.minVariantPrice.currencyCode } : null,
        fields,
      };
    });
  return { collection: c.handle, title: clip(c.title, 200), products };
}

// ---- The Handbook's Products and prices chapter (handbook slice 2, docs/product-facts.md): where the owner picks
// what agents may say. It takes no drafts and nothing typed about a product: the facts stay in Shopify.


/** The store's collections as our Shopify server's shopify_collections tool returns them. */
export interface ShopifyCollectionsResult { collections: { nodes: { handle: string; title: string; productsCount: { count: number } | null }[] } }
export type CollectionChoice = { handle: string; title: string; products: number | null; on: boolean; gone: boolean };

/**
 * The picker's chips: every collection in the store, chosen ones first, then any chosen handle the store no longer
 * has (marked gone, so the owner can take it off). Titles are clipped; nothing else is kept.
 */
export function collectionChoices(r: ShopifyCollectionsResult | null, chosen: readonly string[]): CollectionChoice[] {
  const on = new Set(chosen);
  const store = (r?.collections.nodes ?? []).map((c): CollectionChoice => ({ handle: c.handle, title: clip(c.title, 80) || c.handle, products: c.productsCount?.count ?? null, on: on.has(c.handle), gone: false }));
  const have = new Set(store.map((c) => c.handle));
  const gone = r ? chosen.filter((h) => !have.has(h)).map((h): CollectionChoice => ({ handle: h, title: h, products: null, on: true, gone: true })) : chosen.map((h): CollectionChoice => ({ handle: h, title: h, products: null, on: true, gone: false }));
  return [...store.filter((c) => c.on), ...gone, ...store.filter((c) => !c.on)];
}

/** Turns one collection on or off. On past the limit is refused with words for the owner. */
export function toggleCollection(chosen: readonly string[], handle: string): { list: string[] } | { problem: string } {
  if (chosen.includes(handle)) return { list: chosen.filter((h) => h !== handle) };
  if (chosen.length >= MAX_COLLECTIONS) return { problem: `Up to ${MAX_COLLECTIONS} collections. Take one off first.` };
  return { list: [...chosen, handle] };
}

/** A product field (a Shopify metafield, namespace.key) as words: custom.scent_notes is "Scent notes". */
export function fieldLabel(key: string): string {
  const k = key.split(".").pop() ?? key;
  const w = k.replace(/[_-]+/g, " ").trim().toLowerCase();
  return w ? w[0].toUpperCase() + w.slice(1) : key;
}

/** Adds one field, written namespace.key; anything else, a repeat or one past the limit is refused. */
export function addField(fields: readonly string[], raw: string): { list: string[] } | { problem: string } {
  const f = raw.trim();
  if (!/^[A-Za-z0-9_-]{3,}\.[A-Za-z0-9_-]+$/.test(f)) return { problem: "Write a field as namespace.key, like custom.origin. It's the metafield's name in Shopify." };
  if (fields.includes(f)) return { problem: "That field is already on." };
  if (fields.length >= MAX_PRODUCT_FIELDS) return { problem: `Up to ${MAX_PRODUCT_FIELDS} fields.` };
  return { list: [...fields, f] };
}

/** What the chapter's preview shows: how many products agents can read (each counted once) and the first one. */
export function previewOf(collections: readonly CollectionFacts[]): { readable: number; sample: ProductFact | null } {
  const seen = new Map<string, ProductFact>();
  for (const c of collections) for (const p of c.products) if (!seen.has(p.handle)) seen.set(p.handle, p);
  return { readable: seen.size, sample: seen.values().next().value ?? null };
}

/** A price range in words: $34.00, or $14.50 to $52.00. */
export function priceWords(p: ProductFact["price"]): string | null {
  if (!p) return null;
  const f = (n: number) => (p.currency === "USD" ? `$${n.toFixed(2)}` : `${n.toFixed(2)} ${p.currency}`);
  return p.from === p.to ? f(p.from) : `${f(p.from)} to ${f(p.to)}`;
}

/** The Handbook page's card line for this chapter, from what is chosen. */
export function productsLine(s: { productCollections: readonly string[]; productFields: readonly string[]; offerTerms: string | null }): string {
  const n = s.productCollections.length, m = s.productFields.length;
  if (!n) return s.offerTerms ? "Agents can't say anything about your products yet. Pick a collection; your offer terms are set." : "Agents can't say anything about your products yet. Pick the collections they may talk about.";
  const plural = (k: number, w: string) => `${k} ${w}${k === 1 ? "" : "s"}`;
  return `Agents may talk about ${plural(n, "collection")}${m ? ` and ${plural(m, "product field")}` : ""}${s.offerTerms ? ", plus your offer terms" : ""}.`;
}
