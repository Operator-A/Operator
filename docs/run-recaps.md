# Run recaps

A finished job run opens on its recap: one screen that shows what the run did, made in code from the job's own steps
(slice 1, decided 2026-12-17). A running run still opens on its map. The steps, the desk and the runs list are one tap
away (phone tabs Recap / Steps / Desk / Runs; on desktop the recap sits above the steps).

## What's on it

- **Headline**: the first line of the last model step's words, with the step it came from. With no model words, code
  writes it ("4 of 6 steps done, 2 of 3 cards applied.").
- **Number tiles** (at most `RECAP_CAPS.tiles`, 4): numbers code copied from a tool into a step's run (`agent_runs.metrics`,
  minus the run's own keys in `RUN_KEYS`), a code step's value, a number the owner typed, then counts code worked out
  (cards waiting or applied, pictures made and picked) and what the run spent and how long it took. A number inside a
  model's words is never a tile.
- **One block per step kind**, in map order:
  - picture and video steps: a gallery of the run's files, the ones the owner chose marked; a file past its 90 days
    shows its name only.
  - a compare step: both drafts side by side and the one picked.
  - a tool step: its cards as before and after (from the card's preview), what waits on the owner first, with counts by
    status; a practice run shows its previews ("Would have").
  - a list step: its rows (at most 12, then "and N more").
  - a Claude task step (Claude task artifacts slice 2, decided 2026-12-24): Made in Claude, each artifact its session
    handed back through `finish_run`, its title and line labelled as the session's words, and Open in Claude (a link code
    builds again from the kept claude.ai id, `savedArtifacts`). Read in the same `agent_runs` query as the metrics. The
    owner may move or hide it like any block (`made:<step key>`). A Feed card shows "N artifacts from Claude", which opens
    the run on this block; `get_job_run` lists them (`made_in_claude`).
  - the last text step: its words, folded.
  - the owner's own steps: what they chose, typed or uploaded.
- **Steps strip**: every step with its time and cost, or why it stopped.

## How it's made

- `core/recap-rules.ts` (pure): `recapOf` builds the recap from the run's map, its step rows, the step runs' metrics, the
  run's files and the cards. `check:recap` tests it with no database.
- `core/recaps.ts` (server only): `recapReads` reads the step runs' metrics and the cards (`agent_actions` with their
  `approvals`) through `db()`, in one parallel round with the rest of the job page.
- `dashboard/components/recap.tsx`: the recap view, a server component.
- Built on read: nothing is stored, so there is no migration, and every past run has a recap too.

## Rules

- No model designs a recap. Every number on it comes from code.
- Step outputs, card text and file names are the agent's words and data: a recap never picks a recipient, URL, product
  or category, and the gateway and integrations never read it (lint).

## You tune it (slice 2, decided 2026-12-17)

In the job editor (Edit map), the Recap panel lists the blocks your steps make. Drag or move a block, switch one off, pick
which step's first line is the headline, and pick which numbers get a tile. Tap a number twice for a trend line. Save map
saves it with the map, owner only. The layout arranges what the steps make and grants nothing.

- Saved on `job_maps.recap` (migration `20270316090000_job_recap_layout.sql`, additive). Until it is applied, recaps use
  code's layout, and a save with no layout still works.
- `core/recap-layout-rules.ts` (pure, used by the editor too): `cleanRecap` keeps only blocks the steps can fill, a headline
  step that writes, number keys in code's shape, at most `LAYOUT_CAPS` (8 numbers, 2 trends). `arrange` puts your order
  first and takes out hidden blocks. A save that names no layout (a chat's Save changes) keeps the saved one.
- **Trends**: a number over the job's runs, drawn once 3 runs have it, over at most the last 12 (`TREND`), as a visx line
  (`TrendLine` in `dashboard/components/charts.tsx`). With no layout, code draws one for the first tool number.
- **vs last run**: a number tile says how it moved since the last run that had the same number.
- `runsNumbers` (`core/recaps.ts`) reads the runs before in three queries, in the job page's one round.

## Everywhere (slice 3, decided 2026-12-17)

- A run's recap as a row (`recapCard`): its headline and one thumbnail, the picture the owner picked (else the first
  picture made), else the first number tile that isn't the spend, else none. Worked out in code from the recap.
- The job page's Runs list shows the row for every ended run; the Overview shows the last ended run's row under each job's
  name, and the jobs list under the step dots.
- `recapCards` (`core/recaps.ts`) makes the rows for many runs at once: the steps (unless the page already read them),
  metrics, cards and files are one query each for every run, then one batch of short signed links, only for the pictures a
  row shows. Rows carry no trend. The Overview reads them beside its trust read.
- `get_job_run` on OPERATOR's MCP (`docs/operator-mcp.md`) returns one run's recap as data (`recapForMcp`): the headline,
  numbers, blocks and steps, every piece of a model's words marked `agent_words`, file names but no links. Read only.

## Not yet

- A message when a run ends (Telegram or the owner email) with a link to its recap: none is sent today, so it would be a
  new message and waits on the owner's call.
- The job chat and community jobs suggesting a layout: a draft that carries one is cleaned by `readMap` like any map.
