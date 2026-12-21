# Tenancy: one database, many businesses

> **Chains removed (jobs slice 2, part 3c, decided 2026-12-12).** The chains engine is gone: no chain, schedule, event or approval starts an agent any more; agents run only as steps of jobs (`docs/job-maps.md`) or by hand. What follows about chains is history.


Design: OPERATOR architecture https://claude.ai/artifact/8ec8poMoGrDtE3XY1axWrj (approved by the owner,
Nov 17 2026). Build Board: Orders 120 (epic) to 128. This file covers slice 1 (card 121) and grows
with each slice.

OPERATOR will run many businesses on one deployment (Cloud) and one business on a self-hosted box.
A business is an **org** (a row in `orgs`). Every row in every table belongs to exactly one org, and
code can only read or write the rows of the org it is working for.

Words: "org" here means the business that owns the data. It is not the org chart
(`core/org.ts`, departments and seats) or the org switch (`policies.org`, which puts the crew on
duty). Those keep their names; inside one business they still mean what they meant.

Slices: 1 org id on every table, 2 people and roles, 2b the database refuses other orgs' rows, 3 queue and workers,
4 vault keys per org, 5 the business into a template pack, 6 traces and usage, 7 monorepo and
self-host, 8 paid layer (dropped: OPERATOR is free and all AGPL, decided 2026-12-15).

## Slice 1: org id on every table

The business becomes the first org, the **home org**, with a fixed id
(`HOME_ORG_ID` in `core/tenancy.ts`). Nothing changes for the business: every agent, page and approval
works as before.

### Database (`20261202090000_orgs.sql`)

| Change | Detail |
|---|---|
| `orgs` | `id` uuid, `slug` (unique), `name`, `created_at`. RLS on, like every table. One row: the business, the home org. |
| `org_id` on every table | `uuid not null references orgs`, backfilled to the home org, then the default is dropped, so an insert that forgets the org fails instead of landing in the wrong business. Indexed. |
| Keys that were names | Ids that people or code choose (agent ids like `cfo`, department ids, connection ids like `mercury`, custom server ids, policy keys, chain firings, KPI dates, tax years, suppressed emails) become unique per org: the primary key now starts with `org_id`. |
| Unique rules | Per org: one active spec and one approved playbook per agent, one active crew flow, one open action per tool and target, one company seat, one head per department, one seat per agent, a lead's domain, a Mercury transaction, a vendor's Mercury recipient, a plan per department and week, a connector request per service. |
| Links to agents and departments | Every foreign key to `agents` or `departments` now includes `org_id`, so a row can never point at another business's agent or department. "Set null" links clear only the agent or department column, never the org. |
| Left as they are | Links to rows with random uuid ids (runs, actions, approvals, memories) stay single-column; uuids don't collide, and slice 2 adds row-level security on top. Receipt files keep their paths for now; per-org file paths come with slice 4. |

### Code

- **One scoped client.** `db()` (`core/db.ts`) returns the Supabase client wrapped by
  `scopeClient` (`core/tenancy.ts`). For every table it adds `org_id = <current org>` to each
  select, update and delete, sets `org_id` on each inserted or upserted row, and puts `org_id` in
  front of an upsert's conflict columns. It refuses a row or update naming a different org, a
  table that isn't in `TENANT_TABLES`, and `rpc`. `orgs` reads only the current org's row and can't
  be written through it. Call sites didn't change: they already went through `db()`.
- **Current org.** `currentOrgId()` is the org set by `withOrg(id, fn)` for the work inside `fn`
  (async-safe), or the home org when none is set. In slice 1 nothing calls `withOrg` yet, so
  everything runs as the business, exactly as today. Slice 2 sets it from the signed-in member, slice 3
  from each job.
- **Only one place makes a client.** Lint refuses `@supabase/supabase-js` anywhere but
  `core/db.ts`, so nothing can skip the scoping.
- **`npm run check:tenancy`** tests the scoping with a fake client (each verb, refusals, conflict
  columns, `withOrg` nesting), checks that every table created in `supabase/migrations` is in
  `TENANT_TABLES` (or is `orgs`), and fails on any migration after this one that creates a table
  without an `org_id` column.

### Rolling it out

The new code writes `org_id` and the migration makes it required, so they go out together while
the org switch is off: apply the migration, then merge right away. In the minutes between, the old
code still reads fine but its writes fail (no `org_id`), and nothing runs on its own while the org is
off. The migration was run on a fresh Postgres built from every migration in this folder, including
a check that a second org can have its own `cfo` and that a run can't point at another org's agent.

### Rules that apply

Every hard rule in CLAUDE.md is unchanged. New one: every table has `org_id`, and every query goes
through the scoped `db()`.

### Done when

The migration is applied, every table has a non-null `org_id`, `check:tenancy`, `check` and `build`
pass, and the business's dry runs, pages and approvals behave as before.

### Not in this slice

Sign-in per person and row-level security policies (slice 2), passing the org through the queue
(slice 3), vault keys and file paths per org (slice 4), moving the business's coffee code out (slice 5).

## Slice 2: people and roles

