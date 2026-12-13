# The Ops check

> **Goals removed (jobs slice 2, decided 2026-12-13).** Goal pages, the daily goal reading, the Goal progress tool, goal lines in the morning brief and the Ops check's goal row are gone; the `goals` tables stay for history, unread. See `docs/job-maps.md`. What follows about goals is history.

> **Chains removed (jobs slice 2, part 3c, decided 2026-12-12).** The chains engine is gone: no chain, schedule, event or approval starts an agent any more; agents run only as steps of jobs (`docs/job-maps.md`) or by hand. What follows about chains is history.


OPERATOR checking on itself for the owner (decided 2026-12-11). It sits at the top of Activity (`/activity#ops`) and
answers one question: is anything stopping my agents from doing their work? It is code only: no model, no agent and
no cost.

- **Fix now** (red, and emailed): something is broken and work is not getting done.
- **Worth a look** (amber, page only): something is drifting, but nothing is stopped.
- **Checked and fine** (folded): every check that passed, with its number, so "all clear" is something you can see.

Each row names one fix. A fix is either a link to where the problem is fixed, or the agent page's own duty action
(`setEnabled`) behind a confirm that lists what changes. Nothing in the Ops check changes anything by itself, and it
never moves an agent's Can do level, cap or budget.

## Files

- `core/ops-rules.ts`: pure rules (what counts as a problem, its words, its fix, Not now keys, alert timing, the email).
- `core/ops.ts`: one parallel round of reads through `db()` for the current org (`readOpsFacts`, `readOps`), the red dot's
  three counts (`alertCount`) and the scheduler's alerts (`sendOpsAlerts`).
- `dashboard/components/opsCheck.tsx`: the panel. On a phone each row is one line that opens a sheet with its fix.
- `dashboard/components/spendCard.tsx`: the Spend card beside the panel (`spendColumns` in `core/chart-rules.ts`, drawn
  with the chart library).
- `dashboard/opsActions.ts`: Not now (`hideOpsRow`) and taking several idle agents off duty at once (`offDutyMany`,
  approvers, each through `setEnabled`).
- `scripts/check-ops.ts`: `npm run check:ops`.

## What it checks (slice 1)

| Row | Level | Fix |
| --- | --- | --- |
| A department with an agent on duty has its report unwritten: no agent on duty holds its head seat, nor the company seat | Fix now | Put the head on duty (confirm), or Open Jobs (no head, or a retired one; department pages are gone) |
| The company report isn't written | Fix now | Put the company seat's agent on duty, or seat one |
| The org switch is off while jobs have a saved schedule | Fix now | Open the switch (Settings > Schedule) |
| A connection is paused (a sign-in stopped working, or a custom server changed a tool) | Fix now | Sign in again / Open it |
| Jobs waiting more than 45 minutes past their time (the scheduler isn't running) | Fix now | See the runs |
| Background jobs that failed in the last 3 days, one row per kind and cause | Fix now at 2 or more, else Worth a look | See the runs |
| An agent on duty whose last 3 finished runs all failed | Fix now | By cause (Check the routine, Sign in again, See the runs), then Take off duty (confirm) |
| An agent on duty failing the same way 2 or more times in 3 days | Fix now | By cause |
| Single failed runs in 3 days, folded into one row | Worth a look | See the runs |
| Gateway refusals in the last day | Worth a look | See what was refused |
| A table that couldn't be read (a migration not applied) | Worth a look | |

Failures group by cause: the first sentence of the error with numbers, ids and quoted text taken out. Error text is the
run's own words: it is shown cut and quoted with links and addresses taken out, and never chooses a fix (the fix comes from a
fixed list of causes in code). Dates are in the business's time zone. A missing org switch row reads as off, as the
scheduler reads it.

## What it checks (slice 2)

