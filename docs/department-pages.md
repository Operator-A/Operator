# Department pages

> **Goals removed (jobs slice 2, decided 2026-12-13).** Goal pages, the daily goal reading, the Goal progress tool, goal lines in the morning brief and the Ops check's goal row are gone; the `goals` tables stay for history, unread. See `docs/job-maps.md`. What follows about goals is history.

> **Proposals removed (jobs slice 2, part 3f, decided 2026-12-13).** Proposals went with the agents and departments they changed: no hire, tool, retire, goal, move or new-department proposal, no `/proposals` pages, no proposal cards in the Inbox, no agents' or Claude's `propose`, and a skipped setup check finding no longer comes back as one. See `docs/job-maps.md`. What follows about proposals is history.

> **Chains removed (jobs slice 2, part 3c, decided 2026-12-12).** The chains engine is gone: no chain, schedule, event or approval starts an agent any more; agents run only as steps of jobs (`docs/job-maps.md`) or by hand. What follows about chains is history.


Each department gets one page, `/dept/[id]`, with five tabs: Chat, Agents, Goals, Chains and Approvals. You run
the department from its chat. Design approved 2026-11-23 (desktop and phone mockups, linked on the
Build Board card "Department pages with chat"). Chat stays in OPERATOR: every head and agent runs here on
the model picked for it, and a member's Claude reaches OPERATOR only through OPERATOR's own MCP server
(`docs/operator-mcp.md`), where anything it makes is an off-duty draft.

## Slices

Each slice deletes the screen it replaces and ships with tests and a before/after diagram.

