# Packs

> **Goals removed (jobs slice 2, decided 2026-12-13).** Goal pages, the daily goal reading, the Goal progress tool, goal lines in the morning brief and the Ops check's goal row are gone; the `goals` tables stay for history, unread. See `docs/job-maps.md`. What follows about goals is history.

> **Department and agent packs removed (jobs slice 2, part 3d, decided 2026-12-13).** The only pack OPERATOR still has is
> setup's Chief of Staff (`packs/chief-of-staff.json`, read by `core/packs.ts` as `SETUP_PACK`), which `installSetupAgent`
> (`core/install.ts`) puts into a new business, off duty, for the store snapshot and the brand interview. The packs pages,
> installing, updates, uploads, export, the market, agent packs and the `list_packs` MCP tool are gone; `npm run check:packs`
> keeps them gone. The community catalog (Operator-A/packs) is read only for its skills (`docs/skills.md`); its `packs/`
> folder is no longer read. Ready-made jobs come with the job library (jobs slice 4). What follows is history.

> **Chains removed (jobs slice 2, part 3c, decided 2026-12-12).** The chains engine is gone: no chain, schedule, event or approval starts an agent any more; agents run only as steps of jobs (`docs/job-maps.md`) or by hand. What follows about chains is history.


A pack is a department or one agent as **data**, a JSON file in `packs/`, that a business installs
instead of building every agent by hand. There is no pack code: a pack can't add tools, Shopify reads,
measures, widgets or tables. Every ability comes from core, so a pack can only make an agent smaller,
never give it something new, and it can never grant an action.

