# Hand-offs

The chief of staff (the agent in the company seat) can hand parts of a question to the heads under it on the org
chart, and write one answer when their work is back. Decided 2026-12-09 (Trinity change 3). Slice 1: the chief of staff
hands work to the heads. Slice 2: any agent hands on to the agents directly under its seat (down to depth 3), a head's own
chat hands out work too, agents that run in Claude take hand-offs, the work card shows the tree with Stop, run replays
show who asked and who was handed work, and the ask's budget is set on Settings › Limits. Slice 3: the Ask your team
bar on every page, the org chart redrawn as department boxes with the hand-off lines and their counts, a Hand-offs
filter on Activity, and hand-offs in OPERATOR's MCP (read only).

## How it works

1. **A person asks.** In the chief of staff's chat (`/ask`) or a head's chat (`/dept/<id>`, slice 2). Only a person's
   message starts an ask; no schedule does. A head's ask is answered in its department's chat.
2. **The chief of staff decides.** If its reads answer the question, it answers, as before. If the answer needs fresh
   work, it calls **Hand out work** (`core/avery-chat.ts` `handOutTool`): up to 4 tasks, each naming one head
   directly under it and a task in plain words (at most 1,000 characters).
3. **Code checks the plan** after the run finishes (`core/handoffs.ts` `planAsk`, rules in `core/handoff-rules.ts`
   `checkPlan`): each head must sit in a seat directly under the company seat on the chart, be on duty, not retired,
   run in OPERATOR with a saved version, and appear once; at most 4 per run and inside the business's 20 an hour and
   100 a day. A task that fails is dropped, with the reason shown under the reply.
4. **The owner's level decides when it starts** (Can do, "Hand out work"):
   - **Off**: the tool isn't offered; the chief of staff says which head could do it and where to turn it on.
   - **Ask me** (where it starts): a plan card shows who, what and up to how much, with **Go** and **Not now**, in the
     chat and on the Inbox. An approver taps Go. A plan nobody answers is closed after a day.
   - **Allow**: it starts at once and the card shows the work.
5. **Each hand-off is a run.** A `handoff` job (`runHandoff`) reads the chart again, then runs the head through
   `withRun` (trigger `handoff`, `parent_run_id` = the chat run) with its own active version, reads, Can do levels,
   daily budget and department budget. Its cost cap is its share of what is left of the ask's budget ($1), never above
   its own version's cap. The task arrives labelled as a request from the chief of staff, an agent's words marked as
   data (`taskPrompt`). Report tools are left out; anything it proposes goes to the gateway at its own level.
6. **One answer.** When every hand-off has ended, the chief of staff runs once more (trigger `rollup`, parent = the chat
   run) with the results as data (`rollupPrompt`) and writes the answer into the chat. Under it, a line from code says
   how many runs it took and what it cost against the budget. The work card under the planning reply lists each head,
   its one-line result, state, cost and a link to its run.
7. **Heads hand on (slice 2).** A callee with agents directly under its seat, while the ask is less than 3 levels deep
   and its own Hand out work isn't Off, is offered Hand out work for its team (`core/hand-out-tool.ts`). Its plan is
   checked like the first (`planTeam`, `checkPlan` with the new depth), each task getting a share of what is left of
   the callee's own cap, keeping a fifth for its own answer (`teamShare`). At Allow they start at once; at Ask me they
   wait for Go on the work card and on Approvals, inside the same ask and its 30 minutes. The callee's row stays Working
   until its team is back; then it runs once more (trigger `rollup`, parent = its hand-off run, `finishTeam`) and writes
   its result for the agent above it. With too little left, code puts its first result and the team's lines together.
8. **Agents that run in Claude (slice 2).** A hand-off to an agent with `runs_on = 'claude'` is still a run through
   `withRun` (trigger `handoff`); it fires the routine (`fireLinked`, counted against `ROUTINE_CAPS` like every fire) with
   the task in the fire note, written by code and marked as data (`routineTask`). The session answers with `finish_run`,
   which ends the hand-off with its words as data (`routineDone`).
