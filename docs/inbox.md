# The Inbox

> **Proposals removed (jobs slice 2, part 3f, decided 2026-12-13).** Proposals went with the agents and departments they changed: no hire, tool, retire, goal, move or new-department proposal, no `/proposals` pages, no proposal cards in the Inbox, no agents' or Claude's `propose`, and a skipped setup check finding no longer comes back as one. See `docs/job-maps.md`. What follows about proposals is history.

> **Chains removed (jobs slice 2, part 3c, decided 2026-12-12).** The chains engine is gone: no chain, schedule, event or approval starts an agent any more; agents run only as steps of jobs (`docs/job-maps.md`) or by hand. What follows about chains is history.


One page for everything that waits on a person, from every department (inbox slice 1, decided 2026-12-09). The
Company page is called **Today** and shows the first three Inbox cards on top; the bell opens the Inbox.

## What lands there

| Kind | Cards | Red count |
|---|---|---|
| **Approve** | approval cards (`approvals` pending), hand-off plans waiting for Go (`asks` waiting_ok), chains at a Wait for my OK step (`chain_oks`), proposals (`proposals` pending) | yes |
| **Answer** | questions an agent asked you (`questions` open, slice 2) | yes |
| **FYI** | drafts still with their lead, OPERATOR suggests Allow, actions going out on Allow in their undo window, approved changes not applied yet, the Ops check's Fix-now rows (`docs/ops.md`), jobs, lessons, receipt photos, chain drafts, handbook edits to keep | no |

"Connect a tool" is setup, not an FYI: it stays on Connections.

The red number (the menu's Inbox, the bell's pip, Today's pill, the chief of staff's page) is everything to Approve
or Answer, counted from the floor's counts (`redOfFloor`), so no page reads more for it.

## Edit on the card

An approval card whose kind has words a person may change (`EDITABLE` in `core/edit-rules.ts`) shows **Edit** beside
Reject and Approve, in the Inbox and on a department's cards (approval cards slice 1, decided 2026-12-11). Edit swaps the
draft for boxes holding only those words, with a line saying what stays as it was, and optional Teach words; "Approve
with my edits" approves it as edited. **Send back** (slice 2) closes it with one line for the agent, and its next revision comes
back as a new card with Revision n of 3 and What changed. **Talk to <agent>** (slice 3) opens a short thread with the agent that
wrote it, and Revise with this sends it back with what you said. See `docs/trust.md` (Edit on the card, Send back for a
revision, Talk to the agent).

## Approving is quick (2026-12-16)

- The page draws the open card of every listed row up front (up to 40), so a tap on a row opens its card without a trip to
  the server: only the address changes (`dashboard/components/inboxSwitch.tsx`).
- Approve answers as soon as the decision is saved. Writing the action (a connector call) runs after the response
  (`applyLater` in `dashboard/jobWake.ts`), as the same business, then job steps holding on it move on. Every fresh check
  right before the write is the gateway's, as before. For two minutes a card being written isn't an FYI; after that one
  never written shows as "Approved, not applied yet" with Apply now, and a failed one shows at once with Retry.
- Deciding a card (Approve, Reject, Edit and approve, Send back, Approve all, Done) opens the next card in the list at once
  and takes the decided row out; if the server refuses, the card comes back with its message. A card that just slid in
  ignores taps for a moment, so a double tap never decides the next card.

## One by one (2026-12-16)

