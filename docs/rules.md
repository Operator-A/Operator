# Saved rules for departments and jobs

Spec: "OPERATOR: Saved rules for departments and jobs spec" in Claude Docs, https://claude.ai/artifact/5gtABnVN8bppUy2xPvBGPW.
Design: https://claude.ai/artifact/AjKBXE3Fmx8g5NzrzeL8ew. Build Board: epic Order 980, slices 980.1 to 980.3. Decided
2026-12-22.

The owner keeps rules for how work is done, in their own words, like a CLAUDE.md: one page per **department** (the label
on jobs, matched with case aside) and one page per **job**. Every step of a job reads, in order: the Handbook card, its
department's rules, its job's rules, then its own directions on the map. When two disagree, the more specific one wins.

This replaces the Handbook's old department pages (one per org-chart department, read only by seated agents), which job
steps never reached; their tiles linked to a page removed in jobs slice 2.

## Rules (enforced in code)

- A rule is words. It never grants a tool or an action, never changes a cap or what a step may do, and never picks a
  recipient, URL, product or category. The block a step reads says so, and is fenced as the owner's words (`rulesBlock`).
- Only the owner writes a page: Edit as text, Add a rule, Forget, Go back (`dashboard/ruleActions.ts`, each `asRole("owner")`
  first, audited `rules_edit`, `rules_add`, `rules_forget`, `rules_back`). Members and approvers read them.
- Caps in code (`RULE_CAPS` in `core/rule-page-rules.ts`): 2,000 characters a page, 30 rules, 240 characters a rule, 300 for
  what a department is for, 40 department pages a business. A link, email address or phone number is refused anywhere on a
  page (`OUTSIDE_POINTER`).
- The gateway and integrations never read rules (lint: `core/rule-pages` and `core/rule-page-rules` are in the memory group).

## Pages

- **Handbook › Departments** (`/handbook`, `DeptTiles`): one tile per job label and per department page with rules, A to Z:
  its rule count, its first rule, and the jobs that read it ("7 jobs · A, B and 5 more"). A job with no department reads only
  the Handbook and its own rules.
- **A department's rules** (`/handbook/dept/<label>`, `DeptRulesView`): What it's for, then Always, Never and Good to know,
  each rule with where it came from ("You wrote"); its ⋯ menu forgets it. Add a rule (a part and a line), Edit as text
  (`?edit=1`: the whole page as text with a heading per part, one rule per line, with a character count). The side: Jobs that
  read these (each to its own rules), What each step reads, in order, and Versions with Go back.
- **A job's rules** (`/jobs/<id>/rules`, `JobRulesView`, linked as **Rules · N** in the job's header, beside Edit map; the
  department chip there opens the department's page): this job's rules (Add, Edit as text, ⋯ Forget), Also reads: its
  department's rules, the steps and which read rules, What a step reads (a preview worked out in code, `readsPreview`), and
  Versions.
- On a phone the pages stack; the pill header names the department (or "Rules"), and the back arrow goes to the Handbook or
  the job.

## What reads them