Since card 501 (decided 2026-11-28; the Packs epic is card 500). Department templates became department
packs. Before card 134, a "template pack" was TypeScript compiled into the app (tools, tables, measures,
planned agents and a whole business's crew); that mechanism is gone, and `check:packs` keeps it gone.

## The file

Every pack starts with the same head:

| Field | What it holds |
| --- | --- |
| `id` | 2 to 31 lowercase letters, digits or dashes; the file's name |
| `kind` | `department` or `agent` |
| `version` | A whole number from 1. A higher one is offered to what was installed from a lower one, never applied by itself (card 503) |
| `name`, `about` | At most 60 and 200 characters |
| `author` | Who made it: a person's or group's name, never a business's |
| `license` | An SPDX id. Built-in packs are `AGPL-3.0-only` |
| `needs_operator` | The oldest OPERATOR version it works with (`package.json`'s version, `core/version.ts`). A pack that needs a newer one is refused with that reason, never half-installed |

A file is at most 200 KB. `packProblems` (`core/pack-rules.ts`) checks the head and each kind's shape.

**Department packs** then hold `departments`, `agents`, `specs`, `playbooks`, `seats`, `chains` and `goals`,
the same lists department templates had, and a department may lay out its Overview (below). `crewProblems`
(`core/install-rules.ts`) checks the contents. Project templates went with projects (jobs slice 2, decided
2026-12-12).

**Agent packs** hold one agent for one seat: `seat` (title, line and words that match an open seat's title),
`agent` (name, role, model, icon, colour, daily budget, and optionally its scoreboard `number`), `spec`, `playbook`, `starts` (null for by hand, or
days and a 24 hour time) and `suggests` (at most 4 actions an approver may give it, shown as Can do toggles
that start off). `agentPackProblems` checks the contents. A built-in agent pack whose spec has an action the
gateway gives to one fixed agent id (Bookkeeper, Campaign writer, Lead finder) names that id as `agent.id` and installs
under it, once per business; an uploaded or community pack can't name one. The built-in agent packs are listed under
The starting set; each is a task on the task list (`docs/tasks.md`).

What every pack is held to, whichever kind:

- the spec passes `readSpec` with no problems and only names core's tools;
- no action an approver grants is in a spec: an agent pack lists it in `suggests`, a department pack leaves it out;
- no Notion pages, report page, custom server tool, or another agent's output from outside the pack: those are one
  business's own, picked after install;
- a daily budget over $0 and at most `BUDGET_CEILING` ($50);
- an agent's `number`, if any, is a metric its runs write with a short label and higher or lower is better
  (`packNumber`, `docs/scoreboard.md` slice 3); installing sets it, export writes it, a goal is never one;
- no business's name and no one trade's words (`check:packs` reuses `scripts/lib/brand.mjs`).

## The starting set

| File | Department | Agents | Routine | Goal |
| --- | --- | --- | --- | --- |
| `finance.json` | Finance | CFO (head), Bookkeeper | Morning numbers, books on weekdays | Months of runway |
| `chief-of-staff.json` | (company seat) | Chief of Staff | The morning brief, after the numbers | |
| `prospecting.json` | Prospecting | Head of prospecting, Lead finder (by hand) | | Accounts won |
| `email-marketing.json` | Email marketing | Head of email marketing (Klaviyo reads), Campaign writer (by hand), open seats | | Email list size |
| `store-analytics.json` | Store analytics | Head of store analytics, an open Site and conversion seat | Week in numbers, Mondays | Revenue this month |

The built-in agent packs, one agent each, are what the task list (`docs/tasks.md`) installs:

| File | Agent | Reads | Starts |
| --- | --- | --- | --- |
| `orders-clerk.json` | Orders clerk | Shopify: yesterday's numbers, orders to ship | Daily 07:00 |
| `returns-desk.json` | Returns desk | Shopify: recent orders and refunds | Weekdays 10:00 |
| `copywriter.json` | Copywriter | Shopify: product copy and facts; suggests new product text | Mondays 09:30 |
| `conversion-analyst.json` | Site and conversion | Google Analytics, Shopify | Mondays 08:00 |
| `repeat-buyer-lead.json` | Repeat buyers | Shopify; Klaviyo or Mailchimp | Mondays 09:00 |
| `campaign-writer.json` | Campaign writer (`campaign_writer`) | Klaviyo, Product facts | By hand |
| `ad-watcher.json` | Ad watcher | Meta Ads | Daily 09:00 |
| `discount-watcher.json` | Discount watcher | Shopify discounts | Mondays 08:15 |
| `bookkeeper.json` | Bookkeeper (`bookkeeper`) | Mercury | Weekdays 06:30 |
| `cash-watcher.json` | Cash watcher | Mercury: burn and runway, worked out in code | Mondays 07:30 |
| `lead-finder.json` | Lead finder (`wholesale_hunter`) | Shopify, the leads list; Gmail drafts | By hand |

`ad-watcher`, `discount-watcher`, `repeat-buyer-lead` and `returns-desk` started as community packs and are built in
now, so setup never waits on the community catalog (which skips an entry with a built-in id). `bookkeeper`,
`campaign-writer` and `lead-finder` are the department packs' agents of the same name, on their own.

These are the first-version departments in the product definition (card 159): finance, prospecting,
email marketing and store analytics, for any store.

- **Store analytics.** The head reads **Week over week** (`weekly_numbers`): the last 7 full days
  against the 7 before, from the saved daily numbers and, when Google Analytics is connected, its visits
  by day, with every change worked out in code (`core/weekly-numbers-rules.ts`, `check:weekly-numbers`).
  Missing days or no Google Analytics are said, never guessed. Then Site visits, Where visits come from
  and Top pages explain the move.
- **Campaign writer.** Drafts one campaign a run (audience from the business's own Klaviyo lists,
  subject, preview text, body under 150 words) that claims only what Product facts says. It stages the
  campaign with Draft a Klaviyo campaign (`klaviyo_campaign_draft`, card 159b): the list is a pick code
  from Email lists, never typed by the model. An approver sees the exact list, subject, preview text and
  body on an approval card; approving makes a draft in Klaviyo, and the owner sends it from there.
- **Prospecting.** No one trade's words in core (`check:business` fails on them); tool ids like
  `wholesale_leads_recent` and the `wholesale_won` measure key stay, because stored setups and goals name them. First-run setup (`docs/setup.md`) no longer
installs whole department packs: each picked task installs its one agent pack (`docs/tasks.md`).

## The Overview

Since packs slice 2 (card 502). A department pack may lay out its department's Overview: an `overview` list on the
department entry, rows of 1 to 3 widgets from core's catalog, each with a `span` of the 3 columns (on a phone every
widget is full width, in the same order). A department with no layout keeps the default Overview, exactly as before.

```json
"overview": [
  [{ "w": "needs", "span": 3 }],
  [{ "w": "report", "span": 2 }, { "w": "measure_tile", "measure": "revenue_month" }],
  [{ "w": "series_chart", "field": "revenue", "days": 30, "span": 2 },
   { "w": "run_metric", "agent": "analytics_head", "key": "now_sessions", "label": "Sessions, last 7 days" }]
]
```

The catalog (`core/widget-rules.ts`, `WIDGETS`) is fixed: a pack arranges what core draws, it can't add a widget,
a query or any markup. The default Overview's own widgets are there (`needs`, `report`, `week_tile`, `waiting_tile`,
`spend_tile`, `goal_tile`, `runs_chart`, `drafts`, `scoreboard`, `goal_chart`, `agents`, `chains`), each at most once
(`scoreboard` is each agent's number, cost, approvals and results, `docs/scoreboard.md`; the old `spend` still reads as
`scoreboard` until 2027-01-07), and
three take settings:

| Widget | Shows | Settings |
| --- | --- | --- |
| `measure_tile` | A goal measure: revenue or orders this month from the saved daily numbers, against the same days last month; any other from its goal's saved daily readings, against a week before | `measure` (a core measure), `label` |
| `series_chart` | Revenue, orders or cash per day from the saved daily numbers; a day with nothing saved is a gap, never 0 | `field`, `days` (14, 30 or 90) |
| `run_metric` | A number an agent's tools returned on its runs (`agent_runs.metrics`), its change since the run before and a line over its last 7 runs | `agent` (one seated in the department), `key`, `label`, `unit` (count, usd, pct, rate) |

`layoutProblems` checks a layout at install (inside `crewProblems`) and again whenever the page reads one
(`readLayout`): a layout that fails shows the default Overview. Install saves it on `departments.overview`, and the
pack it came from on `departments.pack` (`store-analytics@1`), which the department's header shows.

It stays fast (`docs/speed.md`): the page reads the layout in the same round as the spend, and reads only what the
widgets on it show (`widgetNeeds`). The new widgets read saved rows only, never Shopify, Google or another live
service, each read once per request (`dashboard/widgets.ts`), and each streams into its own frame with a skeleton.
`check:widgets` holds all of it.

### Editing the Overview

Decided 2026-11-28 (packs slice 5, approved mockup). The owner and approvers get **Edit layout** above a department's
Overview, beside a line that says where the layout came from: the pack ("Laid out by the Store analytics pack"), whoever
saved it last ("Laid out by you, Nov 28", from the audit log), or "The usual Overview". Everyone else sees the page as it
is. Edit layout opens the editor in place (`?layout=edit`, `dashboard/components/layoutEditor.tsx`):

- Each widget is a block: **↑ ↓** move it earlier or later, the width switch picks a third, two thirds or the full row
  (hidden on a phone, where every widget is full width anyway), **✎** opens settings for the three widgets that have
  them, **✕** removes it. Blocks flow into rows of three columns in order (`flow`), so moving one never leaves a gap.
  A department with no layout starts from the usual Overview's widgets (`DEFAULT_LAYOUT`), never from empty.
- **+ Add a widget** opens core's catalog. Widgets that show once are greyed out while they're on the page; a number
  tile, daily chart or agent number can be added more than once and opens its settings first. A new widget goes at the
  end.
- Settings are picked from lists in code, with a preview from real saved numbers: a measure and label; a saved daily
  number and 14, 30 or 90 days; or one of this department's agents, a number its last runs saved (`metricKeys`), a
  label and how it reads.
- **Reset** goes back to the pack's layout (the pack's agent numbers pointed at this department's agents from that
  pack, `packResetLayout`), or, for a department not from a pack, to the usual Overview, which clears the saved
  layout. Reset only changes the blocks; **Cancel** drops everything.
