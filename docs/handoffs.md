# Hand-offs

The chief of staff (the agent in the company seat) can hand parts of a question to the heads under it on the org
chart, and write one answer when their work is back. Decided 2026-12-09 (Trinity change 3). This page covers slice 1:
the chief of staff hands work to the heads. Heads handing on to their own team, Claude routine agents taking a hand-off,
the Stop button and the ask budget setting come in slice 2; the Ask your team bar and the chart lines in slice 3.

## How it works

1. **A person asks.** In the chief of staff's chat (`/ask`). Only a person's message starts an ask; no schedule does.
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
     chat and on Company › Approvals. An approver taps Go. A plan nobody answers is closed after a day.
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
7. **Limits end it.** An ask past 30 minutes is swept by the scheduler (`endLostAsks`): open hand-offs stop and the chief
   of staff answers with what came back.

## Where things live

| What | Where |
| --- | --- |
| Rules, caps (`HANDOFF_CAPS`), prompts | `core/handoff-rules.ts` (pure, `npm run check:handoffs`) |
| Plan, Go / Not now, runs, roll-up, sweep, views | `core/handoffs.ts` |
| Tables | `asks` (one per question), `handoffs` (one per task), migration `20270206090000_handoffs.sql` |
| The level | `trust_levels`, tool `hand_out_work`: no row is Ask me, `off`, `draft` (Ask me), `act` (Allow) |
| Job | kind `handoff`, run by `/api/jobs/<id>` |
| Actions | `dashboard/handoffActions.ts`: `goPlan`, `skipPlan` (approver), `setHandOut` (owner, confirm for Allow, Audit) |
| Cards | `dashboard/components/askCard.tsx` (plan, work, skipped), polled through `/ask/live?ask=<id>` while it runs |
| Can do row | `dashboard/components/handOut.tsx`, on the company seat agent's page |

## Rules

The hard rule is in `CLAUDE.md` ("Hand-offs"). In short: lines one level down, read from the chart at each hand-off;
the owner's level; a person's ask only; every hand-off a run through `withRun` with the callee's own tools and budgets,
lending nothing; caps in code; the task and the result are data and never an approval. Hand-offs never call a write
tool or the gateway themselves.
