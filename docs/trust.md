# What agents may do: Off, Ask me, Allow

Decided 2026-12-05: the owner, not OPERATOR, decides what each agent may do with each tool. On a connection's Tools
tab (`/connections/<id>`, `dashboard/components/connectionUse.tsx`) and on the agent page's Can do, the owner picks,
per agent and per tool:

| Pick | What happens | Stored as |
| --- | --- | --- |
| Off | The agent doesn't hold the tool: its live version leaves out the catalog tools behind it. | not in `spec.tools` |
| Ask me | An approval card every time. Nothing goes out until an approver taps Approve. A newly given write tool starts here. | `trust_levels.level = draft` (or no row) |
| Allow | The action waits `undo_window_minutes` (Settings › Limits, start 10, can be 0), shown on Approvals under "Going out on Allow", where anyone who approves can cancel it. Then the scheduler (`/api/dispatch`, every 15 minutes) applies it. With a 0-minute window it applies on the next round. | `level = act_undo` (an older `act` row also reads as Allow, with no window) |

Read-only tools are Off or Allow. Reports are given on the agent page (Saves its result to).

**Who changes it.** Only owners (`setRowUse`, `setAgentToolUse` in `dashboard/actions.ts`, `asRole("owner")`), logged on
Audit as `set_tool_use`. The pick changes the live version at once (no draft or try: it changes what the agent may use,
not what it is told), and an open draft gets the same change. A pick that lets an agent do more (gives it an action, or
moves a write tool to Allow) needs `DASHBOARD_CONTROLS=on` and a confirm; Off and Ask me never do. The plan is worked out
in code (`core/tool-use-rules.ts` `planUse`, `npm run check:tool-use`). A write tool that code lets only some agents
hold (`agents` on its catalog entry) can't be given to another. A store action still needs Shopify's scope first.

**The safety floor holds at every level.** Every pick goes through the same gateway: the allow-list, caps and refusals
run when the action is proposed, and the live re-checks run again right before the write, inside `withRun` (so only
while the agent is on duty) and only with `DASHBOARD_CONTROLS=on`. Money stays inside its caps and vendors; emails stay
inside the daily cap and never reach someone who unsubscribed or replied stop (Gmail send checks Gmail for a stop
reply right before each email, and code adds a stop line under it); a web form (`browser.submit`, `docs/browser.md`) goes
only on a site the owner marked Can send forms, never with a card, payment, password or terms field, at most
`max_browser_forms_per_day` (start 10) a day, and only after a fresh browser finds every field and the button unchanged;
untrusted text never picks a recipient, URL, product or category; numbers are computed in code.

