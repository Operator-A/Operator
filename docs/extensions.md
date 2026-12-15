# Extension slots: how the cloud layer plugs in

OPERATOR is one app with two editions. The **open edition** is the AGPL-3.0 code on its own, what
self-hosters build. The **cloud edition** is the same app built with the paid layer in `ee/` (its own
license, `ee/LICENSE`): invite-only sign-up, the shared brain and OPERATOR's playbook. OPERATOR charges
nobody (decided 2026-12-15): there is no plan, trial, seat charge or Claude credit in either edition, and every
model runs on the business's own keys.

The app never imports `ee/` (check:open-core refuses it). Instead it has a short list of slots, and
each slot has a do-nothing default in core:

| Slot | Asked when | Open edition |
| --- | --- | --- |
| `settingsSections` | extra sections of Settings (Shared brain), each at `/settings/<slug>` (docs/settings.md) | none |
| `SignupPage` | the page at `/signup` | none, so `/signup` is not found |
| `ShopifySignupPage` | the page at `/shopify/signup`: an account made from a fresh Shopify claim, no code (Shopify connect slice 5b) | none, so the claim page asks to sign in |
| `afterSchedule(now)` | once per scheduler round, after every business's turn (`/api/dispatch`): the cloud edition's weekly shared-brain sync to Hindsight (card 232) | nothing |
| `similarBusinesses(ask)` | Avery's "Businesses like yours" tool (card 233), asked with a topic from a fixed list, the kind and the revenue band: counts over the shared brain's floor, said by code from the live count, and lessons from OPERATOR's playbook. Read-only advice; it chooses nothing. Slice 4b (card 234) also asks it with `action`, for what has worked for one action type a built agent holds | null: the tool isn't offered, and agents aren't shown anything |
| `edition` | for anything that needs to say which edition it is | `"open"` |

## How the swap works

- `core/extension-types.ts` names the slots (`SLOTS`) and their types.
- `core/extensions/none.ts` is the open edition's answer to every slot.
- `ee/index.ts` is the cloud edition's answer to every slot.
- `core/extensions.ts` is the only file that imports them, by the name `operator-extensions`.
  `tsconfig.json` maps that name to `core/extensions/none.ts`, so typecheck, scripts and a plain
  `npm run build` get the open edition.
- With `OPERATOR_EDITION=cloud` set, `next.config.ts` adds a Turbopack alias that maps
  `operator-extensions` to `ee/index.ts` instead. That setting is the only switch between editions.
  Without `ee/index.ts` (the public repo) the cloud build stops with a clear error.

## What a slot may do

A slot can only add a page or read-only advice. It can never turn off something core checks: roles,
the hard rules in CLAUDE.md, caps, budgets and the gateway run whatever a slot answers. A new slot needs a pull request to core with its default in
`none.ts` (check:open-core fails until every edition fills every slot).

## The public repo

The public repo ships `ee/` in full, under its own license (`ee/LICENSE`). A build without
`OPERATOR_EDITION=cloud` never resolves it, so the same tree builds the open edition; CI builds
both. The hosted cloud deploys this repo with `OPERATOR_EDITION=cloud`.

## Invite-only sign-up (cloud edition)

`/signup` asks for a sign-up code, the business's name, the owner's name
and email. A code is 12 letters and digits (no 0, 1, I, L or O), works once, for 30 days, and only
its hash is kept (`ee_signup_codes`, rows of the admin business). Using it makes the business through
`core/install`'s `newOrg`, the same path as `npm run org:new`: its owner, its owner email in
Settings, every agent off duty and every action type at Draft. Then the owner gets
the usual sign-in link. The admin business's owners make and end codes on Settings > Shared brain.
Which business is the admin is one setting, `OPERATOR_ADMIN_ORG_ID` (an org id, not a secret); with
it unset, nobody makes codes and `/signup` says sign-up is closed (`ee/admin.ts`). No business is the
admin by being first; a code is
ended, never deleted. Sign-up is the one server action with no role check, like signing in: the
code is its check (check:roles). `npm run check:ee` tests it.

The plan, trial, Stripe billing, Shopify Billing and Claude credits that used to live here were removed
on 2026-12-15 (migration `20270310090000_no_billing.sql` drops `ee_subscriptions` and `ee_credit_ledger`).
`npm run check:claude-key` makes sure none of them comes back.
