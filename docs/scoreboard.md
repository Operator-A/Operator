# Scoreboard per agent

> **Goals removed (jobs slice 2, decided 2026-12-13).** Goal pages, the daily goal reading, the Goal progress tool, goal lines in the morning brief and the Ops check's goal row are gone; the `goals` tables stay for history, unread. See `docs/job-maps.md`. What follows about goals is history.

> **Proposals removed (jobs slice 2, part 3f, decided 2026-12-13).** Proposals went with the agents and departments they changed: no hire, tool, retire, goal, move or new-department proposal, no `/proposals` pages, no proposal cards in the Inbox, no agents' or Claude's `propose`, and a skipped setup check finding no longer comes back as one. See `docs/job-maps.md`. What follows about proposals is history.
> Claude's `list_agents` and `get_agent` and the scoreboard line they returned (`core/scoreboard.ts`) are gone too.

Each agent shows one number its owner cares about, what it cost, how its approvals went and what it got done. It is
on the agent's own page (`/agents/<id>`), as four tiles under the hero and a **Scoreboard** tab next to
**How it works** (`?tab=score` opens it). Decided 2026-12-07.

## Slice 1: its number and the Scoreboard tab

- **Its number** (`agents.score`, migration `20270128090000_agent_score.sql`): the owner picks one of
  - a number its runs counted in the last 30 days (`agent_runs.metrics`, written in code by the runner from tool
    results), never one of OPERATOR's own bookkeeping keys (`BOOKKEEPING` in `core/scoreboard-rules.ts`), or
  - one of its own department's active goals (its light comes from the goal's own status in `goal_readings`).
  A run number has a direction (higher or lower is better) and an optional target. Its light: green at or past the
  target, amber within 20%, red further off; no target, no light. The pick is checked in code (`planScore`) by the
  owner-only server action `setAgentNumber`, logged on Audit as `set_agent_number`. It never changes what an agent may do.
- **Cost this month**: this calendar month in the business's time zone, per run, against the daily budget, one bar a
  day. An agent that runs in Claude shows "Claude plan": its runs bill to the owner's Claude plan, not OPERATOR.
- **Approvals**: its drafts decided in the last 30 days (as-is, edited, turned down), and for each write it holds,
  where it stands on the trust ladder (`core/trust-rules.ts`: 28 of the last 30 clean before OPERATOR may suggest
  Allow; OPERATOR never moves a level by itself).
- **Results**: runs done and failed this month (chats, tries and approval runs don't count), actions applied, reports
  sent, and the owner's ratings.
- When drafts wait, a dark line over the tiles links to Approvals.

Everything is worked out in code in `core/scoreboard-rules.ts` from rows `dashboard/agentPage.ts` reads in its one
round; the page (`dashboard/components/agentScoreboard.tsx`) only draws it. Until the migration is applied the page
shows "Not picked yet" and saving a pick says which migration to apply.

Removed: the old tiles under the agent's name (Waiting on you, This week, Spent today) and their helpers
(`tiles`, `weekCounts`, `spentToday`).

Tests: `npm run check:scoreboard` (rules, time zones, wiring) and `npm run check:agent-page`.

## Slice 2: the Scoreboard card on the Company and department Overviews

- **Company Overview** (`/`): a Scoreboard card right under What needs you, one row per agent on duty (decided
  2026-12-07), behind first, then close, then no target (or no number yet), then on track. The header counts how many
  are behind, close and on track. A row shows the agent (avatar, name, job and department, or "runs in Claude"), its
  number with its light and target, cost this month ("$0.08 a run", or "Claude plan"), approvals in the last 30 days
  ("14 of 15 as-is", "1 edited", or "Reads only"), and results this month. A row opens the agent's Scoreboard tab
  (`scoreHref`). Then the company report, the tiles and revenue per day.
- **A department's Overview**: the same card for all of its own agents, off-duty ones last, each with its stage chip (hire, train and retire slice 3, `docs/lifecycle.md`).
  A pack or the layout editor places it as the `scoreboard` widget (full width unless the layout says; on a third-width
  cell, as on a phone, each row is its own small card, by a container query).
- The words are the agent page's own (`boardRow` reuses `runNumberView`, `goalNumberView`, `costView`,
  `approvalsView`, `resultsView`), so a row and the tiles never disagree.
