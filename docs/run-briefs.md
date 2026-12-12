# Run briefs: summaries you can read and act on

This is run summaries slice 1 (decided 2026-12-11: "actionable and readable; the wall of text is jarring"). A run used to hand
back one paragraph, with the runner's tag in front ("[runner, spec v5]") and code's notes glued on the end. Now it hands
back a **brief** in fixed parts, and the run page shows it first.

## The parts

| Part | Who writes it | Cap (`BRIEF_CAPS`, `core/run-brief-rules.ts`) |
|---|---|---|
| One line: what happened | the agent | 140 characters |
| What it found | the agent | 5 lines of 160 |
| What's missing | the agent | 3 lines of 160 |
| Next steps, each *for you* or *for the agent's next run* | the agent | 3 lines of 140 |
| Full write-up (drafts, outlines), folded | the agent | 3,000 characters |
| Chips (cards queued, reports delivered, numbers left out) | code | 6 of 120 |
| Needs you (cards waiting, tools asked for, questions, lessons) | code | from rows code owns |

- `finish` (`core/runner.ts`) takes `line`, `found`, `missing`, `next` and `write_up` on every run but a chat reply; a
  project task sets `brief: true`. `cleanBrief` cuts them to the caps. The summary column keeps a plain text version
  written by code (`briefText`), so search, reports, MCP and email keep working.
- `withRun` saves it in `agent_runs.brief` (migration `20270221090000_run_briefs.sql`). Before the migration a run ends
  without it.
- The spec version is `metrics.spec_version` on the run, shown as **Playbook vN** in the run header; the tag is gone.
- An older run's paragraph is laid out by code (`briefFromText`, no model): the tag goes, code's notes become chips, the
  first sentence is the one line, sentences labelled Missing and Next go to their parts, the rest is the write-up.

## On the run page

`dashboard/components/runBrief.tsx`, right under the run header (ported from the approved mockup):
one line, Needs you, found and missing beside next steps, chips and the numbers worked out in code, then the folded
write-up. **Ask {agent}** on a step for you opens the agent's department Ask page (or the chief of staff's) with the
step typed in; nothing sends until the person sends it, and a hand-off still follows `docs/handoffs.md`.
Needs you links only to addresses built in code: the agent's Can do (Give it, owner only), the Inbox (cards, questions,
lessons).

## The one line everywhere, reports and MCP (run summaries slice 2)

- Every list that shows a run shows its **one line** (`runLine`): Activity, the department feed, the desk's Past work,
  the Ask page's latest runs, agent tiles on the Company and department pages, project task cards, the Inbox's project
  Check card, the first job card and setup's first run. The summary column leads with the line (`briefText`), so lists
  read it from the summary with no new query; an older summary is laid out by code; a failed run shows its error's first
  sentence. The old tag stripping (`firstSentence` in `dashboard/desk.ts`, `resultText` in `dashboard/dept-feed.ts`, the
  desk's own) is deleted.
- Report tools get the brief laid out by code (`briefReport`): the one line, then Found, Missing and Next steps as `- `
  lines, then the write-up. The Notion page turns a head over `- ` lines into a heading and a list (`reportParts`); the
  email keeps the lines. A job that asks for a line in a set shape (the morning brief's `Focus:`) is told to put it in
  `write_up` on its own line, and Found lines read as its watch lines.
- OPERATOR's MCP: `get_run` returns `brief` (line, found, missing, next, write_up, code_notes, and whether code laid it
  out from an older summary); `list_runs` returns each run's `line`. Both are labelled as the agent's words.

## Claude routines and hand-offs (run summaries slice 3)

- `finish_run` (OPERATOR's MCP) takes the same parts as the runner's finish: `line`, `found`, `missing`, `next`, `write_up`,
  read by `sessionBrief` into the same caps. `result` is optional once `line` is sent; then the result is the brief's plain
  text, written by code. A call with neither is refused. A session that sends only `result` still works; the run page lays
  it out by code.
- The fire note asks for it (`FIRE_BRIEF` in `core/routine-rules.ts`). The run keeps the session's label in its summary
  (`SESSION_TAG`), never in a line, and the run page says the brief is the agent's words, written by its Claude session.
  `finishRun` saves `agent_runs.brief`, and still saves the result without it before the migration.
- A hand-off run (`core/handoffs.ts`) offers the brief like any work run and saves it; the asking agent gets its plain text,
  still as data. A follow-up run after an answer already went through the runner's finish (slice 1). A revision run only
  rewrites a draft's words and an asker's one answer is a reply to a person, so neither hands back a brief.

## Rules

- The brief is a model's words and data: it never picks a recipient, URL, product or category, never changes a cap or a
  level, and is never an approval. The gateway and integrations never read it (`check:run-brief`).
- Buttons come only from rows code owns; a next step's words never become a button that acts by itself.
- Numbers in the brief are only as tools gave them; the numbers code vouches for are the chips beside it.

Run: `npm run check:run-brief`.