- **Save layout** is `saveLayout` (`dashboard/packActions.ts`): approver or owner, checked by `toSave`, which keeps
  only the fields each widget takes and runs `layoutProblems` with this department's agents, the same check a pack's
  layout gets. An empty page saves as the usual Overview. Every save is in the audit log (`edit_layout`). A widget only
  shows what OPERATOR already saved, so adding one reads nothing new from a tool and costs nothing.

The editor's rules are pure (`core/layout-edit-rules.ts`) and `check:widgets` tests them.

## Installing

Step 3 of first-run setup (`/start`) shows the departments on the company chart; the owner leaves
some out or adds others and taps Start this company. `core/install.ts` (`installPacks`) installs department packs only into an org with no
agents, departments or seats yet, or one holding only the Chief of Staff that setup installed: then
her rows stay (`ontoSetup`) and the merged chains go in as the next crew flow version. The picked packs merge (`core/pack-rules.ts`, `mergePacks`):

- lists are joined in the order `core/packs.ts` lists the files;
- a chain whose key another picked pack used gets that pack's steps added, so the morning
  brief runs after the numbers when both are picked;
- a step for an agent that isn't being installed is dropped, and a chain left empty goes.

Then `core/install-rules.ts` checks the whole crew (`crewProblems`) and writes it switched off:
every agent off duty, every chain off, every playbook proposed for the owner's approval, goals with
no due date. Policies aren't installed: every cap starts at its default in code. Each spec, playbook and
chain version says which packs it came from (`created_by` `pack:<ids>`).

