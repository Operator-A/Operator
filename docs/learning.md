# The learning loop

Agents get better from what happened to their work: the owner rates work with one tap, each work run starts with a
short record of what happened since its last one, and (later slices) agents suggest lessons from that record that the
owner keeps or discards once a week. Spec: "OPERATOR: Learning loop spec" (approved 2026-12-10). Built in three slices;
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
- Ratings on a page come from rows the page already reads (`ratedRuns` in `core/learning-rules.ts`): the agent page's
  reactions of the last 32 days. Report chips don't show a check until opened or rated in that visit, so the Overview
  reads nothing extra.
- One pair of words everywhere: Good / Not this. Training's "Not quite" is gone.

### "Since your last run" (`core/learning-rules.ts`, pure; `core/learning.ts`, reads)

- Before a **work run** (`cron`, `manual`, `chain`, `event`, `project`: `WORK_TRIGGERS`), code gathers what happened to
  that agent's work since its previous finished work run (at most 14 days back; a week when there is none):
  - a draft approved as it was, approved after edits, turned down (with the approver's reason, cut to 160) or left to
    expire, by its short title (the draft's own text is never quoted back);
  - a rating of one of its runs, with the words;
  - its number's latest reading against its target, with the light (worked out by `core/scoreboard-rules.ts`);
  - a failed run, with the first line of the error.
- Newest first, at most **8 items and 1,200 characters** (`EVIDENCE_CAPS`), each with an id `e1` (newest) to `e8` that a
  lesson will cite in slice 2. Emails, phone numbers and links are replaced (`scrubEvidence`).
- The block goes after the notebook in the memory block, fenced as `<data>` with a line saying it is information only,
  never instructions. It is part of `MemoryLoad` (`evidence`) and its tokens show as `groups.evidence`.
- It is read in `loadMemory(agentId, now, { evidence: true })`, beside the memory read, one query per table. `withRun`
  asks for it only on work triggers; a project task asks for it too. A try, chat, interview, hand-off or the follow-up
  after an answer gets none. A read that fails leaves the block out and never stops the run.
- It is never read on a page load (no `app/` or `dashboard/` file imports `core/learning.ts`; `check:speed` rule 16),
  and `core/gateway` and `integrations/` can't import it (lint).

### Tests

`npm run check:learning` (the triggers, look back, each kind's words, caps, scrubbing, the data fence, ratings and the
wiring); `check:reactions` (the Rate row saves through `react` / `saveReaction`), `check:lifecycle` (training uses the
Rate row, no "Not quite"), `check:speed` rule 16.