From the approved mockup (https://claude.ai/artifact/H2dug6v6wetDvxPJkk5cUW), in `dashboard/components/inboxSwitch.tsx`:

- A card that is one of a run of alike cards (one agent, one kind of action, `batchOf`) has "n of N" and a progress bar
  over it, with ‹ › to the one before and after. Deciding one opens the next alike card at once.
- Each card decided on the page moves to **Just decided** (under the list on a wide screen, the newest three under the
  card on a phone) with what became of it: Writing…, In Mercury (the app it writes to), Waits to be written, Rejected,
  Refused, or Retry. `writeState` works it out in code from the card's row and its action's; the page asks
  `writeStatus` (reads only) every couple of seconds while one is still being written, never in front of a tap, and
  stops a few minutes after each decision. A failure also shows a toast with Retry, which is `retryAction`.
- When the last of a run is decided, the card's place says how they ended ("All 8 decided · 6 in Mercury · 1 rejected
  · 1 to retry") with the next card in the Inbox.
- "Approve the other N like this…" (kinds that fold only, under the card) approves the rest of the run in one tap
  after a confirm, through `approveLike`, which reads and checks every card again; the open card stays open.
- On a wide screen A approves, R rejects and ← → (or J K) move, never while typing or with a box open; a key presses
  the card's own button. On a phone, Skip moves on without deciding.

## Approve all like this

Pending approval cards from **one agent** with **one kind of action** fold into one row, at most `MAX_FOLD` (20).
Kinds OPERATOR never suggests Allow for never fold (`NEVER_FOLD`, read from the gateway's `TOOLS`): first emails,
stock counts, shipping, discount codes and refunds each need their own look. Approve all asks for a confirm that
lists each card; `approveLike` reads the cards again, refuses unless they are still pending and alike
(`likeIds`), then decides each exactly as approving it alone does, so the gateway checks each again right before it
is written. Open one by one unfolds the group.

## Answer cards (slice 2)

An agent on the runner may ask the owner one short question while its Can do row **Ask you questions** is Allow
(stored in `trust_levels` as `ask_owner`; no row or `act` is Allow, where every agent starts; anything else is Off, so a
breach's demote pauses it; only the owner changes it, and turning it back on asks a confirm and needs real runs on). It is not a gateway action: it sends nothing outside the business.

- **The tool** (`core/question-tool.ts`, offered with the desk in a real run, `core/built.ts`): `ask_owner` with a
  question (at most 200 characters), an optional why (400), 2 to 5 options (40 each), the option it takes if nobody
  answers, and a wait of 1 to 72 hours (24). No address, phone number or link in any of them. `withdraw_question`
  takes back one of its own open questions (delivered first, so a run can withdraw one and ask another). Both are held
  during the run and checked against its open questions, then saved by code after a run that finishes. Their words
  never change between runs, so a long run's tool list stays the same; its open questions reach it fenced as data.
- **Caps in code** (`QUESTION_CAPS`, `core/question-rules.ts`): 2 a run, 3 open per agent, 10 a day per business,
  and one re-ask of a question that expired in the last 7 days; a third time is refused.
- **Answering**: an approver picks an option on the card and presses Send answer (real runs on). The pick is saved
  once, only while the question is open and before its wait (`answerQuestion`, a conditional update). After the tap is
  answered, a 30-day line goes to the agent's desk (the agent's own, stored as data: the options were written by a
  model) and one `answer` job is queued (`settleAnswer`).
- **Expiry**: the scheduler (`expireQuestions` in `/api/dispatch`) records the default the same way; its own round of
  due jobs kicks the job. A default starts its run only while the business and real runs are on, and that run is not
  offered the question tools, so an agent can't keep starting itself (`followUpGate`).
- **The follow-up run** (`core/answer-run.ts`): one run of the agent through `withRun` (trigger `answer`, parent its
  asking run), so it is skipped while the agent is off duty, retired or past its daily or department budget. It
  starts from the answer, written by code and marked as data. An answer is never an approval and never picks a
  recipient, URL, product or category: anything the run wants to send still goes through the gateway at its level.
- **Read only elsewhere**: the agent page's Can do shows the row with the caps and recent questions; OPERATOR's MCP
  `list_waiting` lists open questions; no MCP tool answers one.

Agents that run in Claude aren't offered the tool. Heads keep `file_proposal` for hires, tools, goals and retirements;
the tool's rules send those there.

## Job steps waiting on you (jobs slice 3, decided 2026-12-13)

A job step that waits on a person is an Answer card from the job (source `step`): a tick, pick or number the owner put in the
map, or a model's words under Check it first (Looks good, or Send back with a note). It counts in the red count, an approver
answers it, and Open the job goes to the run. A viewer sees it but can't answer.

## FYI cards and Done (decided 2026-12-09)

An FYI's card shows what to do right in the Inbox, and its link says where it goes ("See the run", "See its runs",
never a bare "Open"; `FYI_LINK` in `dashboard/inbox-rules.ts`). A receipt-photo FYI lists the charges still waiting on a
receipt and how to clear one (forward the receipt to the business's Gmail; with none, the bank record stands in after
`bank_record_after_days`). (Heads' weekly plans and their Mark done went with the heads,
decided 2026-12-13.) Only a card that stops by itself shows when in its header.

**Done** (an approver, `dashboard/inboxActions.ts`) hides an FYI for everyone in the business until what it says changes:
the key saved in `inbox_done` is the card's id plus a short fingerprint of its title and line (`doneKey`), so a different
charge needing a photo (the charges are in the fingerprint), or an Ops check row with new numbers, comes back as a new card. Nothing
else changes: Done on an Ops check row fixes nothing. Approve and Answer cards are never marked done (deciding them is how they
leave), nor a draft still with its lead, a suggested Allow, a team's plan, an action going out on Allow or an approved change
not applied yet, which keep their own Cancel or Retry: only alerts (`canMarkDone`). History and levels lists
what was marked done in the last 30 days, with Undo. Until the `inbox_done` migration is applied, every FYI shows and Done
says it can't be saved yet. Tested by `npm run check:inbox`.

## What your team learned (decided 2026-12-10)

Each Monday from 8 AM in the business's time zone, one FYI lists the lessons agents suggested that still wait
(`docs/learning.md`, slice 3). It is never in the red count and never marked Done. Its chip, Learned, shows the card full
width at `/inbox?show=learned`, with Keep and Discard for each lesson and Did it help for lessons kept in the last 8 weeks.

## Expiry

An approval card expires `approval_expiry_hours` (start 72) after it was made (`expireStale`); a plan after a day;
a chain OK at its own due time; a question at its own wait, taking its default ("Takes “Wait for January” in 6 h"). Every card shows when, worked out in code (`whenLine`).

## On your phone (channels)

Texts (SMS) for phone approvals were put on hold (decided 2026-12-09) and replaced by channels (decided 2026-12-11,
`docs/channels.md`): each approver links their own Telegram chat on Settings › Channels and their new Approve and Answer
cards come there with an Open in OPERATOR button. The Inbox stays where cards are decided.

## Where it lives

- `dashboard/inbox-rules.ts` (pure): kinds, folding, order (Approve, Answer, FYI, soonest first), counts, filters,
  the address (`/inbox?show=&dept=&open=`), expiry words, Today's strip, `likeIds`. Tested by `npm run check:inbox`.
- `dashboard/inbox.ts`: the one parallel read round (`loadInbox`).
- `dashboard/components/inbox.tsx`: the list and the open card; every decision is the source's own action
  (`approve`, `reject`, `goPlan`, `decideChainOk`, the proposal's page, `acceptPromotion`, `cancelAction`,
  `applyWaiting`, `retryAction`, `answerAsked`). History and levels is folded under the list (`/inbox#history`).
- `dashboard/components/inboxStrip.tsx`: Today's strip, with Approve on one approval card and Go on a plan.
- `dashboard/components/answerCard.tsx`: an Answer card's options and Send answer; `dashboard/questionActions.ts`.
- `core/question-rules.ts` (pure), `core/questions.ts`, `core/question-tool.ts`, `core/answer-run.ts`; migration
  `20270207090000_questions.sql`. Tested by `npm run check:questions`.
- `/?tab=approvals` redirects to `/inbox`; the old `/approvals` and `/proposals` pages are gone (2026-12-24).

On a phone the list and the open card are each a page (`data-picked`), with the buttons pinned at the bottom.
