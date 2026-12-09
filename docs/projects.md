# Projects

A project is long work toward one goal, spread across agents: a finish line ("Done when"), an owner agent, a due date, a
budget, a board (To do, Doing, Check, Done), a log, and a health light worked out in code. Decided 2026-12-09.

## Who

- **Owner agent:** the agent in the chief of staff's seat or a department head's seat (`ownerSeats` in
  `core/project-rules.ts`).
- **Tasks** go to the owner agent or an agent directly under its seat on the org chart (`taskReach`). The chart is read
  again when a task is added, when Start is tapped and when its job runs.
- **People:** any member reads. The owner creates a project, adds tasks, changes the budget, pauses, resumes, finishes or
  drops it. An approver taps Start, Done and Send back. Every tap is checked with `asRole` and logged on Audit
  (`dashboard/projectActions.ts`).

## Modes

| Mode | Who starts a task | Built in |
|---|---|---|
| Watch | A person taps Start | Slice 1 |
| Ask me | The owner agent plans tasks at its check-ins; a person taps Go | Slice 2 |
| Go | The owner agent starts them itself, inside the caps | Slice 2 |

The mode decides only who starts the work, never what an agent may do. Anything a task's run sends, buys or posts is
still that agent's own approval card at its own Can do level.

In slice 1 every project is at Watch, and the mode switch shows Ask me and Go as coming next. Slice 2 makes Ask me the
starting mode (decision 2).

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
- **Anything else:** the task goes back to To do, marked failed.

Either way the cost is added to the project's spend. A failure adds one to the project's failure streak; a success
resets it.

A person's Pause or Drop stops a running task at its next turn.

## The light (`healthOf`)

- **Off track:**
  - past due with tasks still open; or
  - the budget is spent; or
  - 3 runs failed in a row.
- **At risk:**
  - a To do or Doing task is past its due date; or
  - once a quarter of the time is gone, the done share is more than 20 points behind the time share; or
  - 80% of the budget is spent; or
  - a task has waited in Check for more than a day.
- **On track:** none of the above.
- **Paused, Done and Dropped:** set by the owner.

## Caps (`PROJECT_CAPS`)

- Budget: starts at $5, can be set from $1 to $50.
- 10 open projects per business.
- 30 open tasks per project.
- 3 tasks in Doing at once.
- Slice 2: 4 tasks per check-in and 6 check-ins a day.

## Tables (`20270209090000_projects.sql`)

Each of these tables has `org_id`, row level security and `org_rows`:

- `projects`
- `project_tasks`
- `project_log`

The migration also adds `project_task` as a jobs kind.

The migration is additive. Until it is applied, the Projects page says projects aren't set up yet, and Today shows no
Projects row.

## Screens

- `/projects`: the list with Active and Done chips. `?new=1` opens the New project panel.
- `/projects/<id>`: the project's page.
  - The header shows the light and why, the mode, the owner, Done when, the due date, and spend with a visx sparkline.
  - Board and Log views (`?tab=log` opens the Log).
  - On a phone the board shows one column at a time, picked with chips.
- **Today:** a row with up to 4 open projects, Off track and At risk first, under the Scoreboard.

## Slices

1. Watch by hand: the tables, the pages, Start, Check, the log and the light (`check:projects`).
2. Ask me and Go: the owner agent's check-ins, plan cards in the Inbox and the shared plan card.
3. Chains as tasks, pack templates, drafts from the Ask bar, and MCP `list_projects`, `get_project` and `draft_project`.