- **Fast**: `core/scoreboard.ts` reads every listed agent's runs (32 days; a next page of 1,000 only while a page
  comes back full, at most 5,000, and past that each row's cost says "newest runs only"), numbers, decided approvals,
  ratings, applied actions and goals in one parallel round, one query per table, never one per agent. A read that
  fails shows "can't be read right now", never zeros, and goals that can't be read never pass for a closed goal. The card streams behind `<Suspense>` with its own skeleton (`check:speed` rule 15), so the
  Overview's shell never waits on it.

Removed: on Company's Overview, "Runs per day by department" and the department cards (the Departments tab and the
sidebar list them), with `deptStack`, `deptRuns7`, `headline`, `STACK_HUES`, `latestDayReports` and their styles; on
department pages, "AI spend by agent" (the `spend` widget, `SpendChart`, `spendRows`). A saved layout or pack that
names `spend` shows the scoreboard in its place and width (`ALIASES` in `core/widget-rules.ts`; beside a scoreboard
it is dropped, not doubled) until 2027-01-07 (`SPEND_ALIAS_UNTIL`); `check:widgets` fails after that day, as a
reminder to remove the alias. Migration `20270129090000_scoreboard_widget.sql` rewrites saved layouts in place
(width kept) so nothing changes when the alias goes, and the community packs' files need the same swap before then.

Tests: `check:scoreboard` (row words, order, a row per on-duty agent, wiring), `check:widgets` (the new kind and the
`spend` alias), `check:speed` (rule 15).

## Slice 3: numbers in packs, export, and OPERATOR's MCP

- **A pack's number.** An agent in a pack may carry `number`: `key` (a metric its runs write, never OPERATOR's own
  bookkeeping keys), `label` (at most 40 characters, no links of any kind), `better` (`up` or `down`), and optional `unit`
  (`count`, `usd`, `pct` or `rate`; from the key when left out) and `target` (in the units its runs write).
  `packNumber` (`core/scoreboard-rules.ts`) checks it inside `crewProblems` and `agentPackProblems`, so built-in,
  uploaded and community packs are held to it alike, and a bad one is refused with a plain reason. A goal is never in
  a pack: goal ids belong to one business.
- **Installing sets it.** Adding a pack (setup, a department into a running business, or an agent pack into an open
  seat) writes the agent's `score` from its number; the owner's Add is the pick, and the owner can change it on the
  agent's Scoreboard tab after. A pack without a number still installs and its agent says Not picked yet. Before the
  scoreboard migration the install retries without `score`.
- **Export writes it.** Export as a pack writes the agent's run number into the file (`toPackNumber`); a goal number,
  or none, writes nothing.
- **The built-in packs have numbers** (one per agent, from what its own playbook's tools count, such as orders waiting
  to ship, months of runway or new leads; the orders clerk and repeat-buyer lead got the playbook step that counts it).
  The ad watcher has none: its playbook can't pick an ad account, so a number would never fill once it is approved.
  The community packs get theirs in a pull request on Operator-A/packs.
- **OPERATOR's MCP.** `list_agents` and `get_agent` return each agent's `scoreboard` line: its number with its light,
  cost this month, approvals and results, the Scoreboard card's own rows and words (`core/scoreboard.ts`,
  `scoreLine`), read in the same round as the rest of the answer and only for the agents it lists, scrubbed like every
  answer, and "can't be read right now" when it can't. `counted_from` says where the number came from: its runs' tool
  results counted in code, or, for an agent that runs in Claude, what its session reported. No tool
  can pick, set or change a number (the answer says so, `SCORE_NOTE`), and a number never changes what an agent may do.
- A key ending in `_pct` is already a percent in OPERATOR (`open_rate_pct` is 43.48), so it reads as a plain number;
  a share, repeat rate or margin is a fraction and reads as a percent (`unitOfKey`). A number saved before this under
  the old reading is read back the new way (`readScore`).

Tests: `check:packs` (every built-in agent's number, install sets it, a bad one is refused, export writes a run number
and never a goal's), `check:scoreboard` (`packNumber`, `toPackNumber`, `scoreLine`, `unitOfKey`),
`check:operator-mcp` (the line is there, read only and scrubbed; no tool or input sets a number).
