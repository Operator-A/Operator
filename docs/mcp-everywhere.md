# Every integration over MCP

Design: https://claude.ai/artifact/8SWRasPZ2DPeoxQBiSHhBg (approved by the owner, Nov 15 2026).
Build Board: Orders 90 (design) to 98.

The runner speaks only MCP. Each server has a profile in code (`core/mcp-rules.ts`): its address,
the exact scopes to ask for, its read tools, and later its write tools with the gateway action
type each becomes. A business connects its own account with a Connect button and never edits a
profile. Writes go through the gateway and start at Draft. Tenancy is a separate epic.

Servers a business adds itself, by address, are in `docs/custom-servers.md`.

Slices: 1 runner speaks only MCP, 2 credential vault, 3 profiles and connection registry,
4 Notion, 5 Mercury, 6 Gmail (reads and drafts; send added 2026-12-05 behind the email floor), 7 Shopify on our own server,
8 cleanup.

## Slice 1: the runner speaks only MCP

Every read and calculate call goes through the in-app MCP server (`core/tools/mcp-host.ts`): a
JSON-RPC `tools/call` over the tool list, crossing as JSON, read back with the same
`parseRpc`/`toolPayload` that read Klaviyo's replies. Callers use `core/tools/call.ts`
(`callTool`, `listTools`): the runner's explore and playbook steps, the playbook dry run and the
builder's tool check. The server serves only tools that read or work numbers out (not reports,
actions or Claude's own web tools), checks every input again, passes the caller's context in
`_meta["operator/ctx"]`, and drops numbers that aren't finite. A tool's error comes back as it was.
`npm run check:mcp` fails if anything else calls a tool's `run`.

Report and action tools stay out of MCP on purpose: code delivers reports after a run, and
actions are staged for the gateway.

## Slice 2: the credential vault

| Rule | Where |
|---|---|
| Sign-ins sealed with AES-256-GCM under the org's own data key, bound to the org (`v3`); the data key is kept in `org_keys` wrapped by AWS KMS once it is set up, else by `MCP_SECRET_KEY`, a key of its own (docs/tenancy.md, slice 4 and "The key service") | `core/vault.ts`, `integrations/mcp.ts` |
| Each sealed value names its key (`v2.<key id>.…`); `MCP_SECRET_KEY_OLD` still opens what it sealed; rows move onto the current key when read, or all at once with **Re-lock now** | `seal`, `open`, `readSecret`, `resealAll` |
| Without `MCP_SECRET_KEY` nothing can be connected or renewed | `VAULT_MISSING` |
| Only the vault's two users import it: the MCP client and the gateway | `eslint.config.mjs` |
| Ask for the profile's scopes only, cut to what the server supports; never the server's whole list | `MCP_SERVERS[id].scopes`, `pickScopes` |
| Token values never reach a saved error, the log or the browser | `scrubSecrets` |
| Requests carrying a code, token or client secret never follow a redirect; only discovery documents do | `fetchJson`, `rpc` |
| A rotated refresh token replaces the old one at once | `readTokens` |
| A renewal the server refuses (400/401) or a 401/403 on a call pauses the connection (`paused_at`) until the owner signs in again; a busy server (429, 5xx, no answer) is tried again on the next call, and the pause keeps the server's error code (`renewFailure`) | `pause`, `renewHeld` |
| One renewal at a time per sign-in (decided 2026-12-18): a short lease (`RENEW_LEASE_MS`) taken on the row only if nobody wrote it since it was read; other runs wait (`RENEW_WAIT_MS`) and use the token it saves. Hosted sign-in servers may keep only the newest refresh token good, so renewals at once used to leave a dead one saved | `renew`, `leaseHeld` |
| Disconnect asks the server to cancel the sign-in (RFC 7009) where it has a revoke address, then forgets it | `disconnectMcp` |
| Sign-in log without token values: connected, refreshed, refresh_failed, refused, revoked, revoke_failed, disconnected, resealed | `mcp_connection_events` |

Migration: `supabase/migrations/20261126090000_mcp_vault.sql` (`mcp_connections.paused_at`,
`mcp_connection_events`, RLS on, no policies).

### Changing the key

1. In Vercel, copy the value of `MCP_SECRET_KEY` into a new variable `MCP_SECRET_KEY_OLD`.
2. Set `MCP_SECRET_KEY` to a new value (`openssl rand -base64 32`), redeploy.
3. On Connections, open any MCP connection and tap **Re-lock now**. This rewraps the org's data key
   with the new `MCP_SECRET_KEY`; the sign-ins themselves stay on the data key.
4. Delete `MCP_SECRET_KEY_OLD`, redeploy.

## Slice 3: server profiles and the tool check

Each server's profile in `core/mcp-rules.ts` (`MCP_SERVERS`) holds its address, the scopes to ask
for, its read tools, its write tools with the gateway action type each becomes (none yet), and
who should sign in. Only a pull request changes a profile; a business only connects its account.
The Connections pages and the floor’s health read every server from this registry; each connection’s page lists every tool its profiles name, in plain words (`core/connection-tools-rules.ts`, docs/connections.md).

The tool check: when the owner signs in, the server's `tools/list` is fingerprinted (each read tool's
input schema, key order ignored) and saved in `mcp_connections.tools_seen`. Before a call, at most
every `TOOL_CHECK_HOURS` (6), the list is compared again (`checkTools`). A read tool that's gone or
whose inputs changed pauses the server with a note saying which, logged as `tools_changed`, until
The owner looks and signs in again, which accepts the tools as they are then.

Since 2026-12-18 (decided that day) each tool's shape is kept with its fingerprint (`toolShape`: every input's name
with a hash of its kind, wording left out, and which are required). OPERATOR calls every built-in tool with fixed
inputs written in code, so a change that only adds optional inputs or changes wording is accepted on its own and
logged as `tools_accepted` (`stillFits`). A tool that's gone, an input removed or retyped, or one that became required
still pauses. A row saved before then holds only the fingerprint, so its first change still pauses.

Since 2027-01-01 (decided that day) the check judges only the inputs code sends. `SENT_INPUTS` in `core/mcp-rules.ts` lists
them for every tool on a server we don't run, and `callRemote` refuses to send any other, so the list can't fall behind the
code. A change to an input OPERATOR never sends is accepted and logged. A read tool that no longer fits is **off on its own**
(`misfit`, `offTools`): its `tools_seen` entry keeps the inputs last accepted plus why it is off (`x`), calls to it are
refused before a request, and the server's other tools keep working. It stays off at every check until the owner signs in
again, or comes back by itself if the server puts the inputs back. The sign-in's row, Ops check (`tool_off:<server>`), the
red dot and a stopped job step all name the tool and the input. A write sign-in holds one tool, so it still pauses whole.
The gateway's Mercury re-checks count Mercury as not ready while any of its tools is off.

Migration: `supabase/migrations/20261127090000_mcp_tool_check.sql` (`tools_seen`,
`tools_checked_at`, two new log events). The code reads the new columns, so apply it before merging.

## Slice 4: Notion on our own server