### Into a business that already runs

Decided 2026-11-28 (packs slice 3, approved mockup). Only the owner installs, and everything a pack adds starts
switched off, as at setup.

- **A department pack.** The sidebar's and Company page's Add a department opens the Packs page on Departments
  (`/packs?kind=department`; a sheet until "Pages instead of drawers" slice 5, docs/department-pages.md): the chief of
  staff's interview first, then each department pack but the Chief of Staff setup, its card saying what it adds and which
  connections it reads, checked against the business's (`core/pack-card-rules.ts`). A connection the pack's
  first playbook steps need is "not connected" when missing, any other is "optional". Its page shows what it adds; Add
  installs it (`dashboard/packActions.ts` `installDeptPack`, `core/pack-install.ts` `installDepartmentPack`).
- **New ids.** A pack's ids are names inside the file (`core/pack-install-rules.ts` `livePlan`). A department whose
  id or name is taken gets the same number on both ("store_analytics_2", "Store analytics 2"), so installing a pack
  twice gives two departments. An agent keeps the pack's id when it's free, else gets a builder id from its name
  (`b_iris`). The gateway names some actions' agents by id (the bookkeeper and CFO, the lead finder), so a second
  install of a pack with one of those is refused before anything is written. Chain keys get a number. Seats, specs,
  playbooks, chain steps and owners, goals and the Overview's agent numbers all follow the new ids, and the whole
  crew passes `crewProblems` again.
- **The writes.** Departments, agents (tagged `pack` `id@version`, migration
  `20270115090000_agent_pack.sql`; before it, installs leave the tag out), specs, proposed playbooks, seats and goals,
  then the pack's chains, off, added to the active flow as its next version. If any write fails, everything written
  so far is deleted again, so a half-installed department can't exist.
- **After.** The owner lands on the new department, whose Overview shows what's left to turn it on: approve each
  playbook, try each agent and put it on duty, turn on each chain, each a link to the screen that does it. It is
  worked out from the rows on every visit (`packSetup`), never stored, and goes away once all are done.
- **An agent pack.** On a department's Agents tab, an open seat whose title or line holds one of an agent pack's
  `seat.matches` words shows Fill from a pack to the owner (`/packs?kind=agent&seat=<seat>`, `fillSeatHref`). The Packs
  page lists only the packs that fit, each saying what it reads and can ask to do; the pack's page with `?seat=` is the
  confirm, where the pack's `suggests` are Can do toggles that start off. Add puts the agent in that seat off duty with its spec as
  version 1 and its playbook proposed, with only the actions the owner turned on and the pack suggests
  (`seatPlan`, as a hire card does), and its `starts` as its own chain, off (`seatFlow`).

### A newer version, and Claude

Decided 2026-11-28 (packs slice 3b, mockup screen 5). When the pack on file is newer than the version a department
came from, its settings page offers it with what changed, worked out in code (`core/pack-update-rules.ts`
`packUpdate`). Each agent is matched to the pack's agent by its first spec's name. Save as drafts (owner only,
`savePackDrafts`) saves each changed spec as a draft version: Try it and Go live as for any change, and a spec the
owner edited is never replaced, only joined by the draft. What belongs to the business stays: the agent's name,
granted actions and custom tools, Notion pages, report page and whose results it reads. The Overview layout changes
on save. Chains, goals and seats never change in an update, and an agent new in the version isn't added.

The OPERATOR connector's `list_packs` lists the built-in packs with links into the install sheets above (a department
pack's link opens its confirm step); nothing installs from Claude.

`check:pack-install` holds all of it.

`npm run org:new -- --slug … --name … --owner … --packs finance,prospecting` does the same from the
command line.

