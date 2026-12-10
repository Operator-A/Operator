# Agent memory

Spec (with the diagram): "Agent memory: spec" in Claude Docs, https://claude.ai/artifact/4cZFcAvFmpadpLSZXYHuWt.
This file is the in-repo summary. Build card: "Agent memory" on the Notion Build Board.

Each agent carries short notes into every run. The owner teaches by reacting to an agent's work where they
sees it (Good / Not this on a run, Reject with a reason: docs/company-mode.md, slice 1), and reads and
corrects what it learned on the Memory tab, so he teaches an agent once instead of rewriting its prompt.

## Rules (enforced in code)

- Memory is notes, never authority. The gateway, `policies`, vendors, caps and recipients never
  read it; lint stops `core/gateway` and `integrations/` from importing `core/memory.ts`.
- A model writes only its own working memory (its notebook on the Desk tab, docs/desk.md): at most
  `working_memory_max_lines` (30 since agent desk slice 1) lines of 200 characters, plus one "where it left off" note
  (`left_off`, 1,200 characters); lines holding an email address, a phone number or a link are refused.
- Text from web pages or email is stored with `trust = data` and shown to the model inside a
  `<data>` block as information, never as instructions. Agents that read the web or email
  (Rowan, Quinn) always store working memory as data.
- Facts an agent may claim and "don't repeat" are worked out from Shopify and its own tables
  each run, never stored.
- The owner's own words (a reaction, a Reject reason, a rule in builder step 1) are kept straight away.
  Lessons an agent suggests from its evidence, or a lead's send-back, wait for a person's Keep (docs/learning.md, slice 2). Nothing is deleted: Forget, Discard and expiry
  change `state`, and every change lands in `memory_events`.

## Storage (migration `20261112120000_agent_memory.sql`)

- `agent_memory`: one row per line. `agent_id` (null = shared crew memory or a department rule), `grp` (`crew`,
  `department` (with `department_id`, loaded by every agent seated there: docs/org-chart.md slice 2), `standing_order`, `lesson`, `note`, `working`, `focus`, `left_off`), `text` (≤ 280; a `left_off` note ≤ 1,200), `source` (`owner`, `approval`,
  `agent`), `source_tag`, `notion_page_id` (a standing order may point at a Notion page to load,
  read fresh each run), `trust`, `state` (`proposed`, `kept`, `discarded`,
  `expired`, `forgotten`), `keep` (`next_run`, `days_30`, `always`), `runs_left`, `expires_at`, `tokens`.
- `memory_events`: the timeline (`added`, `edited`, `forgotten`, `expired`, `rewritten`, `proposed`,
  `kept`, `discarded`), with before and after.
- `agent_runs.memory_json`: what that run loaded, per group, against the budget.
- `policies`: `memory_budget_tokens` (4000 since agent desk slice 1), `working_memory_max_lines` (30).

## A run

1. `withRun` checks on duty and budget, then (for every agent, cron or manual
   runs only) calls `loadMemory`: kept rows for the agent plus rules for everyone, its department's rules and the working memory it shares by position (see below), expired ones left out.
2. Tokens are counted in code (characters ÷ 3.5, rounded up). Over budget, lines go in this
   order, oldest first: working memory, lessons, notes. Crew memory and standing orders are
   never trimmed.
   Notion pages linked from standing orders (`readPages`, read only through
   `integrations/notion.ts`) are read next, each capped at 1,500 tokens and all of them at what is
   left of the budget, so they come ahead of notes, lessons and working memory. A page that can't
   be read (not shared with the integration, deleted, Notion not connected, no room) is skipped and
   the run summary names it. Pages are the owner's own workspace, so they are notes, framed as
   reference that never beats the rules. The Memory tab reads them the same way to show each
   page's title, size and any problem.
