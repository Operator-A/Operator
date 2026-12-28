# Jobs

A job is a map of steps a business would otherwise do by hand, and OPERATOR runs it. Decided 2026-12-12: jobs become the
core of OPERATOR; projects, chains and hand-offs fold into them and are deleted (slice 2), and agents are born from steps
that prove themselves (slice 3). Spec: "OPERATOR: Jobs spec" (Build Board epic 810).

"Job" is the word in the app. In code they are job maps (`core/jobmap-rules.ts`, `core/jobmaps.ts`, tables `job_maps`,
`job_map_runs`, `job_map_steps`), because `jobs` is already the work queue (`core/jobs.ts`).

## A map

Each step has a name, what goes in, what comes out, when it's done, and which steps above it it waits on (a step may only
wait on steps above it, so a map can't loop). Who does it:

- **A model**: any listed model the business has a key for, with the step's own instructions and read-only tools.
- **A tool action**: a model that proposes one gateway action any agent may be given (product copy, a campaign draft, ...).
  It becomes an approval card at the step's level (a new write tool starts at Ask me), and the step holds until the card is
  applied. A turned-down, expired, refused, failed or sent-back card blocks the step.
- **Code**: a calculation from a menu in code (plus, minus, times, divided by, divided by and rounded up) over earlier steps'
  numbers or numbers typed into the map. No model ever works out a number.
- **You**: tick done, pick one of the choices, type a number, or write a short text.
  A pick's choices are typed into the map (for the same choices every run, like yes or no) or, with **From an earlier
  step** (decided 2026-12-15), the lines an earlier step that writes words handed on, worked out in code when the run
  gets there (`choicesOf`, `pickChoices` in `core/jobmap-rules.ts`; at most 8, 300 characters each). The answer is
  checked against those, read from the run's own rows, never the request; the step it reads is told to write one choice a
  line; nothing to pick from blocks the step. The choices are a model's words and data: picking one only hands that line to
  the next step. Job chat and `draft_job` write `from` and turn stand-ins like "Idea 1" into it (`cleanDraft`).

At most 40 steps (`JOBMAP_CAPS`). A job has a budget per run: start $5, at most $50.

Saving a map is owner only: it makes or updates each model and tool step's **hidden doer**, an `agents` row with id `s_…`
and `shown = false`, whose spec is the step's own how (model, instructions, tools, the one action). Saving is the grant: no
proposal, model or request names a doer or a tool for it. Hidden doers are left out of the business's agent lists (the
roster, OPERATOR's MCP `list_agents`, the Ops check).

## A run

Start runs **preflight** first: every model step's provider has a key, every tool is connected, and (for a real run) real
runs are on. Every model, tool, picture, compare or video step must have its doer, which only the owner's save gives
(`unsetSteps`): a map that was never saved is one row, "Steps 1 and 3 aren't set up yet", with Save the map. Each problem
comes back with one fix link, and nothing starts until all are fixed. A cost under a cent reads "under $0.01" (`moneyWords`).

