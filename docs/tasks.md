# The task list

Task-first onboarding (decided 2026-11-30) asks a new founder what chores to hand off, from a short list, rather than
an open interview. Each task is one plain line, what comes back, the department it lands in and the built-in agent
pack that does it. This page covers the list itself (slice 1). Installing a task (slice 2), the new `/start` (slice 3),
days of stock left (slice 4) and adding a task later (slice 5) are built on it.

## Where it lives

- `tasks/catalog.json`: the data. `departments` are the shells a task can create; `tasks` are the chores.
- `core/task-rules.ts`: pure rules. `catalogProblems` checks a catalog against the built-in agent packs,
  `taskTiles` says which connections a task reads, `fixedAgents` and `ready` help both.
- `core/tasks.ts`: the only file that reads `tasks/`. It refuses a catalog with any problem when the app loads, and
  exports `TASKS`, `DEPT_SHELLS`, `taskById`, `readyTasks` and `shellByKey`.
- `scripts/check-tasks.ts`: `npm run check:tasks`.

## A department shell

| Field | What it holds |
| --- | --- |
| `key` | Lowercase letters and underscores; unique |
| `name` | At most 40 characters |
| `about` | At most 100 characters |

Picking a task creates its department if the business doesn't have it yet: the department only, never a department
pack's whole crew. Every shell has at least one task. The list shows them in file order: Orders and stock, Store,
Marketing, Money, Growth.

## A task

| Field | What it holds |
| --- | --- |
| `id` | Lowercase letters, digits and dashes; unique |
| `title` | The chore in the founder's words, at most 60 characters; no two the same |
| `back` | What comes back, at most 120 characters. Empty only for a task coming soon with no department |
| `dept` | Its shell's key, or null for a task coming soon with no department yet |
| `pack` | A built-in agent pack's id, or null while the task is coming soon |
| `hint` | Optional: `to_ship` or `repeat_share`, a snapshot number the list may show beside it (slice 3, counts only) |

A task never grants anything. Its pack's `suggests` stay Can do toggles that start off, and `check:tasks` fails if a
task's pack has an action only an approver gives in its spec.

## What a task reads

The connections a task needs are worked out from its pack, never typed into the list (`taskTiles`):

- **needed**: the connections its pack's playbook steps use, so its first run can't go without them;
- **optional**: the rest of its tools' connections.

With only Shopify connected, five tasks can run: the orders recap, refund requests, product copy, discount codes and
business customers (the lead finder reads Shopify first; Gmail only for its drafts). A task coming soon reads nothing.

## Fixed agent ids

Three actions are open only to named agent ids in the gateway: receipts, categories and memos (`bookkeeper`, `cfo`),
Gmail drafts to leads (`wholesale_hunter`) and Klaviyo campaign drafts (`campaign_writer`). Their built-in agent packs
name the id as `agent.id`, `agentPackProblems` checks it against the gateway, and the pack installs under that id, once
per business. An uploaded or community pack can't name one. The list refuses two tasks whose packs install the same id.

## Coming soon

A task with `pack: null` shows as coming soon and can't be picked. The sell-out warning keeps its department and waits
for days of stock left (slice 4). Answering customer emails, social posts, abandoned cart follow-up and profit per
order have no department yet: no action type can do them today.

## Adding a task

1. If no built-in agent pack does it, add one (`docs/packs.md`, Adding a pack).
2. Add the task to `tasks/catalog.json` under its department, or add a shell.
3. Run `npm run check:tasks` and `npm run check:packs`. Keep the words generic: no business's name and no one trade's
   words.