The shared password goes. Each person signs in as themselves with a link emailed to them, belongs
to an org as a **member**, and has a role. What they can do follows from the role, checked on the
server for every page and every action. Approvals, cap changes and the org switch record who did
them. Row-level security policies come in slice 2b, so this slice doesn't change how queries run.

### Roles

| Role | Can |
|---|---|
| Viewer | See every page. Change nothing. |
| Approver | Everything a viewer can, plus: approve or reject cards, apply approved actions, react and teach (memory lines), dry runs and previews, chat with Avery, mark a plan job done, and every stop: take an agent off duty, turn the org off, pause a server, add an address that gets no email. |
| Owner | Everything: real runs, schedules and the crew flow, turning the org on, caps, vendors, the builder, Connections, goals, the org chart, proposals, and People. At least one owner always remains. |

`DASHBOARD_CONTROLS` still gates what it gated (real runs, raising budgets and caps, turning the
org on): a role says who may, Controls says whether this deployment allows it at all.

### Sign-in

1. **Sign in** asks for an email. If it belongs to a member, Supabase Auth emails a one-time link;
   the page says "Check your email" either way, so it never tells anyone who is a member.
2. The link opens `/auth/confirm`, a page with one button. The tap checks the one-time code with
   Supabase, finds the member, sets a signed session cookie (30 days, `SESSION_SECRET`, at least 32
   characters) and opens the page they asked for. A button rather than the link itself, so a mail
   scanner that opens links can't use up the code.
3. Every page and action reads the member again from the cookie, so a removed member or a changed
   role takes effect on their next click.

**First owner.** When the org has no members yet, the address in `OPERATOR_OWNER_EMAIL` becomes its
owner on first sign-in. After that, owners add people on Settings > People.

Only invited emails get a link: an auth user is created when a member first signs in, never for an
unknown address. The Supabase client used for sign-in is separate from `db()`, so a sign-in can
never swap the service key for a person's token.

### Code

- `core/roles.ts` (pure): the roles, `atLeast`, the last-owner rule, safe redirects after sign-in.
- `core/members.ts`: the current org's members through `db()`, including the first-owner rule.
- `dashboard/session.ts`: the cookie names a member id, signed with `SESSION_SECRET`.
- `dashboard/data.ts`: `requireSession()` returns the signed-in member (read again every request);
  `asRole("approver" | "owner")` is the first line of every server action and returns a refusal for
  a lower role. The connect and callback routes on Connections check for an owner.
- `core/actor.ts`: `withActor(email, fn)` so memory changes, playbook approvals and Avery's saved
  rules record who did them. Approvals, caps, the org switch, flow versions and vendors take the
  member's email directly.
- `core/db.ts` `authApi()`: Supabase Auth only, a fresh client each call, apart from `db()`.
- `npm run check:roles` tests the rules and the session cookie, and fails if any server action
  doesn't check a role.

### Database (`20261203090000_members.sql`)

`members`: `id`, `org_id`, `email` (lowercase, unique per org), `user_id` (the Supabase Auth user,
unique per org, set on first sign-in), `role` (owner, approver, viewer), `added_by`, `created_at`,
`last_sign_in_at`. A tenant table like every other.

### Setup (the owner, once)

1. Vercel: add `SESSION_SECRET` (`openssl rand -base64 32`) and `OPERATOR_OWNER_EMAIL` (your email).
   Delete `DASHBOARD_PASSWORD`.
2. Supabase, Authentication > URL Configuration: Site URL `https://<your app>`;
   Redirect URLs `https://<your app>/auth/confirm` and
   `https://<project>-*-<team>.vercel.app/auth/confirm` (previews).
3. Supabase needs custom SMTP before its email templates can be edited. Use Resend (already used
   for the brief): a Resend API key with sending access only; Supabase, Authentication > Emails >
   SMTP Settings: host `smtp.resend.com`, port 465, username `resend`, password the key, sender on
   the brief's verified domain.
4. Supabase, Authentication > Emails > Magic Link: the link must carry the one-time code to our
   page: `<a href="{{ .RedirectTo }}&token_hash={{ .TokenHash }}&type=email">Sign in to the Control Room</a>`.

### Rolling it out

Order matters, or nobody can sign in: apply the migration, do the setup above, then merge. The first
sign-in after the deploy makes `OPERATOR_OWNER_EMAIL` the owner. The old password cookie stops
working on deploy (new cookie name and secret). The migration was run on the local Postgres built
from every migration (unique email per org, lowercase only, roles checked, org required).

Sign-in emails go through Resend SMTP; Supabase's own rate limit (Authentication > Rate Limits) still applies.

### Not in this slice

Row-level security policies and reading as the signed-in person (slice 2b), choosing between
several orgs (when a second org exists), SSO (paid layer).

## Slice 2b: the database refuses other orgs' rows

Slice 1 keeps each org to its rows in code (`db()`). This slice adds a second lock in the database:
even a bug in app code can't read or write another business's rows.

### How

- **Policies** (`20261204090000_org_policies.sql`): every tenant table gets `org_rows`, for role
  `authenticated`: a row is visible and writable only when its `org_id` equals the `org_id` claim of
  the request's token (`public.jwt_org_id()`). `orgs` gets `org_self` (read your own row only). A
  token without the claim, such as a person's own Supabase session or the anon key, reaches nothing.