Notion's hosted MCP server signs in with OAuth as a person, reaches everything that person can see
and has no read-only switch. So Notion runs on our own MCP server, in the app
(`integrations/notion-server.ts`), over Notion's REST API (`integrations/notion-api.ts`) with the
agents' internal integration key. That key sees only the pages and databases shared with the
integration (the owner's choice, 2026-11-16).

- The profile (`MCP_SERVERS.notion`) has `auth: "token"`: the owner pastes the integration's key once on
  Connections. `saveMcpKey` checks its shape (`looksLikeNotionKey`), asks Notion whose it is
  (`users/me`, must be a bot), and seals it in the vault. It is never shown again. `NOTION_TOKEN`
  is gone from the code and should be deleted in Vercel.
- Two read tools agents may be granted: `notion_page_text` and `notion_row_on`.
- Four report tools (`reportTools`, `mayReport`): `notion_create_page`, `notion_create_row`,
  `notion_update_row`, `notion_archive_row`. These write report pages and rows into the business's own
  workspace, like an email to the owner. Code calls them after a run (briefs, books pages, lead lists,
  Build Board cards). A model never calls one, and a hosted server can never have them.
- Every call goes through `callLocalTool` in `integrations/mcp.ts`. It opens the key for that call,
  sends a JSON-RPC `tools/call` to the server as JSON, and reads the reply with the same code that
  reads a remote server's reply. Errors are scrubbed. A 401 from Notion pauses the connection
  until a new key is pasted. A 403 or 404 means a page isn't shared, which doesn't pause it.
- The server checks every request again (`checkNotionArgs` in `core/notion-blocks.ts`). Ids must be
  32 hex characters, at most 100 blocks are sent, and only the profile's tools are served.
- There is no tool check for our own server, because its tools ship with the app.
- Disconnect forgets the key. Notion has no API to cancel an integration key: to make an old key
  stop working, refresh the integration's secret in Notion.
- Lint: only `notion-server.ts` imports `notion-api.ts`, and only `integrations/mcp.ts` imports
  `notion-server.ts`. Everything else uses `integrations/notion.ts`.

No migration.

## Slice 5a: Mercury reads over Mercury's MCP server

Mercury's hosted server (`https://mcp.mercury.com/mcp`) signs in with OAuth and dynamic client
registration. Every write tool needs its own scope (`transactions:request`, `transactions:update`,
`receipts:manage` and so on), and "a connection without a tool's required scope cannot use that write
tool" (Mercury's MCP docs). So the agents' sign-in (`MCP_SERVERS.mercury`) asks for `read` and
`offline_access` only. Even if code tried to call a write tool, that token can't use it, and
`mayCall` names only five read tools: `getAccounts`, `listTransactions`, `listCategories`,
`getTransactionById` and `getOrganization`.

Since connections at a glance slice 4b (decided 2026-12-05), the owner may also turn on one of the server's other
tools that it marks read-only (`callHostedTool`, called only by `core/tools/custom.ts`; see `docs/connections.md`).
The sign-in's scopes stay `read` and `offline_access`, so even a tool marked wrongly can't write.

- `integrations/mercury.ts` keeps its exports (`mercuryCash`, `mercuryTransactions`,
  `mercuryCategories`, `mercuryTransaction`) and calls the server through `callMcpTool`. The tool
  check, pausing, refresh and the vault all work as they do for Klaviyo. `hasMercury()` is async
  now, because it reads the sign-in row.
- Replies are read in `core/mercury-rules.ts`, which is pure and tested. A row without an id or a
  finite amount is dropped, never counted as $0. The server may cut a page (`truncatedAt`); the
  same call is then asked again with that limit. If the server says it dropped the date filter
  (`_retryNote`), those rows are not for the asked dates and are not used.
- Connections shows which organization was signed in (`getOrganization`, name only), so a sign-in
  to the household account is easy to spot.
- `MERCURY_API_TOKEN` is gone from the code. `MERCURY_ACCOUNT_IDS` still picks the accounts that count
  as cash.
- Writes (receipt, category, memo) still go through the gateway with `MERCURY_WRITE_TOKEN`. Slice 5b
  moves them to a second, gateway-only sign-in that asks only for the write scopes they need.

No migration.

## Slice 5b: gateway writes on their own Mercury sign-in

The owner's choice (2026-11-16): split the write. Mercury's MCP server can set a charge's category and
memo (`updateTransaction`, scope `transactions:update`). It can't attach a file to a chosen charge:
`createReceiptUploadUrl` + `matchReceipt` upload a receipt and let Mercury's OCR pick the charge,
and there is no way to undo a wrong match. So:

- **Category and memo** go through a second sign-in to the same server, `MCP_SERVERS.mercury_write`.
  It asks for `transactions:update` and `offline_access` only, with no payment, transfer, receipt,
  budget or reimbursement scope. Its one write tool is `updateTransaction`, and it has no read
  tools. The owner connects it under Connections → Mercury → Mercury writes.
- **Receipt files** stay on `MERCURY_WRITE_TOKEN` (`integrations/mercury-write.ts`, now
  `attachReceipt` only), attached to the exact charge an approver approved.
- `callWriteTool` in `integrations/mcp.ts` calls only a profile's write tools. Lint lets only
  `core/gateway` import it, and `check:mcp` checks that too. The gateway still re-checks the
  charge live (through the read sign-in) before writing, and checks that both ways in are set up
  before it writes anything, so a change never lands half done.
- The tool check watches write tools as well (`checkedTools`): if `updateTransaction` changes its
  inputs, the write sign-in pauses until the owner signs in again.

No migration.

## Slice 6: Gmail on our own server, signed in with Google

Google's own Gmail MCP server (`gmailmcp.googleapis.com`) is a Developer Preview: it needs the
preview program, your own OAuth client marked for AI agents, and has no self-registration. It also
can't hand over an attachment's bytes, and Quinn reads receipt PDFs. So Gmail runs on our own server
in the app, like Notion:

- **`integrations/gmail-server.ts`** speaks MCP's JSON-RPC and serves five tools: `gmail_search`,
  `gmail_message`, `gmail_attachment`, `gmail_create_draft` and `gmail_send` (decided 2026-12-05). It serves
  only the tools of the profile it is opened for (`checkedTools`), so the read sign-in can never reach the
  draft or send tool. No other send, forward or reply tool may be added. Every input is checked again (`checkGmailArgs` in
  `core/gmail-rules.ts`): message ids before they go into a URL, one plain recipient address with
  no display name, and a subject that can't add a header.
- **`integrations/gmail-api.ts`** is Gmail's REST API: search, read, attachment, create draft, and one
  send (`messages/send`, one plain email to one checked address). No trash, modify or label call (`check:mcp` checks the file). Only the Gmail server imports it,
  and only `integrations/mcp.ts` imports the server (lint and `check:mcp` enforce both).
- **Two Google sign-ins**, each a profile in `core/mcp-rules.ts` with `auth: "google"`:
  - `gmail_read` ("Gmail (read only)"): `gmail.readonly` alone, through `integrations/gmail-read.ts` and `callMcpTool`.
    Job steps read mail with it (decided 2026-12-23): **Search mail** (`gmail_search_mail`, the step writes a Gmail
    search, at most 20 emails, newest first) and **Read an email** (`gmail_read_mail`, one email by its id, its text cut
    to 6,000 characters and the text of its first 2 PDFs, up to 5 MB each, read in code with `unpdf`). Both are untrusted
    reads that need `GMAIL_READ_CONNECTED`; before a model sees mail, `core/gmail-reads-rules.ts` takes out links, email
    addresses and phone numbers and shows a sender as a name and domain only. `npm run check:gmail-reads`. The gateway's
    stop-reply search and the old receipt matcher use the same sign-in.
  - `gmail` ("Gmail drafts and sends"): `gmail.compose` alone (Google grants drafts and sending together),
    two write tools, `gmail_create_draft` and `gmail_send`. Only the gateway uses it (`callWriteTool`), after
    an approval or the owner's Allow; the address always comes from the lead's row. A send is checked right
    before it goes: the lead and suppressions, a stop reply searched on the read sign-in (no read sign-in, no
    send), and the daily caps; code adds a stop line (`sendBody`). `npm run check:gmail-send`.
- **Signing in:** Connect sends the owner to Google's own page with the business's OAuth client
  (`GMAIL_CLIENT_ID`), PKCE, `access_type=offline` and `prompt=consent`. Google's addresses are fixed
  in code (`GOOGLE_AUTH`); there is no discovery or registration. The client secret stays in Vercel
  (`GMAIL_CLIENT_SECRET`) and is never put in the vault, the cookie or the browser. After the code is
  traded, the granted scopes must be exactly the profile's (`scopeProblem`): a box left unticked, or
  an older grant riding along, cancels the sign-in at Google and nothing is kept. The mailbox it
  belongs to is read and shown on Connections. A token Google stops accepting pauses the sign-in.
- **Disconnect** cancels the refresh token at Google. Both sign-ins use the same OAuth client, so
  Google may cancel the other one too; it then shows Paused and the owner signs it in again.
- The tool check doesn't run for our own servers: their tools are in this repo.
- Removed: `GMAIL_REFRESH_TOKEN` and `GMAIL_RECEIPTS_REFRESH_TOKEN` (their refresh tokens are now in
  the vault), `accessToken` and the REST calls in `integrations/gmail.ts` and `gmail-read.ts`.

Setup: add `https://<Control Room domain>/connections/gmail_read/callback` and
`/connections/gmail/callback` as Authorized redirect URIs on the OAuth client (a Web application
client). A consent screen in Testing with user type External makes Google's refresh tokens expire
after 7 days; Internal (Workspace) or In production doesn't.

No migration.

## Slice 7: Shopify on our own server

Shopify's own MCP servers are for storefronts and building apps, not a read-only Admin view of one
store, so Shopify runs on our own server in the app, like Notion and Gmail:

- **`core/shopify-rules.ts`** (pure) holds the rules and every query, one fixed read per tool.
  **`core/shopify-queries.ts`** lists them all, one per tool, and builds each tool's variables from
  checked inputs (`shopifyVariables`). No tool takes GraphQL or a search string: a pack's searches
  and settings are fixed in its code, dates must
  be `YYYY-MM-DD`, cursors must look like cursors. `assertReadOnly` refuses anything but a single
  named query, and `scripts/validate-graphql.mjs` still checks every document against Shopify's
  schema. Order reads carry no customer names, emails or addresses.
- **`integrations/shopify-server.ts`** serves `shopify_green_lots`, `shopify_stock_coffees`,
  `shopify_shop_settings`, `shopify_recent_orders`, `shopify_stock_levels`, `shopify_variant_stock`, `shopify_product_copy`, `shopify_board_orders` and
  `shopify_orders_between`. **`integrations/shopify-api.ts`** is the only file that posts to
  Shopify (`check:mcp` checks that). Lint and `check:mcp` make sure only the server imports it, and
  only `integrations/mcp.ts` imports the server. The facades in `integrations/shopify/*` call
  `callMcpTool("shopify", …)` and keep their shapes, so agents didn't change.
- **The key** (the read-only app's Admin API access token, or a Dev Dashboard app's client secret
  with `SHOPIFY_CLIENT_ID` in Vercel) is pasted on Connections into the vault. Before it is kept, the
  server asks Shopify which shop it opens and every scope the app was granted: a key for another
  store, or one whose app has a write scope the profile doesn't name, is refused. (Until
  2026-11-21 any write scope was refused; store actions are in `docs/shopify-actions.md`.) A key Shopify stops
  accepting pauses the connection.