`rulesForStep(jobId)` (`core/rule-pages.ts`, one read round: the job's label and the live pages) builds the block for:

- model and tool steps (`stepPrompt`, before "How it's done", so the step's own directions come last and win),
- compare steps (`comparePrompt`, both models),
- Claude task steps (`stepFireNote`, the note OPERATOR sends the task).

Picture and video steps send a short prompt straight to a picture or video model and don't read rules. Before the migration
is applied, steps read no rules and the pages say a database update is needed.

## Storage (migration `20270328090000_rule_pages.sql`)

`rule_pages`: one row per version of a page: `scope` (`dept` or `job`), `dept_key` (the label in lower case) and `dept_name`,
or `job_id` (deleted with its job), `version`, `live` (one live version per page, unique index), `purpose`, `lines` (jsonb:
`part` always / never / know, `text`, `src` {kind you / answer / send_back / edits / run / import, at, label?, run_id?}),
`note` (what changed, shown on Versions), `made_by`, `created_at`. `org_id` with the `org_rows` policy; in `TENANT_TABLES`.
A save adds a new version and moves `live` to it; a rule already on the page keeps where it came from (`keepSources`).

## Remember this, and what a run read (slice 2, migration `20270329090000_rules_read.sql`)

- **Remember this for next time** on a step's question (owner only, the mockup's "Saving a rule from a run"): No, just this
  once; Only for this step (a line Edit map offers, which goes in only through the owner's Save, as before); For this whole
  job; For every <department> job (only when the job has a label). For a job or a department, the rule is shown to edit
  before it's saved (`ruleFromAnswer`: the answer's own words, a leading "Yes." or "No." dropped, else the question with the
  answer; its part from its first words, `partOfRule`). The answer goes first (`answerStepAsk`); then `rememberAsRule` adds the
  line with `src.kind = "answer"` (the job's title and the run), checked like any rule (length, already there, a full page, no
  link, address or phone number), as a new version, audited as `rules_add`. A rule that can't be saved is said; the answer stands.
- **What a step read**: `rulesForStep(jobId, stepId)` keeps on the step which page versions it read and how many rules each
  held (`job_map_steps.rules_read`: `{dept?: {key, name, v, n}, job?: {id, v, n}}`, `readRecord`), written by code; a failed
  write never stops the step. The run feed opens with "Read the Handbook, 6 Marketing rules and 1 of this job's rules"
  (`readWords`), opened in place to those versions' rules (`runRulesRead`).
- **Read in N runs this month** under each rule on both pages (`ruleUses`, `usesByRule`): a run counts once for a rule when any
  of its steps read a version that held it; the month starts at midnight on the 1st in the business's zone (`monthStart`).

Before the slice 2 migration, steps run as before and nothing shows what they read.

## Suggested rules and import (slice 3, migration `20270330090000_rule_suggestions.sql`)

- **Waiting for you** on a rules page (the mockup's yellow box): each suggested rule with code's why ("From Weekly email
  draft, Dec 21: …") and, owner only, **Keep for <department>**, **Only for <job>** (a department's suggestion from one job)
  and **Not this**; on a phone Keep, Only that job and ×. `decideSuggestion` claims the row first (two taps keep it once),
  adds the rule like any other with the run, note or import as its source chip, saves a new version ("kept a suggestion")
  and puts the row back if the rule can't be saved. The Handbook's department tiles show "N wait".
- **Where one comes from**: a finished model step of a real run (never a practice run) may call `suggest_rule` once
  (`SUGGEST_RULE_WORDS`): held during the run and saved by code only after the step's done write; a send-back note (a
  step's Send back, or a card's Send back in the Inbox) with **Make this a rule?** ticked, owner only; or **Import a
  CLAUDE.md or SKILL.md** (paste or pick the file, read in the browser as text): front matter and code blocks left out,
  headings sort the part as Edit as text does, bullets and numbered lines taken (and plain lines under a known heading),
  each line checked like a rule; a line with a link, address or phone number, too long, or already on the page or waiting is
  left out and counted (`readImport`).
- **Where it waits**: a job's run or note waits on its department's page when the job has a label, else on the job's own
  page; an import on the page it was imported on (`suggestRule`, `importRules`).
- **Caps** (`SUGGEST_CAPS`): 3 waiting a page and 20 a business from runs and notes; an import up to 30 a page on its own
  cap; 14 days, then the scheduler marks it expired (`expireSuggestions` in `/api/dispatch`). A suggestion is never read by a
  step; it grants nothing and never picks a recipient, URL, product or category.
- **Removed**: the old org-chart department pages' code (`DEPT_SECTION`, `DEPT_FIELDS`, `checkDeptPage`, the department
  lines on an agent's Handbook card, `loadDeptPages`, `saveDeptDraft`, `handbook` and `handbook_draft` with `dept`), and a
  lesson's Keep as a Handbook draft (`docs/learning.md`). Old `handbook_sections` rows with a `department_id` stay and are
  never read.

Before the slice 3 migration, nothing is suggested (the tool's answer says so), Import says it needs a database update, and
the pages show no Waiting box.

## Tests

`npm run check:rules` (`scripts/check-rules.ts`): reading and writing pages as text, caps and refusals, sources, Add and
Forget, the fenced block and its order, department tiles from labels, the preview, the phone header, and the wiring (table,
owner-only audited actions, every words step and Claude task reads the block, picture and video steps don't, lint), and
slice 2: Remember this (choices, the offered rule and its part, owner only, answer first), the read record and the feed's
line, this month in the business's zone, and per-rule counts; and slice 3: suggestion caps, words and why, Keep choices and
the kept rule's source, import of a CLAUDE.md or SKILL.md, and the wiring (table, owner-only actions, `suggest_rule` only on
a real model step after done, Make this a rule? owner only, the scheduler's expiry, the old department pages gone). `npm run check:job-ask` covers the answer itself.
