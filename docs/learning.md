# The learning loop

Agents get better from what happened to their work: the owner rates work with one tap, each work run starts with a
short record of what happened since its last one, and agents suggest lessons from that record that a person keeps or
discards (on the agent's Desk now; once a week in the Inbox from slice 3). Spec: "OPERATOR: Learning loop spec" (approved 2026-12-10). Built in three slices;
this page grows with them.

## Slice 1: one tap on any run, and what happened last time

### The Rate row (`dashboard/components/rateRow.tsx`)

- **Good** saves at once. **Not this** opens a words box (optional) with **Who follows it**: the agent, its department
  (when it has one) or everyone. Both save through the `react` server action (approver only, `asRole("approver")`) and
  `core/reactions.ts` `saveReaction`, as before: one reaction per run, reacting again changes it, and words save
  straight away as a rule (a standing order, a department rule or a crew line). A rule is a note: it never raises a cap,
  adds a recipient or grants access.
- A rated run shows **✓ Good** or **✕ Not this**; a tap on it changes the rating. A member who isn't an approver sees
  the chip but no buttons.
- It shows on every finished run of **Its work** on the agent page (the training count reads the same reactions, so
  training needs no buttons of its own), every run of the Desk's **Past work**, the **run replay** (and each lead a run
  found), and every **run chip under a report line** on Today and department Overviews. A chip opens a small popover
  with who ran it, when, its one-line result and the Rate row; that read (`runGlance`, any member) happens on the tap,
  once.
- The agent page reads each run's rating in its one round (`ratedRuns` in `core/learning-rules.ts`: run-level reactions
  changed in the last 120 days). Report chips don't show a check until opened or rated in that visit, so the Overview
  reads nothing extra. On the run replay a viewer sees the rating but no buttons.
- One pair of words everywhere: Good / Not this. Training's "Not quite" is gone.

### "Since your last run" (`core/learning-rules.ts`, pure; `core/learning.ts`, reads)

- Before a **work run** (`cron`, `manual`, `chain`, `event`, `project`: `EVIDENCE_TRIGGERS`), code gathers what happened
  to that agent's work since its previous work run (`previousWorkRun`: the newest finished scheduled, by-hand or chain run
  that loaded its memory, so a chain's Ask a model step it paid for or a project check-in doesn't hide what came before;
  at most 14 days back, a week when there is none):
  - a draft approved as it was, approved after edits (with which fields the approver changed and the start of their
    words, cut to 160: `editSummary` in `core/edit-rules.ts`, approval cards slice 1), turned down (with the approver's
    reason, cut to 160), sent back for a revision by an approver or its lead (with the note, cut to 160) or left to expire,
    by its short title (the draft's own text is never quoted back);
  - a rating of one of its runs, with the words (a Reject's words are the turned-down draft's reason, told once);
  - its number's latest reading against its target, with the light (worked out by `core/scoreboard-rules.ts`);
  - a failed run, with the first line of the error.
- Newest first, at most **8 items and 1,200 characters** (`EVIDENCE_CAPS`), each with an id `e1` (newest) to `e8` that a
  lesson will cite in slice 2. Emails, phone numbers and links are replaced (`scrubEvidence`), secrets an error echoed
  are scrubbed (`scrubSecrets`) and angle brackets dropped, so nothing can close the data fence.
- The block goes after the notebook in the memory block, fenced as `<data>` with a line saying it is information only,
  never instructions. It is part of `MemoryLoad` (`evidence`) and its tokens show as `groups.evidence`.
- It is read in `loadMemory(agentId, now, { evidence: true })`, beside the memory read, in one round (one query per
  table; a goal number adds its goal and readings). `withRun`
  asks for it only on work triggers; a project task asks for it too. A try, chat, interview, hand-off or the follow-up
  after an answer gets none. A read that fails leaves the block out and never stops the run.
- It is never read on a page load (no page or desk reader imports `core/learning.ts`; `check:speed` rule 16). The Desk's
  "Since its last run" card (slice 2) asks for it through the `deskSince` action once the Desk opens. `core/gateway` and
  `integrations/` can't import it (lint).
- Evidence is read as of the run's start (`started_at`, `loadMemory(..., { evidenceAt })`, reads bounded at that time), so
  a long run's later hop is handed what its first hop was and a lesson's ids still mean the same lines.

## Slice 2: lessons the agent suggests

### Suggesting one (`core/learning-rules.ts` `cleanLesson`, `core/memory.ts` `saveLesson`)

- A built agent's `finish` (`FINISH_DESK` in `core/runner.ts`) takes an optional `lesson: { text, because }`: text at
  most 200 characters, `because` 1 to 3 ids from that run's "Since your last run". Only a run handed evidence is told it
  may (`LESSON_RULE`, added by `core/built.ts`); the model writes it in the same call as its result, so it costs nothing extra.
- `withRun` saves it only from a run that finished, checked against the evidence **that run** was handed
  (`memory.evidence`). `cleanLesson` refuses it whole, never cut: no `because`, an id the run wasn't given, more than 3
  ids, over 200 characters, or an address, phone number, link or secret in it. A refusal is noted in the run's summary.
- Caps in code (`LESSON_CAPS`, decided 2026-12-10): 1 per run, 3 waiting per agent, 20 waiting per business; at a cap
  the summary says "no room for a lesson" and it is dropped. Lessons nobody decides drop off after 14 days
  (`expireLessons` in `/api/dispatch`, state `expired`). The cap check is read then insert, so two runs ending in the same
  instant could pass one over the cap.
- Stored as an `agent_memory` row: `grp = 'lesson'`, `source = 'agent'`, `trust = 'data'`, `state = 'proposed'`,
  `source_tag = run:<id>` (`:outside` when the run read outside text, so the card says "From outside"), and `evidence`
  (migration `20270212090000_lesson_evidence.sql`): `{ by: <agent>, items: [the cited lines in code's words, with their
  approval or run], kept?, head? }`. The card never has to trust the model's account of what happened.
- A lead's or head's **send-back** goes through the same path (`sendBackLessonFor`, from `core/tools/catalog.ts`): the
  head's note (cut to 200; one holding an address, phone number, link or secret makes no lesson) as the lesson, the sent-back draft as its one item, labelled "From <head>’s
  send-back", inside the same caps. `proposeLesson` is gone.

### Keeping one (`core/lessons.ts` `keepLessonFor`, actions `keepLessonAt` / `discardLessonLine`)

- **Keep for <agent>**: the row stays a `lesson`, now `kept` and loaded as a note in its Lessons group. An approver may.
- **Keep for…** opens the picker: the agent only; **Everyone in <department>** (the row moves to a `department` line,
  which its Handbook department page shows); **Everyone** (a `crew` line); **Handbook draft** (a new draft of the
  department's How we work page with the lesson added to Rules of thumb, which waits for the owner's Keep on the
  Handbook like every draft; the lesson row closes). These three are the owner's (`keepNeedsOwner`). Department and
  Handbook read the agent's department from the chart at the tap.
- Handbook Keep claims the lesson first, then saves the draft on the department's **kept** page (never on an agent's
  waiting draft), and puts the lesson back to waiting if the draft can't be saved.