| # | Builds | Deletes |
| --- | --- | --- |
| 1 | `/dept/[id]` with Agents, Goals and Approvals tabs; departments in the side menu with red counts; Everyone on the bell | The Crew canvas's department panel |
| 2 | Chat with the head (table `dept_chat`, one run per message through `withRun`) | Nothing; Avery stays the company chat |
| 3 | Runs post into the chat: a checklist from `run_steps`, the result, drafts as approval cards | The department's run list on the Desk |
| 4 | The agent sheet: Runs and Edit (model, schedule, reads, grants, budget, triggers inside OPERATOR) | `/agents/[id]` and `/build/[id]` |
| 5 | Hire in the chat: a draft card with grant toggles and cost in code; Hire runs a first try | `/build/new` step screens |
| 6 | Change agents and goals by asking (change cards); the agent sheet's More detail | The step editor (`/build/[id]?edit`) and the Set a goal form |
| 7 | Department settings on its page: name, monthly AI budget, emails a day, head checks drafts, rules, remove | Crew's department editor |
| 8 | Avery's Company page: home, with Chat (Avery), Departments, Goals and Approvals | The Desk and the floating Avery panel |
| 9 | A calmer top bar: one working pill, the bell's drop-down, your initial's menu | The agent rail, the date pill, the top bar's theme button, the sidebar's Sign out, Everyone |
| 10 | Company > Approvals holds everything the Approvals page did | The Approvals menu item and page, the Proposals list, the department filter, the bookkeeper-only button and banner |
| 11 | Company > Departments gets Cards and Chart; Schedule becomes a Settings section | The Crew menu item and page, its department chips and view switch |
| 12 | Activity: Runs and Status on one page, a red dot in the menu while something is broken | The Runs and Status menu items and pages, the Runs table, the pinned Status link |
| 13 | Nothing new | The pages that only redirected: `/build`, `/build/[id]`, `/integrations`, `/access` |
| 14 | Phone tabs on one line: icon over a small label, on department pages and Company | The four-column phone tab grid and Company's own squeeze rule |
| O1 | Overview pages, slice 1: a department opens on an Overview of numbers worked out in code; its chat moves behind Ask | The department's Chat tab |
| O2 | A department's written report (table `reports`): lines a small model wrote from its runs, each checked against the runs it cites | The report card's placeholder |
| O3 | The Company Overview: Needs you across departments, the company report (from the department reports, with action items), tiles, revenue per day, runs by department, department cards (since scoreboard slice 2, the Scoreboard card in their place, `docs/scoreboard.md`); Avery behind Ask Avery; `get_report` for a member's Claude | The Company Chat tab, the chat room's pinned Needs you, the "can wait" list and the day line |
| O4 | Filling the data gaps: `finish_run` takes up to 12 named numbers (saved to the run's metrics), a daily goal reading (table `goal_readings`), and a goal line on the department Overview | The Overview's "Needs data" placeholder for a goal's line |

## Overview slice 4: filling the data gaps

- **The session's numbers.** `finish_run` takes an optional `numbers` text, like `orders: 12; cash_usd: 8,420`: up to
  12 pairs, each name a letter then letters, digits, spaces, `_` or `-` (saved lower_snake_case), each value a plain
  number (`$`, commas and `%` are dropped), read in code by `readNumbers` (`core/routine-rules.ts`). A bad pair refuses
  the whole result. They merge into the run's `agent_runs.metrics`, show on the run page as "Numbers the Claude session
  gave", and join the run's fact in the reports, so a line can cite them. They are the session's numbers, not OPERATOR's.
- **Goal readings.** From 9 AM in the business's time zone, while the org is on, the scheduler queues one
  `goal_reading` job a day (`core/goal-readings.ts`). It measures every active goal with the same code as the Goals tab
  and saves one row per goal per day (`goal_readings`, unique on goal and day; a second reading replaces the row). A
  paused goal or one whose measure gives no number saves nothing, so a gap stays a gap.
- **The goal line.** The department Overview draws its first goal's last 30 days of readings: its latest value with its
  status, the gap to the target and the week's change, then the line with a value axis, the target and its short side
  shaded, missing days dotted and a quiet stretch named (`lineView` and `lineHead` in `core/chart-rules.ts`, `GoalChart`
  in `dashboard/components/overview.tsx`; see docs/charts.md). With fewer than two readings it says Needs data. It
  streams in.
- **Tested** by check:goal-readings, check:claude-agents, check:operator-mcp and check:reports.

## Overview slice 3: the Company Overview

- **Tabs.** Overview (the default, `/`), Departments, Goals, Approvals (`dashboard/company-rules.ts`). An old `?tab=chat`
  opens the Overview. Avery's chat opens in the Ask sheet (`?ask=1`, or `?say=…` with words typed in); a card's
  Ask Avery button links there.
- **The company report.** Written once every department with agents has today's report, or at 1 PM at the latest
  (`companyDue`), as a `report` job with department `company` (`core/reports.ts writeCompanyReport`). One small-model
  call per period through `withRun`, paid by the agent in the company seat. The department lines are numbered facts
  inside a data block; `checkCompany` keeps a line only when it cites a real line from one of the business's departments
  and every number in it is written in those lines. Each chip opens the cited line's run. Same `reports` table
  (`scope = 'company'`), no migration. Write it now is the owner's (`writeCompanyReportNow`, audited).
- **Numbers.** `dashboard/company-overview-rules.ts`: revenue and orders this month from the saved daily numbers
  (`kpi_snapshots`), with days not saved counted; cash against the reading nearest a week before; goals on track;
  revenue per day for 30 days, a day with no reading drawn as an outlined bar; work runs per day by department for 14
  days; each department card's headline from its newest day report. Goal numbers stream in (check:speed).
- **Tested** by check:reports, check:overview, check:dept, check:operator-mcp and check:speed.

## Slice 1: the page

- **Route.** `app/(room)/dept/[id]/page.tsx`. The tab is in the address (`?tab=agents`, `?tab=goals`,
  `?tab=approvals`; anything else opens Chat since slice 2), read by `deptTab` in `dashboard/dept-rules.ts`. It asks only for the pieces
  it shows (`getRoster`, `getCounts`, `getTz`, `getOrgSwitch`; check:speed), and reads goals or approvals
  only on their tab.
- **Agents tab.** Every agent seated in the department, its head first, then down the chart
  (`deptAgentIds`): state, the model it runs on, its last run and result, drafts waiting on you, when it
  runs next, and Run now (the same `realRun` action as the agent page, which checks the role). Open seats
  link to the builder until slice 5.
- **Goals tab.** The department's goals from `goalsByDept`, every number from code.
- **Approvals tab.** Drafts from the department waiting on an approver, by the department stamped on the
  card (the same field the Approvals page filters on). The card is `ApprovalCard` in
  `dashboard/components/approvalBits.tsx`, which the Approvals page draws too, so approving in either place
  is one action and every count drops together.
- **Red counts.** `needsByDept` counts each card waiting on the owner exactly once, by its department;
  cards from no department or from a department since removed are counted apart, so the parts add up to
  the Approvals count. The side menu, the page header, the Approvals tab and Everyone all use it.
- **Side menu.** Departments sit under the main items with their head's name and the red count, on
  desktop and in the phone's menu (the same sidebar, sliding in from the left).
- **Everyone.** `/everyone`, opened by the bell: what needs you (the Desk's list), then every
  department's agents with their state and last run, then the company seat and agents in no department.
  (Deleted in slice 9: the bell is a drop-down and Company > Departments lists agents in no department.)
- **Crew canvas.** Opening a department on the canvas now shows its limits and an Open button for its
  page; the panel's goals, agents, rules and today's runs are gone (they are on the page). Clicking an
  agent on the canvas still shows what it does.

Tests: `npm run check:dept` (tabs, who works here, the counts adding up, and that the menu, page,
Everyone and Approvals page share the counts and the one card).

## Slice 2: chat with the head

- **Chat tab.** The first tab and the default (`/dept/[id]`). It shows the department's conversation with
  its head (`dashboard/components/headChat.tsx`), light, on the page; Avery's dark panel stays the company
  chat. A department led by a person, or with an open head seat, says so instead.
- **One run per message.** `talkToHead` (`core/head-chat.ts`) runs the head's active spec through
  `withRun(head, "chat")`, so each message is logged in `agent_runs`, respects `agents.enabled` and the
  head's daily budget, and links to its replay. The server action `sendToHead` checks the member's role
  (approver), that real runs are on, and the message, like Avery's chat.
- **What the head can do.** Answer from its read tools, Goal progress, and The crew now limited to its
  department; Save a rule in the owner's own words (checked in code) for its department or one of its
  agents, never everyone or another department (`deptReach` in `core/head-chat-rules.ts`); and File a
  proposal for its department, which waits on Proposals. It never runs, sends, buys, posts or changes an
  agent, and never reaches the gateway. Code adds the lines under a reply saying what it saved.
- **Kept.** Table `dept_chat` (migration `20270104090000_dept_chat.sql`): `org_id`, `department_id`,
  `role` (owner or head), `text`, `run_id`, `notes`; in `TENANT_TABLES` with an `org_rows` policy. A run's
  replay shows what was asked (`askedIn` reads both chats).

Tests: `npm run check:dept` (Chat is the default tab; a head's rules and proposals stay inside its
department; the directive; the run, role and tenancy wiring).

## Slice 3: runs in the chat, and the page built to the mockup

- **Runs post into the chat.** Every run of a department agent shows in its chat, in time order with the
  conversation (`deptRuns` in `dashboard/deptFeed.ts`, pure parts in `dashboard/dept-feed.ts`). Chat
  replies, tries and approved writes being carried out don't post (`inFeed`). A run shows its title from
  how it started, a status pill, then a checklist, its result, its drafts and a foot line (steps, how long,
  cost, a link to its replay).
- **The checklist is code, not model text.** One line per tool the run used, in order, labelled by the
  tool's own label (`TOOLS`), repeats folded into "· 3 times", a failed call marked failed, a stop marked
  "Stopped before it finished". It reads only `run_steps.kind`, `tool` and `ok`.
- **Live.** The runner now saves each step as it happens for every logged run (it did only for tries), and
  the chat asks `GET /dept/[id]/live?since=` every 3 seconds while a run is going and every 20 seconds
  otherwise. The route checks who is signed in and that the department exists, and reads through `db()`.
  When a run that was going finishes, the page draws again on the server for its result and cards.
- **Drafts are approval cards.** A draft a run made (`agent_actions.run_id`) shows under it as the same
  `ApprovalCard` the Approvals page uses (`look="chat"`; the Approvals tab uses `look="tab"`), so approving
  in the chat, on the tab and on the Approvals page is one action. There is no Edit button yet: no edit flow
  for a draft exists.
- **Built to the mockup.** The page, its tabs and its chat follow the approved desktop and phone mockups
  exactly (glass tabs floating over the content with a sliding ink, the chat room with soft colour, run
  cards, the phone's floating menu, title pill and bell). The side menu's Departments section follows the
  mockup too; Desk, Approvals, Crew and the top bar stay as they are. Styles are the `dp-` rules in
  `app/globals.css`, scoped to the page.
- **Deletes.** The Desk had no department run list left to delete. The old department and head chat styles
  are gone.

Tests: `npm run check:dept` (the checklist comes only from logged steps, folded and marked; what posts;
titles, pills, foot line, result text, goal numbers and day dividers in the business's time zone; the
feed's order; the live route, the runner and the one approval path).

## Slice 4: the agent sheet

_Replaced by the agent's own page in "Pages instead of drawers" slice 1 (below). Kept here as the record of what
the sheet did; every function it had moved to the page._

- **One sheet for one agent.** Tapping an agent on a department's Agents tab or on Everyone opens its sheet
  (a drawer on the right on a computer, a bottom sheet on a phone). The sheet is in the address
  (`/dept/[id]?tab=agents&agent=…`, or `/?tab=departments&agent=…` for an agent with no department, slice 9), so Back and a
  shared link work. `agentHref` in `dashboard/dept-rules.ts` picks the address. The header has the on duty
  toggle, the model, the next run and Run now.
- **Runs.** The agent's last 60 days of runs, newest first, from the same reader as the department chat
  (`deptRuns`): title, time, status, result, the checklist from `run_steps`, steps, how long, cost and a link
  to how it thought.
- **Edit.** The job in the owner's words, the model, when it runs, what it reads, what it can do, the daily
  AI budget, whom it reports to, lessons waiting for Keep or Discard, what it remembers, and earlier versions
  with Go back. `agentSheet` in `dashboard/agentSheet.ts` reads all of it in one round; the sheet binds the
  same server actions the old agent and builder pages used (`setEnabled`, `realRun`, `setAgentTime`,
  `setBuiltBudget`, `saveSpec`, `tryBuilt`, `goLive`, `goBack`, the memory and lesson actions), so every role
  check, cap and refusal stays where it was.
- **A change takes effect after a clean try.** Saving a changed job, model, reads or can do makes a new
  draft version (`saveSpec`, owner only). The sheet then shows the draft with Try it and Go live; Go live is
  disabled until the latest try ran clean, and `goLive` checks that again on the server. A changed time or
  budget saves straight away, as before.
- **Any days.** A schedule can run on any set of days, not only every day, weekdays or Mondays
  (`Days` in `core/flow-rules.ts` now has `on:` day sets, digits 0 for Sunday to 6). Counts for cost
  (`dayRuns`) and words (`dayWords`) cover sets.
- **Triggers.** "+ Add a trigger" offers the schedule; "after another agent finishes" and "when you approve a
  draft" link to Crew > Schedule, where those chains are set today; triggers from a connected tool come in
  slice 6.
- **Wider, with hand-offs (card 400).** The drawer is 760px wide on a computer and nearly full height on a phone.
  Can do is grouped by the tool each action belongs to (`canGroups` in `dashboard/handoff-rules.ts`): a card per
  connected tool, and the tools not connected folded into one line with Connect links. "When it runs" shows every
  chain of two or more agents the agent is a step of (`chainsOf`), with Edit chain opening Settings > Schedule on
  that chain (`?chain=`). "After another agent finishes" is picked on the sheet: `followAgent` puts the agent as the
  next step of the scheduled chain that agent ends (`withAgentAfter` in `core/flow-rules.ts`), takes out its own
  one-step schedule, and keeps Settings > Schedule's checks (flowProblems; a chain that is on gaining an agent needs
  Controls and a confirm). An agent with Department reports gets "What reaches it": each head, when it runs, and
  whether its report is there in time (`headRows`); a head with no time, or one after, has a button that opens
  its sheet with a time a quarter hour earlier filled in (`?at=&days=`, nothing saved until Save changes). A
  head's sheet shows where its report goes (`upTo`). Checked by `npm run check:handoff`.
- **Can do = an approver's grant.** The Can do toggles grant an action an approver may give (`agents:
  "granted"`), exactly as the builder's Tools step did; a proposal still can't grant one. CLAUDE.md names
  the sheet (since slice 6, the sheet and the hire card only).
- **The step editor stays for fine detail.** What a good result looks like, run limits, pages and other
  agents it reads stay in the step-by-step editor (`/build/[id]?edit=1`, linked from the sheet) until hiring
  moves into the chat (slice 5).
- **Deletes.** The agent page (`/agents/[id]` now redirects to the sheet), the builder's version page
  (`/build/[id]` without `?edit` redirects too), its try route and `TryLive`, and the `AgentTabs` strip.

Tests: `npm run check:dept` (sheet addresses; day sets, words and counts; one schedule chain when a time
moves; the sheet binds only the existing actions and never writes the database itself; save is owner only
and makes a version; Go live needs a clean try, in code and on the button; the old pages redirect).

## Slice 5: hire in the chat

- **The head drafts, code checks.** Asked to hire, the head asks at most two questions, then files the hire with
  its File a proposal tool. A hire now also carries when it runs (`days`, `time`: daily, weekdays, day names
  or only when asked, read by `hireWhen` in `core/proposal-rules.ts`) and `can`: actions it would need, as
  suggestions. `can` takes only actions an approver may give (`agents: "granted"`); none is ever one of the
  hire's tools until a person turns it on.
- **The hire card.** A pending hire for the department shows in its chat as a card, in time order
  (`deptHires` in `dashboard/hireCards.ts`, pure parts in `dashboard/hire-rules.ts`): name and seat, job, when,
  reports to, reads, and Can do toggles that start off. The cost comes from code (`monthCostOf` from the model,
  tools and limits, times the runs a month the schedule gives), never from the model. Filed again under the
  same name, a hire replaces the card that was waiting (Change something).
- **Hire and try once.** `hireInChat` (owner only) accepts the hire through `acceptProposal` with the toggles
  that were on: `hireDraft` keeps only grants the hire suggested and an approver may give. The agent starts
  off duty, takes its seat and its schedule. The chat then runs a fresh try with the existing `tryBuilt`; that
  try posts in the chat as a First try run card (`tryInFeed`: tries post only for agents with a card).
- **Put on duty.** An agent seated in the department, off duty and with no approved routine keeps its card
  (`newAgent`). After a clean try the card offers Put on duty, which is the existing `goLive` (needs the clean
  try, approves the routine the try saved) and then `setEnabled`. A try that wasn't clean says why and offers
  Try again. Agents drafted from Claude through the Operator connector get the same card.
- **An agent that runs in Claude** (`runs_on = 'claude'`, docs/live-events.md) has no try and no cost a run in
  OPERATOR, so its card has neither: it says its routine's connectors are set in Claude, says each run starts the owner's
  Claude routine, and offers Connect its Claude routine (its sheet) until the routine is connected, then Put on
  duty, which is `setEnabled` alone (it checks the routine again; there is no routine for Go live to approve).
- **Links.** Open seats, Crew's New agent and a proposal's Change it open the department's chat with the hire
  typed in (`hireHref`, `?say=`).
- **Deletes.** `/build/new`, `createBuilt`, `proposalCreate`, the builder's templates and its create mode. The
  step editor (`/build/[id]?edit`) stays for an existing agent's fine detail until slice 6.

Tests: `npm run check:dept` (a hire's schedule and suggested actions; a suggestion never becomes a tool; only
suggested, approver-grantable actions get through a Hire tap; the cost line; card stages; only a new agent's
first try posts; no link to `/build/new`; the head asks at most two questions) and `npm run check:proposals`.

## Slice 6: change agents and goals by asking

- **The head files, the owner approves.** Asked to change one of its agents, the head files a `change_agent`
  with File a proposal, giving only what changes: when it runs (`days`, `time`), its daily `budget` (up to
  `CHANGE_MAX_BUDGET`), its job (`each_run`, the whole job in the owner's words), `good_result`, read tools to
  add (`tools`) or take away (`drop`), and `cost_cap` a run (`CHANGE_COST_CAP`, $0.01 to $2). `planProposal`
  refuses a model, an action (only a person grants or takes one away, on the sheet's Can do toggles), a link,
  and a change with nothing in it. The server refuses an agent outside the head's department, and a head
  changing itself. A goal change is a `goal` proposal: new, change, drop, and now pause, turn back on and
  mark done.
- **The change card.** A waiting change shows in the department's chat as a card in time order
  (`deptChanges` in `dashboard/changeCards.ts`, pure parts in `dashboard/change-rules.ts`): each line is Now
  → New, worked out in code from the agent's saved version or the goal row. Filed again for the same agent
  or goal, it replaces the waiting card (Change something). A decided card stays in the chat for
  `CHANGE_KEEP_DAYS`.
- **Approve.** `changeInChat` (owner only, audited) goes through `acceptProposal`. A goal change goes through
  the goal's own code (`createGoal`, `editGoal`, `setGoalState`). A new time or budget goes through the
  sheet's own actions (`setAgentTime`, `setBuiltBudget`). A change to the job, good result, reads or cost cap
  saves a draft version (`saveSpecVersion`); it never goes live by itself. The chat then runs a try with the
  existing `tryBuilt` (it posts as "Try of vN"), and after a clean try the card offers Go live with vN, the
  existing `goLive`, which checks again.
- **More detail in the sheet.** The sheet's Edit tab gains a More detail section: what a good result looks
  like, each run's cost and step limits (inside `RUN_LIMITS`), Notion pages it reads, other agents' results it
  reads, and where it saves its result (report tools). Saving any of them saves a draft, like the rest of the
  Edit tab.
- **Goals.** Since goals from connector numbers slice 2 (docs/company-mode.md), New goal on the Goals tab and Edit
  on a goal page open the goal form, and the goal page has Pause, Mark done and Remove; a head's goal card opens the
  form filled in. Before that every Set a goal link opened the department's chat with the ask typed in.
- **Event triggers** came with live events (docs/live-events.md): an event chain is set on Crew > Schedule.
- **Deletes.** The step editor (`/build/[id]?edit`, `Flow.tsx`, `flowSteps.ts`), `/goals/new` and
  `GoalForm.tsx`, the goal form's actions (`goalCreate`, `goalEdit`, `goalSetState`), the builder's seat
  picker (`seatChoices`, `seatToolChoices`, `placeAgent`), `addStandard`, `dryRunBuilt` and `dryRunTools`,
  and `BudgetForm`. `/build/[id]` and `/agents/[id]` only redirect to the agent's sheet (`?edit` opens its
  Edit tab). The rules that named "the builder's Tools step" now name the agent sheet's Can do toggles.

Tests: `npm run check:proposals` (a change carries only what changes; no action, model or link; cost cap and
budget inside code's limits; goal pause, turn back on and done carry no fields), `npm run check:dept` (Now →
New lines, card stages, a replaced card leaves the chat, Approve is the owner's and goes through the
proposal's own path, a change saves a draft and never goes live by itself, only the head's own department,
the deleted files and links are gone, the sheet's More detail fields), `npm run check:inbox` and
`npm run check:audit`.

## Slice 7: department settings on its page

- **Where.** A gear at the right of the department header opens its settings, a sheet like the agent sheet
  (now its own page, `/dept/<id>/settings`; see "Pages instead of drawers" slice 4). On a phone the title pill opens it. Settings on Crew's Edit
  chart opens the same page.
- **What.** The department's name, its monthly AI budget (with this month's spend and a bar), emails a day
  (never over the company cap; blank uses it), the head checking drafts first (`LEAD_REVIEW_HOURS`), the rules
  every agent in it follows (add and remove; asking the head in the chat still works), and Remove (only when
  every seat is open).
- **How.** `DeptSettingsFor` (`dashboard/components/deptSettingsFor.tsx`) reads the department and binds the
  owner-only actions Crew's editor used: `orgRenameDepartment`, `orgSetDeptBudget`, `orgSetDeptEmails`,
  `orgSetLeadChecks`, `orgAddDeptRule`, `orgForgetDeptRule`, `orgRemoveDepartment`. A raised budget or email cap
  comes back as "Confirm first" from the server; the sheet shows it and saves again only on Confirm and save.
- **Deletes.** Crew's department editor (`DeptEditor`, `LimitForm`) and `orgEditDeptRule`.

Tests: `npm run check:dept` (the settings address, the sheet uses those owner-only actions, a raise stops for a
confirm, emails stay under the company cap, the sheet never writes the database, Crew's editor is gone) and
`npm run check:audit`.

## Slice 8: Avery's Company page

- **Where.** Home (`/`), "Company" in the menu, in place of the Desk. The same shape as a department page:
  a short header (the business, Avery as chief of staff, the month's AI spend, what needs you, a gear to
  Settings; on a phone the title pill) and four tabs in the address (`?tab=`, `dashboard/company-rules.ts`).
- **Chat.** Avery's chat, in the same glass room as a head's (`HeadChat`, with `send={sendToAvery}`, the
  `avery_chat` table and no live poll). Avery's runs post there with their checklists. Pinned at the end:
  the department Avery is drafting (card 156), the first job, what setup left to finish, skipped findings,
  then the day's line (`deskGreeting`, `deskLine`, streamed behind Suspense), a Needs you card with only the
  four kinds that interrupt (card 158), and what can wait for her summary. Add a department (in the menu
  and on Departments) types "Add a department for " into her chat.
- **Departments.** One card per department: head, agents on duty, what needs you (`needsByDept`), goals
  (`goalsWord`, counted in code), AI spend against the budget, the head's latest line. Each opens the page.
- **Goals.** Every goal by department, the same `GoalTiles` as a department's Goals tab.
- **Approvals.** Moved to the Inbox in inbox slice 1 (`docs/inbox.md`); `?tab=approvals` redirects there.
- **Counts.** The header's "wait for you" is the Inbox's red count (`redOfFloor`), the same as the menu and the bell.
- **Deletes.** The Desk page and the floating Avery panel (`dashboard/components/avery.tsx`, its CSS and the
  panel width code in `dashboard/chat-ui.ts`). Words that pointed at the Desk now say the Company page.

Tests: `npm run check:dept` (the tabs and addresses, Avery's chat through `sendToAvery` and its checks, her
runs in the chat, the shared counts, cards and tiles, setup still first, no Desk or floating panel left),
`check:chat-ui`, `check:inbox`, `check:speed` (the tabs and the day line stream behind Suspense).

## Slice 9: a calmer top bar

The first slice of the app audit (mockup v17). The top bar is the brand, then three drop-downs on the right
(`HeaderPop` in `dashboard/components/client.tsx`; the rules in `dashboard/header-rules.ts`):

- **Working pill.** In place of an icon per agent: "2 working" with a soft pulse while runs are live (running
  and under 6 minutes old, the same rule as `isLive`), "All quiet" otherwise. Tapping it lists each live run,
  newest first, with its department's colour and how long it has run, opening that department's chat (where
  the run posts its checklist), or the agent's sheet when it has no department. On phones it is a round dot
  with the count.
- **Bell.** A link to the Inbox since inbox slice 1, with the Inbox's red count as its pip (`docs/inbox.md`).
- **Your initial.** Your email and role, Light or Dark, Settings, Sign out.
- **Agents in no department.** The chief of staff and any agent without a department are listed under Not in
  a department on Company > Departments, and open their sheet there (`agentHref`).
- **Deletes.** The agent rail (`RailLink`, `.rail*`, `.badge`), the date pill, the top bar's theme button,
  the sidebar's Sign out (the phone menu keeps it at the bottom) and the Everyone page.

The menu items come next, each its own slice: Approvals into Company (10), Crew split (11), Activity (12).

Tests: `npm run check:header` (the pill's words, which runs it lists and where each opens, the bell's order and
cap, the three drop-downs and nothing they replaced), `check:dept`, `check:sidebar`, `check:signout`,
`check:inbox`, `check:speed`.

## Slice 10: Approvals on the Company page

Mockup v18. Approvals leaves the menu; Company carries its red count, and `/approvals` and `/proposals` only send old
links to Company > Approvals (since inbox slice 1, all of this is in the Inbox, `docs/inbox.md`). The tab, top to bottom:

- **Earned trust.** A card for each offer (28 of the last 30 unedited): Yes, promote / Not yet, the same actions as before.
- **Waiting for your OK.** Every department's drafts as `ApprovalCard`, with Approve all; then the lead's queue.
- **Proposals to decide.** Every pending proposal, each opening its own page (`/proposals/[id]` stays).
- **Going out on earned trust.** What runs by itself when its undo window ends: Cancel, or Cancel, it's wrong.
- **Approved, not applied yet.** Apply now and Retry.
- **History and trust levels** (folded, `#history`): trust levels with Back to Draft, decided cards and proposals, the
  gateway log. A department's "History and trust levels" link opens it.
- When writes are blocked (real runs off, a missing sign-in), one generic note says approving records the decision.
- **Deletes.** The Approvals page and its department filter (each department has its own tab), the Proposals list, and
  the leftovers of one business: the button that queued one bookkeeper's proposals by hand (the books sync already
  queues them after each run) and the Mercury-only banner; the receipt-photo line no longer names an agent.

Tests: `npm run check:dept` (the redirects, the menu, every piece the old page had, no agent of one business named).

## Slice 11: Crew split

Mockup v19. Crew leaves the menu; what it held moves to where people look for it:

- **Company > Departments** gets a Cards / Chart switch (`?view=chart`). Cards is the grid it always had. Chart is the
  living canvas (`docs/crew-canvas.md`) with "Not in a department yet" under it, and "Edit seats and who sits where"
  opens the structured chart (`?view=edit`, `docs/org-chart.md`). Both live in `OrgChartPane` and stream in inside the
  tab's Suspense.
- **Settings > Schedule** (`/settings/schedule`, after Business) holds the org switch, your org's day and the chains,
  the same pieces Crew > Schedule had (`docs/org-schedule.md`).
- While the org is off, the Company header shows a small "Org is off · Turn on" pill that opens Settings > Schedule.
- `/crew` only sends old links on: `?view=schedule` to Settings > Schedule, `?view=edit` to the edit chart, anything else
  to the chart. Every link in the app, the agents' messages and Avery's chat now name the new places.
- **Deletes.** The Crew menu item and page, its department chips (each department has its own page) and its view switch.

Tests: `npm run check:dept` (the redirects, the menu, the switch, the Schedule section, no link to `/crew` left),
`check:settings-sections`, `check:speed`.

## Slice 12: Activity

Mockup v20. Runs and Status become one page, Activity (`/activity`), under the departments in the menu with
Connections. A red dot sits on it only while something is broken: failed or late jobs, or a paused connection
(`alertCount`, now in `core/ops.ts`, three counts read with the frame).

- **What needs a look**, first. Since 2026-12-11 this is the Ops check (`docs/ops.md`): Fix now, Worth a look and
  Checked and fine, each row with one fix.
- **Runs**: department chips (each department's colour, plus Company for agents in none), result, how it started, and
  search, all in the address (`dashboard/activity-rules.ts`; old `/runs?status=&trigger=&q=` links keep their filters).
  Grouped by day; each opens its replay at `/runs/<id>`. The footer keeps the totals and the cost.
- **Live events**, folded at the bottom.
- `/runs` and `/status` only redirect. **Deletes:** both menu items and pages, the Runs table (`RunTable` and its
  styles) and the Status link pinned above Settings.

Tests: `npm run check:activity` (filters, departments, day groups, totals, the health line, redirects, the menu),
`check:sidebar` (Activity and Connections scroll with the departments; Settings stays pinned).

## Slice 13: the old redirects go

The pages that only sent old links on, from before the department pages, are deleted: `/build`, `/build/[id]` (the
builder), `/integrations` and `/access` (both became Connections). Nothing in the app linked to them.

Two kinds stay. `/agents/<id>` is an agent's lasting address: approval results, lessons, the agent map and the
connections list link to it, and it works out the agent's department when opened, so it follows the agent when it
moves. The newest moves (`/approvals`, `/proposals`, `/crew`, `/runs`, `/status`, slices 10 to 12) keep redirecting
for about a month, while this month's morning emails and bookmarks still point at them; then they go too.

Tests: `npm run check:dept` (the pages are gone, nothing links to them, the ones that stay are there).

## Move cards (card 370)

Asked in Avery's chat to put an agent in a department, Avery files a `move_agent` proposal; it shows in that
department's chat as a change card with Department, Seat and Reports to, Now → New, and Approve / Not now (no
Change something: a head can't file a move). Approve places the agent through `placeAgent`, the same path as
Crew's Add to a department, and closes the seat it left when nothing sits under it (card 385). The agent
sheet's Edit tab has a Department line with Move for an agent already placed. Detail and checks: docs/org-chart.md, "Adding an agent to a department".

## New agent (card 420)

The owner can build an agent by hand, outside the chat. **+ New agent** sits on each department's Agents tab (the
department is preset) and under the department cards on Company > Departments (any department, or none). It opens
the New agent page (`/agents/new`, `dashboard/components/newAgentPage.tsx`, since pages instead of drawers slice 2): name, role and what it does in one line (required, up to 200
characters; it becomes `spec.mandate`, the summary under its name, since agent page summary slice 2) in the hero, then
Job, Runs on (models by maker, or a Claude routine), Reads (connected tools), When it runs (a schedule, after another
agent finishes with its summary passed along, or only when asked), Can do by tool (all off; only actions open to any
agent an approver grants), Department and seat, daily budget, and what a good result looks like.

**Create** calls `createAgentByHand` (`dashboard/actions.ts`, owner only). The form is read in plain code
(`dashboard/new-agent-rules.ts`, `npm run check:new-agent`), the spec is checked like any builder save, and the agent
is created off duty as v1 (`createBuiltAgent`). Then, each through the code its sheet already uses: marked as running
in Claude (`markLinked`), seated (`placeAgent`), given its budget (`setBuiltBudget`) and its start (`setAgentTime` or
`followAgent`). Anything that doesn't take is said in the reply; nothing is half-hidden. **Create and try once** also
starts one try in the background (Controls on; not for a Claude routine, which tries after its routine is connected).
The address then becomes the new agent's own page. Nothing here puts an agent on duty. No database change.

## Slice 14: phone tabs on one line

Departments got a fifth tab (Chains), but the phone tab bar was a four-column grid, so Approvals wrapped to a
second row, the ink stretched two rows tall and the taller bar covered the top of the page. Design approved
2026-11-25 (mockup https://claude.ai/artifact/WqTZTkAux1stb1vAuN6akz, option C).

- **On a phone** (760px and narrower) every tab is an icon over a small label (10.5px), in as many equal
  columns as there are tabs (`--n`, set by `DeptTabs`), so five fit and a sixth would. Counts sit as small
  badges at the icon's top right; Approvals' stays red. The bar has one fixed height (`--tabs-h`), and the
  panes (`.dp-scroll`, `.dp-log`) start below it by reading `--below-tabs`, so the bar can't cover them.
- **Wide screens** keep the words-only tabs; the icons are hidden.
- **Company** uses the same `DeptTabs`, so it gets the same bar (Chat, Departments, Goals, Approvals), and
  shows its grey counts again on a phone.
- **Icons** are Lucide outlines drawn inline in `dashboard/components/deptTabs.tsx`; `TabLink.icon` is
  required, so a new tab can't ship without one.

Tests: `npm run check:tabs` (source; then Chromium at 320 to 430px, light and dark, each tab open: one row,
every label whole, counts inside their tab, the ink one row tall and on the open tab, the page starting below
the bar; words only on a wide screen). Measured with Plus Jakarta Sans loaded, "Approvals" needs 53 of its
56px at 320px wide, the narrowest phone.

## Slice 15: the ink stays on the open tab (decided 2026-12-02)

On wide screens the dark ink behind the open tab was sometimes too wide (touching the next tab) or shifted onto
the next tab, most often next to a tab with a count. It was measured once, when a tab opened or the window
resized, so any width change after that left it stale: the page font arriving after the fallback font had been
measured, a count appearing, growing or going away, the bar being laid out again. Plumbing only: no new screen,
so no mockup; the bar looks as approved.

- **`followInk`** (`dashboard/components/tabInk.ts`) places the ink and then watches the bar and every tab with a
  `ResizeObserver` (at most one placement a frame), places it again once `document.fonts` is ready, and still
  follows the window. `DeptTabs` calls it for the open tab, so the department pages and Company both get it.
- Phone layout unchanged.

Tests: `npm run check:tabs` now also runs the real `followInk` in Chromium on a wide screen, each tab open on the
department and Company bars: at first, after the font changes, after a count grows, after a count appears on an
earlier tab and after one goes away, the ink sits on the open tab within half a pixel. With the old place-once
code the font step fails (ink 1.9px too wide) and the count step fails (34px off).

## Pages instead of drawers (decided 2026-12-02)

Content drawers and sheets become pages, each built from the ground up for a page rather than a drawer's content moved
onto one. The phone's left menu and small yes/no dialogs (Reject, Not now, confirms) stay. Six slices; `npm run
check:no-drawers` lists the drawers still to go, fails on one not on the list, and is emptied by slice 6, which deletes
the `.ag` drawer CSS.

### Slice 1: an agent's own page

- **Address.** `/agents/<id>` is the agent's page wherever it sits (`agentHref` in `dashboard/agent-page-rules.ts`).
  `?change=<part>` opens one part of How it works in place; `?at=&days=` (a head's "Give it a time") opens When it
  runs with that schedule filled in, nothing saved until Save. Old `?agent=<id>` links on a department or Company,
  and old `?edit=1` links, land on it (the department and Company pages redirect; keep for 30 days). A new agent opens
  on its page once made. `?agent=new` opened the blank sheet until slice 2.
- **Layout** (to the approved mockup). A breadcrumb (its department, then Agents), then a hero: initials in its
  department's colour, name, role and who it reports to, its one-line summary, the duty switch (flips at once),
  Run now and More (Move, Export as a pack for the owner, Earlier versions, Activity). Under the summary, **at a
  glance** (agent page summary slice 1, decided 2026-12-03): How often (its schedule as a sentence and the next run's
  date, after another agent in a chain, or only when you press Run now), Reads (one chip per connection with its mark:
  a lone tool by its name, several as "Mercury · 3") and Can do (each granted action and how they go out, from the
  trust levels; none is "Nothing outside OPERATOR"); for an agent that runs in Claude, its routine's connectors (set
  in Claude, not listed) and proposals or pull requests. `glance()` in `dashboard/agent-page-rules.ts` works them out
  from its schedule, tools and trust levels only, never typed or written by a model. The summary is `spec.mandate`;
  with none, the owner sees "Say what it does in one line". It is changed at the top of A good result (or Its job for
  an agent in Claude) through `saveSummary`, owner only: it is never sent to the model, so the summary alone goes live
  at once as a new version (refused if anything else would loosen), and an open draft is saved again on top with it.
  Three numbers worked out in code: drafts waiting on you, this week (drafts made, else runs), spent today against
  its daily budget in the business's time zone. Below, two columns: **Its work** (the latest run with its result and its waiting drafts as
  cards that link to Review, then a timeline of earlier runs, each with How it thought) and **How it works**, one
  card of parts written as sentences: A good result (the job, a good result and run limits), When it runs (schedule,
  after another agent, chains, what reaches it, where its report goes), Reads (tools, Notion pages, other agents'
  results), Can do with your OK (each action's trust level: Asks every time until promoted), Saves its result to,
  Runs on (model or Claude routine, the switch's keeps and stops, routine key, code work, daily budget), What it has
  learned (lessons to Keep or Discard, what it remembers) and Where it sits (Move). Each part has its own Change that
  opens in place, one at a time. Under the card, the live version and since when, with Versions (Go back). A draft
  version shows as a dark banner at the top with See changes, Try it and Go live. A playbook waiting for an approver
  (a pack's agent's first one, or one held after a rejection) shows the same way, with its steps to tick and
  **Approve playbook** (`approvePlaybookNow`, approvers; it runs nothing and puts no one on duty).
  Under the hero: a dark line when drafts wait (to Approvals), the four Scoreboard tiles, and the How it works /
  Scoreboard tabs (`docs/scoreboard.md`). A pack's setup banner's Review opens the first agent whose playbook waits.
- **Phone.** A floating header with back to its department, the department's name and More; the hero with the
  at-a-glance facts stacked; the four Scoreboard tiles two by two; Its work; How it works folded into one row (when it runs, how many reads and actions) that opens
  the parts; Run now pinned at the bottom.
- **Same checks as the sheet.** The page binds the same server actions (`saveSpec`, `tryBuilt`, `goLive`,
  `setAgentTime`, `setBuiltBudget`, `setEnabled`, `setRunsOn`, `routineSave`, `setCodeWork` for approvers,
  `orgPlaceAgent`, `followAgent`, lessons and memory). A new job, good result, limits, reads, can do, where it saves
  or model saves a draft version ("Changed on the agent page") that runs only after a clean try and Go live; a
  schedule, budget, follow or move saves at once, and a change the server asks to confirm stops for a second tap.
  `agentPage` in `dashboard/agentPage.ts` reads everything in one round, with the drafts waiting on this agent and its
  trust levels (`trust_levels`, a missing row is Draft).
- **Deletes.** `dashboard/components/agentSheet.tsx`, `agentSheetFor.tsx`, the `?agent=` sheet on the department and
  Company pages, `sheetHref`, `madeAgentHref`, `madeAgentCompanyHref` and the old `agentHref(org, id, edit)`.

Tests: `npm run check:agent-page` (the address and parts, spent today across midnight in the business's time zone,
this week's counts, the numbers and words, the at-a-glance facts and the summary save, the page binds the sheet's actions, approver-only code work,
owner-only export, Go live locked until a clean try, one read round, old links redirect, the drawer files gone) and
`npm run check:no-drawers`.

### Slice 2: the New agent page

- **Address.** `/agents/new` (`newAgentHref` in `dashboard/agent-page-rules.ts`); a department's + New agent and the
  Chains tab's "New agent" add `?dept=<id>`, which presets the department. Company > Departments links it with none.
  Old `?agent=new` links on a department or Company redirect to it. Owner only (anyone else lands on the Agents tab
  or Company), like `createAgentByHand`.
- **Built on the agent page's shape**, not the sheet moved onto a page. The hero takes the name, role and job typed
  where an agent's page shows them, with "Lands off duty" where the duty switch would be and a line of what is
  picked so far (runs on, when, where). Below, two columns: **What it does** (Runs on with the routine's id and key
  for a Claude routine, Reads, Can do with your OK by tool, A good result) and **When and where** (When it runs,
  Where it sits, Daily AI budget). Every part is open at once because nothing is set yet. A glass bar pinned at the
  bottom says what is still missing and holds Cancel, Create and Create and try once.
- **Same checks as before.** Create calls `createAgentByHand` with the same form; once made, the address becomes the
  agent's own page (`router.replace`, no refresh). `newAgentPage` in `dashboard/agentPage.ts` reads what it may be
  given in one round.
- **Deletes.** `dashboard/components/newAgentSheet.tsx`, `newAgentSheetFor.tsx`, the `?agent=new` sheet on the
  department and Company pages, and `newAgentHref`/`newAgentCompanyHref` in the department and Company rules.

Tests: `npm run check:agent-page` (the New agent page is the owner's, uses the one action, reads the department as an
id, has a loading frame, opens the agent's page after, old links redirect, the sheet files gone), `npm run
check:new-agent` (its address) and `npm run check:no-drawers` (one drawer fewer).

### Slice 3: the Ask pages

- **Addresses.** `/dept/<id>/ask` for a department's head (`askHref` in `dashboard/dept-rules.ts`) and `/ask` for the
  chief of staff (`companyAskHref` in `dashboard/company-rules.ts`). `?from=<tab>` says which tab the back arrow returns
  to, and `?say=` types words into the box (cut to 300 characters, `readSay` in `dashboard/ask-page-rules.ts`); the
  owner reads them and sends. Set a goal, Change the goal, a hire request and every Ask button link here. Old `?ask=`
  and `?say=` links on a department or Company redirect to its Ask page.
- **Built for a page**, as in the mockup: the chat room fills the page, with the head's name, initials and title over
  its top, and beside it a panel, **What <name> can see**: the goal (a department's first two, or on Company the first of
  each department's, at most three, streaming in behind a skeleton), each agent's latest result (each head's on
  Company; `latestByAgent`, worked out in code, skipping chat, try, interview and approval runs), and how many cards
  wait on you in Approvals. Its foot says the head looks these up each time it is asked and each answer is one run.
  On a phone the header is pinned under the app's top bar and the two are tabs: Chat and What <name> sees.
- **Same room and actions as before.** The chat body is the department's chat room (`HeadChat`), moved with its reads
  into `dashboard/components/askChats.tsx` (`DeptChat`, `CompanyChat`): `sendToHead`, `sendToAvery`, hire and change
  cards, drafts as approval cards. A send revalidates the department's layout, so the Ask page under it refreshes in
  the same trip. Each page has a loading frame (`AskSkel`).
- **Deletes.** `dashboard/components/askSheet.tsx`, the Ask sheet on the department and Company pages with the chat
  reads they made, and its `.ag.ask` and `.ask-body` CSS.

Tests: `npm run check:ask-page` (addresses, typed words, the panel's latest runs in the business's time zone, waiting
words, both pages wired with their loading frames, old links redirect, the sheet gone), `npm run check:dept` and
`npm run check:overview` (links and the chat moved), `npm run check:no-drawers` (one drawer fewer) and `npm run
check:speed` (loading frames).

### Slice 4: the settings and Export pages

- **Addresses.** `/dept/<id>/settings` (`settingsHref` in `dashboard/dept-rules.ts`, `?from=<tab>` for Back), opened by
  the gear, the title pill on a phone and Settings on the org chart; `/dept/<id>/export` for the department and
  `/dept/<id>/export?agent=<id>` from an agent's More menu (`exportHref`). Old `?settings` and `?export=` links on a
  department redirect.
- **Settings, built for a page** as in the mockup: a section list on the left (General, Limits, Drafts, Rules, Share
  or remove), sticky and marking the section on screen; on a phone it is a row of chips. Each setting is a row with a
  sentence on what it does and what it does now (`budgetLine`, `emailsLine`, `removeLine` in
  `dashboard/dept-settings-rules.ts`, worked out in code in the business's time zone), and each saves on its own with
  a Saved tick: a text box on leaving it or Enter, the Drafts switch on tap, rules one at a time. There is no single
  Save. Raising a limit asks to confirm in its row. A newer version of the pack the department came from shows above
  the sections. Anyone who isn't the owner sees the settings without controls.
- **Export, built for a page**: the choices on the left (name, what it does, author, what each word that names the
  business becomes), and on the right what the file holds (`packPreview` in `core/pack-export-rules.ts`: the seats top
  down with who holds each, the agents, the chains installed off or when an agent runs, goals, the Overview) and what
  it leaves out. Owner only: anyone else is sent back. Once checked, the left side becomes the ready screen with
  Download, Save to your packs and how to share it.
- **Same actions as before.** The settings rows call the same owner-only `org*` actions with their checks;
  Export calls `exportPack`. Each page has a loading frame (`SettingsSkel`).
- **Deletes.** `dashboard/components/deptSettings.tsx`, `deptSettingsFor.tsx`, `exportSheetFor.tsx`, the
  `ExportSheet` in `packFiles.tsx`, the `?settings` and `?export` sheets on the department page, and the `.ds-h` and
  `.ds-danger` CSS.

Tests: `npm run check:dept-settings` (addresses, sentences, the Export preview, both pages wired with loading frames,
owner only, rows that save on their own, old links redirect, the sheets gone), `npm run check:dept`, `npm run
check:pack-upload` and `npm run check:pack-catalog` (moved to the pages), `npm run check:no-drawers` (one drawer fewer)
and `npm run check:speed` (loading frames).

### Slice 5: Add a department, Fill a seat and Add from a file on the Packs pages

- **Addresses.** Add a department is `/packs?kind=department` (`addDeptHref`; `?kind=dept` reads the same), from the
  menu and the Company page. Fill from a pack on an open seat is `/packs?kind=agent&seat=<seat>`, and a pack's page
  with that seat is `/packs/<id>?seat=<seat>` (`fillSeatHref`, `readSeat` in `core/pack-market-view.ts`). Old
  `/?add=dept`, `/dept/<id>?fill=<seat>[&pack=]` and `/packs?upload` links redirect.
- **The Packs page, built for a page** as in the mockup: the title follows the kind showing (Packs, Add a department,
  Add an agent, Add a task, `packsHead`), with the kind tabs beside it; search and the From and Works with filters
  below. Cards show the tools a pack reads, its name, what it does and its tags. Departments starts with the chief of
  staff's dark card, Design one with your chief of staff, which opens their Ask page with the words typed in.
- **Fill a seat.** With `?seat=` (the owner's, an open seat in a department) a strip names the seat, its department
  and who it reports to, with Cancel back to the Agents tab, and only the agent packs that fit it show (worked out
  with the cards in `marketData`, one round), each saying what it can ask to do. A card opens the pack's page with the
  seat, whose side is the confirm: the Can do toggles, all off, and Add (`installSeatPack`), which opens the new
  agent's page.
- **Add from a file** is the grid's last tile, for the owner. Dropping or choosing a file, or pasting one, checks it
  on the server (`uploadPack` without save) and opens a preview across the grid: the checked lines and what it adds
  (`PackHolds`, the Export page's preview), with Save to your packs, which keeps it and opens its page, where Add is.
  Nothing is added to the business from the tile.
- **Same actions as before.** `installDeptPack`, `installSeatPack` and `uploadPack`, each owner only, checked first.
- **Deletes.** `dashboard/components/packSheet.tsx` (AddDeptSheet, FillSeatSheet, Shell, useSheet),
  `packSheetFor.tsx`, the `UploadSheet` in `packFiles.tsx`, `SheetSkel` (nothing used it any more), the `?add`, `?fill`
  and `?upload` sheets, the Upload a pack button, and the `.ag.pk`, `.pk-choice`, `.pk-all`, `.pm-seg`, `.pm-top`,
  `.pf-drop` and `.pf-h` CSS.

Tests: `npm run check:packs-add` (addresses, titles, what an agent card can ask to do, old links redirect, the grid's
order, the file preview before anything is kept, filling only a seat the pack fits, toggles that start off, the
sheets gone), `npm run check:pack-install`, `npm run check:pack-upload`, `npm run check:pack-catalog`, `npm run
check:marks` and `npm run check:dept` (moved to the pages), and `npm run check:no-drawers` (one drawer left).

### Slice 6: the last editors open in place, and the drawer CSS is gone

- **Overview editor.** Edit layout keeps the page as it is and adds the editor's bar above the grid (sticky while
  scrolling: what changed, Reset, Cancel, Save layout). A widget's settings open inside that widget's own place in
  the grid, as a card with a dark border and a Settings tag: its width as a choice (one, two or three columns), its
  own fields, then Cancel and Done. A new widget's settings open at the end of the grid. Add a widget opens the
  catalog as a full-width section in the grid with Close. Reset asks in the bar itself (Keep editing or Reset), so
  nothing covers the page. Escape puts away what is open.
- **Org chart (Edit seats).** Clicking a seat draws its editor where its card was: rename it, who sits there, add a
  seat under it, remove it. Done or Escape puts the card back. A department's name, limits and rules stay its
  settings page (slice 4).
- **Day schedule.** An agent's days and time open under its row on the timeline, scrolled into view; Done or Escape
  closes it. The small yes/no confirms (a schedule that starts costing, By hand only) stay dialogs.
- **Same actions as before.** `saveLayout`, the seat actions and the schedule's flow edits are unchanged.
- **Deletes.** `SheetBox` and the selected-widget outline in `layoutEditor.tsx`, the chart's `Sheet`, the schedule
  editor's modal frame, and the drawer CSS: `.ag`, `.ag-bg` and every class only a drawer used (`.ag-h`, `.ag-body`,
  `.ag-foot`, `.ag-seg`, `.ag-two` and the rest), `.ag.le-sheet`, `.le-sh`, `.le-sb`, `.le-sf`, `.org-sheet`. The
  agent page's rules now name only `.apg`.

Tests: `npm run check:editors-in-place` (each editor drawn in its own place, Escape closes, the confirm stays a small
dialog, no dialog or drawer of their own, the deleted CSS) and `npm run check:no-drawers` (the list is empty: any
drawer, `.ag` panel or `.ag-bg` backdrop fails).