## Adding a pack

A pull request with `packs/<id>.json` and a line in `core/packs.ts`. `check:packs` requires:

- JSON only in `packs/`, each file listed in `core/packs.ts`, and nothing else reads it;
- the shape (`packProblems`) and the contents (`crewProblems` or `agentPackProblems`), alone and, for
  department packs, with every other pick;
- only core's tools; pack ids unique, and agent, department and seat ids unique across department packs;
- the compiled pack mechanism stays gone: no `templates/`, no code in `packs/`, no pack hooks in core;
- no business's name and nothing business-specific: say "the business" and "the owner" (agents are
  told the business's name and what it does from Settings).

## Open seats instead of planned agents

A job with no agent yet is an open seat on the org chart, with a title and a line. Card 134 turned
every seat held for an agent that was never built into an open seat
(`supabase/migrations/20261216090000_seats_planned_to_open.sql`).

## The Packs page

Decided 2026-11-28 (packs slice 4, approved mockup). **Packs** has its own menu item, under More. The page lists every
pack this business can add (the Chief of Staff setup pack only goes in at first-run setup, so it isn't listed), with
search and two filters: the kind (departments or agents) and **Works with**, the connections a pack reads, connected
ones first with a green dot. Search and filters run in the browser on the cards the server worked out, in one read
round (`core/pack-market-rules.ts`, `dashboard/packMarket.ts`). A third kind, **Tasks** (task-first onboarding slice 5,
`docs/tasks.md`), shows the task list instead of the cards.

Each card opens the pack's page at `/packs/<id>`:

- A department pack's page shows its agents (model, daily budget, how many tools they read, that they ask for no
  actions), open seats, its Overview layout drawn small, chains (which start off), goals, the connections it reads and
  a monthly estimate. It is the confirm step: the owner's **Add** (`installDeptPack`) and lands on the new department with its setup banner. A department the business already has
  says what a second one would be called; one whose second copy the gateway refuses (Finance, Prospecting: actions
  named by agent id) says why and has no Add button.
- An agent pack's page shows the agent, the actions it can ask for (all start off), its connections, the estimate and
  the open seats it fits. **Fill** opens the same page with that seat (`?seat=<seat>`): the Can do toggles, all off,
  and Add, which puts the agent in the seat and opens its page.

The monthly estimate is the hire card's (`dashboard/cost.ts`): each agent's model, effort, tools and limits, at the
runs a month its pack's scheduled chains give it (an agent pack's suggested schedule), with no real runs yet. Nothing
costs anything while it's off. People who aren't the owner can browse but see no Add or Fill.

`list_packs` links open a pack's page, and its seat links open that page with the seat.

## Uploading and exporting packs

Decided 2026-11-28 (packs slice 6, approved mockup). A business can keep packs of its own beside the built-in ones:
files someone gave the owner, and departments or agents the owner exported. They are kept for that business only, in
`org_packs` (`supabase/migrations/20270116090000_org_packs.sql`, one row per pack id, `org_rows` policy), read and
written only through `core/org-packs.ts`. No other business sees them.

**Upload.** The last tile of the owner's Packs grid is **Add from a file** (a sheet at `?upload` until "Pages instead
of drawers" slice 5): drop or choose a `.json` file, or paste one, at most 200 KB. A preview across the grid shows
what it adds (`packPreview`, as on the Export page) before anything is kept. It's checked as it comes in by the same code as the built-in packs (`packProblems`,
`crewProblems` or `agentPackProblems`, so `readSpec` and `layoutProblems` too), plus what only an upload needs
(`core/pack-upload-rules.ts`):

- no links or web addresses in any text;
- a department pack holds exactly one department;
- no id a built-in pack uses, so a built-in pack can't be shadowed;
- a tool this OPERATOR doesn't have is refused and may need a newer OPERATOR.

A refused file isn't saved and every reason is listed. **Save to your packs** only keeps the file; nothing is added
to the business. The same id at a higher version replaces the saved one (departments added from the older one are
then offered the newer version, as in slice 3b); the same or a lower version, or another kind, is refused. Each saved
pack is checked again on every read, so one a newer check refuses is left out rather than offered.