- Removed: `integrations/shopify/client.ts`, `SHOPIFY_ADMIN_ACCESS_TOKEN` and `SHOPIFY_CLIENT_SECRET`.
  `SHOPIFY_STORE_DOMAIN`, `SHOPIFY_API_VERSION` and `SHOPIFY_CLIENT_ID` stay: none is a secret.
  (`SHOPIFY_STOCK_COLLECTION` stayed until card 133.5, when the pack read that used it left.)

No migration.

## Slice 8: cleanup

- **One credential store.** The last service key outside the vault, the gateway's Mercury receipt
  token (`MERCURY_WRITE_TOKEN`), moved in: it is the `mercury_files` profile, a key pasted under
  Connections → Mercury → Mercury receipt files, served by our own small server
  (`integrations/mercury-files-server.ts`) with one write tool, `mercury_attach_receipt`. It is
  checked on paste (shape, and Mercury must not answer 401). `integrations/mercury-write.ts` is
  gone. Vercel settings now hold only the app's own infrastructure (Supabase, Claude, Resend for
  emails to the owner, `MCP_SECRET_KEY`, Google's OAuth client) and non-secret ids; `check:mcp` fails if
  an old service token comes back into `core/env.ts`.
- **One tool path.** Agents read through `callMcpTool`; code writes reports through report tools;
  every other write is a profile's write tool through `callWriteTool`, now on every kind of server
  (hosted, Google, or our own with a key), still importable only by `core/gateway`.
- The slice 6 vault format (a key made from the service role key) is no longer opened: every row
  was on `MCP_SECRET_KEY` before this shipped (`legacyKey` removed).
- `isOauth` is now `isHosted` (hosted servers that sign in on their own page).
- CLAUDE.md's hard rules talk about servers, profiles, one tool path and one credential store.

No migration.

## Google Analytics on our own server (card 152b)

The first analytics source, chosen by the owner of the first business (2026-11-19). Google's own
Analytics MCP server runs on a person's computer with their own Google credentials, so it can't be a
business's connection; ours runs in the app, like Gmail's.

- **Profile** `ga4` (`core/mcp-rules.ts`): signed in with Google, using the same Google OAuth client
  as Gmail (`GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`), asking for
  `https://www.googleapis.com/auth/analytics.readonly` alone. A grant with anything more, or less, is
  cancelled at Google and not kept (`scopeProblem`). No write tools.
- **Who it is:** right after Connect, the server lists the properties the sign-in can see. None, and
  the sign-in is cancelled. One is picked at once; with more, an owner picks one on Connections or
  in setup (`ga4PickProperty`, audited). The property is kept in the connection's settings and is
  never a tool's input.
- **Tools** (`core/ga4-rules.ts`, one fixed report each): `ga4_properties`, `ga4_overview`
  (sessions, users, page views, key events, in total and by day), `ga4_top_pages` and
  `ga4_channels`. A tool takes a period from `REPORT_PERIODS` and, for the lists, a row limit of 1
  to 20; anything else is refused. Key events per 100 sessions is worked out in code.
- **Agents** read them as `analytics_overview`, `analytics_top_pages` (page paths are untrusted) and
  `analytics_channels`, group `analytics`, needing `ANALYTICS_CONNECTED` (connected, and a property
  picked).
- **Files:** `integrations/ga4-api.ts` is the only file that calls Google Analytics (two calls:
  `accountSummaries` and `runReport`), and only `integrations/ga4-server.ts` imports it. Only
  `integrations/mcp.ts` reaches the server. Lint and `check:mcp` enforce both.
- **Google sign-ins in `integrations/mcp.ts`** now come from one list (`GOOGLE`): each server with its
  "who is this" check, run right after Connect.

**Setting it up (once per Google OAuth client):** in Google Cloud, open the project that holds the
client in `GMAIL_CLIENT_ID`. Turn on **Google Analytics Data API** and **Google Analytics Admin API**
(APIs & Services > Library), then add the scope `.../auth/analytics.readonly` under Google Auth
platform > Data access.

No migration.

## Google Calendar on our own server (card 251)

Google's Calendar MCP server (`calendarmcp.googleapis.com`) is a gated Developer Preview, so a
business can't connect it. Ours runs in the app like Gmail's, with two Google sign-ins.

