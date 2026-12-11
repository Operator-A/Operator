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

**Not built yet.** A per-tool undo window (one window for the business today), and an Undo button for an action
already applied.
