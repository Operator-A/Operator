-- More events (docs/live-events.md, job starts slice 3, decided 2026-12-19): Mercury's new transaction and WooCommerce's new
-- order are kept in the event log like Shopify's and Stripe's. Additive: the source check takes two more values. Until it
-- is applied, an event from either is refused when it is kept (500) and the service retries (Mercury) or counts a failure
-- (WooCommerce); nothing else changes. Their hook addresses and secrets sit on mcp_connections rows like the others
-- (mercury_events, woocommerce_events), so no table is added.
alter table inbound_events drop constraint if exists inbound_events_source_check;
alter table inbound_events add constraint inbound_events_source_check check (source in ('shopify', 'stripe', 'api', 'mercury', 'woocommerce'));
