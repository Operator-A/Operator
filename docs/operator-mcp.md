# OPERATOR's own MCP server: Claude as a front door

> **Skills removed (simpler menu slice 2, decided 2026-12-22).** The Skills page, a run's skills list and `skill_read`,
> skill suggestions from `finish_run` and `draft_skill`, `list_skills` and `get_skill`, built-in and community skills are
> gone. Their tables stay until the owner drops them. What follows about skills is history.

> **Agent tools removed (jobs slice 2, part 3e, decided 2026-12-13).** `create_agent`, `update_agent` and `try_agent`, the
> try code (`core/agent-try.ts`) and the Move an agent from a Claude project guide on Settings > Connected apps are gone:
> jobs are made in OPERATOR's job editor, and each step's hidden doer comes from saving the job. The draft tools left are
> `propose`, `draft_handbook` (and its old name `draft_brand`) and `draft_skill`; `finish_run` stays for agents that run in
> Claude. What follows about the agent tools is history.
>
> **Proposals and agent reads removed (part 3f, decided 2026-12-13).** `propose`, `list_agents`, `get_agent` and
> `get_company` are gone too: the draft tools are `draft_handbook` (and `draft_brand`) and `draft_skill`, and the reads
> are runs, what waits, the Ops check, tools, models, the handbook, skills and reports. What follows about them is history.

> **Chains removed (jobs slice 2, part 3c, decided 2026-12-12).** The chains engine is gone: no chain, schedule, event or approval starts an agent any more; agents run only as steps of jobs (`docs/job-maps.md`) or by hand. What follows about chains is history.


> **Problems feed (decided 2026-12-16).** `list_problems` is a read tool for owners only: everything that stopped work
> in the business over the last days, grouped by cause with a priority worked out in code. See `docs/problems.md`.

Spec (approved Nov 23 2026): "Operator MCP for Claude: spec" (Claude Doc), Build Board card 310. This
file covers all three slices.

A member adds OPERATOR to Claude as a custom connector. Claude can then read the company (departments,
agents, runs, what is waiting) and, from slice 2, draft agents. OPERATOR stays the place agents run and
the place people decide.

## The rule: OPERATOR is the source of truth

- An agent lives in OPERATOR. Nothing is synced, and Claude keeps no copy.
- Reads come from OPERATOR on every call. Writes (slice 2) go one way, as off-duty drafts or proposals,
  through the builder's and proposals' own code, and carry the version they were based on.
- Approving or rejecting cards, Go live, the org switch, granting custom tools, raising caps or budgets,
  vendors, Connections and People are never tools. A tool call written by a model is not a person's tap.
- Actions and when an agent starts may be put into a **draft** by
  `update_agent` (decided 2026-11-23). They change nothing until the owner's Go live, after a clean try, on a
  confirm that lists each one. See "Slice 4: actions and starts in a draft" below.

## Slices

1. **Connect and read** (done): `/api/mcp`, OPERATOR's own OAuth sign-in and consent page,
   `mcp_grants`, Settings > Connected apps, seven read tools.
2. **Draft writes** (done, below): `create_agent` and `update_agent` land as off-duty drafts (decided Nov 23 2026),
   `propose` files a proposal from Claude. Owner only.
3. **Try it and the move** (done, below): `try_agent` dry runs through `withRun`, and a guide for moving an agent that
   was set up in a Claude project into OPERATOR.
4. **Actions and starts in a draft** (built, below): `update_agent` puts actions and when the agent starts into a
   draft that applies only at the owner's Go live.
5. **Chains** (card 435, built): `list_chains` and `get_chain_run` read chains; `draft_chain` drafts a new or changed
   chain that the owner uses or discards on the Chains tab. All three were removed with chains (jobs slice 2).

## Slice 1: connect and read

### How a person connects

