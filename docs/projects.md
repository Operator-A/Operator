# Projects

A project is long work toward one goal, spread across agents: a finish line ("Done when"), an owner agent, a due date, a
budget, a board (To do, Doing, Blocked, Check, Done), a log, and a health light worked out in code. Decided 2026-12-09.
Since 2026-12-11 a project usually starts from one of the business's numbers instead of words (see Starting from a number).

## Starting from a number

Decided 2026-12-11 (epic "Projects start from a number", slice 1). New project is its own page, `/projects/new`, in the
setup look, one step at a time (`dashboard/components/newProject.tsx`, owner only):

1. **Number.** Every number the goal form can offer, for the whole business (`projectNumbers`, `core/goal-form.ts`):
   built-in measures, built-in connector numbers and numbers from a server the owner added, grouped by connector, each
   group saying which departments' agents read it. The owner picks one, then **Hit a number** (a target) or **Push it up**
   / **Bring it down** (down for a number held under a line, like a cost), the date (`By`) and the budget. A pick with no
   saved value is read live (`numberNow`, owner only, no model). Code writes the project's name, its Done when and the pace
   line from the pick (`metricTitle`, `metricDoneWhen`, `metricPace`, `core/project-metric-rules.ts`). A monthly number
   (orders this month) keeps the date inside the month. **No number fits?** describes the finish line in words instead
   (Name and Done when), and a waiting draft opens here (`/projects/new?draft=1`).
2. **Plan.** The head code picked drafts the steps (slice 2, below); the owner changes who does each, edits, reorders,
   removes or adds steps, each to that agent or one directly under it on the chart, or starts from a pack's template. The
   side card lists the agents on the plan, what each reads, may do and costs a run.
3. **Start.** Watch or Ask me, how it will run, and the totals. **Start project** (`newProject`) finds the number again,
   reads where it stands now on the server (never from the page) and saves it on `projects.metric` with the day; the steps
   land in To do, checked like Add task. At Ask me the first steps start at once, up to the Doing cap, each through
   `startTask` (real runs on); at Watch none do. Never Go.

Each morning, with the goal readings (`saveGoalReadings`), code reads every open project's number (`saveProjectReadings`,
the same reads as goals, each number once) and keeps one row a day in `project_readings`. Where it stands
(`metricState`): reached, on pace, behind (20+ points short of the time used, once a quarter of the time is gone; for up and
down, gone the wrong way), missed (the date passed first) or not read. A missed number makes the light Off track and one
behind pace At risk (`numberLight` into `healthOf`); a worse reason from the tasks comes first. The project's page shows the
number under the light: now, the target or the aim, where it started, the status, the pace and its line.

The number, its readings and the words code writes from them are data: they never pick an agent, a recipient, URL, product
or category, never change a cap or what an agent may do, and no model writes them. Check-ins read them as data.

## The head proposes the plan

Decided 2026-12-11 (slice 2). **Next** on the Number step (`planProject`, owner only) saves the project in **Planning**
(`savePlanning`, `core/projects.ts`): it counts toward the 10 open projects, has no light, no morning check-in and no
board, starts nothing, and is dropped after 7 days by the scheduler (`dropStalePlanning`). Coming back to the Number step
saves the same project again. Projects shows a **Finish setting up** strip for each one, and its page opens New project
again (`/projects/new?p=<id>`).

**Who plans it** (`proposerFor`, `core/project-plan-rules.ts`): the head of the one department whose agents read the
number's tool; the chief of staff when none or several do, or the project is in words. **Ask another head** on the Plan
step saves the project with that head and drafts again.