9. **Limits end it.** An ask past 30 minutes is swept by the scheduler (`endLostAsks`), and **Stop** on the work card
   (`stopAsk`, an approver's tap) does the same at once: hand-offs not started stop, a running one stops before its next
   turn (the runner's `halt`, keeping what it did), and the agent that asked answers with what came back (a `handoff` job,
   so the tap doesn't wait on a model).

## Ask your team (slice 3)

A bar at the top of every page on a wide screen (`dashboard/components/askBar.tsx`, in `app/(room)/layout.tsx`): type a
question and Ask opens the chief of staff's Ask page with the words sent once (`/ask?say=…&send=1`, `askBarHref` in
`dashboard/ask-page-rules.ts`; the address drops them so a reload doesn't send again). On a phone a dark Ask pill at the
bottom right (`AskFab`; moved out of the header, decided 2026-12-09, see "The phone header and Ask pill" below) opens the
same page with the box focused (`?focus=1`). It hides on the Ask pages (`showAskBar`) and adds
no read to a page: the chief's name comes from the chart the layout already read. It replaces the Company page's Ask
button and floating button, and the "Ask Avery" button component.

## The org chart (slice 3)

Company › Departments › Chart (`dashboard/components/orgBoard.tsx`, client bits in `orgBoardClient.tsx`, numbers in
`dashboard/org-board-rules.ts`), in place of the floating canvas: the chief of staff in a Leadership box, curved wires
down to a dashed box per department (label and count, head and spend this month), each agent a card with its state,
what it is on (the task of a hand-off it is working on, or what waits on you), its work runs per day for 14 days (visx
`ColumnChart`), its success share and its spend. A wire or an in-department join is lit and carries a count when work
was handed along it in the last 7 days (or Today); tapping the count shows those hand-offs in the side panel, each
opening its run. The hand-offs come from one read of `handoffs` (`chartHandoffs`), in the same round as the chart.

## Activity and OPERATOR's MCP (slice 3)

- Activity's start filter has **Hand-offs**: the runs work was handed to and the answers that rolled them up
  (triggers `handoff` and `rollup`).
- `get_run` returns `asked_by` and `handed_to`; `list_waiting` returns `ask_me_plans`. Both are reads: Go, Not now and
  Stop happen only in OPERATOR, by a person. Tasks are labelled as agents' words.

## The ask's budget

Settings › Limits › Hand-offs: the most one ask may spend, every run in it together. It starts at $1 and code holds it
between $0.10 and $5 (`askBudgetOf`, key `ask_budget_usd` in `policies`, changes in `policy_log` and on Audit). Owner
only; raising needs a confirm and real runs on. No agent's own cost cap or daily budget is raised by it.

## Where things live

| What | Where |
| --- | --- |
| Rules, caps (`HANDOFF_CAPS`), prompts | `core/handoff-rules.ts` (pure, `npm run check:handoffs`) |
| Plan, Go / Not now, runs, roll-up, sweep, views | `core/handoffs.ts` |
| Tables | `asks` (one per question), `handoffs` (one per task), migration `20270206090000_handoffs.sql` |
| The level | `trust_levels`, tool `hand_out_work`: no row is Ask me, `off`, `draft` (Ask me), `act` (Allow) |
| Job | kind `handoff`, run by `/api/jobs/<id>`: one hand-off, an agent's result once its team is back (`settle`), or the answer after Stop (`rollUp`) |
| Actions | `dashboard/handoffActions.ts`: `goPlan`, `skipPlan`, `stopPlan` (approver), `setHandOut`, `setAskBudget` (owner, confirm to do more, Audit) |
| Cards | `dashboard/components/askCard.tsx` (plan, work tree with Stop, skipped), polled through `/ask/live?ask=<id>` while it runs, in the chief of staff's chat, each head's chat and the Inbox |
| Can do row | `dashboard/components/handOut.tsx`, on the page of every agent with someone directly under its seat |
| Hand Out work tool | `core/hand-out-tool.ts` (Avery's chat, a head's chat, a hand-off run with a team) |
| Run replay | `app/(room)/runs/[id]`: "Asked by" and "Handed to" (`handoffsOfRun`) |
| Ask budget | Settings › Limits (`setAskBudget` in `dashboard/handoffActions.ts`) |
| Ask your team bar | `dashboard/components/askBar.tsx`, `askBarHref`/`showAskBar` in `dashboard/ask-page-rules.ts` |
| Org chart | `dashboard/components/orgBoard.tsx`, `orgBoardClient.tsx`, `dashboard/org-board-rules.ts`, `chartHandoffs` |

## Rules

The hard rule is in `CLAUDE.md` ("Hand-offs"). In short: lines one level down, read from the chart at each hand-off;
the owner's level; a person's ask only; every hand-off a run through `withRun` with the callee's own tools and budgets,
lending nothing; caps in code; the task and the result are data and never an approval. Hand-offs never call a write
tool or the gateway themselves.

## The phone header and Ask pill (decided 2026-12-09)

On a phone (860px and under) the top bar is one row: the menu button, the OPERATOR mark (a plain black tile and the word,
a link home), the working dot and the bell. The business's name lives at the top of the menu drawer, where you switch
businesses. Ask has one place on a phone: a dark "Ask" pill at the bottom right.

- A department page draws its own pill (`ask-fab-dept`), which asks that department's head; the team pill
  (`ask-fab-team`, `AskFab` in `dashboard/components/askBar.tsx`) steps aside there.
- Every other page shows the team pill, which asks the chief of staff. It hides on the Ask pages and setup
  (`showAskBar`) and on a chat with its own box (the handbook interview).
- Above a page's own bottom bar (an agent's Run now, an open Inbox card's buttons, New agent's bar) it sits higher, so the
  two never overlap.

`npm run check:phone-ask` checks the source and lays the real `globals.css` out in Chromium at phone widths.