1. Setup's Your AI step and Settings > Connected apps show the address, `https://<this OPERATOR>/api/mcp`, with
   click-by-click steps for Claude and ChatGPT (`core/ai-connect-rules.ts`, decided 2026-12-06).
2. In Claude: Settings, Connectors, Add custom connector, paste the address. In ChatGPT (Business, Enterprise or Edu,
   on the web): Plugins, plus, Add custom MCP server, paste the address, OAuth. Both register through
   `/api/oauth/register` as public clients with PKCE.
3. Claude finds the sign-in (below), registers itself, and opens `/oauth/authorize`. Signed out, the
   proxy sends the person to sign in first and back after.
4. The consent page names the app, the business, the person and their role, lists what the app can
   read and what it can never do. Allow returns to Claude with a five-minute sign-in code.
5. Claude trades the code (with its PKCE verifier) for a one-hour access token and a refresh token, and
   calls the tools. Every chat, session and routine of the person shares this one connection, each
   renewing on its own: a renewal gives that session its own access token and never signs another out.

### Sign-in (OAuth 2.1)

| Piece | Where | What it does |
|---|---|---|
| Resource metadata (RFC 9728) | `/.well-known/oauth-protected-resource[/api/mcp]`, rewritten to `/api/oauth/meta/resource` | Names the server and its sign-in. |
| Sign-in metadata (RFC 8414) | `/.well-known/oauth-authorization-server`, rewritten to `/api/oauth/meta/server` | Endpoints, S256 only, public clients only. |
| Registration (RFC 7591) | `POST /api/oauth/register` | Nothing stored: the client id is the registration (name, redirect addresses), signed with `SESSION_SECRET`. Redirects must be https, or http on localhost. |
| Consent | `/oauth/authorize` (page) | Signed-in members only. An unknown app or an unregistered redirect is shown as an error, never redirected to. |
| Token | `POST /api/oauth/token` | `authorization_code` (PKCE checked against the stored challenge, redirect must match) and `refresh_token` (not rotated: the same refresh token comes back and its 30 days start again, so a copy held by another session keeps working; it ends on Disconnect, when the member leaves, or after 30 days unused). A code used twice revokes its grant. |

Codes and refresh tokens look like `op<c|r>1.<org id>.<grant id>.<secret>`. The org and grant say where to
look; only `sha256` of the secret is stored in `mcp_grants`, so a database row signs nobody in. Access
tokens look like `opa2.<org id>.<grant id>.<expiry>.<signature>`, signed with a key derived from
`SESSION_SECRET`, and nothing of them is stored: each call checks the signature and the hour, then the grant
(not revoked) and the member, as before. (Until 2026-11-27 an access token sat in one slot on the grant and
the refresh token rotated, so a renewal by one Claude session signed out every other one, and a routine's
`finish_run` was refused.) `/.well-known/` is
outside the Control Room's sign-in (`proxy.ts`): it holds nothing private.

### Every call

`POST /api/mcp`, one JSON-RPC message, JSON answer (Streamable HTTP without a stream; GET and DELETE are
405). Before the body is read:

1. The bearer token is checked against its grant (live, not revoked, hash matches, not expired).
2. The member is read again inside the token's business. Removed, and the call is refused.
3. The call counts against 60 a minute per connection.

Then `tools/list` offers the tools the member's role may call, and `tools/call` checks the arguments
against the tool's schema (known keys only, capped) and runs it inside `withOrg(<the business>)`. A 401
carries `WWW-Authenticate` with the resource metadata address, so Claude can sign in again.

### Read tools

