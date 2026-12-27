# Live events

A tool tells OPERATOR the moment something happens, and a job whose map the owner saved with that event as one of its
starts begins within seconds (job starts slice 1, decided 2026-12-19; spec "OPERATOR: Start jobs from events and other
apps"). Events were kept since slice 1 (2026-11-23), but from chains' removal (jobs slice 2, 2026-12-12) until job starts
slice 1 they started nothing.

A job may also start **from another app** (job starts slice 2, decided 2026-12-19): a start link with the job's own token,
for Zapier, Make, n8n or the owner's own code. See "Start link" below.

## Events

| Event | Service's name | Fields kept |
| --- | --- | --- |
| Shopify: new order | `orders/create` | order id and name, total, currency, item and line counts, customer id, the order note (cut, untrusted), test flag |
| Shopify: refund | `refunds/create` | refund and order ids, amount refunded (summed in code), currency, items back, the note (cut, untrusted), test flag |
| Stripe: invoice paid | `invoice.paid` | invoice id and number, amount paid, currency, customer id, line count, the description (cut, untrusted), test mode |
| Stripe: invoice payment failed | `invoice.payment_failed` | invoice id and number, amount due, currency, customer id, tries, the description (cut, untrusted), test mode |
| Shopify: order paid (slice 3) | `orders/paid` | as a new order |
| Shopify: order fulfilled (slice 3) | `orders/fulfilled` | as a new order |
| Mercury: new transaction (slice 3) | `transaction.created` (delivered as `resourceType: transaction`, `operationType: create`) | transaction id, amount (positive) and money in or out, status, kind, the counterparty's name as Mercury shows it (cut, untrusted) |
| WooCommerce: new order (slice 3) | `order.created` | order id and number, total, currency, customer id, status, item and line counts, the customer's note (cut, untrusted) |

Anything else a service sends is answered 200 and not kept. Email addresses, phone numbers, names and
street addresses are never kept.

## How an event travels

1. **Hook address.** Connections > Live events: the owner pastes the service's signing secret, and
   OPERATOR makes the business's address, `/api/hooks/<source>/<org id>/<hook id>`. The hook id is 192
   random bits kept in plain settings on the `<source>_events` connection row; the secret is sealed in the
   vault on the same row. The owner adds the address in the service (steps on the page).
2. **Check.** `app/api/hooks/[source]/[org]/[hook]/route.ts` runs as the org in the address (`withOrg`), so
   nothing reads across businesses. `checkHook` (integrations/mcp.ts) compares the hook id and checks the
   signature (`core/event-signature.ts`: Shopify's base64 HMAC of the body; Stripe's `t=…,v1=…` with a
   5-minute clock, so a replay is refused). Bad: 400 or 404, nothing kept. Bodies over 256 KB: 413.
3. **Keep.** The reader (`core/event-rules.ts` `readEvent`) keeps the named fields; the row goes in
   `inbound_events`, unique per service event id, so a retry is a duplicate. Rows are kept 30 days
   (the scheduler prunes them).
4. **Answer, then start.** The service gets 200 at once; after the answer, `startJobsForEvent`
   (`dashboard/job-starts.ts`) finds the ready jobs whose saved start names this event (`job_maps.start.on`, read
   from the saved map, never the event) and, for each, in this order:
   - **Match** in code (`matchStart`, `core/job-start-rules.ts`): the event's amount at least the job's "Only when …
     at least" (none: every one). Under it: Skipped.
   - **Business on.** Off: kept and marked "Would have started …"; nothing runs.
   - **Caps** (`START_CAPS`): at most 10 starts from events an hour and 50 a day per job, counted from the job's runs
     with `start_event`. Past that: Skipped, with why.
   - **Already running** (a real run of the job is going): the job's saved choice. Wait in line puts it in
     `job_start_queue` (at most 20 per job, one row per job and event); Skip it marks it Skipped.
   - **Start**: `startRun` as `event`, the same preflight as Start; a real run, with `start_event` and `start_label`
     (code's line, "Shopify: new order #1042 · $186.00") on the run. A start preflight stops is noted on the job's page
     with its first fix.
   The event's row gets one outcome line per job ("Started “Tag big orders”. Skipped “…”: under $150.00").
5. **The steps read the event.** Every model and tool step of the run gets `startedNote`: code's words with the event's
   named fields (ids, numbers, test flag, the note marked untrusted) fenced as `<tool_data tool="start" trusted="no">`.
   Steps look the thing up with their own read tools by its id. The fields are read from the kept row, so the Shopify
   privacy redaction of `inbound_events` covers them, and they're gone after 30 days.
6. **The line moves.** When a job's run ends, the worker (after each `jobmap_step`) and the scheduler start the oldest
   waiting start of each job that is no longer running (`drainStartLines`), within the caps, only while the business is
   on; its event's line changes from "Waiting in line" to what happened. An approver may Clear a job's line from its
   Runs box; each cleared event reads Skipped.

An event never picks a step, recipient, URL, product or category, and every action a step proposes waits at its own
level at the gateway, as in any run.

## Where the owner sees it

- **Edit map > When it starts** (`StartPicker`): By hand (always), On a schedule, When something happens (one event,
  each showing Listening or Set up first, the optional least amount, and what the steps get), and If it's already
  running (Wait in line or Skip it). Saving the map turns them on. Drafts, library and community jobs start by hand.
- **A run's feed**: the first line says it started from an event, with a "What started this run" card (code's rows, the
  note as the sender's words). The Runs box shows each run's start line and the starts waiting in line, with Clear.
- **Connections > Live events**: each tool Listening or Off with its setup, the jobs that start on their own with their
  starts in the last day, and the last 20 events with what each did.

## Database (`20270320090000_job_event_starts.sql`, additive)

`job_map_runs.start_event` (the kept event, set null when it is pruned) and `start_label`; `job_start_queue` (org_id,
job, event, unique per job and event, `org_rows` policy, in `TENANT_TABLES`). Until it is applied, events are kept as
before and each one's outcome says the migration is needed. `inbound_events.held` and the `chain_fires` table are no
longer read; dropping them is a separate, destructive change.

## Vercel

The hook route is a public address: on a deployment behind Vercel Authentication, the services can't reach
it until the production domain is reachable without it (the same as `/api/mcp`).

## Tests

`npm run check:events`: readers (named fields only, no addresses), signatures (tampered body, wrong
secret, Stripe replay), signing secret shapes, and source rules (signature before reading, jobs start after the answer,
no cross-business read). `npm run check:job-starts`: reading a saved start, matching and the least amount, caps, the
start line and fact rows (no email or address), the steps' fenced note, outcome words, and the wiring (hook route,
scheduler, worker, `job_start_queue` in `TENANT_TABLES`, `startRun` through preflight, approver-only Clear).

## Slice 2: agents that run in Claude

Decided 2026-11-23: when Claude drafts an agent through OPERATOR's own MCP server and the agent needs a
connector OPERATOR doesn't have but the owner's Claude account does, OPERATOR still gets the agent: a linked
agent that shows on its department page and sheet with "Runs in Claude", whose runs happen in one of the
owner's Claude routines and link to the Claude session. It can also be run by hand from OPERATOR.

### Claude tasks (decided 2026-12-14; replaces linked agents)

Agents are gone, so a routine is no longer an agent's way of running. Claude calls routines "scheduled tasks" now
(claude.ai/code/routines). In OPERATOR a **Claude task** is one of the owner's scheduled tasks that a job step may start
(the step itself comes in the next slice). Connections has two tabs, Tools and Claude tasks
(`/connections/claude-tasks`, `dashboard/components/claudeTasks.tsx`).

- **Adding one** (owner only, `addTask`): a name, the task's Fire URL (or its `trig_` id, read by `readRoutine`, which
  takes only an `https://api.anthropic.com/v1/claude_code/routines/<id>/fire` address) and its API token
  (`sk-ant-oat01-…`). In Claude: open the task, Edit, Trigger row +, API, copy the Fire URL, Generate token (shown
  once). The page also shows the line to paste into the task's instructions (`TASK_LINE`): Claude wraps what OPERATOR
  sends in a `<routine-fire-payload>` block as untrusted, and only acts on it when the task's own instructions say so.
