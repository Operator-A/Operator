# Department reports

Decided 2026-12-22 (department reports slices 1 and 2). Spec: "OPERATOR: Department reports spec"; design: the approved
"Department reports from runs" mockup.

A department report tells the owner what one department's jobs achieved over the last 7 days, the last 30 days (the start), or
since that department's last finished report. It reads the runs of every
job saved with that department label (`job_maps.department`) and is laid out in three parts, in this order:

1. **Results**: a headline about the results, up to four number tiles, and "What it means" lines, each pointing at the job it
   comes from. It is about what the jobs are for (each job's *why*), not whether runs finished.
2. **Job runs**: each job with its runs as dots (finished or stopped), how many finished, and a short note; jobs that didn't
   run are listed together. Under a job, the Claude artifacts its Claude task steps handed back in the range (decided
   2026-12-25): newest first, at most 3 a job, each with its title and line (the session's words), when it was made and Open in
   Claude, a link code builds again from the kept claude.ai id (`core/claude-artifact-rules.ts`). Code adds them to the job rows
   after the model's reply is read (`withArtifacts`), from the same `agent_runs` read that brings the numbers; the model never
   sees them. On a phone, Open in Claude goes full width. `get_report` lists them as `made_in_claude`.
3. **Suggestions**: For you (opens the Inbox), Change a job (opens that job's chat with the suggestion waiting in the box,
   unsent: `/jobs/new?job=<id>&say=...`; a change that folds one job into another, with `"into"`, is a **Merge two jobs** card
   naming both jobs with their squares, its title and button built in code, opening the chat of the job that stays with
   `&fold=<the other job>`, decided 2026-12-27, docs/job-maps.md) and New job (opens New job's chat the same way). Nothing changes until the owner
   sends the chat and saves the job. Each suggestion is also a to-do you can tick (see To-dos).

## Where you find it

- **Feed**: tap a department chip; its report card sits above the runs, with the last report's headline (a bold lead and a
  lighter follow-on: the first sentence, `reportLead`, else a cut at its first ", but", ";" or ":") and two clear buttons, at
  compact sizes like the report page (17 to 18px lead, 34px buttons once the card is wide; decided 2026-12-23) (report card redesign, decided
  2026-12-23). A fresh report, one with no real run of the department's jobs finished since its window ended, shows only Open
  the report; Write a report comes back once one finishes, with a chip saying how many runs finished since. No report yet shows
  only Write a report; one writing shows Writing the report · View.
- **Jobs**: each department has a Report link. It opens the report page on every screen (decided 2026-12-24; it was a side
  panel beside the map on a wide screen, and an old `/jobs?report=<department>` link now goes to the page).
- **The report page**, `/reports/<department>`: Write a report, the writing screen, then the report. On a phone the back
  arrow goes to the Feed. From 900px wide (desktop report page, decided 2026-12-23) it is one 1,056px column: the title row
  holds the range picker (one segmented control) and Write again; Results spans the column (the headline's first sentence
  bold, `reportLead`; tile labels without their unit tag, `tileLabel`; each change as an arrow chip, `changeWay`); then What
  it means and Job runs sit left of Your goals and Earlier reports, and Suggestions close it two by two. Narrower, the same cards stack: Results, goals, what it means, job runs, suggestions, earlier reports.
  Sizes there are compact, like a dashboard (decided 2026-12-23): small type and tight outlined cards; the range picker's white
  thumb slides to the picked range (none when motion is turned off); Write again is a small outlined button with a redo mark,
  and only Write a report or Try again, with no report to show, is the coral one.
- **Earlier reports**: up to 5 earlier finished reports are listed under a report; `?id=<report>` opens one, marked as an
  earlier report with a link to the newest.
- **Claude**: MCP `get_report` reads these reports: one department's newest finished report, or with no department where
  each department's newest stands. Read only.

## Ranges

The chips above Write a report pick what it reads, each with the runs it would read: **7 days**, **30 days**, or **Since last
report**, which starts where the department's last finished report ended (never more than 30 days back; with no report yet,
the last 30 days). `rangeStart` in `core/dept-report-rules.ts` works it out; the `report` job carries the start in its payload
and the worker reads it again in code (`readSince`, never past 30 days). The row keeps 7 or 30 days (the smaller that covers
it), so no migration was needed.

## Writing in the background

Write a report (approvers and owners, `dashboard/reportActions.ts`, `asRole("approver")`) keeps a `dept_reports` row and
queues one `report` job. The worker (`app/api/jobs/[id]`) runs it as one run of the business's hidden **Department reports**
agent (`dr_` id, `shown = false`) through `withRun` (trigger `dept_report`): one model turn with no tools on the business's
thinking model, or the cheapest of its maker when that is over the cap. The row's `stage` moves as it goes: reading the
runs, pulling result numbers, checking them against what each job is for, writing.

The writing screen shows the runs flying into a page that writes itself and the four stages ticking. You can leave: a pill
follows you across pages ("Writing Finance report", then "Finance report is ready · Open"). The pill and the writing screen
ask `/live/reports` every few seconds while a report writes (ids, states and stages only, no words) and stop when none does.
A report still writing after 8 minutes is shown as stopped.

## Rules

- `REPORT_CAPS` in `core/dept-report-rules.ts`: at most 10¢ a report, 20 a day per business, one writing at a time per
  department, at most 60 runs read, at most 30 days back (30 by default), 5 earlier reports listed.
- Every number is worked out in code from the runs' own numbers (`runNumbers` in `core/recap-rules.ts`): the latest reading,
  the first in the range and the change in words. The model only picks which numbers become tiles, by reference.
- The runs (their AI summaries and stop reasons) and the jobs' titles and aims are fenced as data in the prompt.
- Code reads the reply (`readReport`): a headline with a number the runs don't hold, or a link, email address or phone
  number, drops the whole report; any other line that fails is dropped; a Change a job suggestion must name one of the
  department's own jobs; every link is built in code from the department's own job ids. A saved report read back keeps
  only links on this site.
- A report is the model's words and data. It never approves, starts, sends or changes anything, and never picks a recipient,
  URL, product or category. The gateway and integrations never read reports (lint, `check:dept-report`).
- Tenancy: `dept_reports` has `org_id`, row level security with `org_rows`, and is in `TENANT_TABLES`.

The old `reports` table (written until 2026-12-15) is no longer read: slice 2 moved `get_report` to these reports and deleted
`core/reports.ts` and `core/report-rules.ts`. Dropping the table itself waits for the owner's go.

## Goals

Slice 3 (decided 2026-12-22). A department's goals sit under the tiles on its newest report, as in the approved mockup: each
goal's number now against its target, a bar and a note. Only the owner adds or drops one (`setDeptGoal`, `dropDeptGoal`,
`asRole("owner")`, logged on Audit), at most 6 per department (`GOAL_CAPS` in `core/dept-goal-rules.ts`). A goal is:

- a name (3 to 90 characters, no link, email address or phone number),
- one of the numbers the department's jobs save, picked from the newest report's numbers (by job and key, never typed),
- a target above 0 (the start is the number when the goal is set, so a goal can grow a number or cut one),
- a date if it has one.

Everything else is worked out in code (`goalView`): the number now is the newest report's latest reading of that job's
number; the bar is how far it has moved from the start to the target; with a date, a goal is **on pace** when the share done
is at least the share of time gone (5 points of slack), else **behind**, with what is left and the days left. A goal whose
number no job in the department saves any more, or an old goal with no target, says **Not measured**, and the next report
adds code's own New job suggestion to measure it. Goals go into the report's prompt fenced as data, with their numbers added
to the ones the report may use; a goal never changes a job, a cap or what a step may do, and the gateway and integrations
never read it (lint). A dropped goal is kept as dropped, never deleted.

Each report keeps the numbers it saw (`numbers` on its body, at most 24), so goals are measured and picked without reading
the runs again.

Migration `20270330090000_dept_goals.sql` (additive): `goals.department` (the label on jobs), `goals.job_id` and
`goals.number_key`, and the old org-chart `department_id` is no longer required. Old goals whose department matches a label
on the business's jobs (case aside) take that label and keep their old measure as the number they look for, so they read Not
measured until a job of that department saves it. Until the migration is applied the page shows no goals and Save goal
says the migration is needed.

Run: `npm run check:dept-report`.

## To-dos

Report to-dos slice 1 (decided 2026-12-27, the approved mockup). Every suggestion a report writes (For you, Change a job, New
job) is kept as a to-do in `report_todos`, so it lasts past that one report. On the report page each open to-do has a round
check (done) and Skip; done and skipped ones fold into **Done and skipped** below, each with who marked it and when ("Done ·
You · Dec 27, 1:42 PM"; marked from a connected app also "via <app>" with the app's note, labelled as its words), and Reopen. Only approvers
and owners mark (`markReportTodo`, `asRole("approver")`, logged on Audit); everyone else sees where each stands. A tap shows
at once (`useOptimistic`); the action revalidates the page.

- **The newest report** shows every open to-do of the department (its own first, older ones with "From <day> report"), then
  up to 10 done or skipped in the last 30 days. **An earlier report** shows only the to-dos it suggested.
- **Carried over, never twice.** The writer reads the department's open to-dos and those done or skipped in the last 30 days,
  fenced as data, and is told not to suggest any of them again. Code also matches each new suggestion's words against the
  list (`planTodos`): an open match is that same to-do, a closed match is dropped, and only new ones are added.
- **A merge** (Merge two jobs) stays that card as a to-do, a carried-over one too: `todoMerge` names both jobs again from the
  saved jobs. Once either is archived it is a plain to-do.
- **Caps in code** (`TODO_CAPS` in `core/report-todo-rules.ts`): 12 open per department (past that OPERATOR skips the oldest,
  shown as "Skipped · OPERATOR"), 200 marks a day per business, a note of 280 characters with no link, email address or
  phone number.
- **From your AI** (slice 2, decided 2026-12-27, docs/operator-mcp.md): `list_todos` gives a member's connected app the open
  to-dos (and, asked, the lately closed), `get_report` gives each suggestion's to-do id and state, and `mark_todo` marks one
  done or skipped, for approvers and owners, kept as "<member> via <app>" with the app's note. An app never reopens one.
- A to-do is data. Marking one never approves a card, saves a job, starts a run or changes a cap or level, and never picks a
  recipient, URL, product or category; its button is the address code built for the suggestion. The gateway and
  integrations never read to-dos (lint).

Migration `20270331090000_report_todos.sql` (additive). Until it is applied, reports show their suggestions as before, with
nothing to tick; a report written before it has no to-dos and also shows its suggestions as before.

Run: `npm run check:report-todos`.
