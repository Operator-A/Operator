# Days of stock left

Decided 2026-11-30 (task-first onboarding slice 4). The sell-out warning tells the owner each Monday which items run out
within two weeks at the rate they sold over the last 30 days. Every number is worked out in code from the store's own
orders and stock; the agent only reads the rows.

## The numbers

`core/stock-rules.ts`, pure and tested by `npm run check:stock`:

- **Units sold** (`soldByVariant`): each order line's quantity, summed per item, over the last 30 whole days in the
  business's time zone. Cancelled orders are left out (`ordersBetween`). A line with no item, or a quantity that isn't a
  positive number, is skipped.
- **Stock now**: Shopify's available count, summed over locations. Only tracked items of active products count. Negative
  stock (oversold) counts as none left.
- **Units a day**: units sold over 30, shown to two places.
- **Days left** (`daysOfStock`): stock now over units a day, rounded down to whole days. 0 means it's already out.
- **Running low**: fewer days left than the line, 14 by default. An agent may pass `low` from 1 to 60 days (`lowDays`).

An item that didn't sell in the window never runs out at that rate, so it isn't listed. Rows go lowest first, then most
sold, then by name, at most 50. The counts (`items_counted`, `items_selling`, `running_low`, `out_of_stock`) cover every
item even when the rows are cut.

## Where it reads

- **`shopify_variant_stock`**: one fixed query on our Shopify server (`core/shopify-rules.ts`, named on the profile's
  read tools): each item's id, name, SKU, available count, whether it's tracked and its product's status, 100 a page.
  No customer data. It needs only the read scopes the store already gives.
- **`shopify_orders_between`**: the same orders query the daily numbers use.

`integrations/shopify/stock.ts` (`variantStock`) pages the first one through `callMcpTool`, up to 1,000 items.

## The tool and the pack

**Days of stock left** (`calc_days_of_stock`, `core/tools/catalog.ts`) is a calculate tool: it reads both, works the
rows out and saves nothing. The **Stock watcher** pack (`packs/stock-watcher.json`) runs it each Monday at 07:30, reads
only, and can propose a hire. It never sets a stock count or orders anything; the owner decides what to restock (the
stock count action stays a separate grant, `docs/shopify-actions.md`).

The task **Warn me before something sells out** (`tasks/catalog.json`) names this pack, so it can be picked on `/start`
with only Shopify connected.