- **Org tokens** (`core/org-token.ts`): for each org, a token (ES256, 1 hour, role
  `authenticated`, `org_id` and `sub` set to the org) signed with our own key, which is imported into
  Supabase as its signing key. A fresh one is made 5 minutes before the old one expires.
- **`db()`**: when `SUPABASE_SIGNING_KEY` and `SUPABASE_PUBLISHABLE_KEY` are set, `from(table)` goes
  through the current org's own client, which sends that org's token. The code's scoping still
  applies on top. Files (storage) and sign-in (`authApi()`) stay on the service role; per-org file
  paths come with slice 4.
- **Off until set.** Without the two settings, tables use the service role exactly as before, so
  merging changes nothing. Settings shows **Database lock: On / Off**.
- **`npm run check:tenancy`** also checks that every tenant table has a policy holding it to
  `jwt_org_id()` (a new table needs one in its own migration), that org tokens verify and carry
  the right claims, and that tables go through the org's client while storage doesn't.

Tested on a local Postgres built from every migration: with org B's token, org A's rows can't be
read, inserted, updated, moved to another org or deleted; no claim or a malformed claim reads
nothing; the home org's token sees exactly its own rows. The live database already grants
`authenticated` the table privileges the policies need.

### Setup (the owner, once)

1. Make the key: in Terminal, `npx supabase gen signing-key --algorithm ES256`. It prints a JSON
   key with a `kid`. Keep it secret.
2. Supabase, Project Settings > JWT Keys: create a standby key by importing that JSON, then
   **Rotate keys** so it becomes the current key. Existing sign-ins keep working.
3. Vercel: add `SUPABASE_SIGNING_KEY` (the whole JSON) and `SUPABASE_PUBLISHABLE_KEY` (Project
   Settings > API Keys, the publishable key). Redeploy.
4. Settings in the Control Room shows **Database lock: On**.

To turn it off, delete the two Vercel settings and redeploy. The policies stay; the service role
ignores them.

### Not in this slice

Reading as the signed-in person (pages use the org token, and the role check in code decides what
a person may do); per-org storage paths (slice 4).

## Slice 3: a job queue, a scheduler and workers

