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

## Not yet

- Slice 2: the owner tunes a job's recap (order, hide, headline, which numbers) and trends across runs.
- Slice 3: recaps on the runs list and Overview, in `get_job_run`, and linked from Telegram and email.