- **Profiles** (`core/mcp-rules.ts`), both signed in with Google on the Gmail OAuth client:
  - `calendar`: `https://www.googleapis.com/auth/calendar.events.readonly` alone. Read tools
    `calendar_events` and `calendar_free`. No write tools.
  - `calendar_holds`: `https://www.googleapis.com/auth/calendar.events` alone, held only by the
    gateway. One write tool, `calendar_create_hold` (action type `calendar.hold`). No read tools.
  A grant with anything more, or less, is cancelled at Google and not kept (`scopeProblem`).
- **Who it is:** right after Connect the server reads the primary calendar's name and time zone,
  kept in the connection's settings.
- **What the reads return** (`core/calendar-rules.ts`): the primary calendar only. The server asks
  Google for a fixed field list with no attendee email, description, place or link
  (`LIST_FIELDS`), so none reach the app. An event is a time, a title cut to 80 characters
  (untrusted: whoever sent the invite wrote it) and a guest count. Meetings, hours in meetings, the
  busiest day and free slots (working hours less busy time, 30 minutes or more, in the calendar's
  own time zone) are worked out in code. Declined, free, cancelled and all-day events don't block time.
- **Agents** read them as `calendar_week` (untrusted) and `calendar_free_time` (trusted; each slot
  carries a pick), group `calendar`, needing `CALENDAR_CONNECTED`.
- **The action** `calendar_hold` is the first granted action type (card 250): any agent an approver
  gives it to on the Can do toggles of the agent sheet. It takes a slot pick, a length (15 minutes to 8 hours,
  inside the slot), a title and a reason; the model never types a time. The gateway checks the fields
  (`refuseHold`: title, start and end only; no links or addresses; 5 minutes to 30 days out) when it
  is proposed and again before it is applied, and the server checks the time is still free on the
  calendar right before it writes. The hold is private, busy, has no guests and no reminders, and is
  inserted with `sendUpdates=none`, so no one is invited or emailed. There is no update, move or
  delete code. At most `policies.max_calendar_holds_per_run` (default 10) per agent per apply.
- **Files:** `integrations/calendar-api.ts` is the only file that calls Google Calendar (list events,
  insert a hold), and only `integrations/calendar-server.ts` imports it. Only `integrations/mcp.ts`
  reaches the server. Lint and `check:mcp` enforce both.

**Setting it up (once per Google OAuth client):** in Google Cloud, open the project that holds the
client in `GMAIL_CLIENT_ID`. Turn on **Google Calendar API** (APIs & Services > Library), then add the
scopes `.../auth/calendar.events.readonly` and `.../auth/calendar.events` under Google Auth platform >
Data access.

## Mailchimp on our own server (card 252)

Mailchimp's hosted MCP server isn't documented for other apps, and Mailchimp has no narrower key or
OAuth scope: every key reaches the whole account. So our server is the limit.

- **Profiles** (`core/mcp-rules.ts`), both a pasted Mailchimp API key, sealed in the vault:
  - `mailchimp`: the agents' key. Read tools `mailchimp_audiences` (each audience's members,
    unsubscribes and campaigns) and `mailchimp_campaigns` (reports for a period). No write tools.
  - `mailchimp_drafts`: a second key, held only by the gateway. One write tool,
    `mailchimp_create_draft` (action type `mailchimp.campaign_draft`). No read tools.
- **The host** comes from the key's own data-centre suffix, checked against `-us<digits>`
  (`baseOf`), so nothing can steer a request elsewhere. Requests never follow redirects.
- **What the reads return** (`core/mailchimp-rules.ts`): a fixed field list with no member, email
  address or merge field. Rates per 100 sent and totals are worked out in code.
- **Agents** read them as `mailchimp_audiences` (each audience carries a pick) and
  `mailchimp_results`, group `mailchimp`, needing `MAILCHIMP_CONNECTED`.
