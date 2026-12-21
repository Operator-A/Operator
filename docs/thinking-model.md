# The thinking model

Decided 2026-12-21. Approved mockup: https://claude.ai/artifact/XWFgK8xPsGMprsM7Hp2D2k

A business picks one **thinking model** and one **effort** for the thinking OPERATOR does itself. It is not tied to
Claude: any listed model (`integrations/models.ts`) whose maker has a working key on Connections can be picked.

| Effort   | Sent to the model | Meant for                          |
|----------|-------------------|------------------------------------|
| Quick    | low               | Answers straight away              |
| Balanced | medium            | Thinks a little first (the start)  |
| Deep     | high              | Thinks longest; slower, costs more |

## What uses it

- **The job chat** (New job, Talk to OPERATOR): every reply, at the setting's effort, inside `JOB_CHAT_CAPS`.
- **Ask about this run**: every answer, at low effort, inside `FEED_TALK_CAPS` (2¢).
- **The job coordinator**: when the job names no coordinator model of its own, inside `COORD_CAPS`.
- **The Handbook interview**: when the owner picked a model; the Sonnet-class floor and the 25¢ cap still hold.
- **New model steps** in the editor and steps the job chat writes start on it. A step that names its own model keeps it.

With no pick, OPERATOR uses its own order (`DRAFT_MODELS`, then the other ready models), as before.

## Rules

- Only the owner changes it (`asRole("owner")`), and the change is logged on Audit. It applies from the next reply.
- A pick never raises a cap. When a use's cap can't fit the pick, that use takes the cheapest ready model of the same
  maker that fits (else the cheapest that fits) and says so under the answer (`capPick`).
- It grants nothing: no tool, level, step or budget changes because of it.
- Cost per reply shown beside each model is worked out in code from the price list (`replyCents`).
- Kept as one `policies` row, key `thinking` (`core/thinking.ts`, through `db()`); the rules are pure in
  `core/thinking-rules.ts`. The gateway and integrations never read it.

## Where you change it

One sheet for the whole frame (`dashboard/components/thinking.tsx`, `ThinkingRoot` in the room layout, read in the
frame's one round by `dashboard/thinking.ts`):

- **Phone:** on the Overview, New job and a job's page, the top pill's second line is the model and effort
  ("✦ Sonnet 5.5 · Balanced"); a tap opens the sheet from the bottom (swipe down or tap the dim to close). Other pages
  keep tap-to-top (`thinkingPill` in `dashboard/thinking-view.ts`).
- **Wide screens:** the Overview's "Thinking" chip, and the chip under the job chat box (with a reply's cost), open it as
  a popover by the chip.
- **Under an answer** to Ask about this run: "Answered by X · Quick · change" (and the model it fell back from, if any).

The sheet shows Quick / Balanced / Deep, the cost of a typical reply, and every listed model grouped by maker; a maker
with no key shows Add key and its models can't be picked. Members who aren't owners see it read-only. A pick shows at
once (`useOptimistic`) and the server's save (`thinkingSet` in `dashboard/thinkingActions.ts`) refreshes the frame.

Tested by `npm run check:thinking`.
