import Link from "next/link";
import { Suspense } from "react";
import { cache } from "react";
import { HANDBOOK_HREF } from "@/core/handbook-rules";
import { collectionChoices, fieldLabel, previewOf, priceWords } from "@/core/product-facts-rules";
import { MAX_COLLECTIONS, OFFER_TERMS_MAX, type BusinessSettings } from "@/core/settings-rules";
import { loadProductsChapter } from "@/core/product-facts";
import { saveProductFacts } from "@/dashboard/orgActions";
import { CollectionChips, FieldChips, OfferTerms } from "./handbookProductsForms";

// The Handbook's Products and prices chapter (handbook slice 2, docs/product-facts.md), to the approved mockup's
// "Products and prices": what agents may say about the products. Left, what the owner picks (collections, product
// fields, offer terms; moved here from Settings). Right, how an agent sees one product, live from Shopify, and why
// nobody types facts here. The page itself reads only settings; the store is read once behind Suspense (`cache`
// shares that one read between the picker and the preview). It takes no drafts and never goes into the handbook card.

const BACK = <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>;
type Facts = { productCollections: string[]; productFields: string[]; offerTerms: string };
type Own = Pick<BusinessSettings, "productCollections" | "productFields" | "offerTerms">;

const chapter = cache((collections: string, fields: string) => loadProductsChapter({ productCollections: collections ? collections.split(",") : [], productFields: fields ? fields.split(",") : [] }));
const load = (s: Own) => chapter(s.productCollections.join(","), s.productFields.join(","));

export function ProductsChapterView({ own, owner }: { own: Own; owner: boolean }) {
  const facts: Facts = { productCollections: [...own.productCollections], productFields: [...own.productFields], offerTerms: own.offerTerms ?? "" };
  return (
    <div className="dp hbs hbp">
      <header className="hb-sh">
        <Link href={HANDBOOK_HREF} className="hb-back" aria-label="Back to Handbook">{BACK}</Link>
        <div className="hb-hl">
          <span className="bb-lab">Handbook</span>
          <h1>Products and prices</h1>
        </div>
        <span className="hbp-live"><i />Read live from Shopify on every run</span>
      </header>

      <div className="hbp-main">
        <div className="hbp-col-l">
          <section className="hbp-card">
            <b className="hbp-h">Collections agents may talk about</b>
            <Suspense fallback={<ChipsSkeleton n={Math.max(3, facts.productCollections.length)} />}>
              <Collections own={own} facts={facts} owner={owner} />
            </Suspense>
          </section>
          <section className="hbp-card">
            <b className="hbp-h">Product fields agents may use</b>
            <FieldChips facts={facts} canEdit={owner} save={saveProductFacts} />
          </section>
          <section className="hbp-card">
            <OfferTerms facts={facts} max={OFFER_TERMS_MAX} canEdit={owner} save={saveProductFacts} />
          </section>
        </div>

        <div className="hbp-col-r">
          <section className="hbp-card glass">
            <b className="hbp-h">How an agent sees one product</b>
            <Suspense fallback={<div className="hbp-prod sk" aria-hidden="true" />}>
              <Preview own={own} />
            </Suspense>
            <span className="hbp-foot">Straight from Shopify. Change a fact in Shopify and agents see it on their next run.</span>
          </section>
          <section className="hbp-card why">
            <b className="hbp-h">Why you can’t type facts here</b>
            <p>Agents only claim what Shopify says about your products. Nobody, you or an agent, can write a product fact in the Handbook, so a customer never hears something your store doesn’t back up.</p>
          </section>
        </div>
      </div>
    </div>
  );
}

function ChipsSkeleton({ n }: { n: number }) {
  return <div className="hbp-chips" aria-hidden="true">{Array.from({ length: n }, (_, i) => <span key={i} className="hbp-col sk" />)}</div>;
}

async function Collections({ own, facts, owner }: { own: Own; facts: Facts; owner: boolean }) {
  const r = await load(own);
  const n = own.productCollections.length;
  if (!r.connected) return <span className="hbp-foot">Connect Shopify first: agents read product facts only from your store. <Link href="/connections/shopify">Connect Shopify</Link></span>;
  const choices = collectionChoices(r.store, own.productCollections);
  const { readable } = previewOf(r.facts);
  return (
    <>
      {!n && <span className="hbp-empty">Agents can’t say anything about your products yet. Pick the collections they may talk about.</span>}
      {choices.length ? <CollectionChips facts={facts} choices={choices} canEdit={owner} save={saveProductFacts} /> : <span className="hbp-foot">{r.problem ?? "Your store has no collections yet. Make one in Shopify, then pick it here."}</span>}
      <span className="hbp-foot">Up to {MAX_COLLECTIONS} collections{n && !r.problem ? ` · ${readable} product${readable === 1 ? "" : "s"} readable` : ""}{r.problem && choices.length ? ` · ${r.problem}` : ""}</span>
    </>
  );
}

async function Preview({ own }: { own: Own }) {
  const r = await load(own);
  const { sample } = previewOf(r.facts);
  if (!sample) {
    const why = !r.connected ? "Connect Shopify to see what agents read." : r.problem ?? (own.productCollections.length ? "No active, in-stock products in the chosen collections." : "Pick a collection to see what agents read.");
    return <div className="hbp-prod none">{why}</div>;
  }
  const price = priceWords(sample.price);
  const rows: [string, string][] = [...(price ? [["Price", price] as [string, string]] : []), ...own.productFields.flatMap((k): [string, string][] => (sample.fields[k] ? [[fieldLabel(k), sample.fields[k]]] : []))];
  return (
    <div className="hbp-prod">
      <b>{sample.name}</b>
      {rows.length ? <span className="hbp-grid">{rows.map(([k, v]) => <span key={k} className="hbp-kv"><span>{k}</span><span>{v}</span></span>)}</span> : <span className="hbp-hint">{sample.about || "No description in Shopify."}</span>}
    </div>
  );
}