| Tool | What it returns | Link back |
|---|---|---|
| `get_company` | Departments, heads, seats and who holds each | `/crew` |
| `list_agents` | Each agent's job, department, duty, model, live version, waiting draft, 30-day runs and cost, spend this month, last run, its stage and training count, and its scoreboard line (read only; retired agents only with `include_retired: yes`) | `/crew` |
| `get_agent` | One agent's live version and waiting draft in full, with version numbers, its stage and training count, and its scoreboard line (read only) | `/agents/<id>` |
| `list_runs` | Recent runs (not tries or chats), with cost, summary and link | `/runs/<id>` |
| `list_waiting` | Pending approval cards and proposals, in words | `/inbox`, `/proposals/<id>` |
| `get_ops_check` | OPERATOR's own health: Fix now, Worth a look and Checked and fine, each with its fix (`docs/ops.md`) | `/activity#ops` |
| `list_tools` | Tools an agent can be given and whether each service is connected; actions apart, marked approver-only | `/connections` |
| `list_brains` | Models an agent can run on, with prices | |
| `get_run` (slice 3) | One run in full, tries included: status, cost, summary, each step | `/runs/<id>` |
| `get_job_run` (run recaps slice 3, `docs/run-recaps.md`) | One job run's recap as data: headline, numbers worked out in code, what each step left (blocks) and how each step went; the latest ended run unless one is named; a model's words marked `agent_words`, no file links | `/jobs/<id>?run=<run>` |
| `list_chains` (card 435) | Every saved chain: owner, start, on or off, each step in words and the link to the step before, the most its quick steps cost a run, next start, last run, and the chain as saved; optionally one department's or agent's | `/settings/schedule`, `/runs/<id>` |
| `get_chain_run` (card 435) | One chain run as the run view: each step's name, where it ran, how it went, cost, what it said and passed on, the total and how it ended | `/runs/<id>` |
| `get_report` (department reports slice 2) | One department's newest written report (by its label on jobs): Results, Job runs and Suggestions; with no department, where each department's newest report stands. A model's words, every number from code; read only (the old `period` is skipped) | `/reports/<department>`, `/jobs/<id>` |
| `list_todos` (report to-dos slice 2, `docs/dept-reports.md`) | The to-dos the department reports suggested, open ones and, asked, those closed in the last 30 days with who marked each and how; one department's or all | `/reports/<department>` |
| `get_handbook` (`get_brand` until handbook slice 1, docs/handbook.md; the old name answers until 2026-12-31) | The handbook: each section the owner kept (About us, Policies, Voice), in full, any waiting draft marked as not kept, and each section's fields for `draft_handbook`; one section or all | `/handbook` |
| `list_skills`, `get_skill` (docs/skills.md, slice 2) | The skills library: each skill's title, when, version, who has it on and uses in 30 days, waiting suggestions; one skill's steps, versions and rated runs | `/skills` |

Every answer goes through `scrubSecrets` plus a list of key shapes, is cut at 24,000 characters, and
says that run summaries were written by agents.

### Marking a to-do (report to-dos slice 2, decided 2026-12-27)

`mark_todo` (kind `mark`, approvers and owners) is the one tool besides `finish_run` that changes something without a draft: it
marks one department report to-do done or skipped (`markTodo` in `core/report-todos.ts`), kept as the member through the app's
name with an optional note (280 characters, no link, email address or phone number), and audited with the app. It never
reopens one, and no job, card, run, cap or level moves because of it. The consent page lists it for approvers and owners.

### Settings > Connected apps

Each live connection: the app, the person, when connected and last used. A member disconnects their
own; an owner disconnects anyone's. Disconnect sets `revoked_at` and clears the hashes, so the next call
is refused. Allow and Disconnect are audited (`connect_app`, `disconnect_app`).

### Database (`20270103090000_mcp_grants.sql`)

`mcp_grants`: one row per connection, with `org_id`, `member_id` (cascade on member delete), the app's
name and redirect, the code's hash, challenge and expiry, the access and refresh hashes and expiries, the
minute's call count, `last_used_at` and `revoked_at`. In `TENANT_TABLES`, with the `org_rows` policy.

### Tests