- **What it is in code** (`core/claude-tasks.ts`): a hidden `agents` row (`ct_…`, `runs_on = 'claude'`, `shown =
  false`, no tools), so every start still goes through `withRun` (run log, daily budget, caps), and its token on its own
  vault row (`routineVaultId`), opened only by `integrations/mcp.ts` (`saveRoutine`, `fireRoutine`). The routines old
  agents linked keep their rows and are listed as tasks. At most `TASK_CAPS.perBusiness` (20) tasks.
- **Edit** (owner only): rename (`renameTask`), a new Fire URL and token (`newTaskToken`, which also lifts a pause), or
  Forget (`forgetTask`: the token is deleted and the row goes back to `runs_on = 'operator'`, off).
- A Claude task never goes on duty and never runs as an agent run of its own: `setEnabled` refuses it and `runBuilt`
  skips it. The agent runs-on picker (`setRunsOn`, `dashboard/runs-on-rules.ts`), `markLinked`, `moveIntoOperator` and
  `linkedOnDutyProblem` are removed.

### A start (how fires work; a job step uses this from the next slice)

1. checks OPERATOR's caps: at most 25 fires an hour per linked agent and 90 per business (`ROUTINE_CAPS`,
   under Anthropic's 30 per routine and 100 per account);
2. writes the note in code (`fireNote`): the agent, the run id and its link, what started it, the job as
   saved, and the step before's or the event's facts, marked as data;