"Connected" is one answer for the menus and preflight (`core/tool-gap-rules.ts` `toolGaps`): every sign-in or setting a
tool needs (the Browser's own key for Look at web pages), and for an action the gateway's write sign-in that applies it
(Klaviyo campaign drafts, Stripe invoice drafts…). Tools behind the same missing sign-in fold into one row whose button
opens that connection's Sign-ins tab with a Back to the job link; a step that sends a form also needs a site marked Can
send forms (Web's Sites tab). The button always opens one connection, a server's own page for a tool turned on from it,
never the whole list. A tool this version has no name for (a page left open across an update is answered by the version it
was loaded from) says the page may be out of date with Reload the page, and a server tool that was turned off or removed
says so with Edit the map; neither ever shows the tool's id. `check:preflight-tools`.

Then `advance` moves the run: a step starts once every step it waits on is done. Your steps wait for you; code steps work
out their number at once; model and tool steps are queued as `jobmap_step` work (at most 3 at once per run), each a run of
the step's doer through `withRun` (trigger `job`), inside the doer's daily budget and the job's budget left (at most $2 a
step). The model gets the step's words plus what the steps it waits on handed on, marked as data.

**Done is checked in code.** A model step's result must open with `DONE` (or `NOT DONE: why`); anything else, or a "could
not" under DONE, is not done. A step that isn't done goes to **Blocked** (see "A stuck step's way out" below); it runs once
more by itself only when code has a new note for it (no DONE line, nothing handed back, or a result too long). A
blocked step holds the steps after it; the rest of the job goes on. The run is done when every step is.

**A tool step with more cards than one run may stage goes on in batches (decided 2026-12-16).** One run stages at most
`MAX_ACTIONS` (10) cards, and that limit is unchanged. When a tool step's run stages at least one card and doesn't say DONE
(at 10 cards, or out of turns short of it: found 2026-12-17, 6 cards then the step limit), code (`nextBatch`) queues the next batch of the same step instead of a retry: a fresh run, with fresh tries, told in code which
cards earlier batches staged (their titles fenced as data), and the runner refuses a second card for the same target
(`already`). The cards are kept on the step's row (`previews`, and `action_ids` on a real run), and the step holds until
every batch's cards are applied. At most `JOBMAP_CAPS.batches` (5) batches a step, each inside the step's cap and the job's
budget; past that it blocks and says so. The queued step carries `Next batch: N` (`nextBatchWhy`), so a short batch still
counts toward the 5. A run that staged nothing isn't progress and takes the usual not-done path. Run again starts the batches over. Every card still waits at the step's own level.

The scheduler (`/api/dispatch`) moves every running job on each round, so a step holding on a card settles once the card is
applied. Stop ends a run: nothing more starts, and cards already made stay in the Inbox.

## Practice run

The whole job on real data with real models, but nothing leaves the business: model steps run as previews (trigger
`preview`, nothing delivered), a tool step's staged action shows as a preview on the step instead of a card, and your steps
are answered on the page. Model costs count against the job's budget. Practice runs don't need real runs on.

## Rules

- Every send, write and dollar is still a gateway action type at the doer's level; the engine never calls the gateway's
  writes itself, and a practice run never reaches `callWriteTool` (`check:jobmaps`).
- Outputs, previews and answers are a model's or a person's words and data: they never pick a recipient, URL, product or
  category, and the gateway and integrations never read them (lint).
- Tables carry `org_id`, sit in `TENANT_TABLES` with an `org_rows` policy; every action checks the role first (save and
  archive: owner; start, answer, Run again, stop: approver) and is logged on Audit.

## The step editor and a running job (decided 2026-12-12)

The editor builds each step from what the business's connections can actually do:

- **Goes in** is a pick of earlier steps' outputs (the steps it waits on); a model or tool step also ticks what it reads,
  grouped by connection (each tool's read tools with one line on what they return). Connections that aren't connected fold
  into one line with a link to Connections. The OPERATOR agents tools stay out of jobs. Every tool a connection lists on
  its Connections page shows here too (2026-12-14): reads the owner turned on (a hosted server's own, `h_<server>__<tool>`,
  or a server they added) may be ticked, and a hosted server's read-only tools that are off can be turned on from the box
  (owner, real runs on, the same `hostedToolUse`); the writes no step may pick show folded, with why. Save and preflight
  check against `jobCatalogNow()`, so a tool turned off since stops the save or the start; a draft from words holds
  catalog tools only.
- **After it's done** (every connector tool in jobs slice 2, decided 2026-12-23): three report tools sit in their
  connection's box with the reads, marked "after it’s done": Write a Notion page (Notion), Email me the result (Email to
  you) and Add leads to the leads list (Control Room). No other report tool may be ticked (`STEP_REPORTS`,
  `core/job-report-rules.ts`). Code delivers them once a real run's step finishes, from its result, with no approval card,
  because each only reaches the owner, the business's own Notion or its own leads list; a practice run delivers nothing.
  Write a Notion page goes under **Goes under**: the default page (Connections › Notion, Sign-ins tab, owner only, checked
  with Notion; `notionPickJobPage`) or a page for this step, pasted on the step. `saveJob` checks a step's page with Notion
  and keeps Notion's title; a real start checks every page again (`reachPages`) and preflight stops a step with no page
  or one OPERATOR can't reach. A draft from words never holds a report tool, and a chat about a saved job keeps the step's
  (`keepReports`). Add leads still proposes first emails through the gateway only when the step's action is Draft an email
  to a lead.
- **No agent-era leftovers** (every connector tool in jobs slice 3, decided 2026-12-23): the receipt matcher, its Inbox
  photo card, the morning brief, the daily-numbers report tool and the team tools are gone. Every write in the menu is one
  any agent may be given, so no write is shown as held to a named seat.
- **What it does** (a tool step) is one pick from the connected tools' writes any agent may be given. Its Done when
  defaults to "Every card it proposes is applied".
- **Tell the model** holds the step's instructions.
- **Comes out** is worked out from the step, never typed: a model step is Text or One per item (a list the next step works
  through, one item per line); a tool step makes an approval card for each item with its write; a code step a number; yours
  your tick, pick, number or words (`outWords`, `inWords` in `core/jobmap-rules.ts`).

While a run goes, its page moves: the working step lifts with a sweeping bar and its dot rings, a done step's dot pops and
the line below it fills, and a step waiting on you glows. Under a working step a line in code's words says what it is doing
now (Starting, Reading Products, Staging a card: Product copy, Writing, Wrapping up), from its run's own steps. The page asks
`/live/job` (a GET route, not a server action, so it never holds up your own taps) every 3 seconds (`PULSE_MS`) while it is
visible; it only reads, and the page is drawn again only when a step's state changed, at most once every 5 seconds through
the refresh gate (docs/speed.md rule 18). All motion is off under prefers-reduced-motion.

## When a job starts, and chains moved in (slice 2, part 2)

A job starts **by hand** (Start on its page) or **on a schedule**: days of the week and a time in the business's own time
zone (`JobStart`, `readStart`, `startWords`, `startsBetween` in `core/jobmap-rules.ts`). Every 15 minutes the scheduler
(`/api/dispatch`) asks which scheduled starts fell in the last hour; each is claimed once on `job_maps.last_fired_at`
(`claimDueStarts`), and only while the business is on. It starts as a real run through `startRun`, so preflight checks
every step first; a start preflight stops runs nothing and its first fix shows on the job's page (`start_note`).

A job may also start **when something happens** (job starts slice 1, decided 2026-12-19): one event a connected tool sends
(Shopify new order or refund, Stripe invoice paid or payment failed), saved in the same `start` as `on` (`{ event, min }`)
with `busy` (`wait` or `skip`). Only the owner's save turns it on, and it starts only while the business is on, within
`START_CAPS` (`core/job-start-rules.ts`), through the same `startRun` and preflight; every step of that run is told the
event's named fields, fenced as data. How it travels, the wait line and the caps: `docs/live-events.md`.

And **from another app** (job starts slice 2, decided 2026-12-19): `start.link`, a start address with the job's own token
(made by the owner, only its hash kept), within the same caps and preflight; Send a test starts a practice run. See
"Start link" in `docs/live-events.md`.

Migration `20270227090000_job_starts.sql` (additive): `start`, `last_fired_at`, `start_note`, `from_chain` on `job_maps`.
Saved chains could be moved into jobs here until the chains engine was removed (part 3c, below); `from_chain` stays as
history.

## Projects and hand-offs removed (slice 2, part 1)

Projects (their tasks, check-ins, plans, numbers and hires), hand-offs and asks, the Needs a tool strip and `need_tool`, the
project MCP tools (`list_projects`, `get_project`, `draft_project`) and project templates in packs are gone; a job is the
one way to run work in order. Their tables are dropped by `20270226090000_drop_projects_handoffs.sql`, which also narrows
`jobs.kind` and deletes the Hand out work rows on Can do. Old runs keep their history (trigger and any needs they named).

## Home is Jobs, and the old agents hidden (slice 2, part 3a)

Home (`/`) is the Jobs page; a business still setting up goes to `/start` first. Since the Overview map (docs/overview.md, decided 2026-12-13) Home shows the jobs as a map by department, and this list is its List view (`/?view=list`; `/jobs` opens it). The Company page (Today) is deleted with
its Overview, Inbox strip, follow-ups, brand book card, Scoreboard card and the Departments chart; a skipped setup-check
finding now stays on its tool's card, last, with Open again. The menu is Jobs, Inbox, Handbook and Skills (since the simpler menu, decided 2026-12-22: Feed, Jobs, Inbox and Handbook), then Activity
and Connections; the departments, Packs and the team's Ask bar and pill left it. Old links to the Company page's tabs
(`?tab=`, `?agent=`, `?ask=`, `?add=dept`) now just open Jobs.

Migration `20270228090000_hide_agents.sql` hides every agent that isn't a job step's doer (`s_*`): it keeps
`enabled` in `was_enabled`, turns the agent off duty, sets `shown = false` and stamps `hidden_at`. Nothing is deleted:
runs, results, lessons and approvals stay, and putting `enabled = was_enabled, shown = true` back undoes it.

## The old pages gone (slice 2, part 3b)

Saved chains were cleared on 2026-12-13 (a new empty flow version per business; old versions kept). The pages for agents
(and new agent), departments (with their settings, export, Ask and handbook pages), Packs, the chief of staff's Ask page and
the crew are deleted, with the code and CSS only they used: the Can do grid, desk editing and uploads, long-run settings,
Scoreboard picks, hire, train and retire buttons, code work, Go live of a draft version, pack install, upload and export,
department and seat editing, and the chains board. Settings > Schedule is now only the switch that lets jobs start on their
own. Turning the business off no longer takes every agent off duty, so a job's step doers stay ready for a job started by
hand. Write tools are given only on a connection's Tools tab or by saving a job map.

## The chains engine gone (slice 2, part 3c)

The chains engine and everything only it needed is deleted: chain steps and their queue kind (`chain_step`), agent
schedules (an agent runs only as a job's step or by hand), Wait for my OK cards, Ask a model and Make an image steps,
chain drafts and the `list_chains`, `get_chain_run` and `draft_chain` MCP tools (`update_agent` no longer takes starts),
starting on an approval, the Jobs page's Move your chains into jobs, pack chains and schedules, and the Ops check's
silent-schedule and idle-agent rows. A live event was still checked and kept, but started nothing (`NOTHING_STARTS`) until job starts slice 1 let jobs start
on events (decided 2026-12-19). A long run's next hop moved to `core/long-hop.ts`, and the day sets to `core/days-rules.ts`.
Migration `20270302090000_no_chain_steps.sql` deletes queued chain steps and narrows `jobs.kind`. The old tables
(`crew_flow`, `chain_fires`, `chain_oks`, `chain_images`, `chain_drafts`) stay for history; nothing reads or writes them.

## Departments as a label (decided 2026-12-13)

A job may carry a department, a plain label such as Marketing or Ops (`job_maps.department`, at most 40 characters, one
line, no links or addresses; `readDept` in `core/jobmap-rules.ts`). The Jobs page groups jobs by it, A to Z, with jobs that
have none last; with no labels at all it stays one list. The editor offers the old departments' names and the labels already
on jobs as quick picks (`deptNames`). A department is words only: no head, seat, budget, chat or org chart, and it never
changes preflight, a cap or what a step may do. Migration `20270301090000_job_departments.sql` adds the column.

## Setup ends on your first job (slice 2, part 3d, decided 2026-12-13)

Setup is Your tools, Your AI, the Brand book, then **Your first job**: one line on what a job is, then **Make your first
job** (finishes setup and opens `/jobs/new`) or **Not now, go to Jobs** (`setupFirstJob`, `docs/setup.md`). Pick your tasks,
First run, the task catalog and installing department and agent packs are deleted, with the packs pages, the market,
uploads and the `list_packs` MCP tool. A new business starts empty with its owner; the only pack left is setup's Chief of
Staff, installed off duty for the store snapshot and the brand interview (`docs/packs.md`). Community skills stayed
until skills were removed (decided 2026-12-22). No migration.

## The agent tools gone from Claude's connection (slice 2, part 3e, decided 2026-12-13)

OPERATOR's MCP server no longer makes, changes or tries agents: `create_agent`, `update_agent`, `try_agent`, the try code
(`core/agent-try.ts`) and Settings > Connected apps' Move an agent from a Claude project guide are deleted. A member's Claude
still reads OPERATOR, drafts handbook sections (and skills, until they were removed, decided 2026-12-22), and finishes runs of agents that run in Claude.
No migration.

## Proposals and Claude's agent reads gone (slice 2, part 3f, decided 2026-12-13)

Proposals (hire, give a read tool, new tool, retire, goal, change or move an agent, new department, a skipped setup check
finding coming back) went with the agents and departments they changed. Deleted: the proposal pages (`/proposals`), their
store and rules (`core/proposals.ts`, `core/proposal-rules.ts`), the department draft code (`core/departments.ts`,
`core/department-rules.ts`), the agents' `propose` tool, the Inbox's proposal cards and History rows, the scheduler's
skipped-finding returns (`returnSkipped`), the Find a tool page's "For the proposal you said yes to" box, and from Claude's
connection `propose`, `list_agents`, `get_agent` and `get_company` (with the agent scoreboard line they returned,
`core/scoreboard.ts`). A skipped setup check finding stays skipped on its tool's card. An ask for a built-in connector is
the owner's own words. Old `proposals` rows stay in the database, unread. No migration.

## Goals gone (slice 2, decided 2026-12-13)

A job's own steps and its done checks say how the work went, so goals went too. Deleted: the goal pages (`/goals/<id>`,
its edit form), the goal store and form (`core/goals.ts`, `core/goal-form*.ts`, `dashboard/goals.ts`,
`dashboard/goalActions.ts`), the daily goal reading (the scheduler's `queueGoalReadings`, the `goal_reading` job,
`core/goal-reading*.ts`), the heads' Goal progress tool (`goal_progress`), goal lines and "behind" rows in the morning
brief, the Ops check's "stopped updating" row, a goal as an agent's scoreboard number (it reads as none now) and in
Did it help, a pack's starting goals (still a list in the file, never installed), and the built-in connectors' number
sampling that only fed the goal picker (`core/builtin-numbers.ts`). Numbers from a server you added stay: Settings' cost
of goods picks one (`core/measures.ts` `ownMeasureDefs`), and Connections lists them under Numbers. Migration `20270303090000_no_goals.sql` deletes
queued goal readings and narrows `jobs.kind` (run on the owner's go); the `goals` and `goal_readings` tables stay for
history, unread.

## Weekly plans and old page links gone (slice 2, decided 2026-12-13)

Heads' weekly plans went with the heads: the `week_plan` and `plan_week` tools, `core/plans.ts`, `core/plan-rules.ts`,
the Inbox's "job for you" FYI and its Mark done (`planJobDone`). The `plans` table stays for history, unread; no
migration. Every link that opened a removed page now goes somewhere that exists: a link about an agent opens its runs
on Activity (`dashboard/agent-href.ts`), a missing tool points at the connection's Tools tab, the Ops check's budget
rows open the runs, a live run in the header opens the run, and the Ask and Discuss buttons (run brief, Inbox) are gone
with the Ask pages. The agent page's leftover Desk tab, greeting and helpers were deleted. `check:links` fails on any
address in `app/`, `dashboard/` or `core/` whose first part isn't a folder under `app/`.

## Fixes from the first real practice run (2026-12-13)

The first practice run of a real job (Write product pages, in a pre-launch store) found three things, fixed together:

- A step's model finishes with a plain result, not a run brief: a brief rewrote the result into one summary line, so the
  `DONE` line and the list the next step needs were lost and every model step read as not done.
- `readDone` takes `DONE: what it did` on one line as done, and `DONE (partial): why` or `Partly done` as not done with its
  own words as why.
- Product copy can ask for one product type (`product_type`) and shows the first 600 characters of each description with its
  full length counted in code, so a store's whole list reaches the model instead of being cut off part way.

The page also no longer breaks on a step saved without `waitsOn`.

## Why a step is blocked (2026-12-13)

A blocked step says who has to act and what to do, read in code from the reason the engine wrote (`blockOf` in
`core/jobmap-rules.ts`): a chip (Needs you, Not your fault or Safety rule), What happened in plain words (with the model's own
words quoted when it said why), What you can do, at most two buttons (Save the map, Raise the budget, Edit what you told it,
Open the card, Run again, Sign in again or Sign in to the site; map changes and sign-ins stay
owner only) and Details, which folds the engine's own reason. A red bar under the
job's title jumps to the first blocked step. `check:jobmaps` fails on any reason the engine writes that `blockOf` doesn't know.

## A stuck step's way out (jobs unblock slice 1, decided 2026-12-17)

Before, a model step that said NOT DONE ran once more with the same tools and the note "last try wasn't done", and none of the
13 real blocks that did so got through. Now code reads what happened on the step's own run first (`stuckOf` in
`core/unstick-rules.ts`, the facts read by `core/unstick.ts`), in this order:

- **A connection it read is paused** (the call's error opens with "<name> is paused" and it is paused now): the step blocks
  with **Sign in again**, a link to that connection's Sign-ins tab.
- **A page asked for a password** (`integrations/browser-server.ts` writes the page's host on the call when it shows a
  password box): every job step opens a signed-in site signed in (decided 2026-12-18; the per-step "Let this step use your
  sign-in" is gone), so a password page means there's no working sign-in for that site, or it ran out. The box links to
  Browser, Sites: the owner signs in there themselves (OPERATOR never types a password), and the step starts again by
  itself once the site is signed in. An old "give" reason reads the same way.
- **The browser never opened a page**: a Browserbase 429 (too many open) waits for the scheduler's next round (at least
  `UNSTICK_CAPS.busyWaitMs`, 2 minutes) and tries again, at most `UNSTICK_CAPS.busyWaits` (2) times, then blocks as Not your
  fault; any other start failure blocks with Run again.
- Otherwise the model's own words stand: **Not done**, quoted, with Edit what you told it and Run again, and no blind retry.

Each reason opens with `Fix:` (or `Browser busy:` while waiting) so `blockOf` reads it back; a model's words only ever follow
"In its words:" and never pick the fix. Each scheduler round (`tickJobRuns`, `resumeFixed`) starts again by itself a blocked
step whose fix is in: the connection is signed in again, or the site is signed in and the step is picked. A step waiting on a
sign-in the owner has since saved moves to the one-tap give. The Sites list names a step by its job and step, never its id.
`npm run check:unstick` tests it.

## Gaps and questions (jobs unblock slice 2, decided 2026-12-17)

**Done, with gaps.** A model or tool step may finish with the first line `DONE WITH GAPS` and one `GAP:` line per missing
thing (`readDone`; at most 5 of 140 characters, `JOB_ASK_CAPS` in `core/job-ask-rules.ts`). The gaps are kept on the step
(`job_map_steps.gaps`), shown on it as "Done, with gaps", and handed on to the next step under "Gaps (what this step
couldn't find)", so they also reach the run's Recap.

**If something's missing** is each model and tool step's setting (step editor, saved on the map as `missing` only when it
differs from where it starts): **Carry on and note it** (model steps start here) finishes with the gaps; **Stop and ask me**
(tool steps start here, since a gap there means a card wasn't made) turns the gaps into a question with Carry on / Stop the job.

**A question.** A step may call `ask_you` once a try with one short question (at most 140 characters; 2 to 4 options or a
typed answer; a why line). The tool only holds it; after a finished run code saves it on `job_map_steps.ask` and the step
waits as **Needs you: <question>** (state `yours`), on the job page, in Inbox and as a Telegram card. Nothing else in the job
stops. An approver answers (or skips the step); the answer is cleaned in code and goes into the step's next try fenced as the
owner's words (`answerNote`). **Remember this for next time** (owner only) is one of four choices (saved rules slice 2): just
this once; this step (a line Edit map offers under the step, "From your answers", that goes into the directions only through
the owner's Save); this whole job or every job in its department (the owner's edited line added to those saved rules,
`docs/rules.md`). **Saved rules**
(`docs/rules.md`, decided 2026-12-22): every model, tool, compare and Claude task step also reads its department's and its
job's rules, fenced as the owner's words before its own directions (which win); a job's rules are at `/jobs/<id>/rules`. Caps in code: one question a
try, 2 per step per run, 10 a day per business; a question waits 7 days, then the step blocks. A question asking for a
password, card number, key or code is refused, and so is a typed answer that looks like one. Code's own causes (slice 1) come
first: a step that hit a paused connection or a password page gets its fix, not a question. Before
`20270317090000_job_step_ask.sql` is applied, a step that asks blocks as Not done and gaps only travel in its output.
`npm run check:job-ask` tests it.

## A decided card moves its job on at once (2026-12-13)

A tool step holds until its cards are applied. Approving, turning down, cancelling, retrying, editing or sending back a card
now moves every run holding on it on right after the response (`wakeHoldingRuns`, reading the cards' own status again), so
the next step starts within seconds instead of at the scheduler's next round (up to 15 minutes). The scheduler still moves
running jobs on every round, now after it applies trusted actions, as the fallback.

A tool step with truly nothing to propose (an earlier pick says not to, or nothing qualifies) stages nothing and starts its
result with `NOTHING TO PROPOSE: why` (`readNothing`). Code takes that only when the step staged no action at all and a why
is given; the step is then done with "Nothing to propose: why" as its output and the job goes on, instead of blocking with
"No card was made". Any staged action takes the normal card path.

## Hand off a step (slice 3a, decided 2026-12-13)

- **Ask me / Allow on a tool step.** A step that sends or saves shows its level on the job page. The level is the step's own
  hidden doer's trust level for its one action (`trust_levels`, `core/trust.ts`), the same row a connection's Tools tab would
  set, so every rule there holds: Ask me is open to an approver; Allow is owner only, needs real runs on and a confirm, and is
  Act with an undo window (`undo_window_minutes`), never plain Act. `setStepLevel` and `answerStepOffer` read the doer and the
  action from the saved map, never from the request. A cap breach or breaker trip still pauses it back to Ask me.
- **OPERATOR suggests Allow** after 28 of the step's last 30 cards went through unedited, as for any agent (`refreshOffer`).
  The suggestion shows in the job's Hand off a step box (owner: Allow it / Keep asking) and in the Inbox; it never switches by
  itself.
- **Check it first** on a model step (off by default). With it on, the model's words wait (state `yours`) for a person's
  Looks good, which moves the job on, or Send back with a note (at most 600 characters), which runs the step again with the
  note labelled as the person's words. Both are approver actions and audited (`check_job_step`). After 28 of the last 30 checks
  went through, the box suggests turning the check off; only the owner's save of the map turns it off.
- **Your steps reach you.** Every step waiting on a person (a tick, pick or number, or a check) is an Inbox card (source
  `step`, id `js_<step id>`), counts in the red Inbox count, and goes to a linked Telegram chat as YOUR STEP for members who
  want questions. Nothing typed in a chat answers it; the button opens the Inbox card.

## Born teammates (slice 3b, decided 2026-12-13)

- **The offer.** When a model or tool step comes back clean 10 runs in a row (real runs only: done the first time, never
  sent back, no card edited), OPERATOR offers it in the Inbox (an FYI, never red; the owner names it on the card). Only the owner's tap
  makes it a teammate, under a name the owner types (`readName`: no links or addresses). Not now starts the count again.
  At most 30 teammates per business (`TEAMMATE` in `core/teammate-rules.ts`).
- **What a teammate is.** The step's own hidden doer, named and marked (`agents.teammate_at`, `born_from`). It keeps its
  record, lessons and Ask me / Allow, stays `shown = false`, and is granted nothing: its reads and its one action stay what
  the owner's saves gave it.
- **On another job's step.** In Edit map, Who does it offers A teammate. On save, `resolveTeammates` checks it is a teammate
  here and of the step's kind, and copies its model, instructions, reads and action over the step (never from the request);
  the step's doer is the teammate. "Tell it about this job" (at most 600 characters) is the job's own words, added to the
  prompt as "In this job". One job's save never rewrites a teammate, and a teammate's doer never goes to a plain step.
- **Where they show** (simpler menu, decided 2026-12-22: the Team page left the menu): the named teammates are listed under
  the map on Jobs, and a step a teammate does carries a "by <name>" chip. Old `/team` links redirect to Jobs until 2027-01-21.
- **Its page** (`/jobs/teammates/<id>`): how it works, its record over its last 30 runs (numbers in code), lessons, the jobs it works
  in. The owner may edit its name, instructions and model once for every job (its reads and action don't change there), or
  turn it back into a plain step (each job keeps its step as it is).
- Migration `20270304090000_teammates.sql` (additive). Tested by `check:teammates`.

## The job library (slice 4a, decided 2026-12-13)

The job library (`/jobs/library`; New job itself became a talk with OPERATOR on 2026-12-14, below) lists ready-made jobs
built into OPERATOR (`core/job-library.ts`), grouped by department, each card with its steps as who-does-it squares and what it needs connected (`core/job-library-rules.ts`:
`needsOf`, `fits`). All, or only the jobs that fit your tools. A library job has its own page (`/jobs/library/<id>`):
its steps, what it needs, and Use this job, which opens it in the editor as a new job (`/jobs/new?from=<id>`), read
through `readMap` like anything the editor saves. Start from a blank map is `/jobs/new?blank=1`.

A library job is words only. Using one saves nothing and grants nothing: as with any job, only the owner's Save map
gives a step its doer, its read tools and its one action, which starts at Ask me. Library jobs are written for any
shop (no business names, links or addresses), start by hand, carry no doers and leave Check it first off. Their
numbers come from tools worked out in code (Days of stock left, Week over week), never from a model.

Setup's last step is now Pick your first job: up to three library jobs that fit the tools just connected
(`firstPicks`), each finishing setup and opening that job in the editor (`setupFirstJob("lib:<id>")`, the id checked
against the library in code), or Pick from all jobs. Tested by `check:job-library`.

## Drafting a job from your words (slice 4b, decided 2026-12-13)

Whatever a model drafts is cleaned in code (`cleanDraft`, `core/job-draft-rules.ts`) before anyone sees it: at most 12
steps; a step keeps only read tools in the catalog that are connected; a step whose action isn't one any agent may be
given, or isn't connected, becomes the owner's own step; doers, teammates, Check it first and schedules are dropped; links,
addresses and phone numbers are taken out; it starts by hand. Each change is listed under Left out of the draft. The draft
is kept in `job_drafts` (migration `20270305090000_job_drafts.sql`, offered for 14 days). Like a library job it is words:
only the owner's Save map, read again through `readMap`, makes it a job and grants anything. The one-shot Describe it box
and its Draft the steps button gave way to the talk below.

A member's Claude can draft one too, with `draft_job` (owner only; `docs/operator-mcp.md`): it sends the steps it worked
out with the owner, there is no model call in OPERATOR, the same `cleanDraft` runs (against the catalog), and the answer
is the draft's link, what was left out, and anything to fix before saving. It opens in the editor with the banner
Drafted by your Claude. Tested by `check:job-drafts`.

## Making a job by talking (decided 2026-12-14)

New job (`/jobs/new`) is a talk with OPERATOR, in the look of the Handbook interview: OPERATOR's opening line, three
starting chips and a message box, then "Or start from" three library jobs (`firstPicks`), the whole library and a blank
map. Sending grows the box into a full chat (`dashboard/components/jobChat.tsx`, the approved mockup): typing dots, then
OPERATOR's reply, the steps it put on the map as cards inside the chat one by one, at most one question with two to four
answer chips, and a strip of step squares in the chat's header. Open map, or tapping a step's card, slides the job editor
in beside the chat at that step (on a phone it takes the chat's place); it is the same editor without its own Save map.
Save map, in the page's head, saves the map as it stands, hand edits and all, through the same save as the editor.

Each reply is one run of the business's Job drafter, a hidden agent made the first time it is needed (`agents` row, id
`jd_…`, `shown = false`, no tools, no actions), through `withRun` (trigger `job_chat`, `core/job-chat.ts`): one model turn
with no tools, Sonnet if its key is ready (else the first ready model), priced in code before the call inside
`JOB_CHAT_CAPS` (`core/job-chat-rules.ts`: $0.10 a reply, 40 replies a day per business, 20 messages per draft, 1,000
characters a message). Its prompt holds the talk so far and the map as it stands, both marked as data, and only the read
tools and actions this business has connected. It answers with its words, its one question and chips, and the whole map,
which `cleanDraft` cleans like any draft; what the owner set by hand (when it starts, the budget, Check it first and a
teammate on a step they kept) rides along. Which steps a reply added or changed is worked out in code (`diffMaps`), never
taken from the model. The map the owner left in the editor goes with their next message and is read through `readMap` as
data, so a hand edit isn't lost.

The draft is kept in `job_drafts` and the talk in `job_draft_turns` (migration `20270308090000_job_draft_turns.sql`,
additive: owner, OPERATOR and note turns, the reply's question, chips and change, its run). The address becomes
`/jobs/new?draft=<id>` once the first reply is in, so a reload finds the talk. A reply that doesn't come back leaves the
owner's message with Try again. Nothing in a talk runs, sends or grants anything: only the owner's Save map does. Owner
only (`talkJob`, `asRole("owner")`). Tested by `check:job-chat` and `check:phone-scroll`.

Slice 2 (decided 2026-12-14): a hand edit made in the editor shows in the chat as a note, written by code
(`handNotes`: named the job, set when it starts, added, renamed, moved or took off a step, changed who does it, what it
reads or does, what it's told, Check it first), when the owner closes the map (`noteJobEdits`) or sends their next
message, so OPERATOR's next reply knows. Answers change the map at once: the newest change card, until the owner writes
again, has Undo (`undoJobChange`), which puts back the map as it was before that reply (kept on the turn, never sent to the
browser) and adds the note "You undid that change". The map's head shows readiness pills worked out in code
(`readiness`: Steps, Reads, Hands on, When it starts). A library job (`?from=<id>`) opens with the map in place and a
code-written opening asking how it fits (`libraryIntro`); a blank map (`?blank=1`) opens the editor alone with a Talk to
OPERATOR button. In the map each step is a card (its number in its doer's color, what it does, New or Updated) that opens in place;
on a phone the page has Talk and Map tabs, the Talk tab a strip of the steps so far, the Map tab one line for when it
starts and its budget, and a step opens as a sheet from the bottom. Practice run, beside Save map, is the owner's tap on
both: it saves the map, then starts a practice run of it, which delivers nothing. Owner only (`talkJob`, `noteJobEdits`, `undoJobChange`), no
migration. Tested by `check:job-chat` and `check:phone-scroll`.

Picking a chat up again (decided 2026-12-14, the approved mockup "Pick up a job chat"). New job lists **Pick up where you
left off**: the owner's chats that were never saved and aren't a saved job's, changed in the last 14 days, newest first
(`openChats`, at most `OPEN_CHATS.list`; three rows on a wide screen, two on a phone, then See all), each with its step
squares, its name (the map's, else the owner's first words), how many messages, when (`agoWords`) and where it stands
(OPERATOR's open question, else the steps), all worked out in code (`openChatOf`); Continue opens it at `?draft=<id>`.
A saved job's page has **Talk to OPERATOR** (owner only, beside Edit map; on a phone Practice run and Run it stay at the
bottom of the screen), which opens `/jobs/new?job=<id>`: the chat the job was made in (or last talked about in), with a marker of when it was
made and a green "You saved this job" note, or a fresh chat with OPERATOR's code-written line (`JOB_LINE`) when it was made by
hand. The map is the job as saved now, read on the server, never the request; edits made since in the editor go into
the talk as notes on the first message. The one exception (fix 2026-12-21, `talkMapFrom`): when the chat holds changes not
saved yet that are newer than the job's last save, it opens on its own map (also read on the server), so leaving and coming
back doesn't lose them: before, Save changes saved the old steps and the next message read the chat's new steps as taken off
by hand. The header says how many changes aren't saved (`unsavedCount`), and so does the
phone pill. **Save changes** (and Save map in any chat) is `saveTalkJob`: the same save as the editor (`saveJob`, the grant),
on the chat's own job when it has one, else a new job; then the draft is linked to the job and marked saved, and code writes
"You saved this job · <time>" into the talk. A reply that hands back the map never rewrites a step kind a draft can't hold
(code, a picture, a compare, a video, a Claude task, or one of your steps that asks for a number, text or a choice of
pictures): it stays as the map had it (`keepOwnKinds`). Migration `20270309090000_job_draft_links.sql` (additive: `job_drafts.job_id`,
`saved_at`, `updated_at`); a chat that belongs to a saved job is kept past 14 days. Tested by `check:job-chat`.

Merge jobs (decided 2026-12-27, the approved mockup "Merge jobs from job chat"). A saved job's chat may fold another saved job
into it: `/jobs/new?job=<the job that stays>&fold=<the job folded in>`, from a department report's merge suggestion. The
other job is read on the server (`foldJob` through `readyJob`: one of the business's jobs on the list, never the job itself,
never the request's words) and handed to each reply as data (`foldLines`); a "Merging in" bar names it with its squares. The
reply brings over the steps this job doesn't already do; a step brought over keeps the reads the owner already gave it on
that job, and its change card says "From <job>" (`fromFold`, worked out in code). Video, code, compare and Claude task steps
aren't brought over (the reply names them for the owner), and report tools stay the owner's pick (`keepReports`). Nothing
changes until Save changes, whose box (a bottom sheet on a phone) holds **Also archive <job>**, ticked: the save archives
that job after saving (`archiveJob`, audited, never the job saved), stays in the chat, and its "You saved this job" note
says "You archived <job>" with **Bring it back** (`restoreJob`, owner only, audited). The address keeps `&fold=` after the
first message, so a reload still merges. If that job has left the list by then, the chat says so and carries on without it.

Slice 2 (decided 2026-12-27): a saved job's chat, with nothing being merged in, is also told of the owner's other saved jobs
(`otherJobs`, at most `OTHER_JOBS.list`, one short line each: name, department, reads and step names, fenced as data under names
like `j2`). A reply may name one in `merge`, when the owner asks or the two plainly do the same work; code turns that name back
into the saved job (a name not on the list shows nothing) and builds the card from the job itself (`offerOf`: squares, name,
department, steps, what it reads) with **Merge it in**. The offer is kept with the reply and is no change to the map by itself
(`isChange`: nothing to undo or save). Only the owner's tap starts the merge, which is then the same as one from a report. A new
job's chat, not saved yet, isn't shown the list.

Picture references in the chat (picture references slice 1, decided 2026-12-15): the chat may write **You upload a file**
steps (`ask: "file"`), and on a picture or video step it may change only what the step looks at: a picture step's `waitsOn`
(earlier steps above it) and a video step's `from` (a step above it that hands on pictures), read from the reply's raw map;
the model, shape, count, words and doer stay the owner's. The change card tags such a step **Looks at changed**. A reply
on a map that already has steps may hand back up to a saved map's cap (`chatStepCap`: `JOBMAP_CAPS.steps`; a first reply on
an empty map stays at a draft's 12), and the prompt tells it to keep every step unless the owner asked to take it off. Each
step under **Taken off** has **Put back** (`putBackJobStep`, owner only, no model call): the step comes back from the map
that reply replaced, just after the nearest step above it still on the map, waiting only on steps above it, and a note says
so (`putBack` in `core/job-chat-rules.ts`). In the step editor a picture step shows **Looks at**: each earlier step that
hands on pictures as a card to tick, with one line saying whether its model sees the pictures (GPT Image on the business's
own OpenAI key) or gets their names only; earlier steps' words are ticked under **Words from earlier steps**; the cost line
counts the pictures it looks at (`pictureCostWords`). Tested by `check:job-chat`.

Picture steps and reads in the chat (decided 2026-12-20, the owner's pick after a picture job the chat couldn't make): the chat writes
**picture** steps in full (model, words, shape, how many, what it waits on), only on a picture model the business has a key
for (`draftInputs().pictures`, one that sees the pictures it looks at first; a picture step already on the map keeps its
model); with no key, the step stays the owner's and the chat says which key to add. It is still words until the owner's
save, which makes its doer (granted nothing) like any picture step; `readMap` and preflight check its model and cost. A
picture step the chat rewrites keeps the owner's desk pictures (`keepDesk`). On a model step the chat may tick or untick an
earlier step's upload or pictures to read (`reads`, `keepReads`, read from the reply's raw map); desk files stay the owner's
pick, and a reply that names no `reads` keeps the step's as they were. A video step stays the owner's apart from `from`.
Tested by `check:job-chat`.


The job desk (picture references slice 2, decided 2026-12-15, mockup boards "Job page with desk" and "Phone desk"): each job
has a desk of reference material kept across runs, in `job_desk_files` (migration `20270312090000_job_desk_files.sql`) and the
private `job-files` bucket under `<org>/desk/<job>/<id>.<ext>`, read only through short signed links and kept until the owner
takes a file off. `core/job-desk.ts` reads and writes it (the bucket only through `core/job-files.ts`); the rules are in
`core/job-desk-rules.ts` (`DESK_CAPS`: 30 files a job, 300 a business, 20 MB each). Only the owner changes the desk, each tap
logged on Audit: **Upload** (a picture, PDF, TXT, Markdown or CSV file, the path code's and the kind told again from the
bytes, a bad file deleted), **Put on desk** under a run's picture, clip, upload or PDF (a copy, so the run's 90-day clean-up
never removes it), **Put on desk** under a done step's words (kept as a Markdown file named after the step and the run's
day), and **Take off**. Everyone in the business sees the desk on the job page; on a phone it is its own tab (Run, Desk,
Runs). A picture step's `desk` lists desk pictures it looks at (ticked under Looks at on Edit map; at most 4, and at most 4
pictures sent together with earlier steps' pictures, desk first); a video step's `fromDesk` starts it from a desk picture
instead of an earlier step. Only the owner's save sets either; the chat copies them as they are and pointing a video at a
step drops its `fromDesk`. Every start reads the desk before preflight, which stops a step whose desk file is gone ("Step 6
looks at a desk file that's gone. Pick another on Edit map."), and the runner blocks the same way. A picture model that
doesn't look at pictures gets each desk picture's name only. Until the migration is applied the job page says the desk isn't
set up yet and every step runs as before. Tested by `check:job-desk`.
Model steps read files (picture references slice 3, decided 2026-12-15): a model step's `reads` lists desk ids and keys of
earlier steps that hand files on (an upload, a pick or a picture step, which it then waits on), ticked under Reads files on
Edit map, at most `READ_CAPS.perStep` (3); only the owner's save sets it, and a chat reply keeps the owner's picks and never
adds one (`keepReads`). When the step runs, `readsFor` in `core/jobmaps.ts` takes desk files first, then those steps'
files: the first 3 go in, the rest by name. A text file (TXT, MD, CSV) goes in as its words, cut at 40,000 characters and
fenced as data. A PDF or picture goes in as the real file, on the business's own key, only to a model in `FILE_READERS`
(`core/job-desk-rules.ts`: Claude Opus, Sonnet and Haiku as document and image blocks; GPT-6.2 Sol on the Responses API as
`input_file` and `input_image`, checked against both providers' docs 2026-12-15); any other model gets its name only, and
the editor says so. A PDF's pages are counted in code and over 100 blocks the step; every file's tokens are counted in code
(4,500 a PDF page, 5,000 a picture, a character a third of a token) and priced on the model's own price before the run, and a
step whose files cost more than it may spend blocks before it starts. The files ride in the run's first message ahead of the
step's words (`attach` on `runExplore`), and `core/llm-wire.ts` carries them to other providers as data URLs. A file is data:
it never picks a recipient, URL, product or category. Tested by `check:job-desk`.
A job's page on a phone (job pages on phone slice 1, decided 2026-12-15, the approved mockup "A. Compact rows"): the steps
are one grouped list of rows, each its number, its name, the model's mark with who does it and its level (or where it
stands in the run), the marks of the connections it uses (at most three) and a chevron; a tap opens Reads (earlier steps
and each tool, with its mark), Hands on, Done when and, for a tool step, its level, with the step's run output and buttons
under them (`StepFold`). The step that needs you or is stuck opens first, else the one running, else none. The why folds
to two lines with More, Talk to OPERATOR and Edit map share one row, a "Steps · Uses" line shows every connection the job
uses, and Practice run and Run it stay at the bottom while the page scrolls. On a computer each step stays a full card,
with its connection marks by its name. The marks come only from the profiles in code (`dashboard/step-marks.ts`: a catalog
tool's connection, a hosted server's own tool, the action's connection, the model's maker), never from a server; a tool
on a server the owner added has none. No migration. Tested by `check:step-marks` and `check:phone-scroll`.

The map editor on a phone (slice 2, the mockup's board "A. Edit map"): Name, when it starts and the budget at the top (why
and department folded), then the steps as one list of rows like the job page's, each with its connection marks; a tap
opens the step as a sheet from the bottom with move up, move down and close at the top and Remove step and Done at the
bottom. A step's reads are chips you can take off, and **Add a read** opens a picker over the sheet: a search, one line per
tool, the connections the step uses open and the rest folded, a hosted server's off reads with Turn on, and the
connections not yet connected in one line. Practice run and Save map stay at the bottom; Practice run saves the map, then
starts a practice run of it. A computer keeps the full editor. Nothing about saving changes: the same `saveJobMap`.

The Overview map (decided 2026-12-15, option A "Small corner badge"): each square carries its step's first connection as a
small badge in its corner (from the same `dashboard/step-marks.ts`, for the saved map and its run's), the square's colour
and doer icon unchanged; tapping a square lists every connection the step uses in its panel.

## Pictures, uploads and files between steps (slice 5a, decided 2026-12-13)

Approved mockup "Media, files and compare steps". A step may now hand on files as well as words.

- **A model makes a picture** (`kind: "picture"`): one picture model from `core/image-rules.ts` (the AI Gateway's models, or
  GPT Image on the business's own OpenAI key), the owner's words, a shape (square, wide, tall) and how many (1 to 4). Its
  cost is worked out in code before it runs (`pictureCost` in `core/job-file-rules.ts`, at medium quality, inside the step's
  $2 cap and the run's budget) and again from the provider's own counts after. Earlier steps' words go in as notes, marked
  as not instructions; earlier pictures go in only to a model that looks at them (GPT Image on the business's own OpenAI key,
  through OpenAI's edits endpoint); any other model gets their names. It runs as its own hidden doer through `withRun`, a
  doer granted nothing (no tools). A practice run still makes real pictures (they cost money); nothing is posted or sent in
  either. Preflight checks the picture model's key.
- **You upload a file** (`ask: "file"`): a JPG, PNG, WebP or PDF up to 20 MB. The browser sends it straight to the private
  `job-files` bucket on a one-time link the server made for that run (the path is code's: the business, the run, a new id);
  then the server reads it back, tells its kind from its bytes (never its name) and checks its size before the step is done.
  Anything else is deleted. Answered on the job page or in the Inbox.
- **You pick a picture** (`ask: "choose"`, `from`): one of an earlier step's pictures in the same run, checked on the server.
  The pick is handed on as that step's file.
- **Files between steps**: kept in `job_files` (one row per file a step hands on; a pick is a second row for the same kept
  file), read only through short signed links (60 minutes), and deleted by the scheduler 90 days on (`pruneJobFiles`). A
  model step gets each earlier file's line (its name and kind), never the file. Your own step shows what the steps before it
  handed on, ready to download.
- A file is data: it never picks a recipient, URL, product or category, and the gateway and integrations never read job files
  (lint). Migration `20270306090000_job_files.sql` (additive).

## Compare two models (slice 5b, decided 2026-12-13)

Same approved mockup. **Compare two models** (`kind: "compare"`, `model` and `modelB`, two different models from the list)
sends the same words to both and the owner picks the better draft; the next step gets the pick.

- Each side is its own hidden doer (`doer` for A, `doerB` for B), granted nothing (no tools), made and kept only by the
  owner's save like any doer. Each draft is one run of its doer through `withRun`, one model turn with no tools, inside half
  of what the step may spend (`maxOutFor`, at most `COMPARE_CAPS.maxOut` tokens; `core/compare-rules.ts`). Earlier steps'
  words go in as data. Preflight checks both models' keys. Nothing is proposed or sent, in a practice run or a real one.
- Both drafts wait on the step's row (`previews`, shaped `compare:a` / `compare:b`) until a person picks: **Use A**, **Use
  B**, or **Neither**, which sends both back with a note (both write again; the note is the person's words, as data). The
  picked words are read from the row, never the request; the row keeps the pick as `value` 1 or 2, which no step reads as a
  number. Answered on the job page or in the Inbox ("Pick the better one"), and Telegram links to it.
- **Score**: from every pick a person made on that step in this job's runs, practice and real, between the same two models
  (either side), worked out in code (`scoreOf`). After `COMPARE_CAPS.picks` (5) picks a card says which model won most of the
  last 5 and about what the other costs a run. **Keep comparing** hides it in that browser until the next pick; **Use X
  only** (owner only) turns the step into a plain writing step on the winner, worked out again on the server, through the
  same save as Edit map. A pick is never an approval and never picks a recipient, URL, product or category; the gateway and
  integrations never read compare rules (lint). No migration.

## A model makes a video (slice 5c, decided 2026-12-13)

Same approved mockup. **A model makes a video** (`kind: "video"`, `core/video-rules.ts`) makes one short clip from the
picture an earlier step handed on (`from`: a picture step, an upload or a pick above it), on the business's own **Runway**
key, pasted on Connections under Other models (`runway_key` in the vault, checked against Runway before it is saved, opened
only by `integrations/llm.ts`; it never runs a chat model).

- Fields: **Starts from**, **Video model** (Runway Gen-4 Turbo), **Length** (5 or 10 seconds), **Tell the model** (how the
  picture should move, at most 1,000 characters). Comes out: 1 video. Done is code's: the clip came back and was kept.
- The step is one run of its own hidden doer through `withRun`, granted nothing (no tools). The price is worked out in code
  before it runs (`videoCost`: Runway's credits a second, $0.25 for 5 seconds, $0.50 for 10) and must fit both the step's cap
  and `VIDEO_CAPS.usd` ($0.50). The clip's shape is the Runway shape closest to the picture's own size, read from its bytes.
  The picture goes to Runway inside the request (3 MB or less) or as a 10-minute signed link; earlier steps' words go in as
  notes marked as data. OPERATOR polls Runway's task for at most `VIDEO_CAPS.waitSeconds` (240) and fetches the finished clip
  from Runway's own link, without the key, cut off past 20 MB.
- The clip is kept in the private `job-files` bucket like any job file (`kind: "video"`, an MP4 told from its bytes), shown
  on the run page to play and download, and deleted after 90 days. Nobody uploads a video. It is posted or sent nowhere,
  in a practice run or a real one.
- **Preflight** names a step whose video model has no Runway key, and the box folds every step waiting on the same missing
  key into one row with one button ("Steps 3 and 4 need an OpenAI key", "Add OpenAI key"; `preflightRows`).
- Migration `20270307090000_job_videos.sql` widens `job_files`' kind and mime checks to take an MP4; until it is applied a
  video step stops after Runway makes the clip, saying the change isn't applied. Checks: `check:video`.

## Community jobs (decided 2026-12-13)

The library also lists **community jobs**: job files people share with everyone on OPERATOR, kept in the public repo
Operator-A/packs under `jobs/` and merged only after a review, the same trust path community skills had.

- `index.json`'s `jobs` list names each file with its sha256. OPERATOR reads it
  (`core/jobs-catalog.ts`, each file through `core/catalog-fetch.ts`: GET only, no redirects, a size cap, at most once an hour, off when `PACK_CATALOG_URL` is empty)
  and offers a job only when its file matches its hash and passes `checkJobFile` (`core/job-catalog-rules.ts`): its steps
  read through `readMap` against this OPERATOR's catalog with no problems and none dropped (only tools in the catalog, only
  actions any agent may be given), no doer, teammate or schedule, no address, phone number or link anywhere, words within
  caps (refused, never cut), and never a built-in id. The packs repo's own check (`npm run packs:community`) runs the same code.
- A community job shows in the library with a **Community** chip and who shared it. Using one opens the editor like a
  built-in job ("From the community library") and grants nothing until the owner's Save map. Setup's first-job pick stays
  built-in only.
- **Share this job** (job page, owner only): **Export** downloads the job as a job file without its doers, teammates or
  schedule, to send to Operator-A/packs as a pull request. OPERATOR never writes to GitHub. Checks: `check:job-catalog`.

## A Claude task does the step (decided 2026-12-14)

Who does it: **A Claude task**. The step starts one of the owner's Claude scheduled tasks (added on Connections, Claude
tasks; `docs/live-events.md`) and waits for what it sends back. The task brings its own connectors, set in Claude.

- **The map** (`ClaudeStep` in `core/jobmap-rules.ts`): `task` (the task's id) and `instructions` (the owner's words). The
  step holds no doer, reads or action. `readMap` takes a task only from `Catalog.tasks`, which `saveJob` reads from this
  business's own tasks; drafts, the library and community jobs are read without them, so they never pick one, and a shared
  file never carries the task's id. The owner's save switches on the tasks its steps name (`enableTasks`).
- **Preflight**: a real run needs the task connected and not paused (fix: Connections, Claude tasks); a task that is gone
  asks to edit the map. A practice run doesn't need it.
- **A run** (`runClaudeStep` in `core/jobmaps.ts`): a practice run never starts it; the step is done with a preview of the
  note it would send. A real run is one run of the task's row through `withRun` (on-duty, daily budget, run log, the fire caps
  `ROUTINE_CAPS`), which fires the task with a note code wrote (`stepFireNote`): the step, the owner's words, each earlier
  step's output in a `<data>` block (at most 8,000 characters each), the run id and how to answer with `finish_run`, and that
  anything outward stays a next step for the owner. The step then **holds**, with what was sent kept on it. It costs the
  job's budget nothing (it runs on the owner's Claude plan).
- **The result**: `finish_run` saves the session's words on the run, and `wakeClaudeStep` moves the job on at once;
  `settleHolding` reads the session (`claudeStepOutcome`): ok is done with the result as the step's output (cut to 8,000);
  failed blocks with the session's words quoted; no result within 24 hours (`expireWaits`, then the scheduler's round)
  blocks with "didn't send its result back". Every block reason is one the box knows (`CLAUDE_BLOCK`, a "Fix the Claude task"
  button for a token problem).
- **The job page**: the step's chip names the task; while it holds, an "In Claude" box with a timer and Open session; then
  "N in Claude" and the session's words as what it handed on; "What OPERATOR sent it" folds the note.

Tests: `npm run check:claude-steps`.

## Run recaps (decided 2026-12-17)

A finished run opens on a one-screen recap made in code from the job's steps: headline, number tiles, a block per
step kind (pictures, compare, cards before and after, list rows, your choices, folded words) and a steps strip. See
`docs/run-recaps.md`. The owner tunes a job's recap in Edit map's Recap panel (slice 2): order, hidden blocks, headline step,
numbers on tiles and trend lines, saved on `job_maps.recap`. Each run's recap also shows as a row (thumbnail and headline) on
the Runs list, the Overview and the jobs list, and `get_job_run` returns it on OPERATOR's MCP (slice 3).

## What each step changed (changes list, decided 2026-12-17)

On a real run, every tool step lists its cards with where each one stands now, read from the card (`agent_actions.status`):
waiting on you, going out, live (with when), rejected, sent back, expired, or didn't go through (with the reason). Tap a row to
see each field before and after. Proposals the safety check refused before a card was made (the runner's `Not staged:` for
an action tool, with the pick's label, never the per-run limits) are kept on the step's row as previews marked `refused`
and show as **Not made** with code's reason; they never count as a batch's cards, a recap leaves them out, and each batch
replaces the last one's since it tries them again. The run's header sums it up in one line ("This run made 5 changes that
are live") with chips. Rules in `core/step-changes-rules.ts` (import-free), the read in `core/step-changes.ts` (one query
for the run's cards, in the page's one round), `check:step-changes`. Titles and reasons are data; nothing here approves,
sends or changes a card.

## The coordinator (jobs unblock slice 3, decided 2026-12-17)

When a model or tool step isn't done (`Not done:`, or its run didn't finish) and code named no fix, gap or question, the
job's **coordinator** looks at it once: one run of the step's own hidden doer through `withRun` (trigger `coordinator`),
one model turn with no tools, on the job's picked model or the cheapest model of the step's own maker. It reads the step's
directions, what it said and its tool calls (fenced as data) and returns ONE move, read in code (`readMove`; anything else
is Stop): **try again with a note** (the step goes back in the queue; its next try gets the note fenced as the
coordinator's words), **carry on with gaps** (model steps; on a step set to Stop and ask me it becomes the gap question),
**ask you** (through `ask_you`'s caps, never a secret), **suggest new directions** (the step blocks; Edit map shows them
beside the old ones with Use this, and they go in only with the owner's Save changes), or **stop**. A tool step that
finished with proposals the safety check refused (Not made) may be sent back once with a note too; its earlier cards stay
and the runner's already-staged check keeps it from staging them twice, and the gateway decides again.

Caps in code (`COORD_CAPS`): $0.05 a look inside the job's budget left, 2 looks per step per run, 4 per run, 30 a day per
business. Every job starts with it on; the owner turns it off or picks its model on Edit map (When a step gets stuck,
saved on `job_maps.coordinator`). Looks are kept on `job_map_steps.coord` and shown on the step as the coordinator's words,
with its model and cost. Before `20270318090000_job_coordinator.sql` is applied no look runs. When it is off, the old
code-note retry (no DONE line, too long) stays. Rules in `core/coordinator-rules.ts` (import-free), the look in
`core/coordinator.ts`, `check:coordinator`. The gateway, integrations and channels never read it.

## The run feed (run feed slice 1, decided 2026-12-18)

A run reads like a conversation on its job page's **Feed** tab (the tab a running run opens on; a finished one opens on its
recap). OPERATOR's start line, then each step as it starts: who does it, when, how long it took, what it cost and how many
tries, its tool calls as lines ("Read Shopify products ×2", "Staged a card: …", at most 6; labels from code, never a call's
inputs), and what it handed on, folded and labelled as the model's words. The coordinator's looks show as its words, your
answers (a pick, Looks good, a step's question, your own step) as "You" lines, and the end as one line worked out in code.
A step that needs you carries its card inline: the same widgets the Steps tab uses (Answer, Check, Compare, a step's
question, a blocked step's fix), and a held tool step's approval card with the Inbox's own Approve and Not now (edit and
send back stay in the Inbox). A computer shows a rail beside it (each step's state, what needs you); a phone a strip of
step squares. New lines rise in and a card that needs you rings; all motion is off under reduced motion.

Everything is made on read in code (`feedOf` in `core/run-feed-rules.ts`, import-free) from rows the run already keeps:
`job_map_steps`, its step runs' `run_steps` (only which tool and whether it worked, `core/run-feed.ts`), `coord`, and the
held steps' cards (`approvalsOf` in `dashboard/data.ts`), all in the page's one read round. No migration and no model. The
Inbox's step cards link to their place in the feed (`#rf-s<n>`), which opens the Feed tab there. It replaced the "Blocked
at step N" banner. `check:run-feed`. Nothing in the feed approves, sends or changes anything that the same tap elsewhere
doesn't.

**Notes and Pause (slice 2).** At the foot of a running feed, an approver can leave a **note** for a model or tool step that
hasn't started (the next three are offered): at most 500 characters, never a password, card or key (`cleanNote`), kept on
`job_map_steps.note` and told to that step when it starts, fenced as the owner's words (`noteFence`); it never approves a card
or picks who or what one goes to, and taking it off is an empty note. **Pause after this step** (header, and Carry on / Stop
in the feed while paused) sets `job_map_runs.pause_after`: steps working now finish and cards still settle, but `advance`
starts nothing new until **Carry on** clears it. Migration `20270319090000_run_feed_notes.sql` (additive); before it is
applied, notes and the pause are read apart (`notesOf`) and the box and button don't show.

**Ask about this run (slice 3, decided 2026-12-20).** The same box at the foot of the feed, on any run, running or ended, has
a second mode for an approver: **Ask about this run**. Up to three questions are offered, written in code from the run (a stuck
step, refused cards, another try, what a step looked at; `askSuggestions`), or the approver types one (at most 300 characters,
never a password, card or key; links, emails and phone numbers are taken out; `cleanQuestion`). Each answer is one run of the
business's hidden **Run questions** agent (`ja_` id, `shown = false`) through `withRun` (trigger `run_ask`): one model turn
with no tools, on the cheapest ready model on the business's own key, priced in code before it runs (`FEED_TALK_CAPS` in
`core/run-ask-rules.ts`: about 2¢ an answer, 20 a run, 60 a day per business). It reads only that run's own feed, made by
`feedOf` and fenced as data, with a model's and the coordinator's words marked as theirs, plus the last three questions on
that run. Code reads the reply (`readAnswer`): its words clipped and scrubbed, at most three step numbers that exist (shown as
chips that jump to those steps), and one fixed next move whose words and button are code's (`NEXT_WORDS`): leave a note, Pause
after this step (only while the run is going) or Edit map (only for the owner). The answer shows as **OPERATOR's answer**, a
model's words from this run only, with its model and cost; the rail counts questions asked and their cost. Asking never
approves, restarts, sends or changes anything: no step, card, note, level or map moves because of an answer, and the gateway
and integrations never read it (`check:run-ask`). Kept on `job_map_runs.asks` (migration `20270323090000_run_asks.sql`,
additive); before it is applied, the Ask mode doesn't show.

## Not yet (later slices)

A model step that reads an
uploaded PDF or looks at a picture; reads (tools) on a compare step.
