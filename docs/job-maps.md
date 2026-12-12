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

At most 40 steps (`JOBMAP_CAPS`). A job has a budget per run: start $5, at most $50.

Saving a map is owner only: it makes or updates each model and tool step's **hidden doer**, an `agents` row with id `s_…`
and `shown = false`, whose spec is the step's own how (model, instructions, tools, the one action). Saving is the grant: no
proposal, model or request names a doer or a tool for it. Hidden doers are left out of the business's agent lists (the
roster, OPERATOR's MCP `list_agents`, the Ops check).

## A run

Start runs **preflight** first: every model step's provider has a key, every tool is connected, and (for a real run) real
runs are on. Each problem comes back with one fix link, and nothing starts until all are fixed.

Then `advance` moves the run: a step starts once every step it waits on is done. Your steps wait for you; code steps work
out their number at once; model and tool steps are queued as `jobmap_step` work (at most 3 at once per run), each a run of
the step's doer through `withRun` (trigger `job`), inside the doer's daily budget and the job's budget left (at most $2 a
step). The model gets the step's words plus what the steps it waits on handed on, marked as data.

**Done is checked in code.** A model step's result must open with `DONE` (or `NOT DONE: why`); anything else, or a "could
not" under DONE, is not done. A step that isn't done runs once more with why, then goes to **Blocked** with Run again. A
blocked step holds the steps after it; the rest of the job goes on. The run is done when every step is.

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

## Projects and hand-offs removed (slice 2, part 1)

Projects (their tasks, check-ins, plans, numbers and hires), hand-offs and asks, the Needs a tool strip and `need_tool`, the
project MCP tools (`list_projects`, `get_project`, `draft_project`) and project templates in packs are gone; a job is the
one way to run work in order. Their tables are dropped by `20270226090000_drop_projects_handoffs.sql`, which also narrows
`jobs.kind` and deletes the Hand out work rows on Can do. Old runs keep their history (trigger and any needs they named).

## Not yet (later slices)

Your steps in the Inbox and on Telegram, Home becoming Jobs, chains moved in and deleted, and existing agents
hidden with their history kept (slice 2); Ask me / Allow per step and agents born from steps (slice 3); mapping a job from a
conversation and the job library (slice 4); files, uploads, media and compare steps (slice 5).