Work that runs on its own (a chain's steps today) is a job: a row in `jobs`, picked up by a worker
request that runs it as the job's org. One scheduler serves every org.

### How

- **Jobs** (`20261205090000_jobs.sql`): `org_id`, `kind` (only `chain_step` so far), `payload`
  (a chain step names a chain and a step of the saved flow, nothing else), `dedupe_key` (one job
  per step of a chain), `run_after` (a step waiting for "not before 6:45" is a job due then),
  `claimed_at`, `done_at` or `failed_at`, `outcome` in words, and the `run_id`. A plain table, not
  pgmq: it carries `org_id` and the `org_rows` policy like every table and runs on any Postgres.
  `chain_waits` is gone (it never had a row).
- **Enqueue** (`core/jobs.ts`, `startStep` in `core/chain.ts`): a chain step is enqueued as the
  current org and, unless it waits for a time, kicked straight away.
- **Kick**: a signed request to `/api/jobs/<id>?org=<org>` (`CRON_SECRET` bearer, plus Vercel's
  `x-vercel-protection-bypass` header when `VERCEL_AUTOMATION_BYPASS_SECRET` is set; see "Vercel
  Authentication" below). It never follows a redirect. It resolves in
  seconds, not when the work ends.
- **Worker** (`app/api/jobs/[id]`): runs as `?org`, so the job is read through `db()` scoped to
  that org and, with the database lock on, with that org's token: a job of another org can't be
  claimed whatever the request says. It claims the job with a conditional update (a job runs once
  however often it is kicked), answers, then runs it after the answer in its own 300 s limit:
  reads the saved flow, checks the chain and the org are on (or the chain was started with Run
  chain), runs the agent through `withRun`, enqueues the next step, and records the outcome.
  Vercel refuses a chain of the app calling itself too deep with 508 Loop Detected (every fetch a function makes
  carries the x-vercel-id of the request that made it), and a long job map run is such a chain. On a 508 the worker
  that kicked runs the job itself, after its own job, in the same request, while it has used under 150 s of its 300 s
  (`runsHere`, `RUN_HERE_MS` in `core/job-rules.ts`; decided 2026-12-17): no new function call and no new service,
  so it costs nothing extra. Otherwise the job waits for the scheduler, and the job page says so under the step
  (`queuedLine`) so the owner doesn't stop a run that is only waiting.
- **Scheduler** (`app/api/dispatch`, Vercel Schedule `dispatch`, every 15 minutes as before (this Vercel plan runs schedules up to 15 minutes late, so it can't be more often; a step that starts now is kicked straight away, so only a step waiting for a time waits on it)): for each org in
  turn (`allOrgIds()` in `core/db.ts`, the only read across orgs: ids only), as that org: starts the
  chains whose time came (`chain_fires`, unchanged), marks failed the jobs claimed more than 6
  minutes ago that never finished (not retried: a run may have half happened), and kicks the jobs
  that are due (a waiting step whose time came, or one whose kick was lost).
- **Shopify app webhooks** (one-click Shopify connect slice 2, `docs/shopify-connect.md`): the one other lookup
  across orgs. `/api/shopify/webhooks` gets one address for every store, so after Shopify's signature checks out it
  asks `org_for_shop(shop)` (`orgForShop` in `core/db.ts`, service role only) which business has that store connected
  through OPERATOR's Shopify app. It returns only an org id, and only when exactly one business does; the work then
  runs as that org through `withOrg`. A privacy job redacts through `shopify_redact()`, always with the org the job
  runs as (`orgId()`), and touches only that org's rows.
  Slice 4: the app's page inside Shopify admin (`/shopify/install` with `embedded=1`) asks the same function, also only
  after Shopify's signature, and shows only whether the store is connected and that business's name, read as that org.
- **Telegram's /stop** (channels, `docs/channels.md`): the bot has one webhook for every business, so `/stop` asks
  `member_for_chat(kind, chat)` (`membersForChat` in `core/db.ts`, service role only), which returns only (org id,
  member id) pairs, and each unlink runs as that org through `withOrg`. Linking needs no lookup: the t.me link carries
  the business's id, and the code is checked as that org.
- **Unchanged**: the Run button and Try still run inline; chains still never turn an agent on; the
  agent route now refuses `trigger=chain`, so steps run only as jobs.
- **`npm run check:jobs`** checks the payload rules (only a chain's own fields survive), the dedupe
  key, that a job is called stale only after the worker's limit, and that the table's kinds match
  the code.

Tested on a local Postgres: a second job with the same key in an org is refused, a bad kind or a
non-object payload is refused, a job is claimed once, and an org's token can't see, claim or update
another org's job.

### Vercel Authentication (card 205, 2026-11-21)

A kick is the app calling itself. With Vercel Authentication on (Deployment Protection, "all except
custom domains") and no custom domain, Vercel answers that call with a redirect to its sign-in page,
the kick refuses the redirect, and the job never starts (logged as `could not be started: fetch
failed: unexpected redirect`). Turn on **Protection Bypass for Automation** in the project's
Deployment Protection settings: Vercel then adds `VERCEL_AUTOMATION_BYPASS_SECRET` to every
deployment, and the kick sends it. Self-hosted, nothing is needed (the variable stays blank).

A waiting job more than 2 hours past its start time (`MISSED_MS`) is marked failed by the scheduler
("Never started"), so a step meant for the morning never runs in the evening after kicks were failing.

### Setup (the owner, once)

Apply `20261205090000_jobs.sql` (Supabase SQL editor) before merging. While the org is off nothing starts on its own, so the
scheduler finds nothing to do.

### Not in this slice

Retries with backoff, a Jobs view in the Control Room, other kinds of job (agent schedules that
aren't chains, inbound email), per-org concurrency limits, and workers outside Vercel functions.

## Slice 4: each org's own vault key

One `MCP_SECRET_KEY` used to seal every sign-in. Now each org has its own data key, so one org's
key opening can't open another org's sign-ins, and an org can be removed cleanly.

### How

- **Data key** (`newDataKey` in `core/vault.ts`): 32 random bytes per org, made the first time the
  org saves a sign-in. Never made from another secret.
- **Kept wrapped** (`20261206090000_org_keys.sql`): `org_keys` holds one row per org with the data
  key wrapped, its short id and which wrapping key wrapped it. The table has `org_id` and the
  `org_rows` policy like every table. The wrapping key never lives in the database.
- **Wrapping key** (`KeyWrapper`): `envWrapper` makes it from `MCP_SECRET_KEY` under its own label,
  so it is never the key a sign-in is sealed with. The interface is async so a cloud KMS key can
  stand in later (ee). The wrapped key is bound to its org: org 2 can't unwrap org 1's.
- **Sign-ins** (`integrations/mcp.ts`): sealed with the org's data key and bound to the org
  (`v3.<key id>.…`, the org id checked by AES-GCM), so a row copied to another org opens for
  nobody. Sign-ins sealed before this slice (`v2`, under `MCP_SECRET_KEY`) still open, and move onto
  the org's key the next time they are read, or all at once with **Re-lock now** on Connections.
  The short-lived sign-in cookie stays on `MCP_SECRET_KEY` (it never reaches the database).
- **Changing `MCP_SECRET_KEY`**: same steps as before (docs/mcp-everywhere.md). The data key is
  rewrapped with the new key when read or on Re-lock; the sign-ins don't need re-sealing.
- **Removing an org**: delete its `org_keys` row and every sign-in it saved is unreadable.
- **`npm run check:mcp`** checks that another org's data key, or the right key used for another
  org, opens nothing; that a wrapped key unwraps only for its org and only with its wrapping key;
  that the plain data key is never stored; and that every place `integrations/mcp.ts` stores a
  sign-in seals it with the org's key.

Tested on a local Postgres: one data key per org, a plain (unwrapped) key is refused, and org 2's
token can't see, change or add org 1's key.

### Setup (the owner, once)

Apply `20261206090000_org_keys.sql` (Supabase SQL editor) before merging. After the deploy, open
Connections and tap **Re-lock now** once: every sign-in moves onto the business's own key. Nothing to
change in Vercel.

### Not in this slice

Rotating an org's data key itself, deleting an org from the Control Room. The cloud key service came
later (next section).

## The key service (vault hardening slice 1, decided 2026-12-21)

`MCP_SECRET_KEY` sat in Vercel's settings next to the database keys, so anyone who could read those
settings could open every saved key. Now, once it is set up, each org's data key is locked by a key in
AWS KMS instead, and only the live production app can unlock it.

### How

- **No AWS secret anywhere.** `integrations/kms.ts` (the only file that calls KMS; only
  `integrations/mcp.ts` reaches it, lint and `check:mcp` enforce both) trades the function's own
  short-lived Vercel OIDC token for one-hour AWS credentials for `AWS_ROLE_ARN`. The role's trust rule
  lets in only this Vercel project's production, and its policy allows only `kms:Encrypt` and
  `kms:Decrypt` on one key.
- **Bound to the org.** Every call names the org as KMS encryption context (`kmsContext` in
  `core/kms-rules.ts`), so AWS refuses to unlock org 1's key for org 2, and AWS's own log (CloudTrail)
  records which org each unlock was for.
- **Wrapper** (`kmsWrapper` in `core/vault.ts`): `org_keys.wrapped` holds `kms1.<KMS ciphertext>` and
  `wrap_key_id` is `kms:<tag>`. The data key and its id don't change, so sign-ins don't need re-sealing.
- **Moving.** When both settings are valid the key service is the current wrapper. A key still locked
  by `MCP_SECRET_KEY` moves the next time it is read, and the scheduler moves each business's key every
  round (`moveOrgKey`), so every key moves within 15 minutes. `org_keys.moved_from` remembers what
  locked it before, so Settings › System can ask for a new `MCP_SECRET_KEY` value.
- **Outages.** If AWS doesn't answer, reading a key throws a plain message ("The key service didn't
  answer…") and nothing is sent; it is never read as "this sign-in can't be opened". A failed move
  leaves the old lock in place.
- **Settings › System** shows the **Key vault** card: Locked by a Vercel setting, Moving, or Locked by
  AWS key service, and a note while the old `MCP_SECRET_KEY` value could still open a moved key.
- `MCP_SECRET_KEY` is still needed: it seals the short-lived sign-in cookie, and it opens keys that
  haven't moved yet.
- **`npm run check:mcp`** tests the settings (an alias ARN, accounts that differ, the region taken
  from the key ARN), a fake key service (only the org's own context unlocks, an outage throws, the
  plain key is never stored) and the wiring.

### Setup (the owner, once, production only)

1. AWS console › KMS › Create key: Symmetric, Encrypt and decrypt, single region, alias
   `operator-vault`. Copy the key's ARN (`arn:aws:kms:…:key/…`, not the alias ARN).
2. AWS console › IAM › Identity providers › Add provider: OpenID Connect, URL
   `https://oidc.vercel.com/<team>`, audience `https://vercel.com/<team>` (Vercel's team issuer).
3. IAM › Roles › Create role › Web identity, that provider and audience. Trust condition:
   `oidc.vercel.com/<team>:sub` equals `owner:<team>:project:<project>:environment:production`.
4. Add an inline policy allowing only `kms:Encrypt` and `kms:Decrypt` on the key's ARN, with
   `kms:EncryptionContext:use` equal to `org-data-key`. Copy the role's ARN.
5. Vercel › the project › Settings › Environment Variables, Production only: `OPERATOR_KMS_KEY_ARN`
   and `AWS_ROLE_ARN`. Redeploy.
6. Settings › System shows Moving, then Locked by AWS key service. Then give `MCP_SECRET_KEY` a new
   value (docs/mcp-everywhere.md, "Changing the key", skipping Re-lock) so an old copy of it opens nothing.

Migration: `20270324090000_org_keys_kms.sql` (`org_keys.wrapped` may start `kms1.`, and
`moved_from`). Until it is applied the key service stays unused: a key it wraps couldn't be saved,
so a move fails and the old lock stays.

## Key use (vault hardening slice 2, decided 2026-12-21)

Settings › System lists, for the last 7 days, each saved key that was opened, how many times, what opened it last and
when. Each connection's Sign-ins tab adds one line: "Opened 14 times today, last by Write product pages".

- **Counted where keys open.** `readSecret` in `integrations/mcp.ts` (every saved key and sign-in) and a Browser
  site's saved sign-in count one use each (`countUse` in `core/vault-uses.ts`): the connection id and what opened it,
  never the key.
- **What opened it** (`core/vault-use-by.ts`): a run (set by `withRun`, named on screen by its agent or job step), an
  approved card (the gateway's `callWriteTool`), a live event (a hook's signature check), the scheduler, or else a
  Control Room page.
- **Kept** in `vault_uses` (`20270325090000_vault_uses.sql`): one row per connection and hour with its count and last
  opener, `org_id` and `org_rows` like every table. Uses wait in memory and are written after the response
  (`after` from `next/server`), adding onto the hour's row with a checked update so two functions never lose each
  other's counts. Best effort: a failed write is logged and never stops a run. The scheduler deletes rows older than 30
  days. AWS's own log (CloudTrail) keeps the detail of each unlock of a business key.
- **`npm run check:vault-uses`** checks the counting, totals and words, that no column could hold a secret, the
  table's tenancy, and that every opener counts.

Until the migration is applied, keys open as before, nothing is kept, and the list says the table is missing.

## Changing a business's key (vault hardening slice 3, decided 2026-12-21)

The Key vault card on Settings › System shows "This business’s key": when it was made and how many saved keys and
sign-ins it locks. An owner's Change key makes a new data key and locks every value again with it; the old key is
destroyed at the end. Connections stay signed in and nothing is sent anywhere.

- **The old key is kept until it's no longer needed.** `changeOrgKey` (`integrations/mcp.ts`) makes a new key, wrapped like
  the current one (the key service when it is on), and moves the current one, still wrapped, into `org_keys.prev_*`
  (`20270326090000_org_keys_change.sql`) with one conditional update, so two taps never start two changes. While
  `prev_*` is set, every instance opens a value with either key; a value sealed with a key an instance hasn't read yet
  makes it read the keys again once.
- **Locked again** (`relockAll`): every `mcp_connections.secret` and `browser_sites.context_sealed` not on the new key is
  opened and sealed with it, each write landing only if the value didn't change meanwhile (a renewal wins; the next pass
  looks again). Each connection logs a "resealed" line. Nothing goes on without the old key in hand.
- **Finished on its own.** The scheduler's round (`finishKeyChange`) carries on a change left half done. Once no value is
  left on the old key and `KEY_SETTLE_MS` (10 minutes, longer than an instance keeps a key in memory) has passed, the
  `prev_*` columns are cleared: the old key is gone. A value the old key itself can't open doesn't hold it back.
- **Owners only**, logged on Audit as `vault_change_key` with counts. The card shows the change's progress ("14 of 25
  locked with the new key") and, that day, "Key changed today. Old key destroyed."
- **`npm run check:key-change`** checks that values open throughout a change and only with the new key after it, when the
  old key may go, the card's words, and the wiring (conditional writes, the scheduler, owner only, the migration).

Until the migration is applied, Change key says it needs it and changes nothing.

When to change it (decided 2026-12-21): once, after the key moves onto the key service and MCP_SECRET_KEY gets a new
value, so a copy of the old Vercel setting opens nothing.

## Slice 8.1: every org signs in as itself

Design: OPERATOR paid layer (ee) https://claude.ai/artifact/SnFw9BuTseFBXToakPsGBU, slice 1 (core,
open source). Until now only the home org could sign in: the Control Room ran every page as the
home org. Now a member of any org signs in to their own org, and a person in several orgs picks one.

### The session names the org

The session cookie (`core/session.ts`) is `v3.<member id>.<org id>.<expiry>`, signed with
`SESSION_SECRET`. A `v2` cookie from before (member id only) still works and means the home org, so
nobody is signed out by the change. Every page and action reads the member again inside the org
the cookie names (`memberFromCookie` runs `memberById` in `withOrg`), so a member removed from that
org is out on their next click.

### A request's org

`orgId()` (`core/tenancy.ts`) is the org the current work is for: the one `withOrg` set; else, in a
Control Room request, the org the session cookie names (`core/request-org.ts`, registered by
`core/db.ts`); else the home org (the scheduler's own calls, scripts, signed-out pages, as before).
It is async because the cookie is read with `cookies()`. There is no synchronous guess any more:
`currentOrgId()` is gone, since outside `withOrg` it would have been the home org for another org's
member. `check:tenancy` fails if one of the files that used it reads the org another way.

`db()` reads the org when `from()` is called. Inside `withOrg` it scopes at once, as before. Inside a
request without one, the query is recorded and scoped when it is awaited, after the org is read
from the cookie, so call sites keep writing `await db().from(...)...`. Work that outlives the
request (a real run started from the Control Room, chains after an approval) captures
`await orgId()` and runs inside `withOrg`, never reading the cookie later.

### Signing in

1. **Email link**, as before, but for a member of any org: `membershipsOf(email)` (`core/db.ts`) is
   the one read across orgs at sign-in, on the service role, and returns only member ids, org ids,
   roles and org names. The page still says "check your email" either way.
2. **Sign in with Google**, when Google is turned on as a provider in the Supabase project
   (the login page asks Supabase's public settings). `/auth/google` sends the person to Google
   through Supabase Auth (PKCE, the verifier in a 10-minute httpOnly cookie);
   `/auth/google/callback` trades the code for the verified address. Google only proves the
   address: who may sign in is still the members list.
3. Both end in `finishSignIn` (`dashboard/signin.ts`): each membership is tied to the person's auth
   user, then one org signs in at once, or several go to `/auth/pick` (a signed 10-minute cookie
   listing the memberships; picking checks the choice is in it). `finishSignIn` takes a verified
   address, so it is deliberately not in a `"use server"` file; `check:roles` checks
   `dashboard/authActions.ts` exports only the four sign-in actions.

The first owner (`OPERATOR_OWNER_EMAIL`) is still made only for the home org, while it has no members.

### Setting up Sign in with Google (once per Supabase project)

In Google Cloud, on the app's OAuth client, add the redirect URI
`https://<project>.supabase.co/auth/v1/callback`. In Supabase, Authentication > Sign In / Providers >
Google: turn it on with that client's id and secret. In Authentication > URL Configuration, add
`https://<your Control Room>/auth/google/callback` to Redirect URLs. Keep "Allow new users to sign up"
off: invited members' auth users are made by the app.

### Switching inside the Control Room (business switcher slice 1)

On a wide screen the business name at the top left opens the **business menu**; on a phone the current business sits
at the top of the menu drawer and opens the same list. It lists every business the signed-in person can open, by name,
the current one checked, and `/auth/pick` shows the same rows (`dashboard/components/businessMenu.tsx`).

- **Who can be switched to** (`core/business-switch-rules.ts`, pure): memberships of the signed-in member's own address
  (`membershipsOf`, still the one read across orgs: ids, roles and names) that are tied to the same auth user, or to
  nobody yet (added after the person signed in). One tied to another auth user is never listed or opened. A session not
  tied to an auth user lists only its own business.
- **Switching** (`switchBusiness`, `dashboard/businessActions.ts`): reads the member first (`asRole`), finds the chosen
  membership among the switchable ones, reads it again inside its org, ties it to the auth user as a sign-in does
  (`recordSignIn`), then issues `op_session` for it and redirects to `/` (a business still setting up goes on to
  `/start`). Anything else leaves the session as it was. No `router.refresh()`.
- The layout reads the list once with the frame (`myBusinesses`, in the layout's one `Promise.all`).

### Making a new business under your sign-in (business switcher slice 2)

An owner (of the business they're in) sees **New business** at the end of the business menu. `/new-business` asks for a
name (`core/new-business-rules.ts`: trimmed, 1 to 120 characters). OPERATOR is free (decided 2026-12-15), so it names no price. Create
(`createBusiness`, `dashboard/businessActions.ts`):

1. `asRole("owner")`, the name, then the limit: at most `NEW_BUSINESS_LIMITS.perPersonPerMonth` (start 3) businesses made
   this way by one address in any 30 days, counted from that address's own memberships (`membershipsOf` returns who
   added each row and when; the owner row of a business made here has `added_by = 'new-business'`).
2. `newOrg`, as for a sign-up code or `npm run org:new`: the signer is the only owner, every agent off duty, every action
   type at Draft, the org switch off, no packs, nothing copied from the current business (each business connects its own
   accounts and Claude key in its own vault).
3. As the new business: its owner email setting (the signer). No plan or trial starts: OPERATOR is free (decided
   2026-12-15).
4. The owner row is tied to the signer's auth user, the session switches to it, and the app opens `/start`.

`/signup` sends someone already signed in to `/new-business` (no sign-up code needed from inside the app).

## Slice 8.1b: each org's own settings

Some settings were one value in Vercel for the whole app, though they belong to a business: where
the brief and alerts are emailed (`BRIEF_TO`), the website (`SITE_URL`), the Shopify store and app
client id (`SHOPIFY_STORE_DOMAIN`, `SHOPIFY_CLIENT_ID`), the Mercury cash accounts
(`MERCURY_ACCOUNT_IDS`) and the Notion pages reports go under (`NOTION_BRIEF_PARENT_ID`,
`NOTION_BRIEFS_DB_ID`, `NOTION_LEADS_PARENT_ID`, `NOTION_BOOKS_PARENT_ID`). Each org now keeps
its own on **Settings > Where things go** (owners only), stored as the `business_settings` row in
`policies`, so no migration.

- `core/settings-rules.ts` (pure) reads and checks them: an https website, a `.myshopify.com`
  store, Mercury account ids or "all", Notion ids or links (Notion's own links only).
- **The owner email is always one of the org's owners' sign-in addresses**, picked from a list.
  The brief and alerts can never be pointed at someone who couldn't sign in as an owner.
  `integrations/email.ts` still has no recipient argument; it reads the current org's owner email.
- `core/settings.ts` gives the current org's settings. **The Vercel values count only for the
  home org**, as its starting values where it saved none, and never for another org. Code reads
  these settings only through `settings()`; `check:settings` fails on any other file reading
  them from the environment.
- **Alerts for every org.** The scheduler emails each org's alerts to its own owner email; an org
  without one sees them on Status only.

App infrastructure stays in Vercel: Supabase, Claude, Resend and its sender (`BRIEF_FROM`), the
vault key, the app's Google OAuth client, `SHOPIFY_API_VERSION`. The Build Board's
`NOTION_BUILD_BOARD_DB_ID` stays app-wide too.

## Slice 8.1c: each org's own Claude key

Every model call used the app's one `ANTHROPIC_API_KEY`, so every org's agents would have billed
to whoever runs the deployment. Now an owner pastes the business's own Claude API key on
**Connections > Claude API**. It is checked with Anthropic (a read of the model list, no redirects),
sealed in the vault with the org's data key on its own connection row (`anthropic_key`), and
never shown, logged or put in a prompt.

`claude()` (`integrations/anthropic.ts`) is async: it uses the org's own key when there is one;
without one, **only the home org** falls back to the app's key, and any other org's run stops with
a note to paste a key. OPERATOR has no key of its own to lend (decided 2026-12-15). Only `integrations/anthropic.ts` opens the key (`check:mcp`).

## Card 135: no home business

The first org was special in seven places. Each is replaced by something that works the same for
every business, so the first business (and the one this deployment was built for) is an ordinary
customer.

| Before | After |
| --- | --- |
| Settings fell back to `BRIEF_TO`, `SITE_URL`, `SHOPIFY_STORE_DOMAIN`, `SHOPIFY_CLIENT_ID`, `MERCURY_ACCOUNT_IDS` and the `NOTION_*` page ids for the first org (slice 8.1b). | Every business uses only what it saved on Settings. Those settings are gone from `core/env.ts` and `.env.example`; `check:settings` fails if one comes back. Lead and books run pages still fall back to the briefs page, for every business. |
| The first org's runs fell back to the app's `ANTHROPIC_API_KEY` (slice 8.1c). | Every business uses its own key from the vault, or the run is refused with the same note. The app has no Claude key; the managed credits once planned were dropped (decided 2026-12-15). |
| The first org was never billed, by a line in the old plan code. | OPERATOR charges nobody (decided 2026-12-15): the plan table and billing are gone. |
| The first org's owners made sign-up codes. | The admin business makes them: `OPERATOR_ADMIN_ORG_ID` (`core/admin-org.ts`). Unset, sign-up is closed. |
| A `v2` cookie (slice 8.1) meant the first org. | `v2` cookies are refused; people sign in again. |
| Work with no business named (a script, a call with the cron secret, a signed-out page) ran as the first org. | It is refused: `orgId()` throws `NO_ORG`, and a query outside `withOrg` with nobody signed in never reaches the database. `/api/agents/<id>` and `/api/health` take `?org=<org id>`. Checks run as `TEST_ORG` (`scripts/lib/test-org.ts`). |

`HOME_ORG_ID` is now only the fresh install's first business: the baseline makes its row, and while
an address belongs to no business, `OPERATOR_OWNER_EMAIL` becomes its first owner
(`dashboard/signin.ts`). `check:tenancy` fails on any other use.

## The shared brain: counts across businesses

The one read across orgs beyond their ids (card 231, `docs/shared-brain.md`). Each business keeps its own
snapshot in `brain_snapshots` (only values from lists and counts, checked in code and by the table), written
through `db()` like any row. `brain_patterns()` counts across those rows and returns a total only when at
least 5 businesses that allow it share a pattern, never a row or an org id. Only the service role may run
it, through `brainPatterns()` in `core/db.ts`, which only `core/shared-brain.ts` calls
(`check:brain`).


## Removing a business (decided 2026-12-16)

An owner of the admin business (`OPERATOR_ADMIN_ORG_ID`, `core/admin-org.ts`) can remove another business with all
its data. Before this, the only way was a hand-written SQL script, table by table.

- **Where**: Settings > Businesses, shown only to owners of the admin business. It lists every business through one
  service-role function, `admin_businesses(email)`: id, name, when it was made, how many people, last active (latest
  sign-in or run), the first owner's sign-in address and whether you're a member; nothing else from any business. Remove
  opens `/settings/businesses/<id>`: what goes, as counts per table from `business_size(org)` worked out in code, and a
  box where the exact name must be typed before Remove business turns on.
- **Who**: only an owner of the admin business, never the admin business itself, and only after typing the business's
  exact name (`core/remove-business-rules.ts`). The name is read from the business's own row on the server.
- **Files first**: `business_files(org)` lists the stored files that belong to it: every object whose name starts with
  its id, and every object a `path` or `*_path` column on its rows names (receipts, chain images). Code removes them
  through the storage API, since Supabase doesn't let SQL delete storage objects.
- **Then rows, in one transaction**: `remove_business(org, name)` deletes its rows in every table that has an
  `org_id` column, found from the database's own catalog, so a table added later needs no change here. Rows that point
  at each other go in passes; anything left rolls the whole thing back. It refuses a wrong name or files still stored.
  A sign-up code in another business that this one used keeps its row, without the link. The orgs row goes last.
- **Then one line on the admin business's Audit log** (`remove_business`): the name, id and counts worked out in code.
- Both functions run on the service role only; only `core/db.ts` calls them and only `core/remove-business.ts` calls
  those (`check:remove-business`, which also fails on a new storage bucket until `business_files` is checked for it).
- Its people are signed out on their next click (their member row is gone); a sign-in address that belongs to another
  business still opens that one. Its sealed keys go with its rows, so nothing of it can be opened again.
- Nothing outside OPERATOR is touched: apps it connected (a Shopify store, a Google sign-in, a Claude routine) aren't
  disconnected there. A later webhook for its store finds no business and is dropped.