**The opening check-in** (`queueOpening`, reason `opening`): one run of that head through `withRun` (trigger `project`),
inside the $0.25 check-in cap and what is left of the budget, holding only **Plan a task** (with a one-line why) and
**Note**: no Check tool, no read tools. Its prompt (`openingPrompt`) gives, as data worked out in code, the number (start,
now, target, pace and the last 30 days of readings, `numberBlock`) and each team member's reads, what they may propose and
their cap a run. It is refused (`openingRefusal`) unless the project is Planning, real runs and the business are on, none is
running, fewer than 2 were made for the project, and the head is on duty, has a saved version and doesn't run in Claude.
Every refusal leaves **Add a step**. Its plan is checked by `checkPlan` like any plan (each why cut, with links, addresses
and phone numbers taken out, `cleanWhy`) and kept on the check-in as `waiting`; it is no Inbox card and never expires as one.
The Plan step shows "<head> is planning" and polls `planStatus` (owner only, changes nothing) every 2 seconds, then the
steps with each one's why, the agent's "Reads only" or "<what it writes> · your card" chip, and **Proposed by <head> · $cost**.

**Start project** on a Planning project (`finishPlanning`) saves its fields again, checks the steps as the owner left them
against the chart now like Add task, puts them in To do (labelled as the agent's when they came from its plan), closes the
draft and makes the project active at Ask me or Watch; the first steps start as in slice 1.

Morning and Check check-ins of a project with a number get the same number block after the board (`numberSection`).
Before the migration `20270223090000_project_planning.sql`, Next keeps the plan by hand and Start project makes the project
as in slice 1.

## The head suggests a hire

Decided 2026-12-11 (slice 3). When the head planning is a department head (not the chief of staff, since a hire lands under a
head's seat), its opening check-in also holds **Suggest a hire** (`project_suggest_hire`, `core/project-tools.ts`), but only
when the menu has a line. The menu is built in code (`hireMenu`, `core/project-hire-rules.ts`; read by `hireMenuNow`,
`core/project-hires.ts`): OPERATOR's built-in agent packs with at least one read tool on a tool the business has connected,
not one that names a fixed agent the gateway knows (the bookkeeper, the campaign writer, the lead finder), and not a seat
title the chart already fills; at most 6. The head sees each line's pack id, seat, about and what it reads, as data. It may
pick one (`checkSuggestion`: from the menu, a first name nobody on the team has, and a why), then give it steps with Plan a
task by that name. The suggestion is kept on the opening plan (`project_checkins.hire`) and hires no one.

The Plan step shows it as a dashed card: "<head> suggests a hire", the name and seat, its pack and what it reads, the why and
which steps would wait. **Not now** gives its steps to the owner agent. **Add to plan** (`addHireToPlan`, owner only) files
the normal hire card from the head (`fileProposal`, built in code from the pack: its seat, job, each run, good result, only
its tools on connected tools and only actions an approver may give any agent, as off toggles), once; it waits in the Inbox
for an approver. Start project refuses a step for the hire until it is added. Each such step goes in To do with the card's id
(`project_tasks.hire_id`) and shows in Blocked as "Waits for <name>: approve the hire card, try <name>, then put it on duty"
(`hireWait`). Start and Start project's at-once never start it. Once an approver hires the agent (off duty, as every hire),
code moves the step to it (`settleHires`) and from then on it is checked like any step: on duty, in reach. A card turned
down leaves the step Blocked for the owner to drop or give to someone on the team.

## Who

- **Owner agent:** the agent in the chief of staff's seat or a department head's seat (`ownerSeats` in
  `core/project-rules.ts`).
- **Tasks** go to the owner agent or an agent directly under its seat on the org chart (`taskReach`). The chart is read
  again when a task is added, when Start is tapped and when its job runs.
- **People:** any member reads. The owner creates a project, adds tasks, changes the budget, pauses, resumes, finishes or
  drops it, and switches its mode. An approver taps Start, Done, Send back and Reopen, and Go or Not now on a plan. Every tap is checked with `asRole` and logged on Audit
  (`dashboard/projectActions.ts`).

## Modes

| Mode | Who starts a task | Built in |
|---|---|---|
| Watch | A person taps Start | Slice 1 |
| Ask me | The owner agent plans tasks at its check-ins; a person taps Go | Slice 2 |
| Go | The owner agent starts them itself, inside the caps | Slice 2 |

The mode decides only who starts the work, never what an agent may do. Anything a task's run sends, buys or posts is
still that agent's own approval card at its own Can do level.

A new project starts at Ask me (decision 2); the owner may pick Watch instead. Go is switched on only from the project's
page, by the owner, with real runs on and a confirm that lists who the owner agent may hand to, the budget left and the caps
(`modeChange`). OPERATOR never moves a mode up. Go drops back to Ask me, logged, when the budget runs out or 3 runs fail in a
row (`goDrop`). Switching to Watch closes a plan that was waiting.

## The owner agent's check-in (slice 2)

At Ask me and Go the owner agent checks in:

- each morning, from 8 AM in the business's time zone (the scheduler, `queueMorningCheckins`);
- when a task reaches Check (`queueCheckin` at the end of a task's run).

A check-in is queued only while the business and real runs are on, the project is active, fewer than 6 check-ins were made
today, none is queued or running and no plan waits for Go (`checkinRefusal`). Its row is in `project_checkins`.

The `project_checkin` job (`runProjectCheckin`) reads all of that again, then makes one run of the owner agent through
`withRun` (trigger `project`) with only three tools (`core/project-tools.ts`), no read tools, at most $0.25 and never more
than what is left of the budget (`checkinCap`):

- **Plan a task:** one call per task, at most 4, each naming who from the team as listed and what finished looks like.
- **Check a task** (Go only): marks a task waiting in Check done against its Done when, labelled "Checked by <agent>". A
  person can Reopen it.
- **Note:** one line for the log, as the agent's words.

The prompt (`checkinPrompt`) gives the board as data. After a run that finishes, code checks the plan (`checkPlan`): each line
must go to the owner agent or an agent directly under it on the chart, not repeat a task already open, and fit the open-task
cap; a line that fails is dropped with its reason, shown on the plan card. Then:

- **Ask me:** the plan waits on one card, on the project's page and in the Inbox (red), with Go and Not now. It closes after a
  day with no answer (`expirePlans`).
- **Go:** the plan starts at once.

Go on a plan (`decidePlan`) adds its tasks to To do, labelled as the owner agent's, and starts as many as the caps allow
(each through `startTask`'s checks); the rest wait in To do. The check-in's cost is added to the project's spend.

## The Inbox

Both kinds of project card are Approve cards and count in the red number:

- the owner agent's plan (`pp_`): the shared plan card (`dashboard/components/planCard.tsx`, also used by the hand-off plan in
  a chat), with Go and Not now;
- each task waiting in Check (`pc_`): its result, cost and run, with Done and Send back.

## A task's run

Start (`startTask` in `core/projects.ts`) checks the following in code (`startRefusal`), then moves the task to Doing and
queues a `project_task` job:

- the project is active
- the task is in To do
- fewer than 3 tasks are in Doing
- at least 5 cents of the budget is left
- the agent is still on the chart line
- the agent is on duty and not retired
- the agent has a saved version
- the agent doesn't run in Claude: routine agents come later

The job (`runProjectTask`) checks all of that again. It then makes one run of the task's agent through `withRun`
(trigger `project`), with:

- the agent's own version and tools, minus report tools;
- its memory, Can do levels, and daily and department budgets;
- a cost cap of whatever is left of the project's budget, never more than the agent's own cap per run (`taskCap`).

The prompt (`projectPrompt`) gives the project, its Done when and the task in the person's words. Results that earlier
tasks returned go in marked as data.

What happens when the run ends:

- **Finished:** the task moves to Check with its result and cost.
- **Anything else:** the task goes back to To do, marked failed, and shows in Blocked (below).

Either way the cost is added to the project's spend. A failure adds one to the project's failure streak; a success
resets it.

A person's Pause or Drop stops a running task at its next turn.

## Blocked (decided 2026-12-11)

A To do task that can't simply go ahead shows in its own **Blocked** column instead of in To do. Blocked is not a state
in the database: the task is still `todo`, and the page works it out each time from what is true now (`blockOf` in
`core/project-rules.ts`, `blockedTasks` in `core/projects.ts`). In order:

- **Needs a tool:** its last run named a tool it needs (docs/needs.md); the need strip shows on the card. Once every need is
  given, it is back in To do as Ready to run.
- **Can't start:** its agent is retired, off duty, has no saved version or runs in Claude, it is no longer on the owner
  agent's chart line, or its chain is gone (`taskRefusal`, the task's own half of `startRefusal`). The card says why and
  links to the agent; there is no Start, since Start would be refused.
- **Run failed:** its last run didn't finish. The card offers Try again (Start).

A task sent back from Check with a note is ready for its next run and stays in To do. A paused project, a spent budget or
3 tasks already in Doing hold every task alike and block no one task. The owner agent's check-in sees a blocked task as
`blocked`, with why, and is told not to plan it again; MCP `get_project` says `Blocked` with `blocked_because`. On a phone
the five column chips share one row, and the board opens on Blocked when anything is blocked, else Check, else To do.
Tested by `check:projects` and `check:phone-scroll`.

## The light (`healthOf`)

- **Off track:**
  - past due with tasks still open; or
  - the budget is spent; or
  - 3 runs failed in a row.
- **At risk:**
  - a To do or Doing task is past its due date; or
  - once a quarter of the time is gone, the done share is more than 20 points behind the time share; or
  - 80% of the budget is spent; or
  - a task has waited in Check for more than a day; or
  - a plan has waited on you for more than a day.
- **On track:** none of the above.
- **Paused, Done and Dropped:** set by the owner.

## Caps (`PROJECT_CAPS`)

- Budget: starts at $5, can be set from $1 to $50.
- 10 open projects per business.
- 30 open tasks per project.
- 3 tasks in Doing at once.
- 4 tasks per check-in and 6 check-ins a day per project; $0.25 per check-in.
- A plan waits for Go one day.

## Tables (`20270209090000_projects.sql`)

Each of these tables has `org_id`, row level security and `org_rows`:

- `projects`
- `project_tasks`
- `project_log`

The migration also adds `project_task` as a jobs kind. Slice 2's `20270210090000_project_checkins.sql` adds `project_checkins`
(with `org_id`, row level security and `org_rows`), the `project_checkin` jobs kind, and makes Ask me the default mode.

Slice 3's `20270211090000_project_chain_tasks.sql` adds `project_tasks.chain_key` and `chain_id` for chain tasks; apply it before
the slice deploys.

`20270222090000_project_metric.sql` (starting from a number) adds `projects.metric` (jsonb) and `project_readings` (one row per
project per day, with `org_id`, row level security and `org_rows`). Until it is applied, projects are read without the column,
a project made from a number can't be saved (made from words it can), and no readings are kept.

The migration is additive. Until it is applied, the Projects page says projects aren't set up yet, and Today shows no
Projects row.

## Projects everywhere (slice 3)

### A task that runs a chain

Add a task's Who list ends with **Run a saved chain**: the business's saved chains, on or off. Such a task belongs to the
owner agent and names the chain by its key (`project_tasks.chain_key`).

- **Start** checks the project as for any task, and that the chain is still in the saved flow (`startRefusal`). The steps'
  own agents are checked by the chain itself, step by step.
- The `project_task` job claims the task (`chain_id`, once) and starts the chain's first step as Run chain does (`startStep`,
  manual). Every step is its own run through `withRun`, with its own agent's tools, Can do levels and budgets. The chain
  run carries the task (`ChainCtx.task`, `core/job-rules.ts`) from step to step.
- When the chain ends (`continueChain`), `endChainTask` moves the task once, guarded by its `chain_id` and Doing:
  - finished on its last step: to Check, with the last step's summary as data and how many steps ran (`chainResult`);
  - stopped early, a step skipped, a No at Wait for my OK or an OK that ran out of time: back to To do, failed.
- The cost of every run in that chain run is added to the project when it ends (`addSpend`), so a chain counts toward the
  budget and the fail streak like one task. A chain's steps aren't capped by what's left of the project budget while it
  runs; each step's own agent budgets hold.
- The owner agent's plan never picks a chain: only the owner adds a chain task.

### Templates from packs

A department pack may hold `projects`: at most 4 templates, each with an id, a name, a Done when, a budget, an owner (one of
the pack's agents) and 1 to 8 tasks with a Done when and an optional `who` (one of the pack's agents). `templateProblems`
(`core/project-rules.ts`) refuses any other field: a template has no tools, actions, grants, mode or schedule. New project's
**Start from** lists the built-in packs' templates (`projectTemplates`, `core/packs.ts`), whether or not the pack is
installed. Picking one fills in the fields and its tasks; each task goes to the agent it names when that agent is under the
picked owner on the chart now, else to the owner (`placeTasks`). Nothing starts until the owner creates it.

### Drafts from the Ask bar and the MCP

- **Ask your team:** the chief of staff's chat has **Draft a project** (`draftProjectTool`): one call per message, held and
  checked in code after a finished run (`draftOf`), then kept as the one waiting draft (`policies` key `project_draft`). The
  note under the reply links to it.
- **OPERATOR's MCP:** `draft_project` keeps the same draft.
- A draft names an owner only when that agent may own a project, and a due date or budget only when it would pass at save.
  It is gone after 14 days, and a newer one replaces it. Projects shows a strip for it; **Open the draft** fills in New
  project in words (`/projects/new?draft=1`), where the owner can change anything, create it, or discard the draft. A draft makes no project and
  starts nothing.

### Reading from Claude

`list_projects` and `get_project` (OPERATOR's MCP, read only): every project with its light and numbers worked out in code,
or one with its tasks, a waiting plan and its newest log lines, agents' words labelled as data.

### "On: <project>"

The agent page's header and each org chart card show the active project the agent runs a task for now, else the one it owns
(`onProjects`).

### Conductor tickets

Chain templates (490) land here as templates in packs and chain tasks; branching and recovery (491) close as folded: the
owner agent's check-in picks the next task, and a failed task goes back to To do.

## Screens

- `/projects`: the list with Active and Done chips, and a strip when a draft waits. **New project** opens `/projects/new`
  (the old `?new=1` and `?new=draft` addresses go there).
- `/projects/new`: Number, Plan, Start (see Starting from a number).
- `/projects/<id>`: the project's page.
  - The header shows the light and why, the mode switch (Go asks a confirm), the number when it has one (now, target,
    start, status, pace and a visx sparkline of its readings), the owner, Done when, the due date, and spend with a visx sparkline.
  - The owner agent's plan card, when one waits; otherwise one line on what the mode does now.
  - Board and Log views (`?tab=log` opens the Log).
  - On a phone the board shows one column at a time, picked with chips.
- **Today:** a row with up to 4 open projects, Off track and At risk first, under the Scoreboard.

## Slices

1. Watch by hand: the tables, the pages, Start, Check, the log and the light (`check:projects`).
2. Ask me and Go: the owner agent's check-ins, plan cards in the Inbox and the shared plan card.
3. Chains as tasks, pack templates, drafts from the Ask bar, and MCP `list_projects`, `get_project` and `draft_project`.

Starting from a number (decided 2026-12-11), its own three slices:

1. The New project page, `projects.metric`, the daily reading into `project_readings` and the number's light
   (`20270222090000_project_metric.sql`, `check:project-metric`).
2. Code picks the head; the head's opening check-in drafts the plan with a why for each step; Planning, Finish setting up,
   the number in every check-in (`20270223090000_project_planning.sql`, `check:projects`).
3. One suggested hire from a menu built in code from the packs; Add to plan files the normal hire card; its steps wait until
   it is on duty (`20270224090000_project_hires.sql`, `check:projects`).


## Needs a tool

A task run that can't finish for want of a tool names it with `need_tool` and goes back to To do with a **Needs a tool**
strip (Give it, Connect, Run again, Do it myself) instead of Check. It doesn't count as a failed run. See `docs/needs.md`.
