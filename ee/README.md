# ee/: OPERATOR's cloud layer

The hosted app's invite-only sign-up, the shared brain and OPERATOR's playbook live here. OPERATOR charges nobody
(decided 2026-12-15): the plan, Stripe and Shopify billing and Claude credits that used to live here are gone. This folder
is under its own license (`ee/LICENSE`), not the AGPL-3.0 in `LICENSE`, and takes no outside pull
requests. Nothing outside `ee/` imports from it (check:open-core refuses `@/ee/...` anywhere else),
so the open-source app is complete on its own.

`ee/index.ts` fills the extension slots that core names in `core/extension-types.ts`. It is built
in only when `OPERATOR_EDITION=cloud` is set; see `docs/extensions.md`. Its tables come from
their own migrations after the starting one (`*_ee_tables.sql`); an open-edition install has them
empty.