`npm run check:operator-mcp`: the tool list (reads only, no tool that approves, grants or deletes),
argument checks, JSON-RPC answers (notifications, unknown tools, scrubbed errors), metadata, registration
and signed client ids, the authorize request (never redirecting an unknown app), PKCE with the RFC 7636
example, tokens, the minute limit, and the source: the server writes only `mcp_grants`, imports no draft,
proposal or gateway code in this slice, runs every tool in `withOrg`, and checks the token before reading
the body. `check:roles` and `check:audit` cover the two actions; `check:settings-sections` the new section.

### Rolling it out

Apply the migration, then merge. Nothing changes for anyone until a member connects an app. No new
settings: client ids are signed with `SESSION_SECRET`. The production address must be reachable without
Vercel Authentication for Claude to connect.

## Slice 2: draft writes (owner only)

Four tools, offered only when the connected member is an owner (read again on every call). Each one
writes through the code the Control Room already uses, so nothing new can go live, act or spend:

| Tool | Goes through | Lands as | Link back |
|---|---|---|---|
| `create_agent` | `createBuiltAgent` | A new agent, v1, **off duty**, $1 a day, no schedule, no actions. Optionally in an open seat (`setHolder`). | `/agents/<id>` |
| `update_agent` | `saveSpecVersion` | A **draft version**. What runs today doesn't change until a person tries it and goes live. | `/agents/<id>` |
| `draft_handbook` (`draft_brand` until handbook slice 1; the old name answers until 2026-12-31) | `saveDraft` (`checkSection`: the section's shape and caps, links refused) | A **draft version** of the section, source `mcp`, on its page in OPERATOR. Agents don't read it until the owner keeps it; the owner may discard it. | `/handbook/<section>` |
| `draft_skill` (docs/skills.md, slice 2) | `saveSkillSuggestion` (`cleanSuggestion`: a new skill or new steps for one, no address, phone or link; 2 waiting per agent, 10 per business) | A **suggestion** on the Skills page that waits for the owner's Keep; it changes no skill and switches nothing on. | `/skills` |
| `draft_job` (docs/job-maps.md, slice 4b) | `draftFromClaude` (`cleanDraft`: catalog tools only, an action no agent may be given or a step OPERATOR can't do becomes the owner's step, no doers, starts by hand; no model call) | A **draft** that opens in the job editor; nothing runs and no step gets a tool until the owner's Save map. | `/jobs/new?draft=<id>` |
| `draft_chain` (card 435) | `chainInFlow` (the Chains tab's Save checks), then `saveChainDraft` | A **chain draft** under Drafts from Claude on the Chains tab. A new chain is drafted off; a changed one keeps on or off as saved. Nothing changes until the owner uses it through the tab's own Save and its confirm, or discards it. One per chain (a newer one replaces it), at most 10 waiting, deleted after 14 days. | `/settings/schedule?chain=<key>#chains` |
| `propose` | `fileProposal` (source `claude`) | A **proposal** on Proposals, decided by a person. Same checks as a head's proposal: no actions. | `/proposals/<id>` |

Rules, in code:

- **Tools**: Claude may list reads and calculations only (`draftTools`, at most 8). Reports, actions and
  tools from servers the owner added are refused when asked for, and on a change they carry over as they
  were. Dropping a read is fine. Actions change only through `add_actions` and `drop_actions` (slice 4).
- **Based-on version**: `update_agent` needs `based_on_version`, the newest version `get_agent` showed. If
  someone saved since, the change is refused and Claude reads again (`staleRead`). Only fields passed change.
- **Never looser**: a change is checked by `readSpec` like a builder save, the model's provider must have a
  key, and `specLooser` must find nothing apart from the actions named in `add_actions` (no new report or
  custom tool, no higher run limits). Run limits,
  Notion pages, agents it reads from, duty, budget and schedule aren't arguments at all.
- **Who**: versions are saved by `<email> (via <app>)`; each write is audited (`create_agent`, `save_spec`,
  `file_proposal`) with the app's name.
- The consent page lists the three draft lines only for an owner.

### Tests

`npm run check:operator-mcp` adds: draft tools are owner only (a viewer and an approver are offered reads
only, and a call below owner never reaches the tool), no draft takes duty, budget, schedule, limits or
actions, `draftTools` and `staleRead`, enum and line-break handling, and the source: the server uses
`createBuiltAgent`, `saveSpecVersion` and `fileProposal` and never `activateSpecVersion`, `acceptProposal`,
`declineProposal`, the gateway, `withRun` or dashboard actions, and still writes no table but `mcp_grants`.

### Rolling it out

No migration and no new settings. Merge; an owner's Claude sees the three tools on its next `tools/list`.

## Slice 3: try it, and moving an agent in

### `try_agent` (owner only)

The builder's own try, moved to `core/agent-try.ts` so the builder, the first job and this server share it:
one run of the draft (or the live version when there is no draft) on today's data, through `withRun` with
trigger `preview`. It reads and thinks like a real run but sends nothing, queues no card and saves no output
for other agents; afterwards code drafts or updates the routine, which Go live approves in OPERATOR. It runs
while the agent is off duty and counts against its daily budget.

- Needs `based_on_version`, the newest version `get_agent` showed (`staleRead`), so the try runs what Claude read.
- Refused when real runs are switched off on this OPERATOR (`controlsOn`, now in `core/controls.ts`).
- Starts in the background (`after()`) and answers once the run is logged, with its id; Claude reads the result
  with `get_run`. `/api/mcp` has `maxDuration = 300`, like the builder's pages.
- Audited as `try_agent` with the app's name. Going live stays a tap in OPERATOR, after a try where every step worked.

### Moving an agent from a Claude project

Settings > Connected apps shows owners a prompt (`MOVE_PROMPT`) to paste into the Claude project that runs the
agent. Claude reads the project and OPERATOR (`get_company`, `list_tools`, `list_brains`), writes the agent,
names what OPERATOR has no tool for and anything it sends, posts or buys (those become actions an approver
grants here), waits for the owner's OK, then `create_agent`, `try_agent` and `get_run`, and stops. Duty,
actions and schedule stay in OPERATOR. Every step is a tool on this server, so the same limits hold.

### Tests

`check:operator-mcp`: `try_agent` is owner only and needs the version, `get_run` is a read, the move prompt
uses only this server's tools and stops before duty, and the source: a try checks `controlsOn` and the version,
goes through `startTry`, and `core/agent-try.ts` runs through `withRun` as a preview with `trying: true` and
never acts, goes live or puts an agent on duty. `check:first-job` reads the try from its new home.

### Rolling it out

No migration and no new settings. Merge; an owner's Claude sees `try_agent` and `get_run` on its next list.

## Live events slice 2: agents that run in Claude

`create_agent` takes `runs_on: "claude"` for an agent whose connectors only the owner's Claude account has
(they are set in the routine on claude.ai, never named in OPERATOR; `claude_tools` was dropped 2026-11-24): it lands off duty with no OPERATOR tools, and the answer carries the line to paste into
the routine's prompt. `finish_run` (owner only, kind `finish`) lets the routine's session post its result
onto the run OPERATOR started: once per run, within 24 hours, and only on a run that fired a session. It posts a brief
(`line`, `found`, `missing`, `next`, `write_up`, the runner's caps; `docs/run-briefs.md`, slice 3) or a plain `result`. It may also give up to 12
named numbers (`numbers`, like `orders: 12; cash_usd: 8,420`), read in code and saved to the run's metrics as the
session's numbers (overview slice 4, `docs/department-pages.md`), and one lesson (`lesson: { text, because }`) when
OPERATOR's note listed "Since your last run": checked like a built agent's and waiting for a person's Keep
(`docs/learning.md`, slice 3), and up to 3 Claude artifacts it published (`artifacts: [{ link, title, note }]`, kept only as
claude.ai artifact ids; Claude task artifacts slice 1, decided 2026-12-24). See `docs/live-events.md`, slice 2.

## Slice 4: actions and starts in a draft (decided 2026-11-23)

Spec: "Spec: Claude changes agent actions, triggers and schedules" (Claude Doc). Two parts.

### Part 1: actions (built)

`update_agent` takes `add_actions` and `drop_actions`, comma-separated action ids from `list_tools`.

- **Which actions**: only ones an approver may give any agent (`agents: "granted"` in code, `any_agent` in
  `list_tools`) whose service is connected; dropping needs only that the agent has it (`draftActions`, at most
  8 actions in all). `readSpec` checks the gateway's allow-list for the agent again.
- **Where it waits**: in the new draft version's tools (`saveSpecVersion`), as the agent sheet's Can do
  toggles do. What runs today doesn't change.
- **Go live**: the owner's Go live (Controls on, a clean try of that version) already lists each added action
  through `specLooser` ("adds the action ...") and asks to confirm. Taking an action away needs no confirm.
- **Still refused**: a report, a tool from a server the owner added, or higher run limits in the same draft
  (`specLooser` runs on the draft minus the actions Claude named). `create_agent` still makes an agent with no
  actions: Claude creates it, then drafts v2.
- Every action still starts at Draft on the trust ladder, so each send is an approval card.
- Audit: `save_spec` records `adds_actions` and `drops_actions`.

### Part 2: when it starts (built)

`update_agent` also takes `days` + `time`, `by_hand`, `start_on_event` (+ `min_total`) and `run_after`
(+ `after_result`). `readStarts` checks them (core/draft-starts-rules.ts).

- **Where it waits**: on that draft version, in `agent_defs.starts` (migration
  `20270107090000_draft_starts.sql`). The crew flow and `agents.manual_only` don't change. A further draft
  from Claude on top of it keeps those starts (parts named again replace them); a draft saved in OPERATOR
  doesn't carry them.
- **Checked at save**: `flowWithStarts` works out the flow from today's flow, then `flowProblems` checks it
  (at most 8 agents a chain, no loops, a by-hand agent only in Run chain chains). An agent that runs in Claude
  can't take starts.
- **What each start does**: a schedule or by hand goes through `withAgentTime`, as the sheet does. An event
  makes or replaces the agent's own event chain (`event-<agent>`; event caps unchanged); `none` drops it.
  `run_after` takes the agent out of every chain it doesn't start, then adds it as the next step of a chain
  that starts on its own and ends with the other agent (its schedule first), when that has room.
- **Go live** (`dashboard/actions.ts`): reads the version's starts, works out the flow again from today's,
  locks Go live if it no longer checks out, and adds each change in words (`startsWords`) to the confirm with
  `specLooser`'s lines. On confirm it makes the version live, then saves the flow as a new flow version noted
  "<name>: from v<n>" and sets `manual_only` the way `setAgentTime` does.
- **Seen**: `get_agent` gives `starts_today` and the draft's `at_go_live`; the agent sheet lists "When it goes
  live" under a draft.

### Tests

`npm run check:operator-mcp`: `draftActions` (granted and connected only, no repeats, drop keeps the rest,
both lists at once refused, at most 8), only `update_agent` takes the action arguments, the server never calls
`activateSpecVersion`, `goLive`, `setAgentTime` or `setEnabled`, only the named actions skip `specLooser`, and
Go live asks to confirm added actions. Part 2 adds `readDays`, `readStarts` (every argument and its refusals),
`flowWithStarts` for a schedule, by hand, an event and its removal, run after (own and shared chains, a full
chain, nothing to follow) with `flowProblems` on each result and today's flow left untouched, `startsWords`,
`startsToday`, `readStored`, and the source: the server never saves a flow or `manual_only`, starts are saved
on the draft, and Go live reads them, locks on a bad flow and lists them on its confirm.
