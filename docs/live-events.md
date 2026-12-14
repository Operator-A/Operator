# Live events

> **Chains removed (jobs slice 2, part 3c, decided 2026-12-12).** The chains engine is gone: no chain, schedule, event or approval starts an agent any more; agents run only as steps of jobs (`docs/job-maps.md`) or by hand. What follows about chains is history.


A service tells OPERATOR the moment something happens, and a chain on the Crew canvas starts within
seconds instead of at its next scheduled time (the scheduler runs every 15 minutes). Slice 1, decided
2026-11-23. Slice 2 (agents that run in Claude, fired through a routine's API trigger) builds on it.

## Events in slice 1

| Event | Service's name | Fields kept |
| --- | --- | --- |
| Shopify: new order | `orders/create` | order id and name, total, currency, item and line counts, customer id, the order note (cut, untrusted), test flag |
| Stripe: invoice paid | `invoice.paid` | invoice id and number, amount paid, currency, customer id, line count, the description (cut, untrusted), test mode |

Anything else a service sends is answered 200 and not kept. Email addresses, phone numbers, names and
street addresses are never kept.

## How an event travels

1. **Hook address.** Connections > Live events: the owner pastes the service's signing secret, and
   OPERATOR makes the business's address, `/api/hooks/<source>/<org id>/<hook id>`. The hook id is 192
   random bits kept in plain settings on the `<source>_events` connection row; the secret is sealed in the
   vault on the same row. The owner adds the address in the service (steps on the card).
2. **Check.** `app/api/hooks/[source]/[org]/[hook]/route.ts` runs as the org in the address (`withOrg`), so
   nothing reads across businesses. `checkHook` (integrations/mcp.ts) compares the hook id and checks the
   signature (`core/event-signature.ts`: Shopify's base64 HMAC of the body; Stripe's `t=…,v1=…` with a
   5-minute clock, so a replay is refused). Bad: 400 or 404, nothing kept. Bodies over 256 KB: 413.
3. **Keep.** The reader (`core/event-rules.ts` `readEvent`) keeps the named fields; the row goes in
   `inbound_events`, unique per service event id, so a retry is a duplicate. Rows are kept 30 days
   (the scheduler prunes them).
4. **Answer, then match.** The service gets 200 at once; after the answer, `core/events.ts` starts every
   chain that is on and starts on this event (with an optional minimum total, compared in code). Each start
   is a job (`startStep`), so the run goes through `withRun` (on duty, daily budget, plan) like any other.
5. **First step reads the event.** The chain's first step gets the event as a hand-off: a line written in
   code from the named fields, and its numbers, marked as data, never instructions. Later steps read the
   step before, as today.

## Caps and org off

- A chain starts on events at most 10 times an hour and 50 a day (`EVENT_CAPS`, decided 2026-11-23),
  counted from its `chain_fires` rows. Past that the event is held (`inbound_events.held`), and the
  scheduler starts one catch-up run for the chain when it has room, handed the newest held event and how
  many more came in.
- While the org is off, events are still checked and kept, marked "Would have started …", and nothing runs.
- Status shows the last 20 events and what each did.

## Vercel

The hook route is a public address: on a deployment behind Vercel Authentication, the services can't reach
it until the production domain is reachable without it (the same as `/api/mcp`).

## Tests

`npm run check:events`: readers (named fields only, no addresses), signatures (tampered body, wrong
secret, Stripe replay), signing secret shapes, starts and caps, the flow's event start, the job payload,
and source rules (signature before reading, chains start after the answer, no cross-business read).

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

Both can start a chain like the slice 1 events, with an optional minimum ("Refund at least", "Amount due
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
