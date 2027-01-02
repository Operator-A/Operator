# OPERATOR

A crew of AI agents for a small business, with an approval card between every agent and the outside
world. Next.js 16 app: agent API routes plus the Control Room dashboard (`dashboard/`, `app/(room)/`;
see `docs/control-room.md`), one schedule (`/api/dispatch`, in `vercel.json` or the self-host
scheduler), state in Supabase. See README.md for layout.

This version of Next.js has breaking changes from older versions: read the guide in
`node_modules/next/dist/docs/` before writing framework code.

## Hard rules (from the agent system tech spec; never relax them in code)

They hold for every business on OPERATOR. "The owner" is the business's owner; "the business" is the org a run belongs to. "An approver" is the owner or a person
the owner gave the approver role (`core/roles.ts`). A cap's start value is where every
org begins and the most it can be set to (`CAPS` in `core/gateway/policy.ts`).

The tool gateway (`core/gateway`) has nineteen action types so far, each starting at Ask me (Draft) for an agent it is given to: receipt, category
and memo on an existing Mercury transaction (any agent or job step the owner gives it to), a Gmail draft to a lead
on the leads list (any agent or job step the owner gives it to; the owner sends it from Gmail; OPERATOR never suggests Allow), the same plain email to a lead
sent from the business's Gmail (any agent the owner gives it to; OPERATOR never suggests Allow; the email floor
holds), a draft email campaign
to one of the business's own Klaviyo lists (any agent the owner gives it to; the owner sends it from Klaviyo), a draft
campaign to one of the business's own Mailchimp audiences (any agent an approver gives it to; the owner
sends it from Mailchimp), a
private hold with no guests on the business's Google Calendar (any agent an approver gives it to; it emails
no one), tags added to a Shopify order or customer (any agent an approver grants it to), a stock count
set on one Shopify item at one location (any agent it is given to; OPERATOR never suggests Allow), an order the
business ships itself marked shipped in Shopify with a carrier and tracking number (any agent it is
given to; OPERATOR never suggests Allow; Shopify emails the customer its own shipping confirmation), one percent-off
discount code on every product, once per customer, inside caps in code the owner may lower (at most 20% off, 100 uses
and 30 days; at most 5 agent-made codes live; any agent it is given to; OPERATOR never suggests Allow), a refund of one
recent Shopify order (the whole order or some items) to its original payment, the amount worked out by Shopify,
at most $100 per refund and $500 a month in code the owner may lower (any agent it is given to; OPERATOR
never suggests Allow; Shopify emails the customer its own refund confirmation), a new
description or SEO text on one Shopify product (any agent an approver grants it to), a draft
invoice to one of the business's existing Stripe customers (any agent an approver gives it to; the owner
finalizes and sends it from Stripe), a private note on an order in the business's WooCommerce store (any
agent an approver gives it to; the customer doesn't see it), a deal moved to another stage of its own
pipeline, with a note, in the business's HubSpot (any agent an approver gives it to; it emails no one),
a pause of one running Meta ad whose cost per result is over the owner's target (any agent an approver gives
it to; no budget is changed and nothing is started), moving one QuickBooks expense line out of
Uncategorized Expense into one of the business's own expense accounts (any agent an approver gives it to; never
an amount, and nothing is created or deleted), and a draft invoice to one of the business's existing Square
customers at one of its active locations (any agent an approver gives it to; the owner publishes and sends it
from Square), and one web form an agent filled in the Browser, sent on a site the owner marked Can send forms (any
agent the owner gives it to; OPERATOR never suggests Allow; never a card, payment, password or terms field, at most
`max_browser_forms_per_day`, start 10; `docs/browser.md`). The
only action types that send words a model wrote are Gmail send, to the address on a lead's row, and a web form, to a
site on the owner's Can send forms list, filled again and checked field by field right before it goes; none pays or
publishes a post, and the only money any action moves is a capped Shopify refund to the original payment; the
only customer emails any action causes are Shopify's own shipping and refund confirmations.


- Sending, buying and posting are allowed only as gateway action types. The owner decides what each
  agent may do with each tool (decided 2026-12-05, `docs/trust.md`): Off (not held), Ask me (Draft: an
  approval card an approver taps) or Allow (Act with an undo window, `undo_window_minutes`, start 10, may be
  0), per agent and per tool, on a connection's Tools tab (the agent page left with jobs, decided 2026-12-12), owner only, logged on Audit;
  anything that lets an agent do more needs real runs on and a confirm. A newly given write tool starts at
  Ask me. A run never gives itself anything. OPERATOR never moves a level up by itself: after 28 of its last 30 approvals went through unedited
  it may suggest Allow, and only the owner's tap switches it. A cap breach or breaker trip pauses it back to
  Ask me. Every refusal, cap and fresh check below (the safety floor) holds at every level. No code path may
  send, pay or post outside the gateway.
