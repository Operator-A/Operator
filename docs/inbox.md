# The Inbox

One page for everything that waits on a person, from every department (inbox slice 1, decided 2026-12-09). The
Company page is called **Today** and shows the first three Inbox cards on top; the bell opens the Inbox.

## What lands there

| Kind | Cards | Red count |
|---|---|---|
| **Approve** | approval cards (`approvals` pending), hand-off plans waiting for Go (`asks` waiting_ok), chains at a Wait for my OK step (`chain_oks`), proposals (`proposals` pending) | yes |
| **Answer** | questions an agent asked you (slice 2, `ask_owner`) | yes |
| **FYI** | drafts still with their lead, OPERATOR suggests Allow, actions going out on Allow in their undo window, approved changes not applied yet, failed or stuck runs, budgets reached, jobs, lessons, receipt photos, chain drafts, handbook edits to keep | no |

"Connect a tool" is setup, not an FYI: it stays on Connections.

The red number (the menu's Inbox, the bell's pip, Today's pill, the chief of staff's page) is everything to Approve
or Answer, counted from the floor's counts (`redOfFloor`), so no page reads more for it.

## Approve all like this

Pending approval cards from **one agent** with **one kind of action** fold into one row, at most `MAX_FOLD` (20).
Kinds OPERATOR never suggests Allow for never fold (`NEVER_FOLD`, read from the gateway's `TOOLS`): first emails,
stock counts, shipping, discount codes and refunds each need their own look. Approve all asks for a confirm that
lists each card; `approveLike` reads the cards again, refuses unless they are still pending and alike
(`likeIds`), then decides each exactly as approving it alone does, so the gateway checks each again right before it
is written. Open one by one unfolds the group.

## Expiry

An approval card expires `approval_expiry_hours` (start 72) after it was made (`expireStale`); a plan after a day;
a chain OK at its own due time. Every card shows when, worked out in code (`whenLine`).

## Where it lives

- `dashboard/inbox-rules.ts` (pure): kinds, folding, order (Approve, Answer, FYI, soonest first), counts, filters,
  the address (`/inbox?show=&dept=&open=`), expiry words, Today's strip, `likeIds`. Tested by `npm run check:inbox`.
- `dashboard/inbox.ts`: the one parallel read round (`loadInbox`).
- `dashboard/components/inbox.tsx`: the list and the open card; every decision is the source's own action
  (`approve`, `reject`, `goPlan`, `decideChainOk`, the proposal's page, `acceptPromotion`, `cancelAction`,
  `applyWaiting`, `retryAction`). History and levels is folded under the list (`/inbox#history`).
- `dashboard/components/inboxStrip.tsx`: Today's strip, with Approve on one approval card and Go on a plan.
- `/approvals`, `/proposals` and `/?tab=approvals` redirect to `/inbox`.

On a phone the list and the open card are each a page (`data-picked`), with the buttons pinned at the bottom.
