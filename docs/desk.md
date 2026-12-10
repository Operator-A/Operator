# Agent desk

Spec: "OPERATOR: Agent desk spec" in Claude Docs, https://claude.ai/artifact/Ed2byf5U2JFkMotmKADGGS.
Design: https://claude.ai/artifact/3RnvpCYCGSiXtU8uFcvCyQ. Build Board: epic Order 660, slices 661 to 664.

Each agent keeps a desk between runs: where it left off, a notebook of facts worth keeping, and (later slices) its
own files and how-tos (slice 4). The owner sees it on the agent page's **Desk** tab (How it works · Desk · Scoreboard,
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
  `memory_events`. Forget is an approver action as before. Lessons have their own card on the Desk (docs/learning.md, slice 2), with Keep where picked and Discard.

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

- `agent_memory` rows (docs/agent-memory.md): the notebook is the agent's own `standing_order`, `note` and `working` rows (lessons have
  their own card, docs/learning.md); where it left off is `grp = 'left_off'` (migration `20270202090000_agent_desk.sql` adds the
  group and lets that one group hold 1,200 characters). A new note expires the old one; `memory_events` keeps both.
- Past work is its last 10 work runs (`WORK_TRIGGERS` in `core/desk-rules.ts`) that finished or failed, from `agent_runs`, each
  with the Rate row (Good / Not this, docs/learning.md).

## A run

1. `withRun` loads memory; the memory block shows where it left off first, then its notebook (`core/memory.ts`).
2. The runner adds the desk rules (`DESK_RULES`) and the `left_off` and `notes` fields to `finish`.
3. After a finished run, `withRun` saves the notebook (`saveWorking`) and the note (`saveLeftOff`).

## Long runs (slice 3)

The Run length part on How it works picks Quick or Long for each agent (owner only, `setRunLength`, logged on Audit as
`set_run_length`; anything that lets a run do or spend more needs real runs on and a confirm):

- **Quick**: the spec's own limits (12 steps and $0.50 unless the owner picked lower), in 5 minutes. Every agent starts here.
- **Long**: up to 80 steps and 30 minutes, with a cost cap the owner sets from $0.50 to $5 (default $2), in `LONG`
  (`core/long-run-rules.ts`). Saved on `agents.run_length`; the daily budget still holds.

Only a real run of the agent doing its job (on a schedule, by hand, or as a chain step) may be long; a try, a chat or an
interview stays Quick (`mayRunLong`). Every route stops at 300 seconds, so a long run goes in hops:

1. Before each model turn the runner asks `hopCheck`: go on, save its place and hop (after `HOP_MS`, 180 seconds), or
   wrap up (its 30 minutes are up, the owner pressed Stop, or it took `MAX_HOPS`).
2. A hop saves the run's place on `agent_runs.state` (the conversation so far, its steps, numbers, picks, staged proposals
   and spend), passed through `scrubSecrets` except the model's signed thinking, at most `MAX_STATE_BYTES`; it writes what
   the run spent so far on the row, so the next hop's daily budget counts it, and queues a `run_continue` job, kicked at once.
3. The job (`continueLong` in `core/chain.ts`) picks the run up through `withRun` again, in the same run row: the on-duty
   switch, the daily budget, the department budget, the plan and retire are checked at every hop. A run stopped there keeps
   its steps and spend and says why.
4. Wrapping up sends one more turn asking for `finish` with `left_off`, so a Stop or a time limit still saves the work and
   where it left off. A long run stages at most `MAX_ACTIONS` proposals in all, not per hop, and delivers only at its end.
5. A long run that is a chain step: the chain goes on when its last hop ends (`resumeChain`), like a step in Claude.
6. A run whose next hop never ran is marked failed by the scheduler after 40 minutes (`failLostRuns`).

Its work shows a live card while a long run goes: steps, spend and time against their limits, its last few steps, Watch the
steps and Stop (owner only, `stopLongRun`, sets `agent_runs.stop_at`). The card polls `/agents/<id>/live` (one run row and
its steps) every 4 seconds and renders the page again only when the run ends. A run that hopped stays live in the top bar
and Needs you for 35 minutes instead of 6.

## How-tos (slice 4)

Step lists an agent follows every time the task fits, on the Desk tab's How-tos card (phone: the How-tos chip).

- Stored in `agent_memory` as `grp = 'howto'`: the title on the first line, the steps after it (`howtoText`, `splitHowto`).
  At most `HOWTO_CAP` (8) per agent, kept and waiting together, each at most `MAX_HOWTO` (1,500) characters with a title of at
  most 80 (migration `20270205090000_desk_howtos.sql`). No two with the same title.
- The owner's own (+ Add a how-to, `addDeskHowto`) are kept at once and load from the next run. Forget stops one loading.
- A run may suggest one in `finish` (`howto: { title, steps }`), only from a run that finished. Code checks it
  (`cleanHowto`: refused whole when it holds an email address, phone number or link, or is over the caps; never cut) and saves it
  waiting (`state = 'proposed'`, `trust = 'data'`); at most `HOWTO_WAITING` (2) wait at once. It never loads until the owner
  taps Keep (`decideDeskHowto`), which makes it a note; Discard keeps it only in the timeline.
- Kept how-tos load after standing orders and before notes, each fenced in `<howto title="...">`, under a line saying they
  never override the rules. They may be left out for size like notes, newest kept first.
- Every how-to action is owner only and logged in `memory_events` (added, proposed, kept, discarded, forgotten).

## Agents that run in Claude (slice 4)

- The fire note (`core/routine-rules.ts fireNote`, lines from `deskFireLines`) adds, marked as data: where it left off, its
  desk's file names (at most 20; the session can't open them) and a line asking for `left_off` in `finish_run`.
- `finish_run` takes an optional `left_off`. It is saved only after the result is, onto that run's own agent's desk, through
  `saveLeftOff` (the same checks as a runner's note: one holding an address, a phone number or a link is refused), tagged as
  written after reading outside text, because the session read its connectors.
- No file writes from Claude yet.

## OPERATOR MCP

`get_agent` adds `desk`: where it left off (with who wrote it; the agent's words are labelled data), how many notebook lines
and kept how-tos it has, how many how-tos wait for Keep, and its files' names (`deskSummary` in `core/desk.ts`). Read only;
nothing on a desk changes through MCP.

## Retire and packs

Retire leaves the desk as it is, so Rehire picks it up. A pack export never includes desk contents (`check:desk`).