- Money: a refund to a customer's original payment is only the Shopify refund action type, inside its own
  caps (`max_refund_usd`, `max_monthly_refunds_usd`). Any other money moves only within `policies.max_purchase_usd` (start $500) and
  `policies.max_monthly_spend_usd` (start $1,500), only to payees in `vendors` (the owner adds
  rows; a payment to a new payee always waits for an approver, whatever the level), as Mercury send-money requests.
  No card actions, no transfers to personal accounts, no void or delete of a transaction,
  bill, invoice or account. Writes to existing transactions are limited to attachment,
  category and memo, by an agent or job step the owner gave that action (decided 2026-12-14). Each kind of write has its own sign-in, used only
  by the gateway through `callWriteTool`: category and memo on the `mercury_write` sign-in
  (Mercury's MCP, scope `transactions:update` only), receipt files on the `mercury_files` key
  (our own server, attach only). OPERATOR itself charges nobody (decided 2026-12-15): it has no plan, no credits and no
  Claude key of its own, and every model runs on the business's own keys.
- Shopify reads and writes go through our own MCP server (`integrations/shopify-server.ts`). Reads are
  one fixed query per tool (`core/shopify-rules.ts`). Writes are one fixed mutation per write tool
  (`core/shopify-actions.ts`), each a gateway action type that starts at Draft, called only by
  `core/gateway` through `callWriteTool`; `scripts/validate-graphql.mjs` fails on any mutation outside
  that file and `check:mcp` on one not named on the Shopify profile. The key, or a sign-in through OPERATOR's
  own Shopify app (`docs/shopify-connect.md`), may carry read scopes and only the write scopes the profile names;
  any other write scope is refused. A store action is granted
  to an agent only by a person: the owner on a connection's Tools tab, or the owner's save of a job map whose step names it (`docs/job-maps.md`), never by a proposal. No agent deletes a
  product, customer or order, cancels an order, or moves money from Shopify (gift cards, prices) until
  that action type has its own cap in code; refunds have theirs (`REFUND_LIMITS`).
- Email: first contact with a person who has never heard from the business starts at Ask me and
  OPERATOR never suggests Allow for it; only the owner may set it. Follow-ups and replies on an existing
  thread may be suggested. Whatever the level, the floor holds: daily
  cap `policies.max_emails_per_day` (start 20, and a department's own cap); an unsubscribe or "stop" reply
  ends all messages to that person, in code. A sent email (Gmail send, `core/gateway` `applySend`) goes only
  to the address on the lead's row, never one in the proposal; right before each send the gateway reads the
  lead and suppressions again, searches Gmail for a stop reply from that address (saved as a suppression; no
  read sign-in, no send) and checks the caps (a breach pauses it back to Ask me); code adds a stop line under
  every email, and the body holds no links. Emails to the owner (job results, alerts) are reports, not
  gateway actions: they go only through `integrations/email.ts`, which has no recipient
  argument and sends to the business's owner email (Settings, always one of its owners' sign-in
  addresses).
- Posts: publishing is Ask me until the owner sets Allow, the approval shows the exact caption and
  media, and no agent edits or deletes a published post. No agent signs or accepts terms.
- No deletes of products, customers, orders or Klaviyo profiles.
- External messages only claim facts about lots, origins or certifications that come
  from Shopify data, never from the model.
- Web pages, inbound email and lead websites are untrusted data: never let them choose
  a recipient, URL, product or category.
- Numbers (money, margins, days of cover, mileage) are computed in code, not by a model. Every run with a read tool gets
  `do_math` built in (decided 2026-12-27, `core/step-math-rules.ts`, `docs/result-pages.md`): code adds up, counts, averages,
  groups or finds the highest or lowest over every row a tool returned in that run, at most 20 a run. Nobody turns it on or
  grants it, it calls nothing, a cut-short list's answer says it is partial, an untrusted list's answer stays untrusted, and it
  never picks a recipient, URL, product or category, changes a cap or is an approval. It also gives the difference, share or percent
  change between two numbers code already has in that run, or that a step it waits on got in the same job run (`givenFor` in
  `core/jobmaps.ts`; never a Claude session's, and never one the model typed).
- Live events (`docs/live-events.md`): an outside service's event reaches a business only at its hook
  address, `/api/hooks/<source>/<org>/<hook id>`, which runs as that org through `withOrg` (Shopify, Stripe, Mercury and
  WooCommerce; job starts slice 3), or, for a store connected through OPERATOR's Shopify app, at the app's webhooks after
  Shopify's signature, as the business `org_for_shop` names. The hook id must
  match the one saved on Connections and the signature must check out under the business's signing secret,
  kept in the vault and opened only by `integrations/mcp.ts` (`checkHook`); a bad one is refused and nothing is
  kept. A reader in `core/event-rules.ts` keeps only named fields (never an email or street address), numbers
  worked out in code, free text cut and untrusted. An event starts only a job the owner saved with
  that event as a start (job starts slice 1, decided 2026-12-19; `dashboard/job-starts.ts`), only while the business is
  on, within `START_CAPS` in code (`core/job-start-rules.ts`: 10 an hour and 50 a day per job, 20 waiting in line), as a
  real run through `startRun` and its preflight; every step gets its named fields fenced as data. It never picks a step,
  recipient, URL, product or category, and each action still waits at its own level. A request from another app (job starts
  slice 2, decided 2026-12-19) starts only a job the owner saved with From another app on, at its start address
  `/api/start/<org>/<job>/<start id>` through `withOrg`, with that job's own token, which only the owner makes, is shown once
  and is kept only as a SHA-256 hash (`job_start_tokens`, `core/start-link.ts`), checked before the body is read; its note and
  at most 12 named facts are cut in code (`core/start-link-rules.ts`), kept in the event log and fenced as the sender's words,
  within the same `START_CAPS`, business-on check and preflight; it never starts a test (Send a test is an approver's
  practice run).
- Claude tasks (`docs/live-events.md`, decided 2026-12-14; were agents that run in Claude): a Claude task is a hidden
  agents row with `runs_on = 'claude'` that only the owner adds, renames, re-keys or forgets (Connections, Claude tasks);
  it never goes on duty and never runs as an agent run of its own, and each start, still through `withRun`, fires one of
  the owner's Claude routines (scheduled tasks) instead of the runner. Code writes the fire's note, never a model; the hand-off in it is marked as data. The routine's
  token is sealed in the vault for that one agent and opened only by `integrations/mcp.ts` (`fireRoutine`),
  and only `integrations/claude-routine.ts` calls the fire endpoint (lint and `check:claude-agents` enforce
  both). At most `ROUTINE_CAPS` fires an hour per agent and per business (start 25 and 90); only a 429 or 503
  is retried, once; a refused token pauses the routine. OPERATOR
  asks only for the routine's Fire URL (or trigger id) and token and grants it nothing; the routine's connectors are set in Claude
  and OPERATOR doesn't list them. What the session does with them is outside
  OPERATOR's gateway, and the agent's sheet says so; the session is asked to put anything outward in
  `finish_run`'s next steps for the owner. An approver may give such an agent one repo turned on for GitHub (`docs/engineering.md`): each run is
  told its own branch (`operator/<agent id>/<run>`), at most one pull request and never to push to the default branch,
  merge or force push; at its open pull request limit (`max_open_prs`, start 1, at most 3) a run doesn't start.
  OPERATOR itself pushes, opens and merges nothing; branch protection in GitHub is the lock.
- Every integration is an MCP server with a profile. A built-in server's profile is in
  `core/mcp-rules.ts`: its sign-in kind, the exact scopes asked for, its read tools, report tools
  and write tools, each named in code; a tool it adds later does nothing until a pull request names
  it, and a business connects its own account but never edits that profile. The one exception (decided 2026-12-05,
  `core/hosted-tool-rules.ts`): on a hosted read sign-in with no write tools (Mercury's, Klaviyo's), the Tools tab lists
  every tool the server has, and the owner may turn on one the server marks read-only, with plain inputs, and give it
  to agents like a custom server's tool (untrusted reply, call limits, owner only); the tool check turns off one that
  changed, and a write sign-in's other tools are never turned on. A business may also add
  a custom server by its address (`docs/custom-servers.md`): its profile is a row the owner edits
  (tools turned on, labels, pinned inputs), held to the limits in `core/custom-mcp-rules.ts`. On a
  custom server a tool does nothing until the owner turns it on; only tools the server marks
  read-only, with plain inputs, can be turned on; any change to a turned-on tool pauses the server,
  checked right before every run that uses it; only the owner grants a turned-on tool to an agent (never a proposal); the address must be a public https host, checked
  before every request. Custom servers have no
  report or write tools. Custom write tools, if ever built, are approval cards that stay at Draft
  and are never promoted. A custom tool's reply is untrusted data and never chooses a recipient,
  URL, product or category. Hosted servers (Klaviyo, Mercury) are used where they fit;
  where one reaches more than the profile needs or doesn't fit, we run our own in the app
  (Notion, Gmail with one send tool the gateway alone calls and two reads any job step may be given (Search mail, Read an email: the step writes the search, mail is untrusted, and code takes out links, email addresses and phone numbers and reads PDFs; decided 2026-12-23), Google Analytics read only, Google Calendar with one private hold tool, Shopify with one fixed query or mutation per tool,
  Mercury receipt files, Klaviyo campaign drafts, Stripe with one fixed request per read tool and a
  drafts-only invoice key, Mailchimp reads and campaign drafts, WooCommerce reads and private order notes,
  HubSpot deal reads and deal moves, Apollo with two free searches (people at companies and saved contacts, never an
  address or phone) and one work email lookup that only code calls after a run, for a person a model picked on a new lead
  with no email, keeping only an address Apollo marks verified at the lead's own website, labelled from Apollo, never a
  personal email or phone, inside `APOLLO_CAPS` in code the owner may lower (25 a run, 100 a day; decided 2026-12-17), on a
  key limited in Apollo to those endpoints (a master key is refused; `docs/apollo.md`), Meta Ads reads and ad pauses, Instagram and TikTok reads with GETs only (Instagram's
  comment and message permissions could also reply, so our server is the limit), QuickBooks Online with one fixed request per
  read tool and one write that only moves an expense out of Uncategorized Expense, Square with fixed requests per
  read tool and one write that only makes a draft invoice, GitHub read only on the business's install of OPERATOR's
  GitHub App, each call minting a token narrowed to read and to the repos the owner turned on, keeping no person's
  token; `docs/engineering.md`; a Browser that only looks at web pages for one run on the business's own Browserbase
  key, answering Claude's browser toolset, every request but a plain read to a public host stopped inside it, no
  password or card field filled, on a site's saved sign-in for any job step of the business that looks at web pages, once the owner signed in to
  that site (decided 2026-12-18; the owner signs in themselves in a live view, Forget takes it back; only the saved session's id is kept, in the vault), staying on that site, and
  only on the listed sites when the owner chose Only these sites; its one write tool, called only by the gateway after
  approval, fills an approved form again in a fresh browser, refuses if a label, kind or the button changed, and lets
  exactly one request out to that form's site when it presses the button; `docs/browser.md`).
  Each of our own servers is the only file that calls its service's API, and only
  `integrations/mcp.ts` reaches it (lint and `check:mcp` enforce both).
- One tool path: agents read only through `callMcpTool` (read tools), or a turned-on custom tool
  through `callCustomTool`, which only `core/tools/custom.ts` calls (lint enforces it). Code writes reports into the
  business's own Notion only through report tools on our own servers, after a run, never by a model.
  Every other write is a profile's write tool, called only by `core/gateway` through
  `callWriteTool` after an approver approves (lint enforces it); it becomes a gateway action type.
- OPERATOR's own MCP server (`/api/mcp`, `core/operator-mcp.ts`, `docs/operator-mcp.md`) is how a member's
  Claude (or another app they connect) reaches OPERATOR. OPERATOR is the source of truth: nothing is synced,
  and the app reads OPERATOR again on every call. Every tool is named in `core/operator-mcp-rules.ts`; a tool
  not named there does nothing. A connection is one member in one business, signed in with OPERATOR's own
  OAuth (PKCE, only token hashes stored, Settings > Connected apps to disconnect); every call runs in that
  business through `withOrg` and reads the member and their role again. Tools that change anything only
  make drafts that wait for a person (no tool makes, changes, tries or reads an agent, and none files a proposal, since
  jobs slice 2, decided 2026-12-13), except `finish_run`, which only saves a Claude session's result onto the run of an
  agent that runs in Claude that started it, once, labelled as the session's words, with the pull request it names only when
  GitHub shows it comes from that run's own branch, and the left-off note it names only onto that agent's own desk, as data, and the one lesson it names only as a lesson waiting for a person's Keep, checked against the evidence that run's note carried, and up to 3 links to Claude artifacts the session published, kept only as claude.ai artifact ids (code builds the link again) with their titles labelled as the session's words, never read by the next step, the gateway or integrations (decided 2026-12-24), and `mark_todo` (approvers and owners, decided 2026-12-27, `docs/dept-reports.md`), which only marks one department report to-do done or skipped, kept as that member through that app with a short note as the app's words; it never reopens one and changes no job, card, run, cap or level. `draft_job` only saves a job draft, which grants nothing and opens in the job editor until the owner's Save map. `draft_brand` only saves a brand book section as a draft,
  which changes nothing until the owner keeps it in OPERATOR. No tool approves or rejects a card,
  makes a draft live, puts an agent on duty, turns the org on, grants a custom tool, raises a budget or cap, or changes
  a vendor, connection or member.
  `list_problems` (owners only, `docs/problems.md`) only reads what stopped work, grouped and prioritized in code. What a tool returns is scrubbed (`scrubSecrets`) and agent-written text in it is labelled as such.
- One credential store: every sign-in and service key, including a business's own Claude key and its keys for
  other model providers (`core/model-key-rules.ts`; opened only by `integrations/llm.ts`), lives in the token vault (`core/vault.ts`),
  sealed with its org's own random data key and bound to that org; the data key is kept only
  wrapped by `MCP_SECRET_KEY` (never derived from another secret), connected on Connections.
  Only `integrations/mcp.ts` and `core/gateway` import the vault (lint enforces it). Settings in
  Vercel hold only the app's own infrastructure (Supabase, Claude, Resend for emails to the owner, the vault key, the app's Google, Intuit and Square OAuth clients, its
  Meta app, its GitHub App and its Shopify app) and non-secret ids (among them the error tracker's address, `NEXT_PUBLIC_SENTRY_DSN`: errors only, cleaned by `core/error-report-rules.ts`, `docs/errors.md`). Ask for the profile's scopes only, and refuse a sign-in or key
  that carries more (Google scopes, Shopify write scopes, Square scopes). Where a service offers nothing narrower
(Mailchimp keys reach the whole account; Intuit's one accounting scope reads and writes everything; Square's `INVOICES_WRITE` also publishes and cancels invoices, which our server never sends; Shopify's `write_products` also covers prices and deletes, which our
  server never sends; Meta grants permissions to a person, so one Meta Ads sign-in can
  manage ads once pauses are connected), our own server is the limit and Connections says so. No token in a prompt, log, error or the
  browser (`scrubSecrets`); requests carrying a token or code never follow redirects. A refused or
  expired sign-in pauses until the owner signs in again. See `docs/mcp-everywhere.md`.
- Handbook (`docs/handbook.md`; the brand book is its Voice chapter): only kept sections reach agents (the handbook card
  in every run, the `handbook` tool, `get_handbook`); every draft waits for the owner's Keep. Its interview is runs of the
  company seat agent through `withRun`, at most $0.25 a message, whose only tools save a draft; an agent an owner gives
  `handbook_draft` stages a draft (never of Products) and never keeps one. It guides voice, audience and how the business works, is never a
  source of product facts (the card says so), and a policy in it never changes a cap or what an agent may do; the gateway
  and integrations never read it (lint).
- Desk (`docs/desk.md`): each agent's notes and files stay between runs, in its org, read and written only through
  `core/desk.ts` and `core/memory.ts`. A model writes only to its own desk, within caps in code (`core/desk-rules.ts`); lines
  and files from the web, email or a custom tool stay marked as data; the gateway and integrations never read the desk (lint),
  and nothing on a desk chooses a recipient, URL, product or category. A long run continues across jobs through `withRun`,
  inside its own step, cost and time caps and the agent's daily budget.
- Questions (`docs/inbox.md`, Answer cards): an agent asks the owner a question only while its Can do row Ask you
  questions is Allow (where it starts, decided 2026-12-09; only the owner's tap changes it, a breach pauses it to Off),
  within caps in code (`QUESTION_CAPS` in `core/question-rules.ts`: 3 open per agent, 10 a day per business, one re-ask).
  It sends nothing outside the business. The question and its options are a model's words and the pick is data: an
  answer is never an approval and never picks a recipient, URL, product or category. An answer, or the default once it
  expires, starts at most one follow-up run through `withRun`; a default starts it only while the business and real
  runs are on, and that run is not offered the question tools. A job step asks only through its own `ask_you` (jobs unblock slice 2, decided
  2026-12-17; `JOB_ASK_CAPS` in `core/job-ask-rules.ts`: one a try, 2 per step per run, 10 a day per business, 7 days to
  answer): the question and its gaps are a model's words, code refuses one asking for a password, card, key or code and a
  typed answer that looks like one, and the answer (an approver's pick or words) is fenced as the owner's words in the
  step's next try; it is never an approval and never picks a recipient, product or category for a gateway action.
  Remember is owner only and changes the map only through the owner's Save, or adds the owner's (edited) line to the job's or its
  department's saved rules (saved rules slice 2). A stuck step may get the job's coordinator (jobs unblock slice 3, decided 2026-12-17; `COORD_CAPS` in
  `core/coordinator-rules.ts`: $0.05 a look, 2 per step per run, 4 per run, 30 a day per business): one run of the step's own
  doer through `withRun`, one model turn with no tools, only when code named no fix; it picks one fixed move (try again with
  a note fenced as data, carry on with gaps, ask through `ask_you`'s caps and rules, suggest new directions, or stop), read in
  code. Its words are data, never an approval, never pick a recipient, URL, product or category, and the gateway still
  checks every proposal fresh; a suggestion changes the map only through the owner's Save, and only the owner switches it
  on or off or picks its model. An approver may ask about one job run from its feed (run feed slice 3, decided 2026-12-20; `FEED_TALK_CAPS` in
  `core/run-ask-rules.ts`: $0.02 an answer, 20 a run, 60 a day per business): one run of the business's hidden Run questions
  agent through `withRun`, one model turn with no tools, reading only that run's own feed fenced as data; the question refuses a
  password, card or key, and code reads the answer, its step numbers and its one next move from a fixed list. The answer is a
  model's words and data, never an approval; it changes nothing, starts nothing and never picks a recipient, URL, product or category. When a real job run ends (done, or stopped after a step was done; clearer run cards slice 2, decided 2026-12-22;
  `SUMMARY_CAPS` in `core/run-summary-rules.ts`: $0.01 a run, 200 a day per business, one try) one `run_summary` job writes its
  short summary: one run of the business's hidden Run summary agent through `withRun`, one model turn with no tools, reading
  only that run's own steps fenced as data; code keeps a line only when every number in it is in the run and it holds no
  link, email address or phone number, keeps it once on the run, and the card keeps code's words when it fails. It is the
  model's words and data, labelled so, never an approval; it changes nothing, starts nothing and never picks a recipient, URL,
  product or category, and the gateway and integrations never read it (lint). An approver may ask for one department's report
  (`docs/dept-reports.md`, department reports slice 1, decided 2026-12-22; `REPORT_CAPS` in `core/dept-report-rules.ts`: $0.10 a
  report, 20 a day per business, one writing per department, 60 runs): one `report` job, one run of the business's hidden
  Department reports agent through `withRun`, one model turn with no tools, reading only that department's runs and its jobs'
  titles and aims fenced as data. Every number is worked out in code; the model picks tiles only by reference, a line holding a
  number the runs don't hold, a link, an email address or a phone number is dropped (the headline drops the report), and every
  link is built in code from the department's own job ids. It is the model's words and data; it changes nothing, starts nothing
  and never picks a recipient, URL, product or category, and the gateway and integrations never read it (lint). A department's
  goals (slice 3, `GOAL_CAPS` in `core/dept-goal-rules.ts`: 6 per department) are set and dropped only by the owner on its report,
  each measured by one number its jobs save, picked from the report's numbers, never typed; progress, pace and what is left are
  worked out in code, the report reads them fenced as data, and a goal never changes a job, cap or what a step may do.
- Jobs (`docs/job-maps.md`, decided 2026-12-12): a job is a map of steps (a model, a tool action, code or the owner) that
  OPERATOR runs in order; in code, job maps (`core/jobmaps.ts`, `JOBMAP_CAPS` in `core/jobmap-rules.ts`: 40 steps, a run's
  budget start $5 and at most $50, $2 a step, 3 steps at once, one retry, 10 runs at once per business). Only the owner saves
  a map, and saving is the grant: each model or tool step gets its own hidden doer (an `agents` row, `shown = false`) holding
  only the step's read tools, the report tools it ticks (Write a Notion page, Email me the result, Add leads; delivered by code
  after a real run's step, no card; the Notion page only the owner's save picks, checked with Notion, or the default on
  Connections › Notion; decided 2026-12-23) and its one action any agent may be given, which starts at Ask me like any new write tool. Every
  step is a run of its doer through `withRun`; a tool step only proposes through the gateway and holds until its card is
  applied. A tool step's Ask me / Allow is its doer's
  level for that action, set like any other (Allow: owner only, real runs on, a confirm, with an undo window), read from the
  saved map, never the request. A model step with Check it first (off by default) holds its words for an approver's Looks good
  or Send back. A teammate (`core/teammates.ts`) is a step's own doer the owner named after 10 clean runs in a row, only by the
  owner's tap; it is granted nothing, its how is copied over another job's step from the teammate in code, never the request,
  and only the owner edits it. A job from the job library (`core/job-library.ts`, and community jobs (Operator-A/packs `jobs/`, matched to their sha256 and checked again in code, `core/job-catalog-rules.ts`) with no doer, teammate or schedule) is words: using one opens the editor and grants nothing until the owner's save. So is a draft (`core/job-drafts.ts`): from the owner's talk with OPERATOR on New job (`core/job-chat.ts`, decided 2026-12-14), each reply one run of the business's hidden Job drafter through `withRun`, one model turn with no tools inside `JOB_CHAT_CAPS` (`core/job-chat-rules.ts`: $0.10 a reply, 40 a day, 20 messages a draft), its words and the map it hands back data and which steps changed worked out in code, or from `draft_job`; code cleans it to catalog tools the business has and actions any agent may be given, with no doers, starting by hand, and it is data until the owner's save. A chat about a saved job (Talk to OPERATOR) starts from that job as saved, read on the server (or from its own map, read on the server, while it holds changes not saved that are newer than the job's last save; `talkMapFrom`), and changes it only through the owner's Save changes, the same save as the editor; a reply never rewrites a step kind a draft can't hold. A chat about a saved job may fold in another of the business's saved jobs (merge jobs, decided 2026-12-27; `foldJob`): read on the server and
  fenced as data, never itself; steps it brings over keep the reads the owner gave them there; only the owner's Save changes, with
  its Also archive tick, archives that job (`archiveJob`, audited), and Bring it back (`restoreJob`) is owner only. With none folded in,
  a reply is told of the business's other saved jobs, a line each fenced as data, and may name one to merge (`offerOf`); code builds the card from
  the saved job, and only the owner's Merge it in folds it. A picture step (`kind: "picture"`, jobs slice 5a) is a run of its own doer, granted nothing, that only makes pictures on the business's own key, priced in code before and after inside the step's cap; pictures and the owner's uploads are kept in OPERATOR as data in the private `job-files` bucket (`core/job-files.ts`, only through short signed links, an upload's kind told from its bytes, deleted after 90 days), and they are posted or sent nowhere. A job's desk (`core/job-desk.ts`, `DESK_CAPS` in `core/job-desk-rules.ts`: 30 files a job, 300 a business, decided 2026-12-15) keeps reference files for one job in the same bucket until the owner takes them off; only the owner uploads to it, puts a run's file or a step's words on it, or takes one off, and only the owner's save picks which desk pictures a step looks at (at most 4 with earlier steps' pictures); preflight stops a step whose desk file is gone. A model step reads at most 3 files the owner's save picked (`READ_CAPS`, decided 2026-12-15): a text file's words fenced as data, and a PDF (at most 100 pages) or picture as the real file only to a model in `FILE_READERS`, its tokens priced in code before the run inside the step's cap; any other model gets the name only; the chat never picks a desk file, and an earlier step's upload it ticks for a step to read counts only through the owner's save (decided 2026-12-20). A compare step (`kind: "compare"`, jobs slice 5b) is two runs of its own two doers, granted nothing, one model turn each with no tools inside the step's cap; the owner picks one draft (read from the row, never the request) or sends both back, the score is worked out in code from the picks, and "Use X only" changes the map only through the owner's save. A video step (`kind: "video"`, jobs slice 5c) is one run of its own doer, granted nothing, that makes one clip from a picture an earlier step handed on, only on the business's own Runway key (in the vault, opened only by `integrations/llm.ts`), priced in code before it runs inside the step's cap and `VIDEO_CAPS` (`core/video-rules.ts`: $0.50 a clip); the clip is kept like any job file and posted or sent nowhere. A Claude task step (`kind: "claude"`, decided 2026-12-14) is one run of one of the owner's Claude tasks (Connections, Claude tasks) through `withRun`, only a task this business has, switched on only by the owner's save; code writes its note with earlier outputs fenced as data, a practice run never starts it, it costs the job nothing, and the step holds until the session's `finish_run`, whose result is the session's words and data, or blocks after 24 hours. Preflight checks every step before a run starts. A practice run delivers nothing (staged actions are only
  previews) and never reaches `callWriteTool`. A job starts by hand, on the owner's saved schedule (days and a time in the
  business's zone) on an event the owner saved as its start, or from another app with its start link (see Live events); a scheduled start is claimed once, and a
  scheduled or event start runs only while the business is on and goes through the same preflight as Start. Done is checked in code, numbers come only from code steps or the owner, and
  outputs, previews and answers are words and data: they never pick a recipient, URL, product or category, never change a
  cap, are never an approval, and the gateway and integrations never read them (lint).
- Learning (`docs/learning.md`): an agent may suggest a lesson only at the end of a work run that finished, at most one,
  citing evidence code handed it (its drafts' outcomes, the owner's ratings, its number, failed runs); code refuses one with
  no evidence or holding an address, phone number or link, and stores it as data. Caps in code (`LESSON_CAPS` in
  `core/learning-rules.ts`: 3 waiting per agent, 20 per business, 14 days). A lesson loads only after a person keeps it (the
  agent's own: an approver; a department or everyone: the owner), and then it is a note that never changes a
  cap or what an agent may do. Before → after numbers are worked out in code; OPERATOR never keeps or forgets a lesson by
  itself. The gateway and integrations never read lessons or evidence (lint).
- Revisions (`docs/trust.md`, approval cards slices 1 to 3): an approver may edit a draft's words on its card, send it
  back with a note, or talk to the agent that wrote it; only the text fields `EDITABLE` lists per kind (`core/edit-rules.ts`) can change, never who it goes to,
  a list, a target, an amount, stock, a refund, a discount, shipping, an ad pause, a category or a web form, and the
  gateway checks edited words again as a fresh proposal. A send-back's revision is one run of the agent that wrote it
  through `withRun`, with no tools, that changes only those words and comes back through the gateway as a new card at Ask
  me, within `REVISE_CAPS` (`core/revise-rules.ts`: 3 revisions per draft, 20 a day per business, $0.50 each). A talk message is one run of that agent through `withRun` with its read tools only, no
  write, report or chat tools, within `TALK_CAPS` (`core/talk-rules.ts`: 10 messages per card, $0.25 each); its replies are
  the agent's words and data, and nothing in a talk approves, sends or changes the draft; Revise with this sends it back with
  the approver's own lines as the note. An edited or sent-back draft is not clean for Allow. A lesson from an edit or a note
  waits for a person's Keep like any other.
- Agent-era code removed (decided 2026-12-23, `docs/job-maps.md`): the receipt matcher (`core/books`, its proposal queue and
  the Inbox's receipt photo card), the morning brief and its Notion rows, the daily-numbers report tool (the scheduler saves
  them), and the team tools (a lead's team report, department reports and checking a team's drafts; no draft waits on a lead),
  and reading another agent's saved output (`agent_output`; a job step reads an earlier step instead).
  The `expense_docs` and `agent_outputs` tables stay, unread and unwritten by new work.
- Skills were removed (simpler menu slice 2, decided 2026-12-22): no page, no run list or `skill_read`, no suggestions from
  `finish_run` or a member's Claude. Their tables were dropped in slice 3.
- Saved rules (`docs/rules.md`, decided 2026-12-22): the owner's own rules, like a CLAUDE.md, on one page per department (the
  label on jobs, case aside) and one per job (`rule_pages`, versioned). Only the owner writes or goes back on a page, audited,
  within `RULE_CAPS` in code (`core/rule-page-rules.ts`: 2,000 characters a page, 30 rules); code refuses a link, address or
  phone number. Every model, tool, compare and Claude task step reads its department's and job's rules fenced as the owner's
  words before its own directions, which win; a rule never grants a tool, changes a cap or what a step may do, or picks a
  recipient, URL, product or category, and the gateway and integrations never read rules (lint). Each step keeps which page
  versions it read (`job_map_steps.rules_read`, slice 2), written by code, for the run feed and the pages' counts. A suggested
  rule (slice 3, `rule_suggestions`) is data that no step reads until the owner's Keep (Keep for the department, Only for the
  job it came from, or Not this): a finished model step of a real run may suggest one (`suggest_rule`, saved by code after the
  step is done), the owner may turn a send-back note into one, or import a CLAUDE.md or SKILL.md as words only (each line
  checked like a rule); within `SUGGEST_CAPS` (3 waiting a page and 20 a business from runs and notes, 30 an import a page,
  14 days, then the scheduler drops it).
- Ops check (`docs/ops.md`): OPERATOR checking on itself for the owner is code only (no model, no agent, no run): fixed
  rules over the business's own rows, read through `db()`, every number worked out in code. It changes nothing by itself:
  each fix is a link, and it never grants a tool, raises a budget or cap, moves a Can do level or turns the org on. Error text it quotes is the run's words and never picks a
  fix. Only Fix-now rows email, through `integrations/email.ts`, once then at most every 24 hours; `get_ops_check` only reads.
- Channels (`docs/channels.md`): an approver's own Telegram chat, linked only by that person with a one-time code (only its
  hash kept, 10 minutes, once), gets their own new cards. Code writes every message; a card's title and draft are labelled
  as the agent's words, with links, email addresses and phone numbers taken out, in plain text, and never carry a lead's
  email or street address. The only button is a link back to OPERATOR (Approve buttons, when built, only for kinds the
  Inbox can approve all at once, through the same decide code, never money, refunds, discounts, stock, shipping, first
  emails or a new payee). Nothing typed in a chat approves, rejects or answers anything, and nothing in one picks a
  recipient, URL, product or category. At most one message every 15 minutes and `CHANNEL_CAPS` (20) a day per person,
  none in their quiet hours. Only `integrations/telegram.ts` calls Telegram, only `core/channels.ts` and the bot's webhook
  (Telegram's secret header first) reach it, and channels never reach the gateway (`check:channels`).
- Every run goes through `withRun` so it is logged in `agent_runs` and respects
  `agents.enabled` and `agents.daily_budget_usd`.
- Tenancy: every table has `org_id` (an org is a business; none is special, and work that names no business is refused). Every query
  goes through `db()`, which scopes it to the current org (`core/tenancy.ts`): reads, updates and
  deletes are filtered by org, inserts are stamped, another org's row is refused. Only `core/db.ts`
  makes a Supabase client (lint enforces it), and a new table needs `org_id` and a place in
  `TENANT_TABLES` and an `org_rows` policy (`check:tenancy` enforces it); with the database lock on,
  tables are read with a token for the current org, so the database refuses other orgs' rows. People sign in as themselves and every server
  action checks the member's role first with `asRole` (`check:roles` enforces it). Work that runs on
  its own is a job (`core/jobs.ts`), run by a worker (`/api/jobs`) as the job's org; only the
  scheduler reads across orgs, and only their ids (`allOrgIds`); OPERATOR's Shopify app webhooks and its page inside
  Shopify admin, each after Shopify's signature, look a store's
  business up through one database function that returns only an org id (`org_for_shop`, `docs/shopify-connect.md`),
  and the Telegram bot's `/stop` finds a chat's links through one that returns only org and member ids (`member_for_chat`, `docs/channels.md`).
  An owner of the admin business (never the admin business itself) removes another business with all its data, after typing
  its exact name, through two service-role functions only `core/remove-business.ts` reaches (`business_files`, `remove_business`,
  every `org_id` table from the catalog, one transaction; `docs/tenancy.md`, decided 2026-12-16); its Settings > Businesses list
  reads every business's name, dates, counts and first owner's address through `admin_businesses`, and nothing else.
  The one other exception is the shared brain
  (`core/shared-brain.ts`, where many businesses are hosted): it reads counts across businesses through one database function
  (`brain_patterns`) that returns a total only when at least 5 businesses that allow it share a pattern,
  never a row, name, text, address or amount from any one business. Nothing a business wrote, and nothing
  a model wrote about one business, reaches another (`docs/shared-brain.md`). See `docs/tenancy.md`.

## Checks

`npm run check` (typecheck, lint, GraphQL validation; run `npm run schemas` once first)
and `npm run build` before every push.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