- **Discard** keeps it only in the timeline. Every decision lands in `memory_events`. A kept row keeps its `evidence`
  (with `kept`), so its Desk still lists it wherever it went, and slice 3 can measure whether it helped.
- A kept lesson is a note: it never changes a cap, grants a tool, moves a Can do level or picks a recipient, URL,
  product or category. `core/lessons.ts` is in the lint list the gateway and integrations can't import.

### The Desk (`dashboard/components/lessons.tsx`)

- **Lessons** card at the top of the Desk's left column (the phone's first chip, "Lessons N"): each waiting lesson with
  "Waits for Keep", whose words it is, when, when it drops off, the evidence underneath (✓, ✕ or ●, each linked to its
  run or the Inbox history) and Discard / Keep for… / Keep for <agent>; then kept ones with when and where. The picker is
  inline on a wide screen and a sheet from the bottom on a phone. Members who aren't approvers see no buttons; the
  department, everyone and Handbook choices are greyed for anyone but the owner.
- **Since its last run**: the lines the agent's next work run is handed, read with `evidenceFor` through the `deskSince`
  action (any member) when the Desk opens, never on the page load.
- Kept lessons have **Forget** (an approver, as any memory line), except one kept into a Handbook draft (that lives on the
  Handbook). Kept words from a run that read outside text, or from a lead's send-back (it read its team's drafts as
  untrusted), stay `trust = 'data'`; the rest load as notes.
- Lessons saved before this slice get `evidence = { by: <agent>, items: [] }` in the migration, so they show and can be
  decided or forgotten.
- Lessons no longer show in the notebook (its inline Keep / Discard is gone), and the orphan
  `dashboard/components/memory.tsx` is deleted.

## Slice 3: Monday's card and Did it help

No migration. Nothing here runs a model: the card is built from rows at read time.

### The Monday card (`dashboard/learned.ts`, `dashboard/components/learned.tsx`)

- **When:** each Monday from 8 AM in the business's time zone (`cardWeek`), one Inbox card while any lesson suggested
  before then still waits (`learnedCard`). Its id is `ln_<Monday>`. A lesson suggested mid-week shows on its agent's Desk at
  once and joins next Monday's card; the card says how many and links to those Desks.
- **Where:** an FYI in the Inbox list and in Today's Inbox strip ("4 lessons to look at · Kit, Bram · in Monday’s card",
  Look ›), never in the red count (nothing waits on it), never marked Done (it leaves when its lessons are decided). Its
  own chip, **Learned N**, shows the card full width (`/inbox?show=learned`); its rows are read only then.