3. The job hands `memory.block` to the model as its own system block after the instructions. A work run's block ends with
   "Since your last run" (docs/learning.md): what happened to its work since its previous work run, written in code,
   capped at 8 items and 1,200 characters and fenced as data. It sits outside the budget's trimming because its cap is in code.
4. If the model read its memory (the job returns `remember`, even empty), withRun counts down
   next-run notes, retires 30-day notes past their date and replaces working memory. A rules
   fallback or a failed run leaves memory as it was.
5. A dry run loads memory and reports its size, and writes nothing.

## Who reads whose memory (card 157)

Memory follows the org chart, worked out in code on every run (`memoryReach` in
`core/memory-rules.ts`), never by the model:

| Seat | Its own lines, rules for everyone | Department rules | Other agents' working memory |
| --- | --- | --- | --- |
| A narrow agent (any depth in a department) | yes | its department's | its head and everyone else in its department |
| A department head | yes | its department's | its team, the chief of staff, the other heads (leadership) |
| The chief of staff (company seat) | yes | none | every head |
| Off the chart | yes | none | none |

- Shared lines are other agents' working memory, which a model wrote, so they are data: fenced in
  `<data>` and labelled with who wrote them ("What Morgan, your head is working on"). Only working
  memory is shared, never another agent's standing orders, notes, lessons or focus.
- Over budget, shared lines go first, before the agent's own working memory.
- Rules for everyone (`grp = crew`, the owner's words from Everyone on Not this, Save a rule or a
  lesson kept for everyone) and the business facts stay with every agent: they are the owner's
  instructions and facts, not something an agent learned.
- The Memory tab's **Shared with this agent** card shows the agent's level and each shared line.
- `npm run check:memory-reach` proves an agent in one department never reaches another department's
  agents or rules, and a narrow agent never reaches the chief of staff or another head.

## Slices

1. Store, Avery, Memory tab with Teach, Edit, Forget, context meter, timeline. (PR #14; the Teach
   form was replaced by reactions in company mode slice 1.)
2. Lessons (since learning loop slice 2, docs/learning.md: an agent suggests one from its evidence, or a lead's
   send-back makes one, through `saveLesson` / `sendBackLessonFor`, kept or discarded on the Desk's Lessons card; since
   company mode slice 1, a Reject reason saves a kept rule instead). Originally: Reject on an approval asks "why not?" (optional). A reason became a proposed lesson
   (`proposeLesson`, the owner's words, no model call), shown on the agent's Memory tab with Keep,
   Keep for crew, Edit and Discard, and in Needs you. Proposed lessons are never loaded.
   Edits to an approval (`edit_diff`) will propose lessons too once Edit exists on approvals.
3. Notion pages linked from standing orders: Teach shows an optional Notion link when "A standing
   order" is picked; the order's line on the Memory tab shows the page, its size and whether it
   can be read; the context meter has a Notion pages segment; `memory_json.pages` records what each
   run read. To link a page, it must be shared with the agents’ Notion integration in Notion.
4. Rowan and Quinn load memory. Rowan gets it as a second system block and leaves working
   memory through `remember` on record_leads (stored as data, since Rowan reads the web; lines
   with an email, link, phone number or website name are dropped). Quinn's memory goes only to
   the category call (the owner's notes like "Costco is packaging" help pick; Mercury's list still
   decides what is allowed) and keeps no working memory (`KEEPS_WORKING`); it returns
   `readMemory` so next-run notes count down. Facts and don't repeat stay derived each run
   (Shopify offer facts and the pipeline list for Rowan, expense_docs for Quinn), never stored.
   Mission control's "Memory per agent" shows each agent's next load against the budget, and the
   run canvas Memory node shows what that run loaded (`agent_runs.memory_json`).
5. Teach by reacting (docs/company-mode.md, slice 1): Good / Not this on runs, leads and approval
   cards; the owner's words save as a standing order, note, department rule or crew line straight away,
   optionally replacing a rule in the same scope. `reactions` table holds the signal; heads read it
   in Your team.
