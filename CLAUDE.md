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
and memo on an existing Mercury transaction (Bookkeeper and CFO), a Gmail draft to a lead
on the leads list (the prospecting lead finder; the owner sends it from Gmail), the same plain email to a lead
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
  0), per agent and per tool, on a connection's Tools tab or the agent page, owner only, logged on Audit;
  anything that lets an agent do more needs real runs on and a confirm. A newly given write tool starts at
  Ask me. A run may name a tool it lacks with `need_tool` (`docs/needs.md`; only from a menu built in code): that is a
  request shown to the owner, never a grant, and the run never gives itself anything. OPERATOR never moves a level up by itself: after 28 of its last 30 approvals went through unedited
  it may suggest Allow, and only the owner's tap switches it. A cap breach or breaker trip pauses it back to
  Ask me. Every refusal, cap and fresh check below (the safety floor) holds at every level. No code path may
  send, pay or post outside the gateway.
- Money: a refund to a customer's original payment is only the Shopify refund action type, inside its own
  caps (`max_refund_usd`, `max_monthly_refunds_usd`). Any other money moves only within `policies.max_purchase_usd` (start $500) and
  `policies.max_monthly_spend_usd` (start $1,500), only to payees in `vendors` (the owner adds
  rows; a payment to a new payee always waits for an approver, whatever the level), as Mercury send-money requests.
  No card actions, no transfers to personal accounts, no void or delete of a transaction,
  bill, invoice or account. Writes to existing transactions are limited to attachment,
  category and memo, by CFO and Bookkeeper. Each kind of write has its own sign-in, used only
  by the gateway through `callWriteTool`: category and memo on the `mercury_write` sign-in
  (Mercury's MCP, scope `transactions:update` only), receipt files on the `mercury_files` key
  (our own server, attach only). Paying OPERATOR itself is not an agent action: the hosted edition's own billing
  (Stripe, and the hosted edition's own Shopify Billing charges for a business made from a Shopify install,
  `core/shopify-billing.ts` called only by `ee/shopify-billing.ts`) is reached by no agent, gateway action or MCP tool.
- Shopify reads and writes go through our own MCP server (`integrations/shopify-server.ts`). Reads are
  one fixed query per tool (`core/shopify-rules.ts`). Writes are one fixed mutation per write tool
  (`core/shopify-actions.ts`), each a gateway action type that starts at Draft, called only by
  `core/gateway` through `callWriteTool`; `scripts/validate-graphql.mjs` fails on any mutation outside
  that file and `check:mcp` on one not named on the Shopify profile, except OPERATOR's own three billing mutations in
  `core/shopify-billing.ts` (the hosted edition's own Shopify Billing, which no agent calls; `check:shopify-billing`). The key, or a sign-in through OPERATOR's
  own Shopify app (`docs/shopify-connect.md`), may carry read scopes and only the write scopes the profile names;
  any other write scope is refused. A store action is granted
  to an agent only by a person: the owner on a connection's Tools tab, the agent page's Can do or a stuck run's Needs a tool strip (`docs/needs.md`), an approver on a hire card,
  or the owner's Go live of a draft that lists it (one Claude drafted included), or the owner's save of a job map whose step names it (`docs/job-maps.md`), never by a proposal. No agent deletes a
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
  every email, and the body holds no links. Emails to the owner (brief, alerts) are reports, not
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
- Numbers (money, margins, days of cover, mileage) are computed in code, not by a model.
- Live events (`docs/live-events.md`): an outside service's event reaches a business only at its hook
  address, `/api/hooks/<source>/<org>/<hook id>`, which runs as that org through `withOrg`. The hook id must
  match the one saved on Connections and the signature must check out under the business's signing secret,
  kept in the vault and opened only by `integrations/mcp.ts` (`checkHook`); a bad one is refused and nothing is
  kept. A reader in `core/event-rules.ts` keeps only named fields (never an email or street address), numbers
  worked out in code, free text cut and untrusted. An event only starts chains the owner saved with that event
  as their start, while the org and the chain are on, at most `EVENT_CAPS` times an hour and a day per chain
  (start 10 and 50), each run through `withRun`; it never picks an agent, recipient, URL, product or category.
- Agents that run in Claude (`docs/live-events.md`, slice 2): an agent with `runs_on = 'claude'` is shown in
  OPERATOR, but each of its runs, still through `withRun`, fires one of the owner's Claude routines instead of
  the runner. Code writes the fire's note, never a model; the hand-off in it is marked as data. The routine's
  token is sealed in the vault for that one agent and opened only by `integrations/mcp.ts` (`fireRoutine`),
  and only `integrations/claude-routine.ts` calls the fire endpoint (lint and `check:claude-agents` enforce
  both). At most `ROUTINE_CAPS` fires an hour per agent and per business (start 25 and 90); only a 429 or 503
  is retried, once; a refused token pauses the routine. It goes on duty only with its routine connected. OPERATOR
  asks only for the routine's trigger id and key and grants it nothing; the routine's connectors are set in Claude
  and OPERATOR doesn't list them. What the session does with them is outside
  OPERATOR's gateway, and the agent's sheet says so; the session is asked to send anything outward through
  `propose`. An approver may give such an agent one repo turned on for GitHub (`docs/engineering.md`): each run is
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
  checked right before every run that uses it; the owner grants a turned-on tool to an agent on
  the agent sheet (never a proposal); the address must be a public https host, checked
  before every request. Custom servers have no
  report or write tools. Custom write tools, if ever built, are approval cards that stay at Draft
  and are never promoted. A custom tool's reply is untrusted data and never chooses a recipient,
  URL, product or category. Hosted servers (Klaviyo, Mercury) are used where they fit;
  where one reaches more than the profile needs or doesn't fit, we run our own in the app
  (Notion, Gmail with one send tool the gateway alone calls, Google Analytics read only, Google Calendar with one private hold tool, Shopify with one fixed query or mutation per tool,
  Mercury receipt files, Klaviyo campaign drafts, Stripe with one fixed request per read tool and a
  drafts-only invoice key, Mailchimp reads and campaign drafts, WooCommerce reads and private order notes,
  HubSpot deal reads and deal moves, Meta Ads reads and ad pauses, QuickBooks Online with one fixed request per
  read tool and one write that only moves an expense out of Uncategorized Expense, Square with fixed requests per
  read tool and one write that only makes a draft invoice, GitHub read only on the business's install of OPERATOR's
  GitHub App, each call minting a token narrowed to read and to the repos the owner turned on, keeping no person's
  token; `docs/engineering.md`; a Browser that only looks at web pages for one run on the business's own Browserbase
  key, answering Claude's browser toolset, every request but a plain read to a public host stopped inside it, no
  password or card field filled, on a site's saved sign-in only for an agent the owner picked for that site (the owner
  signs in themselves in a live view; only the saved session's id is kept, in the vault), staying on that site, and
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
  make drafts or proposals through the builder's and proposals' own code (an agent made there starts off
  duty with no actions), except `finish_run`, which only saves a Claude session's result onto the run of an
  agent that runs in Claude that started it, once, labelled as the session's words, with the pull request it names only when
  GitHub shows it comes from that run's own branch, and the left-off note it names only onto that agent's own desk, as data, and the one lesson it names only as a lesson waiting for a person's Keep, checked against the evidence that run's note carried, and the one skill it names only as a suggestion waiting for the owner's Keep. `draft_skill` only saves a skill suggestion, which changes nothing until the owner keeps it in OPERATOR. `draft_brand` only saves a brand book section as a draft,
  which changes nothing until the owner keeps it in OPERATOR. `draft_project` only keeps the one project draft, which makes no project until
  the owner creates it in OPERATOR. `draft_chain` only keeps a draft
  of a new or changed chain (a new one off, a changed one on or off as saved), which changes nothing until the owner
  uses it through the Chains tab's own save and its confirm. `update_agent` may also put actions the gateway allows that agent, and
  when it starts (a schedule, by hand, a live event, after another agent), into a draft version. They change nothing
  until the owner's Go live, after a clean try, on a confirm that lists each one. No tool approves or rejects a card,
  makes a draft live, puts an agent on duty, turns the org on, grants a custom tool, raises a budget or cap, or changes
  a vendor, connection or member.
  What a tool returns is scrubbed (`scrubSecrets`) and agent-written text in it is labelled as such.
- One credential store: every sign-in and service key, including a business's own Claude key and its keys for
  other model providers (`core/model-key-rules.ts`; opened only by `integrations/llm.ts`), lives in the token vault (`core/vault.ts`),
  sealed with its org's own random data key and bound to that org; the data key is kept only
  wrapped by `MCP_SECRET_KEY` (never derived from another secret), connected on Connections.
  Only `integrations/mcp.ts` and `core/gateway` import the vault (lint enforces it). Settings in
  Vercel hold only the app's own infrastructure (Supabase, Claude, Resend for emails to the owner, Stripe
  for the hosted edition's own billing, which no agent calls, the vault key, the app's Google, Intuit and Square OAuth clients, its
  Meta app, its GitHub App and its Shopify app) and non-secret ids. Ask for the profile's scopes only, and refuse a sign-in or key
  that carries more (Google scopes, Shopify write scopes, Square scopes). Where a service offers nothing narrower
(Mailchimp keys reach the whole account; Intuit's one accounting scope reads and writes everything; Square's `INVOICES_WRITE` also publishes and cancels invoices, which our server never sends; Shopify's `write_products` also covers prices and deletes, which our
  server never sends; Meta grants permissions to a person, so one Meta Ads sign-in can
  manage ads once pauses are connected), our own server is the limit and Connections says so. No token in a prompt, log, error or the
  browser (`scrubSecrets`); requests carrying a token or code never follow redirects. A refused or
  expired sign-in pauses until the owner signs in again. See `docs/mcp-everywhere.md`.
- Handbook (`docs/handbook.md`; the brand book is its Voice chapter): only kept sections reach agents (the handbook card
  in every run, the `handbook` tool, `get_handbook`); every draft waits for the owner's Keep. Its interview is runs of the
  company seat agent through `withRun`, at most $0.25 a message, whose only tools save a draft; an agent an owner gives
  `handbook_draft` stages a draft (never of Products, and a department page only for its own seat) and never keeps one. It guides voice, audience and how the business works, is never a
  source of product facts (the card says so), and a policy in it never changes a cap or what an agent may do; the gateway
  and integrations never read it (lint).
- Desk (`docs/desk.md`): each agent's notes and files stay between runs, in its org, read and written only through
  `core/desk.ts` and `core/memory.ts`. A model writes only to its own desk, within caps in code (`core/desk-rules.ts`); lines
  and files from the web, email or a custom tool stay marked as data; the gateway and integrations never read the desk (lint),
  and nothing on a desk chooses a recipient, URL, product or category. A long run continues across jobs through `withRun`,
  inside its own step, cost and time caps and the agent's daily budget.
- Hand-offs (`docs/handoffs.md`): an agent hands work only to an agent in a seat directly under its own on the org chart,
  read from the chart in code at each hand-off, and only at the level the owner set for it on Can do (Hand out work: Off,
  Ask me or Allow; it starts at Ask me, and only an owner's tap moves it). A hand-off starts only from a person's ask. Every
  hand-off is a run of the agent it goes to, through `withRun`, with that agent's own tools, Can do levels, daily budget and
  department budget; it lends nothing from the caller. Caps in code (`HANDOFF_CAPS` in `core/handoff-rules.ts`): depth 3,
  4 hand-offs per run, an ask's budget (start $1, at most $5), 30 minutes per ask, 20 hand-offs an hour and 100 a day per
  business. The task is a model's words and the result is data: neither picks a recipient, URL, product or category, and
  neither is ever an approval.
- Questions (`docs/inbox.md`, Answer cards): an agent asks the owner a question only while its Can do row Ask you
  questions is Allow (where it starts, decided 2026-12-09; only the owner's tap changes it, a breach pauses it to Off),
  within caps in code (`QUESTION_CAPS` in `core/question-rules.ts`: 3 open per agent, 10 a day per business, one re-ask).
  It sends nothing outside the business. The question and its options are a model's words and the pick is data: an
  answer is never an approval and never picks a recipient, URL, product or category. An answer, or the default once it
  expires, starts at most one follow-up run through `withRun`; a default starts it only while the business and real
  runs are on, and that run is not offered the question tools.
- Projects (`docs/projects.md`): a project's mode (Watch, Ask me or Go; a new one starts at Ask me, decided 2026-12-09) decides
  only who starts its tasks, never what an agent may do; only the owner's tap moves it, and Go needs real runs on and a confirm.
  Every task and every check-in of its owner agent (each morning and when a task reaches Check, only while the business and real
  runs are on) is a run through `withRun` with that agent's own tools, Can do levels, daily and department budgets, inside the
  project's budget and `PROJECT_CAPS` (`core/project-rules.ts`: start $5, at most $50; 10 active projects, 30 open tasks, 3 doing,
  4 per check-in, 6 check-ins a day). A check-in holds only its three tools (plan a task, check a task in Go, a note) and its plan
  is checked in code; at Ask me it waits for an approver's Go and closes after a day. A project's owner agent sits in the chief of
  staff's seat or a head's seat; a task goes only to the owner agent or an agent directly under its seat, read from the chart each
  time it starts. A budget run out or 3 failed runs in a row drops Go to Ask me. A task may run one of the business's saved chains
  (only the owner adds one): it starts as Run chain does, each step a run of its own agent through `withRun`, and the chain's
  end moves the task. A project template in a pack holds only words (no tools, actions or grants), and a project draft (from
  the chief of staff's chat or `draft_project`) makes no project and starts nothing until the owner creates it. Tasks, plans,
  notes and results are a model's words and data: they never pick a recipient, URL, product or category, never change a cap, and are never an approval; the
  gateway and integrations never read them (lint). A project may start from one of the business's numbers (decided
  2026-12-11): code reads it when the project is made and each morning, writes its name, Done when and pace, and works out
  its light; the number never picks an agent, recipient, URL, product or category, and no model writes it. Until Start project the
  project is in Planning: it starts nothing and is dropped after 7 days; an opening check-in while it is in Planning holds only Plan a task and Note,
  run by the head code picks (the one whose department reads the number, else the chief of staff), and its plan waits on the owner's edit and Start.
  A head's opening check-in may also suggest one hire from a menu built in code (built-in agent packs on a connected tool, never a fixed
  agent); the suggestion hires no one, the owner's Add to plan files the normal hire card, and a step for the hire never starts before
  an approver hires it and it is on duty.
- Jobs (`docs/job-maps.md`, decided 2026-12-12): a job is a map of steps (a model, a tool action, code or the owner) that
  OPERATOR runs in order; in code, job maps (`core/jobmaps.ts`, `JOBMAP_CAPS` in `core/jobmap-rules.ts`: 40 steps, a run's
  budget start $5 and at most $50, $2 a step, 3 steps at once, one retry, 10 runs at once per business). Only the owner saves
  a map, and saving is the grant: each model or tool step gets its own hidden doer (an `agents` row, `shown = false`) holding
  only the step's read tools and its one action any agent may be given, which starts at Ask me like any new write tool. Every
  step is a run of its doer through `withRun`; a tool step only proposes through the gateway and holds until its card is
  applied. Preflight checks every step before a run starts. A practice run delivers nothing (staged actions are only
  previews) and never reaches `callWriteTool`. Done is checked in code, numbers come only from code steps or the owner, and
  outputs, previews and answers are words and data: they never pick a recipient, URL, product or category, never change a
  cap, are never an approval, and the gateway and integrations never read them (lint).
- Learning (`docs/learning.md`): an agent may suggest a lesson only at the end of a work run that finished, at most one,
  citing evidence code handed it (its drafts' outcomes, the owner's ratings, its number, failed runs); code refuses one with
  no evidence or holding an address, phone number or link, and stores it as data. Caps in code (`LESSON_CAPS` in
  `core/learning-rules.ts`: 3 waiting per agent, 20 per business, 14 days). A lesson loads only after a person keeps it (the
  agent's own: an approver; a department, everyone or the Handbook: the owner), and then it is a note that never changes a
  cap or what an agent may do. Before → after numbers are worked out in code; OPERATOR never keeps or forgets a lesson by
  itself. The gateway and integrations never read lessons or evidence (lint).
- Revisions (`docs/trust.md`, approval cards slices 1 to 3): an approver may edit a draft's words on its card, send it
  back with a note, or talk to the agent that wrote it; only the text fields `EDITABLE` lists per kind (`core/edit-rules.ts`) can change, never who it goes to,
  a list, a target, an amount, stock, a refund, a discount, shipping, an ad pause, a category or a web form, and the
  gateway checks edited words again as a fresh proposal. A send-back's revision is one run of the agent that wrote it
  through `withRun`, with no tools, that changes only those words and comes back through the gateway as a new card at Ask
  me, within `REVISE_CAPS` (`core/revise-rules.ts`: 3 revisions per draft, 20 a day per business, $0.50 each; a project's
  draft charges its project). A talk message is one run of that agent through `withRun` with its read tools only, no
  write, report or chat tools, within `TALK_CAPS` (`core/talk-rules.ts`: 10 messages per card, $0.25 each); its replies are
  the agent's words and data, and nothing in a talk approves, sends or changes the draft; Revise with this sends it back with
  the approver's own lines as the note. An edited or sent-back draft is not clean for Allow. A lesson from an edit or a note
  waits for a person's Keep like any other.
- Skills (`docs/skills.md`): a skill is words (a title, when to use it and steps) the business keeps in its library,
  versioned; it never grants a tool or an action, never changes a cap or a level, and never picks a recipient, URL, product
  or category. Only the owner adds, edits, goes back on or switches on a skill for an agent (decided 2026-12-10), within caps
  in code (`SKILL_CAPS` in `core/skill-rules.ts`: 100 per business, 12 on per agent, steps 4,000 characters); code refuses a
  skill holding an address, phone number or link. A run is told its switched-on skills by title and when to use them and opens
  one's steps with `skill_read`, which comes with the desk and never through Can do or a playbook. Its Uses are hints, never
  grants. An agent may suggest one new skill or better steps for one it opened, only at the end of a work run that finished
  (an agent in Claude through `finish_run`, a member's Claude through `draft_skill`); it is stored as data in
  `skill_suggestions` (2 waiting per agent, 10 per business, 14 days), changes nothing, and becomes a skill or a version only
  through the owner's Keep. Built-in skills (`skills/`) and community skills (Operator-A/packs `skills/`, matched to their
  sha256 and checked again in code) land in the library on for no one, as does an imported SKILL.md (words only); a newer
  built-in or community version is offered, never applied by itself; an agent pack may carry skills, words only. The gateway
  and integrations never read skills (lint).
- Ops check (`docs/ops.md`): OPERATOR checking on itself for the owner is code only (no model, no agent, no run): fixed
  rules over the business's own rows, read through `db()`, every number worked out in code. It changes nothing by itself:
  each fix is a link or an existing action behind its own confirm and role check (`setEnabled`), and it never grants a tool,
  raises a budget or cap, moves a Can do level or turns the org on. Error text it quotes is the run's words and never picks a
  fix. Only Fix-now rows email, through `integrations/email.ts`, once then at most every 24 hours; `get_ops_check` only reads.
- Channels (`docs/channels.md`): an approver's own Telegram chat, linked only by that person with a one-time code (only its
  hash kept, 10 minutes, once), gets their own new cards. Code writes every message; a card's title and draft are labelled
  as the agent's words, with links, email addresses and phone numbers taken out, in plain text, and never carry a lead's
  email or street address. Link buttons go back to OPERATOR only. Approve and Not now buttons come only on a card of a kind the
  Inbox can approve all at once (never money, refunds, discounts, stock, shipping, first emails or a new payee), and
  option buttons on a question; each is a one-use token (only its hash kept, 24 hours, for one member and one card). A press
  reads the token, the linked chat, the member's role, real runs and the card again, then decides only through
  `core/decide.ts`, the same decide code the Inbox's actions call after `asRole`. Nothing typed in a chat approves,
  rejects or answers anything, and nothing in one picks a recipient, URL, product or category. At most one message every
  15 minutes and `CHANNEL_CAPS` (20) a day per person, none in their quiet hours. Only `integrations/telegram.ts` calls
  Telegram, only `core/channels.ts` and the bot's webhook (Telegram's secret header first) reach it, and channels reach
  the gateway only through `core/decide.ts` (`check:channels`).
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
  business up (billing webhooks included) through one database function that returns only an org id (`org_for_shop`, `docs/shopify-connect.md`),
  and the Telegram bot's `/stop` finds a chat's links through one that returns only org and member ids (`member_for_chat`, `docs/channels.md`).
  The one other exception is the shared brain
  (`ee/brain.ts`, cloud edition): it reads counts across businesses through one database function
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
