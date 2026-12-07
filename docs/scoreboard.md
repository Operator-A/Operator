# Scoreboard per agent

Each agent shows one number its owner cares about, what it cost, how its approvals went and what it got done. It is
on the agent's own page (`/agents/<id>`), as four tiles under the hero and a **Scoreboard** tab next to
**How it works** (`?tab=score` opens it). Decided 2026-12-07.

## Slice 1 (this one): its number and the Scoreboard tab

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

## Next

- Slice 2: the Scoreboard on Company's Overview (on-duty agents) and a department `scoreboard` widget.
- Slice 3: a pack's `number` field, export, and read-only `get_agent` / `list_agents` fields in OPERATOR's MCP.
