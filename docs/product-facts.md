# Product facts

What an agent may say about the business's products in an outside message, like a first email to a
lead. The hard rule: external messages only claim facts about products, lots, origins or
certifications that come from the business's own Shopify data, never from the model. This page is how
core keeps it for every business on OPERATOR (card 132).

## Where the facts come from

The owner chooses them in **Handbook › Products and prices** (`/handbook/chapter/products`, handbook slice 2; it
was a card on Settings > Business before):

| Field | What it is | Limits (in code, `core/settings-rules.ts`) |
| --- | --- | --- |
| Shopify collections | The collections agents read, by handle (`our-coffees`) | At most 5; lower-case handles only |
| Product fields | Metafields read with each product, written `namespace.key` (`custom.origin`) | At most 20; nothing else leaves Shopify |
| Offer terms | The owner's own words: minimums, sizes, prices, terms, the page to send people to | 1,500 characters, plain text, every link `https://` |

They are saved with the business's other settings (the `business_settings` row in `policies`) by
`saveProductFacts` (owner only, audited `save_product_facts`). Saving keeps the other settings' fields (`editOf`).

## The chapter

To the approved Handbook mockup's "Products and prices" (`dashboard/components/handbookProducts.tsx`):

- **Collections agents may talk about**: every collection in the store as a chip, read live by our Shopify server's
  `shopify_collections` tool (handle, title and product count, nothing else). Tap to turn one on or off, at most 5
  (`toggleCollection`). A chosen handle the store no longer has shows crossed out, to take off. With none chosen it
  says agents can't say anything about the products yet.
- **Product fields agents may use**: chips with the field's name in words (`fieldLabel`), × to take one off,
  "+ Add a field" for a `namespace.key` (`addField`).
- **Offer terms**: the owner's words with Edit.
- **How an agent sees one product**: the first product agents can read, with its price and chosen fields, and how
  many products are readable (each counted once, `previewOf`).
- **Why you can't type facts here**: nobody writes a product fact in the Handbook.

The page reads only settings; the store is read once (`core/product-facts.ts`, shared by React `cache`) behind
Suspense, so the page shows at once. Each change saves at once; the server action revalidates the page.

The chapter takes **no drafts** and is **never in the handbook card**: agents read products only through the
`product_facts` tool, live from Shopify. The Handbook page's card shows what is chosen (`productsLine`) and turns
"Live from Shopify" once a collection is chosen.

## The tool

`product_facts` (core, `core/tools/catalog.ts`, group Shopify) takes no params: the model picks
nothing. For each chosen collection it calls our Shopify server's `shopify_product_facts` read tool
(`core/shopify-rules.ts`), one fixed read query:

- The collection must be one the business chose; any other handle is refused.
- The metafield keys are the business's chosen fields. With none chosen it sends a key no store can
  have (`__.none`), because Shopify returns every metafield when the list is empty.
- No customer, order or cost data is in the query.

`core/product-facts-rules.ts` shapes the reply in code: only `ACTIVE` products, no tracked product
that is sold out, only the chosen fields (checked again, whatever Shopify sent), text clipped. The
tool returns those collections, the offer terms and the website, with counts in `numbers`.

## Who uses it

Rowan's outreach drafts may claim only what Product facts says, and Reese checks Rowan's drafts
against it. Any agent can be given it on the Can do toggles of the agent sheet.

## Moving off a pack's own offer tool

A pack that kept its own offer (terms in code, prices from a formula) moves it here: the terms go in
Offer terms, the products offered go in a collection, and each product's price for that offer is a
product field. Migration `20261213090000_product_facts.sql` renamed the first such tool
(`wholesale_offer`) in every spec and playbook.

## Tests

`npm run check:product-facts`: settings parsing and limits, the Shopify queries' checks (both read only; the
collections list carries names and counts only), the shaping, the chapter's rules (picker limits, field names,
preview counts, price words, the card line), that the Settings card is gone, that the chapter saves only through the
owner-only action, reads the store behind Suspense and takes no drafts, that the handbook card holds no product facts,
and that no pack keeps an offer of its own.