- **The action** `mailchimp_campaign_draft` is granted (card 250): the audience is a pick, the words
  are the Klaviyo draft's rules plus no Mailchimp merge tags (`refuseMailchimpCampaign`). On apply the
  server reads the audience again, creates a regular campaign with the audience's own default sender,
  and sets the HTML (body escaped, then `*|UNSUB|*` and the audience's address, added by code). There
  is no send, schedule, test, member or delete call (`check:mcp` fails on one). At most
  `policies.max_campaign_drafts_per_run` (default 3) per agent per apply.
- **Files:** `integrations/mailchimp-server.ts` is the only file that calls Mailchimp, and only
  `integrations/mcp.ts` reaches it (lint and `check:mcp`).

**Setting it up:** nothing in Vercel. The business makes two keys in Mailchimp (profile, Extras, API
keys, Create A Key) and pastes them on Connections > Mailchimp.

## HubSpot on our own server (card 253)

HubSpot's hosted MCP server (mcp.hubspot.com) takes its scopes from its own tool list, writes
included, so it can't give agents read access only. Our server runs in the app over HubSpot's CRM API
with two **service keys** the owner makes in HubSpot (Development > Keys > Service keys). HubSpot
stopped new legacy private apps in October 2026, and service keys take exact scopes for one account.
Keys are pasted for now. A HubSpot app for one-tap Connect is a later card (253.5).

- **Profiles** (`core/mcp-rules.ts`), both a pasted service key sealed in the vault:
  - `hubspot`: the agents' key, with `crm.objects.deals.read`, `crm.objects.contacts.read` and
    `crm.objects.companies.read`. Read tools `hubspot_deals` and `hubspot_contacts`. No write tools.
  - `hubspot_deals`: a second key, held only by the gateway, with `crm.objects.deals.read` and
    `crm.objects.deals.write`. One write tool, `hubspot_move_deal` (action type `hubspot.deal_stage`).
- **Which key is which** is checked when it is pasted (`checkHubSpotKey`). The server asks to change no
  property on deal 0, which doesn't exist. A key without deal write gets 403 for the missing scope, and
  a key with it gets 400 or 404, so nothing is written either way. A key that can write is refused for
  `hubspot`, and one that can't is refused for `hubspot_deals`. HubSpot has no documented way to list a
  service key's scopes, so this probe is the check.
- **The host** is fixed (`https://api.hubapi.com`), and requests never follow redirects.
- **What the reads return** (`core/hubspot-rules.ts`):
  - Deals come back with fixed properties (name, amount, stage, pipeline, close date, last change), and
    no contact, owner or email.
  - Code works out open deals per stage, amounts, and the deals untouched for 14 days or more, using the
    pipelines as HubSpot lists them.
  - Contacts and companies are counts only, all-time and new in a period, from HubSpot's search
    `total`.
- **Agents** read them as `hubspot_deals` (each deal and each open stage carries a pick) and
  `hubspot_contacts`, group `hubspot`, needing `HUBSPOT_CONNECTED`.
- **The action** `hubspot_move_deal` is granted (card 250):
  - The deal and the stage are picks. The note is plain text up to 500 characters, with no links
    (`refuseMove`).
  - On apply, the server reads the deal and its pipeline's stages again on the same key. It refuses a
    stage that isn't in the deal's own pipeline, or the stage the deal is already in.
  - It then changes `dealstage` and logs the note on the deal (association type 214).
  - There is no create, delete, merge, contact, company, email or sequence call (`check:mcp` fails on
    one).
  - At most `policies.max_deal_moves_per_run` (default 20) moves per agent per apply.
- **Files:** `integrations/hubspot-server.ts` is the only file that calls HubSpot, and only
  `integrations/mcp.ts` reaches it (lint and `check:mcp`).

**Setting it up:** nothing in Vercel. A super admin in HubSpot opens Development > Keys > Service keys
and taps Create service key twice:
- "OPERATOR agents", with the three read scopes, pasted on Connections > HubSpot.
- "OPERATOR deal moves", with deal read and write, pasted on Connections > HubSpot deal moves.

To confirm on the first real key: HubSpot's docs don't name a scope for creating notes. If a move's
note is refused, the error names the scope to add.

## Apollo on our own server (decided 2026-12-17)

Two free searches (people at companies, saved contacts) and one work email lookup on one key limited in Apollo to
those three endpoints; a master key is refused when pasted. The lookup is a report tool: only code calls it, after a
run, for a person a model picked, inside caps in code the owner may lower, and keeps only a verified address at the
lead's own website. No address or phone reaches a model. See `docs/apollo.md`.

## Meta Ads on our own server (card 255)

Meta's hosted Ads MCP server (mcp.facebook.com/ads) asks for `ads_management` on every sign-in, which
can change campaigns and budgets, so it can't give agents read access only. Our server runs in the app
over the Marketing API (Graph API v26.0, one pinned version) with two sign-ins made with Connect on
OPERATOR's own Meta app (Facebook Login, `META_APP_ID` and `META_APP_SECRET` in Vercel).

- **Profiles** (`core/mcp-rules.ts`, auth `meta`):
  - `meta`: asks for `ads_read` alone. Read tools `meta_ad_accounts` and `meta_ad_results`. No write tools.
  - `meta_pauses`: asks for `ads_management`, held only by the gateway. One write tool, `meta_pause_ad`
    (action type `meta.pause_ad`). No read tools.
- **Meta grants permissions to a person and an app, not to one sign-in.** Once the same person connects
  pauses, the agents' sign-in can manage ads too. So, as with Mailchimp keys, our own server is the
  limit: the `meta` profile is served read tools only, and Connections says so. `permissionProblem`
  allows `ads_read` and `ads_management` only (plus `public_profile`) and refuses a sign-in that lists
  anything else, or lacks the one its profile needs. A refused sign-in isn't kept; nothing is cancelled
  at Meta, since a cancel takes the whole app from that person, other sign-in included.
- **The sign-in:** PKCE and a state check, then the short token is traded at once for Meta's long one
  (`fb_exchange_token`, about 60 days). There is no refresh token: when it runs out, the sign-in pauses
  until the owner signs in again. Disconnect forgets it here; Meta has no revoke address, so removing
  OPERATOR entirely is done in Facebook (Settings > Business integrations).
- **What the reads return** (`core/meta-rules.ts`): ad accounts (id, name, currency, active, all-time
  spend), and per ad over 7, 30 or 90 days: spend, impressions, clicks and results of one kind
  (purchase, lead or link click, first matching action type so overlapping ones count once). Cost per
  result and totals are worked out in code; no results means no cost per result, never a guess.
  Insights are asked for by fixed fields with no audience, targeting or creative. An account must be
  one the sign-in lists.
- **The ad accounts agents may use** (decided 2026-12-05): a sign-in reaches every ad account its person
  can see, across business portfolios, and Meta's sign-in can't narrow that for OPERATOR's app (its Facebook
  Login for Business configurations use user tokens; asset picking needs a system-user token on an app in a
  business portfolio). So the owner turns accounts on under Connections > Meta Ads (`metaSetAccount`, owner
  only, audited). The ids are kept on the read sign-in's row as `adAccounts` (`readPicked`, at most 50) and
  `integrations/mcp.ts` hands them to the server for both sign-ins. The server serves nothing until one is
  on (`NO_PICK`), lists and the setup check see only picked accounts, results refuse any other, and a pause
  reads the ad's own `account_id` first (`pauseAccountProblem`). A sign-in that sees exactly one account turns
  it on by itself; signing in again keeps earlier picks the sign-in still sees. The unfiltered list
  (`metaAccountChoices`) feeds only the owner's switches, never an agent tool.
- **The owner's cost targets** (`TARGET_KEYS`, policies rows, set on Connections > Meta Ads pauses): a
  cost per purchase, per lead and per link click, in the account's currency. Agents never set them.
  `meta_ad_results` marks each ad over or under the target; with no target, nothing is paused on that
  result.
- **Agents** read them as `meta_ad_accounts` and `meta_ad_results` (each running ad carries a pick),
  group `meta`, needing `META_CONNECTED`.
- **The action** `meta_pause_ad` is granted (card 250):
  - The ad is a pick; the proposal carries only the result kind, the period and a reason
    (`refusePause` refuses a target, a budget or anything else).
  - On apply the gateway reads the owner's target for that result again (none: refused), and the server
    reads the ad again on the same sign-in: it must still be running, and its cost per result must still
    be over the target, or its spend over the target with no result (`overTarget`). Otherwise refused.
  - Then it sets the ad's status to `PAUSED`. The owner can turn it back on in Ads Manager.
  - There is no budget, bid, create, copy, resume or delete call (`check:mcp` fails on one). Budget
    changes wait for a cap the owner sets.
  - At most `policies.max_ad_pauses_per_run` (default 10) per agent per apply.
- **Files:** `integrations/meta-server.ts` is the only file that calls Meta, and only
  `integrations/mcp.ts` reaches it (lint and `check:mcp`).