**On the Packs page** own packs come first, tagged **Uploaded by you** (or **Exported by you**), and a **From** filter
picks Built in or Yours. Everyone in the business can browse them. An own pack's page warns that nobody reviewed it and
shows **what each agent is told, in full**: its job each run, what a good result is, and its playbook, labelled as the
pack author's words. **Add** and **Fill** are the same owner-only installs as built-in packs (`findPack` reads a
built-in pack first, then the business's own), so everything starts off and a pack never grants an action. The side
card has **Download** and, for the owner, **Remove from your packs**, which removes the file only: departments and
agents already added from it stay.

**Export.** **Export as a pack** is in a department's settings (a department pack) and on an agent's sheet (an agent
pack), for the owner only, since a pack holds every instruction its agents are given. The Export page (`/dept/<id>/export`, or
`/dept/<id>/export?agent=<id>` from an agent's page; a page since pages instead of drawers slice 4) works the file out in code from what's live
(`core/pack-export-rules.ts`, read by `dashboard/packExport.ts`) and leaves out everything that belongs to the business
alone:

- Notion pages, the report page and reads from other agents (and the tools that need them);
- custom server tools;
- granted actions: an agent pack lists them as suggestions, which start off wherever it's added; a department pack
  drops them, and the owner gives them again on each agent's Can do toggles;
- chains that start from another chain, an event or an approval, or run a step from outside the department;
- seats the owner holds become open seats; agent and seat ids become names local to the file (an agent whose action
  the gateway gives by id keeps that id).

It looks for words that name the business or its people: the business's name, the owner's name, the website, and
the names and domains in members' email addresses (not public mail domains or inboxes like info@), plus any link.
Each one found is listed with the places it's in, and the owner picks what it becomes in the file; **Export** waits
until each has a replacement, and a replacement can't name the business either. The agents keep their own words:
nothing in the department or its agents changes. The file is then checked by the same code an upload goes through, so
an export can always be uploaded again. **Download .json** gives the file; **Save to your packs** keeps a copy here
(the next version, when the business already has a pack with that id).

Only the owner uploads, removes or exports, and each is in the audit log (`upload_pack`, `remove_pack`,
`export_pack`). `check:pack-upload` holds all of it. The Export page also asks for the author name the file shows
(it starts as "An OPERATOR user", never the business).

## Skills in packs and the packs repo

An agent pack may carry up to 4 skills (`skills`: title, when and steps, words only), added to the library and switched
on for the agent it installs. The packs repo also holds community skills in `skills/`, listed under `skills` in its
`index.json`; see `docs/skills.md`.

## Community packs

Packs people share with everyone on OPERATOR (slice 7, decided 2026-11-29) live as JSON files in the public repo
[Operator-A/packs](https://github.com/Operator-A/packs), each listed in its `index.json` with its version and the
sha256 of its file. One gets in only by a pull request whose **pack-check** runs this repo's own checks on it
(`npm run packs:community -- <checkout>`, which is `checkPack`, the same checks as an upload) and that a maintainer
merges after reading every instruction. Only the owner of the repo merges for now. After a merge, the repo's index
workflow stamps the file's hash, merge day and pull request into `index.json`.

OPERATOR reads the catalog (`core/pack-catalog.ts`) from one address, `PACK_CATALOG_URL` or by default the repo's main
branch as raw files: https only, GET only, no redirects, a size cap on every file, at most once an hour per server and
a few minutes after a failure. The index never chooses an address: a file is always `packs/<id>.json`. Every pack is
checked again (`core/pack-catalog-rules.ts`) and offered only when its file matches its hash; one that fails is left
out. A self-hosted OPERATOR can point `PACK_CATALOG_URL` at its own copy, or set it empty to turn the catalog off.

Community packs show on the Packs page tagged **Community**, with a **Community** choice in the From filter, and on a
seat's Fill sheet. A built-in pack, or one the business uploaded or exported, always wins over a community pack with
its id. A community pack's page shows every instruction in full, where it came from (merged when, by which pull
request) and a link to its file on GitHub. Add and Fill are the same owner-only installs, everything off. Adding one
keeps a copy in the business's packs (`org_packs`, source `community`), so the department keeps its newer-version
offers and Reset even if the pack later leaves the repo; taking a newer version refreshes the copy. When the catalog
can't be read, the Packs page says so in one line and shows the rest.

The Export page's ready screen says how to share a pack: download it, upload it to `packs/` on GitHub and open a pull
request. OPERATOR never signs in to GitHub or writes there. `check:pack-catalog` holds all of it.
