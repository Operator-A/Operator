# Agent desk

Spec: "OPERATOR: Agent desk spec" in Claude Docs, https://claude.ai/artifact/Ed2byf5U2JFkMotmKADGGS.
Design: https://claude.ai/artifact/3RnvpCYCGSiXtU8uFcvCyQ. Build Board: epic Order 660, slices 661 to 664.

Each agent keeps a desk between runs: where it left off, a notebook of facts worth keeping, and (later slices) its
own files and how-tos. The owner sees it on the agent page's **Desk** tab (How it works · Desk · Scoreboard,
`?tab=desk`).

## Rules (enforced in code)

- The desk is notes, never authority. `core/desk.ts` (reader) and `core/desk-rules.ts` (pure rules) are never imported
  by `core/gateway` or `integrations/` (lint, the same rule as memory and the handbook). Nothing on a desk chooses a
  recipient, URL, product or category, raises a cap or grants a tool.
- A model writes only to its own desk, and only at `finish` of a run that finished (`core/runner.ts`, `desk: true`
  for built agents with memory loaded). Code cleans what it wrote (`core/desk-rules.ts`):
  - `left_off`: one note, at most 1,200 characters (`MAX_LEFT_OFF`). One holding an email address, phone number or
    link is refused whole and the old note stays.
  - `notes`: its whole notebook, at most 30 lines (`NOTEBOOK_LINES`) of 200 characters (`MAX_NOTE`), replacing the
    lines it wrote before. The owner's own lines are never replaced by a run.
- Everything a model writes is stored with `trust = data`. When the run read anything from outside the business (a
  handoff, web pages, a tool marked untrusted), its lines are tagged `run:<id>:outside` and the Desk labels them
  "From outside"; otherwise they carry the agent's name.
- The owner's own words (+ Add a line, Edit on where it left off) are owner only, stored as notes, and logged in
  `memory_events`. Forget, and Keep or Discard on a suggested lesson, are approver actions as before.

## Files (slice 2)

- The owner adds files on the Desk tab's Files card (+ Add a file; text, Markdown, CSV, TSV, JSON, PDF, Excel .xlsx),
  and may Remove one. Any member can download a file (`/agents/<id>/desk/<file id>`, a two-minute signed link).
- Caps in code (`DESK_CAPS`): 5 MB a file, 50 files and 50 MB a desk; a run saves at most 3 files of 1 MB each.
- Upload is two steps, because a file is bigger than a server action may carry: `startDeskUpload` checks the name,
  size and room and hands back a signed upload address; the browser puts the file there; `finishDeskUpload` reads
  what arrived, checks its real size and kind by its first bytes (`sniff`), and only then records it. Anything that
  fails is deleted. A file the owner adds with the same name replaces the old one.
- Every agent with a desk gets three tools for its runs (`core/built.ts`, never on Can do, never in a playbook):
  `desk_files` (names, kinds, sizes, who), `desk_read` (one file as text, cut to 12,000 characters; a PDF's text, a
  spreadsheet's first sheet; untrusted) and `desk_save` (a `.txt`, `.md`, `.csv` or `.json` file, held during the run and
  saved by code after a run that finishes). A run never overwrites a file the owner added, and a file it saves after
  reading outside text is stored as data and tagged Data.
- Files live in the private `desk` bucket at `<org>/<agent>/<file id>.<ext>`; rows in `desk_files` (`org_id`,
  `org_rows`). Remove sets `removed_at`; the scheduler deletes the file and row 30 days later (`pruneDeskFiles`).
- Audit: `desk_file_add`, `desk_file_remove`.

## Storage

- `agent_memory` rows (docs/agent-memory.md): the notebook is the agent's own `standing_order`, `note`, `lesson`
  and `working` rows; where it left off is `grp = 'left_off'` (migration `20270202090000_agent_desk.sql` adds the
  group and lets that one group hold 1,200 characters). A new note expires the old one; `memory_events` keeps both.
- Past work is its last 10 work runs (`cron`, `manual`, `chain`, `event`) that finished or failed, from `agent_runs`.

## A run

1. `withRun` loads memory; the memory block shows where it left off first, then its notebook (`core/memory.ts`).
2. The runner adds the desk rules (`DESK_RULES`) and the `left_off` and `notes` fields to `finish`.
3. After a finished run, `withRun` saves the notebook (`saveWorking`) and the note (`saveLeftOff`).

## Not yet (later slices)

Long runs (slice 3), how-tos, the routine fire note and MCP `get_agent` desk summary (slice 4).