| Row | Level | Fix |
| --- | --- | --- |
| A run still "running" past its own time limit (6 minutes, or a long run's 35), up to 7 days old; one row per agent | Fix now | See the run |
| Spending this month on pace for 1.5 times last month and at least $5 more (from the 3rd, once a full month is behind it) | Worth a look | See the biggest spender's runs |
| An agent's runs this week cost 2 times or more what they did the 3 weeks before (at least 2 runs and 5 cents a run) | Worth a look | See its runs |
| A department at 80% of its monthly budget with a week or more left | Worth a look | See the runs |
| A department that used up its monthly budget | Fix now | See the runs |
| An agent stopped by its daily budget on 3 or more of the last 7 days (UTC days, as the budget resets) | Worth a look | See its runs |
| An active goal more than 3 days old with no reading in 3 days | Worth a look | Open the goal |

Spend is `usage_ledger` run rows, read a page at a time past the API's row cap and bucketed by the business's own day
and month; the money words are worked out in code. When the run list hits its own cap, cost per run waits
rather than guess from a cut list. Stopped goals are checked only while the org switch is on (the switch row covers off).
Scheduled jobs are counted from `job_maps` with a schedule start.

**Spend card.** Beside the panel on desktop: this month's spend, its pace against last month, the last 30 days as
columns (the last 7 amber when the pace row shows) with the 30-day average line, and the top 3 agents this month. On a
phone it shrinks to one line.

**Today and the Inbox.** Today's Inbox strip ends with one line, "Ops check: N to fix" or "Ops check: all clear", and
how many are worth a look, linking to `/activity#ops`; it streams in its own frame so the Inbox cards never wait on it.
Each Fix-now row is also an Inbox FYI (source `ops`) whose link is the row's fix. Activity and Today's line share one full
read per request (`readOpsOnce`); the Inbox cards and the scheduler's alerts use the light read (`readOpsLight`, no spend,
fires or goals), so a used-up department budget isn't emailed twice: `core/runs.ts` already emails it once a month. The Inbox's own
failed run, stuck run and budget reached FYIs are gone, and so is the seen cookie that cleared them: the Ops check says it
once, grouped by cause. A single day's budget stop is no longer a card; 3 days in 7 is.

## Who sees what

Everyone who can sign in sees the rows and their links. Put on duty shows to the owner, Take off duty to approvers and
the owner (`setEnabled` checks again), and Not now to the owner only, since a hidden Fix-now row also stops the owner's
email.

A report with no payer on duty no longer fails its job every day (`core/reports.ts`): the job finishes with its "not
written" note and the Ops check names it once, with the fix. Write it now still says it wasn't written (`noPayer`).

## Not now

Not now hides a row for 7 days, or until what it says changes. It saves `ops:<key>|<fingerprint of title and why>`
through its own action (`hideOpsRow` in `dashboard/opsActions.ts`: owner, audited as `ops_not_now`, redraws only
Activity) into `inbox_done`, which the Inbox's done list leaves out. New numbers bring the row back; late jobs are
fingerprinted by their count, not the minutes. No migration.

## Alerts

After each round, the scheduler (`/api/dispatch`) emails the owner the Fix-now rows that are due, in one email, through
`integrations/email.ts` (no recipient argument: the business's owner email on Settings). Each goes out once, then at
most every 24 hours while it lasts (`status_alerts` holds when each was last sent, marked before the send). A row
hidden with Not now doesn't email. Worth-a-look rows never email. An alert that can't be sent never stops the scheduler.

The red dot on Activity in the menu stays three cheap counts (failed jobs in the last day, late jobs, paused
connections) so every page's frame stays fast. It is a subset of Fix now: a row like an unwritten report shows on the
panel without lighting the dot.

## What it checks (slice 3)

| Row | Level | Fix |
| --- | --- | --- |
| 3 or more approval cards expired unanswered in 7 days (the gateway's stale ones, after `approval_expiry_hours`) | Worth a look | Open the Inbox |
| Lessons waiting for a Keep that expire within 2 days | Worth a look | See the lessons |
| Skill suggestions that expire within 2 days | Worth a look | See the skills |
| Kept Handbook pages past Still true? (90 days unlooked at), general and department pages | Worth a look | Open the Handbook |
| Connections signed in for over 30 days, not paused, that no run's tool step or approval card used in 30 days, in one row | Worth a look | Open Connections |

A connection counts as used when a run called one of its tools (`run_steps`: each catalog tool's `needs`, its turned-on
hosted tools `h_<server>__*`, or a custom server's own tool ids), a card used one of its write tools (`agent_actions`, by
action type), or an active goal's number names it. Left out (`unusedCandidates`): Shopify and Mercury
(code reads them every day for the daily numbers and the brief), GitHub (agents in Claude reach it through their routine),
servers with report tools, and sign-ins with no tools a run's steps would show. Each look at `run_steps` stops at the first
step found. These reads are skipped by the light read, so they never email.

**Morning brief.** Its fixed watch list no longer has its own failed-runs line: it lists the Ops check's Fix-now rows, each
with its fix (`core/brief/rules.ts`, the light read).

**Your Claude.** `get_ops_check` on OPERATOR's MCP server (`docs/operator-mcp.md`) returns the rows as Activity shows them
(Fix now, Worth a look, Checked and fine), each fix as a link into OPERATOR. It is read only, for any member.

**Phone.** Since slice 1, each row is one line that opens a sheet with its why and its fix, per the mockup's phone board.