**Setting it up (once, for OPERATOR's Meta app):**
1. At developers.facebook.com, create an app with the use case "Create & manage ads with Marketing API"
   and connect OPERATOR's business portfolio (Settings). This adds Facebook Login for Business.
2. Facebook Login for Business > Settings: add `https://<domain>/connections/meta/callback` and
   `https://<domain>/connections/meta_pauses/callback` as Redirect URIs, and save.
3. Facebook Login for Business > Configurations: make two user access token configurations, one with
   `ads_read` and one with `ads_management`. Put their ids in `META_CONFIG_READ` and
   `META_CONFIG_PAUSES` (without them the classic `scope` is sent).
4. App settings > Basic: put the App ID in `META_APP_ID` and the App secret in `META_APP_SECRET`.

Until Meta grants the app full access (App Review > Permissions and Features, and the Marketing API
access tier), only the app's admins and developers can connect, at low rate limits. That is enough for
the business that owns the app. To confirm on the first real sign-in: Meta's docs don't say whether the
dialog takes PKCE, or whether a token from a limited-access Marketing API app expires (when Meta sends
no `expires_in`, the sign-in is kept with no expiry and pauses on Meta's first refusal).

## Instagram on our own server (Instagram and TikTok slice 1)

Agents read the business's own Instagram professional account: its numbers, its latest posts, new comments on
them and the last day's messages. Our server runs in the app over the Instagram API with Instagram Login
(`graph.instagram.com`, one pinned version, `IG_VERSION`), signed in with Connect on the Instagram product of
OPERATOR's Meta app (`INSTAGRAM_APP_ID` and `INSTAGRAM_APP_SECRET` in Vercel). No Facebook Page is needed.

- **Profile** (`core/mcp-rules.ts`, auth `instagram`): `instagram` asks for `instagram_business_basic`,
  `instagram_business_manage_comments` and `instagram_business_manage_messages`. Read tools
  `instagram_account`, `instagram_posts`, `instagram_comments`, `instagram_messages`. No write tools.
- **The manage permissions could also reply.** Instagram has no read-only permission for comments or messages,
  so, as with Mailchimp keys, our own server is the limit: it makes GET requests only, and Connections says so
  (`limitNote`). Replies, hiding and posting come later as gateway action types on their own sign-ins.
  `igPermissionProblem` refuses a sign-in that lacks one of the three or holds anything beyond them and
  `instagram_business_content_publish` (Instagram may keep a permission one person granted the app before).
- **The sign-in:** a state check (Instagram Login takes no PKCE), the code traded for a short sign-in, then at
  once for the long one (about 60 days). It has no refresh token: in its last 10 days (`IG_RENEW_DAYS`) it is
  renewed in place on the next use; if that fails while it still works, it is used as is, and once it is refused
  the sign-in pauses until the owner signs in again. A personal account is refused (switch to business or
  creator). Disconnect forgets it here; Instagram has no revoke address, so removing OPERATOR entirely is done in
  Instagram (Settings > Website permissions > Apps and websites).
- **What the reads return** (`core/instagram-rules.ts`): the account (handle, followers, following, posts); up to
  25 latest posts with likes and comments, and for the newest 10 reach, views, saves and shares, with engagement
  rate ((likes + comments + saves + shares) / reach) and totals worked out in code (a number Instagram didn't
  give is null, never guessed); comments on the latest posts that have any, over 1 to 30 days, marked answered
  when the account replied under one (at most 50 listed); and conversations updated in the last 24 hours with
  their last messages, whether each waits on the business and the hours left in Meta's 24-hour reply window.
  Captions, comments, handles and messages are untrusted data, cut and on one line; links are kept only on
  instagram.com.
- **Agents** read them in jobs and runs as the catalog tools of the same names, group `instagram`, needing
  `INSTAGRAM_CONNECTED`.
- **Files:** `integrations/instagram-server.ts` is the only file that calls Instagram, and only
  `integrations/mcp.ts` reaches it (lint, `check:mcp`, `check:social`).

**Setting it up (once, for OPERATOR's Meta app):**
1. At developers.facebook.com, open OPERATOR's app, Add product, Instagram, Set up, then "API setup with
   Instagram login".
2. Under "Set up Instagram business login", add `https://<domain>/connections/instagram/callback` as a
   Redirect URL and save.
3. Copy the Instagram app ID and Instagram app secret shown there (not the Meta App ID) into
   `INSTAGRAM_APP_ID` and `INSTAGRAM_APP_SECRET`.
4. Until the app passes App Review for the three permissions, only Instagram accounts added as Instagram
   testers (App roles) can connect.

## TikTok on our own server (Instagram and TikTok slice 1)

Agents read the business's own TikTok account: its numbers and its latest public videos. Our server runs in the
app over TikTok's open API (`open.tiktokapis.com/v2`), signed in with Connect on OPERATOR's TikTok developer app
(Login Kit, `TIKTOK_CLIENT_KEY` and `TIKTOK_CLIENT_SECRET` in Vercel).

- **Profile** (`core/mcp-rules.ts`, auth `tiktok`): `tiktok` asks for `user.info.basic`, `user.info.stats` and
  `video.list`. Read tools `tiktok_account` and `tiktok_videos`. No write tools.
- **No comments or messages.** TikTok's open API gives businesses neither (only its Research API and approved
  partners), so there are none here.
- **The sign-in:** a state check, then exactly the profile's scopes and a refresh token, or the sign-in is
  cancelled at TikTok and not kept. The 24-hour access token is refreshed on use with the refresh token (about a
  year). Disconnect cancels it at TikTok (`/oauth/revoke/`).
- **What the reads return** (`core/tiktok-rules.ts`): the account (name, followers, following, total likes,
  videos) and up to 20 latest public videos with views, likes, comments, shares, engagement rate
  ((likes + comments + shares) / views) and totals with average views, all worked out in code. Titles are
  untrusted data; links are kept only on tiktok.com.
- **Agents** read them as `tiktok_account` and `tiktok_videos`, group `tiktok`, needing `TIKTOK_CONNECTED`.
- **Files:** `integrations/tiktok-server.ts` is the only file that calls TikTok, and only `integrations/mcp.ts`
  reaches it (lint, `check:mcp`, `check:social`).

**Setting it up (once, for OPERATOR's TikTok app):**
1. At developers.tiktok.com, Manage apps, Connect an app, and fill in the app's name, icon, category, terms and
   privacy addresses.
2. Add products: Login Kit (Web) with redirect URI `https://<domain>/connections/tiktok/callback`, and Display
   API. Under Scopes, tick `user.info.basic`, `user.info.stats` and `video.list`.
3. Copy the Client key and Client secret into `TIKTOK_CLIENT_KEY` and `TIKTOK_CLIENT_SECRET`.
4. Until TikTok approves the app (Submit for review), only accounts added under Sandbox > Target users can
   connect.

## WooCommerce on our own server (card 254)

WooCommerce's own MCP adapter is a plugin each store installs, still in preview, signed in with a
WordPress password and with no read-only mode. So our server runs in the app over the store's REST
API, with two keys the owner makes in WooCommerce.

- **Profiles** (`core/mcp-rules.ts`), both pasted as the store's address, the consumer key and the
  consumer secret, sealed in the vault:
  - `woo`: the agents' key, a **Read** key. Read tools `woo_orders` (orders in a period) and
    `woo_low_stock`. No write tools.
  - `woo_notes`: a **Read/Write** key, held only by the gateway. One write tool, `woo_add_order_note`
    (action type `woocommerce.order_note`). No read tools.
- **Which key is which** is checked when it is pasted (`checkWooKey`): the server asks to add a note
  to order 0, which doesn't exist. A Read key is refused at sign-in (401) and a Read/Write key gets
  "no such order" (400 or 404), so nothing is written either way. A key that can write is refused
  for `woo`, and a Read key for `woo_notes`.
- **The store address** is the owner's, so it is held to a custom server's rule: https, no
  credentials, port, query or hash (`readWooKey`), and a public host, checked (`assertPublic`) right
  before every request. Requests never follow redirects.
- **What the reads return** (`core/woo-rules.ts`): orders asked for with a fixed field list with no
  billing, shipping, name, email, phone or note. Revenue, average order, repeat buyers and best sellers
  are counted in code, and only paid orders (processing, completed, on hold) count as sales. A
  customer is an id inside the server and never leaves it. At most 5 pages of 100 are read, and a
  longer period says it was cut (`truncated`).
- **Agents** read them as `woo_orders` (each order carries a pick) and `woo_low_stock`, group `woo`,
  needing `WOO_CONNECTED`.
- **The action** `woo_order_note` is granted (card 250): the order is a pick, the note is plain text
  up to 500 characters with no links or markup (`refuseNote`), and it is always private
  (`customer_note: false`): store staff see it, the customer doesn't. On apply the server reads the
  order again on the same key, then adds the note. There is no order, status, product, stock,
  refund, coupon or customer write (`check:mcp` fails on one). At most
  `policies.max_order_notes_per_run` (default 20) per agent per apply.
- **Files:** `integrations/woo-server.ts` is the only file that calls a WooCommerce store, and only
  `integrations/mcp.ts` reaches it (lint and `check:mcp`).

**Setting it up:** nothing in Vercel. In WordPress: WooCommerce > Settings > Advanced > REST API >
Add key. For the agents' key, Description "OPERATOR agents", Permissions **Read**, Generate API key,
then paste the store's address, the Consumer key and the Consumer secret on Connections >
WooCommerce. For the notes key, do the same with Permissions **Read/Write** and paste it on
Connections > WooCommerce order notes.

## Klaviyo campaign drafts on our own server (card 159b)

Klaviyo's hosted MCP server stays read-only for agents (`read-only=true`). The one write the Campaign
writer needs, a draft campaign, runs on our own small server in the app, on a separate key only the
gateway uses.

- **Profile** `klaviyo_drafts` (`core/mcp-rules.ts`): a pasted key, no read tools, one write tool
  `klaviyo_create_draft` that becomes the gateway action type `klaviyo.campaign_draft` (Draft).
- **The key:** a Klaviyo private key (`pk_…`) with Campaigns Full Access, Templates Full Access and
  Lists Read Access. Before it is kept, the server checks Klaviyo accepts it for lists and that it can't
  read profiles, flows or metrics; a key that can is refused as more than the profile needs. Klaviyo has
  no draft-only scope, so the guarantee that nothing is sent is in code: the server has no send job,
  schedule, cancel or delete call, and `check:mcp` fails if one appears.
- **The tool:** checks its input again (`checkDraftArgs`), reads the list on its key (a list that isn't
  there is refused), creates a template from the approved body (escaped, with Klaviyo's unsubscribe tag
  added by code), creates a draft campaign to that list with the approved subject and preview text, and
  attaches the template. Klaviyo API revision pinned to 2024-10-15. Requests never follow redirects; a
  401 pauses the key until the owner pastes a new one.
- **Files:** `integrations/klaviyo-drafts-server.ts` is the only file that calls Klaviyo's REST API, and
  only `integrations/mcp.ts` imports it (lint and `check:mcp`).

**Setting it up:** in Klaviyo, open **Settings > API keys > Create Private API Key**. Name it
"Campaign drafts", pick **Custom Key**, set **Campaigns** to Full Access, **Templates** to Full Access and
**Lists** to Read Access, leave everything else at No Access, and tap **Create**. In the Control Room,
open **Connections > Klaviyo**, paste the key under **Klaviyo campaign drafts** and tap **Save**.

## Stripe on our own server (card 240)

A business's own Stripe account (OPERATOR itself bills nobody, decided 2026-12-15). Stripe's
hosted MCP server (`mcp.stripe.com`) offers only generic tools, `stripe_api_read` (any GET) and
`stripe_api_write` (any write, refunds included), and has no read-only switch, so it can't be held to a
profile. Our own server runs in the app with two restricted keys.

- **Profile** `stripe` (`core/mcp-rules.ts`): a restricted key (`rk_…`) with Read on Balance, Balance
  transaction sources, Subscriptions, Invoices and Customers. Five read tools, each one fixed request in
  `core/stripe-rules.ts`: `stripe_balance`, `stripe_money_in` (gross, refunds, fees, net, by day, for 7,
  30 or 90 days), `stripe_subscriptions` (MRR, active, past due, trialing, starts and cancellations),
  `stripe_open_invoices` (most overdue first) and `stripe_customers` (picks for an invoice). Every sum is
  made in code and never added across currencies; lists page up to 1,000 rows and say when they were cut.
- **Profile** `stripe_drafts`: a second restricted key with Write on Invoices (and Invoice items), Read
  on Customers. No read tools; one write tool `stripe_create_invoice_draft`, the gateway action type
  `stripe.invoice_draft` (Draft). The server re-reads the customer, creates the invoice with
  `collection_method=send_invoice`, `auto_advance=false` and `pending_invoice_items_behavior=exclude`,
  adds the approved lines, and reads the subtotal back; the action is marked partly applied if it doesn't
  match what was approved. Each POST carries an idempotency key made from the action id, so a retry
  never makes a second invoice; a failure after the draft exists is recorded as partly done, never retried.
  There is no finalize, send, pay, void, refund or delete call, and `check:stripe` fails on one.
- **Key checks:** a secret key (`sk_…`) is refused before any request. A pasted key must answer the
  GETs its profile needs, then is probed with updates of objects that can't exist (refunds, charges,
  payouts, customers, subscriptions, products, invoices, invoice items): Stripe answers 403 when the key
  lacks the permission and 404 when it has it, so nothing is changed. The read key must be refused all of
  them; the drafts key must reach invoices and invoice items and nothing else.
- **Who drafts:** no agent is named in code. The owner gives `stripe_invoice_draft` to an agent on the
  agent sheet's Can do toggles (granted actions, card 250), the gateway checks the agent's active spec at propose
  and apply, and each draft is capped at 5 lines and $5,000 in code.
- **Files:** `integrations/stripe-api.ts` is the only file that calls Stripe for a business, only
  `integrations/stripe-server.ts` imports it, and only `integrations/mcp.ts` imports the server (lint and
  `check:stripe`). API version pinned to 2024-06-20; requests never follow redirects; a 401 pauses the key.

**Setting it up:** in the Stripe dashboard, open **Developers > API keys** and tap **Create restricted
key**. Name it "OPERATOR read", set **Balance**, **Balance transaction sources**, **Subscriptions**,
**Invoices** and **Customers** to **Read**, leave everything else on **None**, tap **Create key**, and
copy it. In the Control Room, open **Connections > Stripe**, paste it under **Read key** and tap
**Save**. For invoice drafts, make a second restricted key named "OPERATOR invoice drafts" with
**Invoices** (and **Invoice items**, if listed) on **Write** and **Customers** on **Read**, and paste it
under **Stripe invoice drafts**.

## QuickBooks Online on our own server (card 241)

A business's own QuickBooks Online company. Intuit's QuickBooks MCP server runs on a person's own
machine with their credentials and can create, change and delete almost everything (invoices, bills,
customers, journal entries), so it can't be a business's connection or held to a profile. Our own server
runs in the app, signed in on Intuit's own page.

- **Sign-in** (`auth: "intuit"`): the app's own Intuit OAuth client, like Google's. `QUICKBOOKS_CLIENT_ID`
  and `QUICKBOOKS_CLIENT_SECRET` live in Vercel; the secret is never put in the vault, a cookie or the
  browser. Connect asks for `com.intuit.quickbooks.accounting` only. Intuit has no read-only accounting
  scope: that one scope reads and writes everything, so the limits are in our code (below). Intuit sends
  the company id (`realmId`) on the redirect; the company's name is read with the new token and both are
  kept on the connection's row, so Connections shows which company it is. The sign-in is cancelled at
  Intuit and not kept when either is missing. Access tokens last an hour; every refresh hands back a new
  refresh token, which replaces the old one at once. Disconnect asks Intuit to revoke it.
- **Profile** `quickbooks` (`core/mcp-rules.ts`): five read tools, each one fixed request in
  `core/quickbooks-rules.ts`: `quickbooks_profit_loss` (Intuit's ProfitAndLoss report for a period named
  with Intuit's own date macros, so the company's fiscal year applies; income, cost of goods, gross profit,
  expenses by account, net income, and a check that the parts add up), `quickbooks_uncategorized` (expense
  lines still in Uncategorized Expense, newest first, with picks) and `quickbooks_expense_accounts` (active
  expense accounts, with picks), `quickbooks_unpaid_bills` (bills with a balance, soonest due first, with
  what is overdue and what falls due in 14 days) and `quickbooks_receivables` (Intuit's AgedReceivables
  report: what customers owe in current, 1-30, 31-60, 61-90 and over-90 buckets, summed from the customer
  rows and checked against the report's own total). Query text is written in the rules file; the only values in it are a
  date code made and a fixed account name. Every sum is made in code, in cents.
- **One write** `quickbooks_categorize_expense`, the gateway action type `quickbooks.categorize_expense`
  (Draft), offered only on the gateway's `callWriteTool` path. The server re-reads the account (it must be
  the company's own, active and an expense account, never Uncategorized Expense) and the purchase (the
  line must still be in Uncategorized Expense; one already in the approved account is a retry and nothing
  is written), sends a sparse update with the Line list exactly as read and only that line's account
  changed, then reads the purchase back: the total, every line's amount and every other line's account
  must be unchanged, or the action is marked partly applied. There is no create, delete or void call and
  nothing sends an amount; `check:quickbooks` fails on one.
- **Who categorizes:** no agent is named in code. An approver gives `quickbooks_categorize_expense` to an
  agent on the Can do toggles of the agent sheet (granted actions); the gateway checks the agent's active spec at
  propose and apply. At most `policies.max_qbo_categorize_per_run` (20) per apply.
- **Files:** `integrations/quickbooks-api.ts` is the only file that calls QuickBooks for a business, only
  `integrations/quickbooks-server.ts` imports it, and only `integrations/mcp.ts` imports the server (lint
  and `check:quickbooks`). Minor version pinned to 75; requests never follow redirects; a 401 pauses the
  sign-in. `QUICKBOOKS_SANDBOX=1` points the server at Intuit's test companies while the app is on its
  development keys.

**Setting up the Intuit app (once, for the whole app):**

1. Go to **developer.intuit.com** and sign in. Open the **Apps** tab in your Workspace (some accounts
   show **My Hub > App dashboard**) and click the **+** tile.
2. Choose **QuickBooks Online and Payments**, then **Next**. Name it "OPERATOR", then **Next**.
3. Under **Authorization scopes**, tick only **com.intuit.quickbooks.accounting** and click **Done**.
4. In the app's left menu, open **Settings > Redirect URIs**. On **Development** and on **Production**,
   click **Add URI**, paste `https://<Control Room domain>/connections/quickbooks/callback`, and **Save**.
5. Open **Keys & credentials**, turn on **Show credentials**, and copy the **Client ID** and **Client
   Secret**. In Vercel, add them as `QUICKBOOKS_CLIENT_ID` and `QUICKBOOKS_CLIENT_SECRET` (secret marked
   Sensitive). Development keys work only with test companies: add `QUICKBOOKS_SANDBOX=1` until the
   production keys are in.
6. For production keys, open **App Overview > Get production keys** and fill in the **App details** and
   **Compliance** questionnaires. Then swap in the production Client ID and Secret and remove
   `QUICKBOOKS_SANDBOX`.

**Connecting a business:** in the Control Room, open **Connections > QuickBooks Online**, tap
**Connect**, sign in to Intuit as an admin of the company, pick the company and tap **Connect**. Back on
Connections, check that the company name shown is the business.

## Square on our own server (card 242)

A business's own Square account. Square's hosted MCP server reaches everything Square's APIs offer
(payments, refunds, orders, catalog, team) and lets only allow-listed apps sign in, so it can't be held to
a profile. Our own server runs in the app, signed in on Square's own page.

- **Sign-in** (`auth: "square"`): the app's own Square application. `SQUARE_CLIENT_ID` and
  `SQUARE_CLIENT_SECRET` live in Vercel; the secret is never put in the vault, a cookie or the browser.
  Connect asks for exactly `MERCHANT_PROFILE_READ PAYMENTS_READ CUSTOMERS_READ INVOICES_READ INVOICES_WRITE
  ORDERS_WRITE APPOINTMENTS_READ APPOINTMENTS_ALL_READ`, with `session=false` so the person signs in to the account they mean. Square's code flow
  with a secret (no PKCE), so the refresh token lasts; access tokens last 30 days and are renewed a minute
  before they run out. Square's token reply doesn't list scopes, so right after Connect the server reads
  the business (`merchants/me`) and the token's scopes (`oauth2/token/status`): anything missing or more,
  or no refresh token, and the sign-in is revoked at Square and not kept. The business's name is kept on
  the connection's row, so Connections shows which account it is.
- **One sign-in, not two:** Square's revoke ends every sign-in a business gave our app, so a separate
  drafts sign-in couldn't be cancelled on its own. Reads and the draft share one sign-in; the server offers
  the write only on the gateway's `callWriteTool` path, and agents' `callMcpTool` path serves reads only.
- **Profile** `square` (`core/mcp-rules.ts`): five read tools, fixed requests in `core/square-rules.ts`:
  `square_payments` (completed payments over 1 to 90 days, paged up to 1,000: gross, refunds, Square's
  fees, net, by day and by location, average sale; one currency, others counted but not added in),
  `square_locations` (active first, with picks), `square_open_invoices` (unpaid, scheduled and partly paid
  invoices across up to 10 active locations, most overdue first, amount still owed and days late) and
  `square_customers` (most recent, with picks) and `square_appointments` (bookings over the last or next 1
  to 31 days, Square's limit: booked, cancelled and no-shows by day and location, minutes booked and the
  no-show rate; customer ids are never returned, and no names or contacts are read; Square needs both
  appointment scopes for a business to read all its bookings). Every sum is made in code, in minor units.
- **One write** `square_create_invoice_draft`, the gateway action type `square.invoice_draft` (Draft,
  promotable). The target is `customerId@locationId`, both picks. The server re-reads the customer and the
  location (it must be active and take the invoice's currency), makes an order of ad hoc lines (no catalog
  items, so Square adds no tax or discount), checks the order's total is the approved one, then makes an
  invoice on it that Square keeps as a `DRAFT`, and reads it back. Idempotency keys come from the action's
  id, so a retried request never makes a second order or draft. Once the order exists, any failure says
  "Partly made draft" with the order id, so the gateway marks it partly done and never retries. Same guards
  as Stripe's draft: up to 5 plain lines, whole cents, at most $5,000, due in 1 to 90 days, no links. There
  is no publish, cancel, delete, refund, payment or order update call; `check:square` fails on one. The
  owner publishes and sends from Square.
- **Who drafts:** no agent is named in code. An approver gives `square_invoice_draft` on the builder's
  Can do toggles of the agent sheet (granted actions). At most `policies.max_invoice_drafts_per_run` (5) per apply.
- **Files:** `integrations/square-api.ts` is the only file that calls Square for a business, only
  `integrations/square-server.ts` imports it, and only `integrations/mcp.ts` imports the server (lint
  and `check:square`). `Square-Version` pinned; requests never follow redirects; a 401 pauses the sign-in.
  `SQUARE_SANDBOX=1` points the sign-in and the server at Square's sandbox.

**Setting up the Square application (once, for the whole app):**

1. Go to **developer.squareup.com** and sign in with the account that should own the app. Open the
   **Developer Console** and click **+** (or **Create your first application**). Name it "OPERATOR" and
   click **Save**.
2. Open the app. At the top, make sure **Production** is selected (not Sandbox).
3. In the left menu click **OAuth**. In **Redirect URL**, paste
   `https://<Control Room domain>/connections/square/callback` and click **Save**.
4. On the same page, copy the **Application ID**, then click **Show** next to **Application secret** and
   copy it. In Vercel, add them as `SQUARE_CLIENT_ID` and `SQUARE_CLIENT_SECRET` (secret marked
   Sensitive), then redeploy.
5. For a test first: switch the top toggle to **Sandbox**, repeat steps 3 and 4 with the sandbox values,
   and add `SQUARE_SANDBOX=1` in Vercel. Remove it and put the production values back when done.

**Connecting a business:** in the Control Room, open **Connections > Square**, tap **Connect**, sign in
to Square as the business's owner and tap **Allow**. Back on Connections, check that the business name
shown is right.

## GitHub on our own server (engineering isolation slice 1)

Read only, on the business's install of OPERATOR's GitHub App: Connect lists the installs the person can reach
(each held to read only) and cancels the person's token; each call mints a one-hour token narrowed to read and to
the repos the owner turned on, and GitHub's list of what it may do is checked. No write tool, no gateway action
type. Details, and how to make the App for a self-hosted OPERATOR, in `docs/engineering.md`.
