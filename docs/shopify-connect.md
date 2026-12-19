# Shopify connect

How a business connects its Shopify store to OPERATOR. Spec: "OPERATOR: One-click Shopify connection spec"
(Build Board card 190). Whatever the way in, the store fills the one `shopify` connection, our own Shopify
server (`integrations/shopify-server.ts`) runs its fixed queries and mutations, and the Shopify profile in
`core/mcp-rules.ts` stays the limit: read scopes plus only the write scopes it names.

## Ways in

| Way | Who | What is kept in the vault |
| --- | --- | --- |
| Pasted Admin API token (`shpat_…`) | stores with a legacy custom app | the token |
| Dev Dashboard app's client id and secret (slice A) | a store's own Dev Dashboard app | the secret (the client id and store go on Settings); a token is traded per instance (client credentials) |
| Sign in with Shopify (OPERATOR's own app) | any store, once Shopify approves the app | the store's expiring access and refresh tokens |

## Paste a Dev Dashboard app's keys (slice A)

The fallback while OPERATOR's own app waits on Shopify. One form (`dashboard/components/ShopifyConnect.tsx`), on
setup's tools step and on Connections > Shopify: the store's address, the app's Client ID and its Secret, and
Connect. Four steps (`core/tools-step-rules.ts`): make an app in the Dev Dashboard from Shopify admin
(Settings > Apps > Develop apps > Build apps in Dev Dashboard), tick the read scopes, release and install it, then
copy the Client ID and Secret from the app's Settings.

`setupShopifyConnect` (`dashboard/setupActions.ts`, owners only) reads the form with `shopifyConnectInput`
(`core/shopify-rules.ts`), saves the store and client id on Settings, then the usual key check
(`checkShopifyKey`: a token is traded at that store, the shop it opens must be that store, no write scope beyond
the profile). If Shopify refuses, the store and client id go back to what they were and nothing is kept. An older
app's `shpat_` token in the Secret box works on its own, with no client id. The client id is no longer a field on
Settings > Where things go. The form also shows the Connect with Shopify button once `SHOPIFY_APP_PUBLIC=1`.

## Sign in with Shopify (slice 1)

OPERATOR's own Shopify app, distributed publicly, runs outside Shopify admin and uses Shopify's authorization
code grant with expiring offline tokens (required for public apps since April 1, 2026).

1. `/shopify/install` is the app's App URL. Shopify's install link opens it with `shop`, `timestamp` and `hmac`
   (HMAC-SHA256 of the sorted query, keyed with `SHOPIFY_APP_SECRET`). Opened from OPERATOR with no signature,
   it uses the store saved on Settings. Signed-out visitors sign in first and come back; only an owner goes on.
2. The owner is sent to `https://{shop}/admin/oauth/authorize` asking for `APP_READ_SCOPES`
   (`core/shopify-oauth-rules.ts`) only. A random state and the store ride in a sealed cookie
   (`cr_shopify_pending`, 10 minutes, path `/shopify`) that holds no token or secret.
3. `/shopify/callback` checks Shopify's signature, the state and that the store is the one started. The code is
   traded with `expiring=1` (`integrations/shopify-api.ts` `appTradeCode`, no redirects). The grant is held to the
   profile (`grantProblem`), then read back from Shopify (`checkShopifyApp`: the store must be the one named and
   the one on Settings when set; no write scope beyond the profile). Anything that fails is not kept.
4. The tokens are sealed in the vault under `shopify` as `{ app: { shop, tokens } }`. The store is saved on
   Settings when none was.

On each call `integrations/mcp.ts` makes a one-call key (`app:<shop>:<access token>`) for our Shopify server,
refreshing first when the access token has under a minute left. A refresh rotates both tokens and is stored at
once; one refresh runs at a time per store on an instance. A refused refresh (401) pauses the connection until
the owner signs in again. An app key can't be pasted.

Disconnect forgets the tokens; the owner uninstalls the app from Shopify admin (Settings, Apps) to remove it there.

The Connect with Shopify button stays hidden until `SHOPIFY_APP_PUBLIC=1`, set once Shopify approves the app.
Until then only development stores can install it, by opening the install link or `/shopify/install`.

### Settings in Vercel

`SHOPIFY_APP_CLIENT_ID`, `SHOPIFY_APP_SECRET` (the app's client id and secret, Dev Dashboard), `SHOPIFY_APP_PUBLIC`.
In the app's version: App URL `https://<domain>/shopify/install`, redirect URL `https://<domain>/shopify/callback`,
webhooks (`app/uninstalled`) and the compliance webhooks at `https://<domain>/api/shopify/webhooks`.

## App webhooks and privacy (slice 2)

Job starts slice 3 (decided 2026-12-19): the same address also takes `orders/create`, `orders/paid`, `orders/fulfilled`
and `refunds/create`, kept as the store's business's live events and starting its jobs (`docs/live-events.md`). They work
once those topics are on the app's version and Shopify has granted the app protected customer data access.

One address for every store, `/api/shopify/webhooks`, set on the app's version (webhooks and the compliance URL).
Shopify signs the raw body with `SHOPIFY_APP_SECRET` (HMAC-SHA256, base64, `X-Shopify-Hmac-Sha256`); a bad signature
is a 401 and nothing is read or kept. `core/shopify-webhook-rules.ts` reads only the store and Shopify's numeric ids,
never an email, phone or address. `org_for_shop(shop)` (a database function, service role only, `docs/tenancy.md`)
returns the one business with that store connected through the app, or nothing; a store no business has is a 200
that does nothing.

- `app/uninstalled`: the tokens are forgotten and the connection pauses ("uninstalled from <store>"). The row keeps
  the store's name so the later `shop/redact` still finds the business.
- `customers/data_request`: a job counts the business's records that mention the customer or their orders (cards,
  store actions, run summaries, steps, outputs, Shopify live events) and emails the counts to the owner
  (`integrations/email.ts`). It fails, and shows on the job, if there is no owner email.
- `customers/redact`: a job replaces those ids (as gid or bare number, whole numbers only) with `[redacted]` in the
  same tables, only in that business (`shopify_redact()`; JSON is rewritten value by value so it stays JSON).
- `shop/redact` (two days after an uninstall): a job deletes the connection row, the business's Shopify live events and
  the store and client id on Settings. Run logs stay; they hold ids only, and `customers/redact` scrubs a customer's.

The scheduler also renews a dormant store's refresh token (`refreshDormantShopify`): under 30 days left, or 60 days
since the last refresh when Shopify didn't say how long it lasts.

## Write scopes when an action is turned on (slice 3)

The install asks for read scopes only. Each store action an approver grants needs its own write scopes
(`TOOL_SCOPES` in `core/shopify-oauth-rules.ts`: tags need `write_orders` and `write_customers`, stock
`write_inventory`, product copy `write_products`, shipping `write_merchant_managed_fulfillment_orders`, discounts
`write_discounts`, refunds `write_orders`), all from the Shopify profile. The write scopes Shopify granted ride on the
connection row (`settings.writes`, not secret), read by `shopifyAppGrant()` in `integrations/mcp.ts`.

- On the agent sheet's Can do, the New agent sheet and a hire card, a store action Shopify hasn't allowed yet shows
  "Allow it in Shopify" instead of a switch. It links to `/shopify/install?tool=<action>&back=<page>`.
- That route (owners only) sends the owner to Shopify's permission page for the store connected through the app,
  asking for the reads, the writes already granted (so nothing is taken back) and the action's (`scopesToAsk`). It
  never asks beyond the profile. Shopify's page is the confirm.
- `/shopify/callback` checks Shopify granted everything it asked for (`grantProblem`), keeps the new tokens and the
  granted writes, and goes back to that page (`safeBack`: a path in OPERATOR only). The action is still off: the
  owner turns it on with its switch, as before.
- Saving a draft, Go live, creating an agent by hand and hiring from a card each refuse a store action newly turned on
  that Shopify hasn't allowed (`shopifyScopeProblem`). An action already on isn't held back by an unrelated save.
- A store connected with a pasted key keeps its own app's scopes, checked on each call; when one is missing the
  action's error says where to add it (Dev Dashboard). For a store connected through the app the error says to allow
  it from the action's switch.

## Installs that start on Shopify (slice 4)

Shopify's install opens the App URL, `/shopify/install`, often before anyone is signed in to OPERATOR. `/shopify/` is open
in `proxy.ts`; each route checks Shopify's signature, the sign-in and the role itself.

- **Nobody signed in:** OAuth still runs first (Shopify's rule), asking for read scopes. The callback checks Shopify's
  signature, our state and the store, but trades no code: no token exists outside a business. It keeps only a claim, the
  store's name sealed in `cr_shopify_claim` (path `/shopify`, `CLAIM_MINUTES` = 30), and opens `/shopify/claim`.
- **`/shopify/claim`** (`claimView` in `core/shopify-oauth-rules.ts`): signed out, Sign in (and Make my account where the
  deployment hosts many businesses, `core/admin-org.ts`), coming back here. Signed in as an owner: Connect goes to `/shopify/install?shop=…` as that
  owner, Shopify skips its screen for an app already allowed, and the store connects to the business they're signed in to
  (the usual callback, which also clears the claim). A business that already has another store is told to disconnect it
  first. "Use another business" signs out and back in, so the sign-in's own picker (`/auth/pick`) chooses: the claim page
  reads no other business. Not an owner: told to ask the owner.
- **Inside Shopify admin** (`embedded=1`, signed): a small page (`embeddedHtml`), framed only by that store's admin
  (`frame-ancestors https://<store> https://admin.shopify.com`), with App Bridge from Shopify's CDN. It says whether the
  store is connected and to which business by name (`org_for_shop`, then that business's name as that business), and opens
  OPERATOR in its own tab: the Control Room when connected, else `/shopify/install?shop=…` to finish. No numbers or other
  business data (decided 2026-12-01). No OPERATOR cookie is read there.
- Signed in already, the App URL with `shop` (or Shopify's signature) starts the usual sign-in for that store; the
  callback still refuses a store that isn't the one on Settings when one is saved.

In the app's version: set the app as embedded, App URL `https://<domain>/shopify/install`.

## No Shopify Billing (decided 2026-12-15)

OPERATOR charges nobody, so the app bills no store: no subscription, usage charge or one-time charge, and no billing
webhooks. Slice 5a's Shopify Billing (`core/shopify-billing.ts`, the old `ee/shopify-billing.ts`, the `shopify_billing` job,
`/shopify/approve` and `/shopify/billed`) was removed, and `scripts/validate-graphql.mjs` refuses any mutation outside
`core/shopify-actions.ts`. In the app's listing, pricing is Free; the app's version subscribes only to `app/uninstalled`
and the three privacy topics.

## Sign-up from Shopify (slice 5b, where many businesses are hosted)

Ported from the approved mockup in the onboarding look (`.sb-` in `app/globals.css`).

- **Make my account** on `/shopify/claim` opens `/shopify/signup` (under `/shopify`, where the claim cookie is sent). While
  the claim is fresh it asks for no sign-up code: the business's name (started from the store's), your name and email.
  The store comes only from the sealed claim, never from the form. The claim counts as a one-time code for its store: the
  admin business keeps a used code row under the store's hash (note "Made from a Shopify install"), so one store makes at
  most one business, every agent off duty (`signUpShopifyBusiness` in `core/signup.ts`, the page in
  `dashboard/components/shopifySignupPage.tsx`). The sign-in link comes back to the claim page, where Connect finishes as in slice 4 and
  goes straight to Connections.

## Not yet

- Slice 5c: the whole path on a development store, then the App Store listing.

Tested by `npm run check:shopify-oauth` (slices 1, 3 and 4), `npm run check:shopify-connect`, `npm run check:shopify-webhooks` and `npm run check:signup-brain` (slice 5b's sign-up form).