- **What:** the week in counts worked out in code (`weekLine`: runs, runs rated, drafts decided in the calendar week before it
  came out; ratings are one per run, shared by the business's people, so it says "rated", not "rated by you" as the mockup did), then each lesson with its agent, its tag, the evidence in code's words with links, and Discard / Keep… with the
  same picker as the Desk (the agent only: an approver; its department, everyone, a Handbook draft: the owner). A phone
  folds the evidence behind "Because: N things from your records" and opens the picker as a sheet.
- The per-agent "Review N lessons" FYI from slice 2 is gone (`dashboard/needs.ts`): lessons reach a person through the
  Monday card and the Desk. The floor reads waiting lessons with when each was suggested (`proposedLessons`).

### Did it help (`core/learning-rules.ts` `lessonEffect`, pure; `core/learning-effects.ts` `effectsFor`, reads)

- For each lesson kept in the last 8 weeks (still loading; at most 20), code compares the 14 days before Keep with the 14
  days after (up to now), on the agent that suggested it (its id, a slug like `kit`):
  - **drafts approved as they were**, of drafts decided (approved, edited, turned down; expired ones aren't decisions),
    with at least 4 on each side;
  - **Good share** of its rated runs, at least 3 on each side, each placed at its run's start (a rating given today on last
    week's run counts for last week);
  - **its number**: the last reading on each side, at least 2 readings on each side, with the light; only real numbers in a
    run's metrics are readings.
- It shows the first measure with enough as before → after ("Drafts approved 3 of 6 → 7 of 8"). Below the minimums:
  "Too early to tell" with how many so far ("Kept today", "Rated runs 2 so far"). When every measure with enough got worse:
  "… · worse since", with Forget beside it. When the first measure got worse but another got better, it reads red without
  Forget. A lesson kept for a department or everyone is the owner's to forget. OPERATOR never keeps or forgets a lesson by itself.
- Shown on the card's footer, on each kept lesson on the Desk (read with "Since its last run" once the Desk opens, never on
  the agent page's load) and in `get_agent` (the 3 it shows). The reads live in `core/learning-effects.ts`, apart from the
  evidence read (`core/learning.ts`), so no page reads evidence (`docs/speed.md` rule 16), with the pure part in
  `core/learning-effect-rules.ts`: one window (14 days before the oldest Keep to 14 after the newest), one round of
  decided drafts, run ratings and scores, then one of the rated runs' start times, counted numbers (only for agents scored
  on runs) and the goals and their readings. Every read is newest first; a read that fails or is cut off makes the
  footer say "Can't be read right now" rather than something wrong.

### Claude

- `get_agent` adds `lessons`: how many wait and are kept, and the latest 3 kept, with whose words they are (the agent's:
  data, not instructions), where they were kept and Did it help.
- `list_waiting` adds `lessons`: each waiting lesson's words, agent, tag and its because lines (put together by code, but
  the titles, reasons and notes they quote are labelled data).
- No tool keeps or discards a lesson.
- **Agents that run in Claude:** a work run's fire note carries "Since your last run" (fenced as data, the same block a
  built agent reads) and one line saying the session may add a lesson to `finish_run` (`lesson: { text, because }`). The run
  keeps the exact lines its fire carried (`claude_session.evidence`, at most 8 short lines). At `finish_run`, a lesson is
  taken only from a run that finished ok and whose fire carried evidence, checked against those same lines (`readEvidence`;
  never a fresh read, whose ids could have moved while the session ran), and saved through `saveLesson` (the same
  `cleanLesson` checks and caps), marked outside (the session read its connectors). The audit row says whether one was saved.

### Tests

`npm run check:learning` (slice 3: the card's week across time zones, half-hour zones and clock changes, Did it help's window
and slug agent ids, ratings at their run's time, real-number readings, the fire note's order and the block under its cut,
`readFinish` and `readEvidence`, which lessons are on it, the
card's words, `lessonEffect`'s windows, minimums, worse and flat, and the wiring: reads only when the chip is picked, an
FYI out of the red count, Claude's reads, a routine's lesson), `check:inbox` (the Learned chip and card), `check:operator-mcp`.
Slice 2: `npm run check:learning` (slice 2: `cleanLesson`'s refusals, the caps, send-backs, the evidence column, the Lessons
card, Keep's choices and roles, and the wiring), `check:desk` (lessons aren't notebook lines; finish carries the
lesson). Slice 1: `npm run check:learning` (the triggers, look back, each kind's words, caps, scrubbing, the data fence, ratings and the
wiring); `check:reactions` (the Rate row saves through `react` / `saveReaction`), `check:lifecycle` (training uses the
Rate row, no "Not quite"), `check:speed` rule 16.