3. fires the routine (`integrations/claude-routine.ts`, the only file that calls the endpoint, reached only
   through `integrations/mcp.ts` `fireRoutine`). No redirect is followed. There is no idempotency key, so only
   a 429 with a short Retry-After and a 503 are retried, once; a 500 or a timeout is "may have started" and
   never retried. A 401 or 403 pauses the routine until a new token is pasted;
4. saves the session on the run (`agent_runs.claude_session`), so the run row and the sheet's Runs tab link
   to it ("Open in Claude").

The session posts its result with `finish_run` on OPERATOR's MCP server: once per run, within 24 hours, only
on a run that started a session. The result is saved as the run's summary, labelled as the session's words.
Its optional `numbers` (up to 12 named numbers, read in code) join the run's metrics, labelled as the session's.
Its optional `artifacts` (Claude task artifacts slice 1, decided 2026-12-24): up to 3 Claude artifacts the session
published, each `{link, title, note}`. Only a claude.ai artifact link is taken (`/artifact/`, `/public/artifacts/` or
`/code/artifact/`), and only its id is kept in `claude_session.artifacts`; code builds the link again
(`core/claude-artifact-rules.ts`), so nothing else rides along. A bad link drops that artifact, named in the answer, and
the rest saves. Title and line are the session's words, with links, email addresses and phone numbers taken out. The run
feed, a job's Steps tab and the run page show them as Made in Claude cards with Open in Claude; `get_run` lists them.
The run's Recap has a Made in Claude block and its Feed card a chip that opens it (slice 2, `docs/run-recaps.md`).
OPERATOR can't read a private artifact, so a card has no preview. The next step gets the result's words, never the
artifact, and the gateway and integrations never read it. The fire note asks for one only when the session made
something to look at.
Anything outward the session wants goes through `propose`, so a person decides it in OPERATOR. What the
session does with its own Claude connectors is outside OPERATOR's gateway; the sheet says so.

### Database (`20270106090000_claude_agents.sql`)

`agents.runs_on` (`operator` or `claude`), `agents.claude_tools` (no longer written or read; always empty), `agent_runs.claude_session` (the
session id and link, when it was fired, and once finished, its status and result).

### Tests

`npm run check:claude-agents`: routine id and token shapes, the vault row id, caps, retry
rules, the session link (claude.ai only), the note (hand-off marked as data, cut), finish_run's input and
once-only rule, and source rules (one file fires, only `integrations/mcp.ts` reaches it, no redirect, a
refused token pauses, the caps are checked before every fire). `check:operator-mcp` covers `finish_run` and
`runs_on`; `check:on-duty` that a Claude task never goes on duty. Claude tasks: `readRoutine` (Fire URL or id, off-host refused), token shape, names, `taskLine`, owner-only actions.

### Rolling it out

Apply the migration, then merge. Nothing changes for existing agents (they all run in OPERATOR). The first
linked agent needs its routine made on claude.ai, as above.

## Slice 3: more events

Two more events on the sources slice 1 already checks, so nothing new about signatures or the vault:

- **Shopify: refund** (`refunds/create`). Kept: the refund and order ids, the amount refunded (summed in code,
  in cents, from the refund's successful refund transactions), how many items came back, and the refund's
  note as untrusted text. The owner adds a second Shopify webhook (Refund create) to the same address.
- **Stripe: invoice payment failed** (`invoice.payment_failed`). Kept: the invoice, its number and customer
  ids, the amount still due and how many tries Stripe has made. The owner adds the event to the same Stripe
  destination.

Both could start a chain like the slice 1 events (now a job, job starts slice 1), with an optional minimum ("Refund at least", "Amount due
at least"), under the same caps. The agent sheet's trigger picker now points to Crew > Schedule for live
event starts instead of saying Soon.

Not in this slice, and why:

- **Klaviyo signup.** A flow's webhook action can carry a secret header, but it isn't signed, offers no
  documented profile id or per-send id to tell Klaviyo's retries apart (it retries up to 17 times in a day),
  and the profile's own fields are the only data. Klaviyo's system webhooks are signed
  (`Klaviyo-Signature`) and have a subscribed-to-email topic, but need its Advanced KDP add-on. Which way to
  go is the owner's call.
- **New Gmail.** Google's push goes through Pub/Sub in OPERATOR's own Google Cloud project, which needs a
  topic, a push subscription and a weekly watch renewal set up there first.

## Start link (job starts slice 2)

A job whose saved map has **From another app** on (`job_maps.start.link`, only the owner's save) has a start address,
`POST /api/start/<org id>/<job id>/<start id>`, and its own token, sent as `Authorization: Bearer op_start_…`.

- **Token.** Made by the owner on Edit map (Make a token, `makeStartToken`, logged on Audit): 192 random bits, shown
  once. Only its SHA-256 hash is kept, in `job_start_tokens` (one row per job, `core/start-link.ts`). A new token replaces
  the hash and keeps the address; turning From another app off and saving forgets the row.
- **Check.** `app/api/start/[org]/[job]/[start]/route.ts` runs as the org in the address (`withOrg`). The token is checked
  (constant-time compare of the hashes, and the start id) before the body is read: a missing or wrong one gets 401 and
  nothing is kept. A job that isn't ready or doesn't have the link on: 404.
- **Read.** `readRequest` (`core/start-link-rules.ts`): a JSON object, at most 16 KB, all optional: `note` (text, cut to
  2,000 characters) and `facts` (at most 12 names of lower case letters, digits and `_`, each a number, text cut to 200
  characters, or true/false). Anything else is left out and listed in the answer (`left_out`). It never names a step,
  recipient, URL, product or category.
- **Keep.** The request goes in `inbound_events` with source `api` (30 days, on Live events as "From another app"). An
  `Idempotency-Key` header (8 to 64 characters) makes a retry a duplicate (`200 {"duplicate":true}`).
- **Start.** `startFromRequest` (`dashboard/job-starts.ts`): business on, the same `START_CAPS` as events (counted
  together, real runs only), wait in line or skip, then `startRun` and its preflight. Every step is told what it sent,
  fenced as data (`startedNote`): the note and texts as the sender's words.
- **Answers.** 202 `{"started":true,"run":"<run link>"}`; 202 `{"waiting":true}` in line; 409 business off or skipped
  while running; 429 at a cap or a full line; 422 preflight stopped it (with `problems`); 400 a body it can't read.
- **Send a test** (Edit map, approver): keeps the sample request (`SAMPLE_BODY`, marked test) and starts a **practice
  run**, which delivers nothing and doesn't count toward the caps. A request from outside never starts a test.

Migration `20270321090000_job_start_tokens.sql` (additive): `job_start_tokens`, and `inbound_events.source` may be `api`.

## More events (job starts slice 3)

Read from each service's current webhook docs (2026-12-19):

- **Shopify through OPERATOR's Shopify app.** A store connected through the app needs no pasted secret: the app's own
  webhooks (`/api/shopify/webhooks`, signed with the app's secret) carry `orders/create`, `orders/paid`,
  `orders/fulfilled` and `refunds/create`. `org_for_shop` names the business; the event is read by the same reader,
  kept in the same log and starts the same jobs. The topics must be on the app's version (Dev Dashboard, Webhooks), and
  order topics carry protected customer data, so Shopify must have granted the app that access (Partner Dashboard, API
  access, Protected customer data). A store connected by key keeps the paste-a-secret path.
- **Mercury.** Mercury has no settings page for webhooks: an endpoint is made only with its API
  (`POST https://api.mercury.com/api/v1/webhooks`), and the signing secret comes back once, in that answer. Live events
  makes the hook address first (Make the hook address) and shows the command with it filled in; the owner runs it with
  their own Mercury token (a write token needs their IP on Mercury's list) and pastes back the secret, so OPERATOR never
  holds a Mercury token that can change settings. `Mercury-Signature: t=…,v1=…`, the hex HMAC-SHA256 of `t.body`, five
  minutes (`mercurySigned`). Mercury sends at least once; the event's own `id` makes a retry a duplicate.
- **WooCommerce.** WooCommerce > Settings > Advanced > Webhooks, topic Order created. `X-WC-Webhook-Signature` is the
  base64 HMAC-SHA256 of the body under the webhook's Secret (`wooSigned`). Saving the webhook sends an unsigned
  `webhook_id=<n>` ping that must get a 2xx: it is answered and nothing is read or kept. WooCommerce never retries and
  each delivery id is new, so the order id names the event (one start per new order); it turns a webhook off after 5
  failures in a row.
- **Make the hook address** (`makeHookAddress`, owner): Stripe, Mercury and WooCommerce ask for the address before they
  give the secret, so the address can be made first; every event to it is refused until the secret is saved.

Migration `20270322090000_more_event_sources.sql` (additive): `inbound_events.source` may also be `mercury` or
`woocommerce`.