**OPERATOR's suggestion.** Counted in code (`core/trust-rules.ts`) from the record since the level last changed: at Ask
me, decided approvals (approved unedited is clean; edited or rejected is not; expired and sent back don't count); at
Allow with undo, scheduled actions (applied is clean, cancelled is not). With at least 30 decided, 28 of the last 30
clean and no "wrong" or "against the rules" among them, a "Switch to Allow?" card appears on Approvals. Only the
owner's tap moves the level (`acceptOffer`, which checks the record again). "Not yet" suggests it again after 10 more
decisions. For kinds marked `suggestsAllow: false` in `core/gateway/policy.ts` (first emails to leads, Gmail sends, stock counts,
shipping, discount codes, refunds, web forms) OPERATOR never suggests Allow; the owner may still set it.

**Back to Ask me, at once.** A cap breach (`onBreach`) or a breaker, the owner's Off or Ask me, or anyone who approves
pressing "Back to Ask me" on Approvals (a safety stop). Anything still in its undo window for that agent and tool is
cancelled. A rejection marked "It got this wrong" or "Against the rules" no longer moves the level (decided
2026-12-05); it holds back the suggestion.

**Data.** `trust_levels` (migration `20261225090000_trust_levels.sql`): one row per agent and write tool that has ever
moved, with the open suggestion card. No row means Ask me. Holding the tool is the agent's live version
(`agent_defs.spec.tools`). `agent_actions` has `scheduled` and `cancelled`, `execute_after`, `level` and `cancel_kind`;
`approvals` has `reject_kind`. No new table: the spec's `tool_permissions` table was folded into these two.

**Stages** (`docs/lifecycle.md`, decided 2026-12-07): while an agent is a new hire or in training, Allow can't be
picked for its writes (`planUse`, with `setLevel` and `acceptOffer` as backstops); the owner's Let it run on its own
or Skip training opens it. A cap breach also sends an agent on its own back to training, with every Allow back to Ask me.

**Edit on the card** (approval cards slice 1, decided 2026-12-11). An approver may change a draft's words on its card
and approve it in one tap ("Approve with my edits", `approveEdited` in `dashboard/editActions.ts`). Only the text fields
`EDITABLE` lists per kind can change (`core/edit-rules.ts`: subject, preview text and body of an email or campaign, a
note, a memo, a hold's title, Shopify tags and product copy); who it goes to, the list, the target, amounts, stock,
refunds, discounts, shipping, ad pauses, categories and web forms never can (`NEVER_EDITABLE`, `check:edits`). The
gateway (`editAndApprove`) applies the edit, runs the kind's own propose-time checks again on the new words, sets the
card to `edited` with what changed in `approvals.edit_diff` (each field before and after, cut at 2,000 characters), and
then every fresh check runs right before the write as for any approval. An edited approval is not clean, so it never
counts toward the 28 of 30 for Allow. Optional words under Teach <agent> save straight away as a rule in the approver's
own words, like Not this, for the agent, its department or everyone. The edit reaches the agent's next "Since your last
run" as one line (`editSummary`), as data.

**Send back for a revision** (approval cards slice 2, decided 2026-12-11). On a card whose kind has words a person may
edit (not a bookkeeping change), an approver may tap **Send back** with one line for the agent (at most 500 characters).
The gateway (`sendBackForRevision`) closes the card as `sent_back` with the note on `approvals.owner_note` and nothing is
written; it counts as not clean for Allow (`core/trust.ts`; a lead's send-back still doesn't count). A `revise` job
(`core/revise.ts`) runs the agent that wrote it once through `withRun` (trigger `revise`): one model turn, no tools, at most
$0.50, told its own draft as data, the note and earlier notes on the draft. Code applies only the words `EDITABLE` lists
(`applyEdits`), so who it goes to, the list, the target and amounts stay exactly as they were, and proposes it through the
gateway as a new card (always a card, whatever the level, with no lead check first) that links the one it revises
(`approvals.revises`, `revision`). The card shows **Revision n of 3**, your note and **What changed** (a word diff worked out
in code, `core/revise-rules.ts`). Caps in code (`REVISE_CAPS`): 3 revisions per draft, 20 send-backs a day per business,
$0.50 a revision. A draft from a project charges its revision to the project's budget (and stops when it is spent) and notes
it on the project log.

**The lesson on the card.** The revise run may also suggest one lesson drawn from the note; it rests on the sent-back card
and shows on the new card with **Keep for <agent>** (the agent's own Keep, an approver's) and **Not quite** (discards it).
After an edit, a `learn` job runs the agent once (trigger `learn`, at most $0.05) on the before and after; its lesson waits
on the agent's Desk. Both go through `LESSON_CAPS` and load only after a person keeps them.

**Talk to the agent** (approval cards slice 3, decided 2026-12-11). Where a card offers Send back, it also offers **Talk to
<agent>**: a short thread under the card (full screen on a phone) with the agent that wrote the draft, loaded only when it
opens. Each message is one run of that agent through `withRun` (trigger `chat`, `core/talk.ts` through the shared
`core/agent-chat.ts`, which a department head's chat also uses), told its draft as data and the talk so far, with its own
read and calculate tools only: no write, report or chat tools, so it can't send, draft, save or change anything. Caps in
code (`TALK_CAPS` in `core/talk-rules.ts`): 10 messages from people per card, $0.25 a message (less when the draft's project
has less left; the project is charged), 6 tool steps. Both sides are kept in `approval_talk`; the agent's replies show as
its words. An agent that runs in Claude can't talk here. **Revise with this** sends the card back (the same path as Send
back) with the approver's own lines from the talk as the note, and the revision run reads the whole talk as data. Nothing
said in a talk approves, sends or changes the draft, or picks a recipient, URL, product or category.

**Not built yet.** A per-tool undo window (one window for the business today), and an Undo button for an action
already applied.
