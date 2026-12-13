# The task list

> **Removed (jobs slice 2, part 3d, decided 2026-12-13).** The task list, Pick your tasks, installing a task and the
> built-in agent packs behind it are deleted; setup now ends on Your first job (`docs/setup.md`, `docs/job-maps.md`).
> What follows is history.

Task-first onboarding (decided 2026-11-30) asks a new founder what chores to hand off, from a short list, rather than
an open interview. Each task is one plain line, what comes back, the department it lands in and the built-in agent
pack that does it. This page covers the list (slice 1), installing a task (slice 2) and adding one later (slice 5). The new
`/start` (slice 3, `docs/setup.md`) is built on them, and the sell-out warning runs on days of stock left (slice 4,
`docs/stock.md`).

## Where it lives

- `tasks/catalog.json`: the data. `departments` are the shells a task can create; `tasks` are the chores.
- `core/task-rules.ts`: pure rules. `catalogProblems` checks a catalog against the built-in agent packs,
  `taskTiles` says which connections a task reads, `fixedAgents` and `ready` help both.
- `core/tasks.ts`: the only file that reads `tasks/`. It refuses a catalog with any problem when the app loads, and
  exports `TASKS`, `DEPT_SHELLS`, `taskById`, `readyTasks` and `shellByKey`.
- `core/task-install-rules.ts`: `taskPlan`, where a picked task's agent goes (below).
- `scripts/check-tasks.ts` and `scripts/check-task-install.ts`: `npm run check:tasks`, `npm run check:task-install`.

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

With only Shopify connected, six tasks can run: the orders recap, the sell-out warning, refund requests, product copy, discount codes and
business customers (the lead finder reads Shopify first; Gmail only for its drafts). A task coming soon reads nothing.

## Fixed agent ids

Three actions are open only to named agent ids in the gateway: receipts, categories and memos (`bookkeeper`, `cfo`),
Gmail drafts to leads (`wholesale_hunter`) and Klaviyo campaign drafts (`campaign_writer`). Their built-in agent packs
name the id as `agent.id`, `agentPackProblems` checks it against the gateway, and the pack installs under that id, once
per business. An uploaded or community pack can't name one. The list refuses two tasks whose packs install the same id.

## Installing a task

`pickTask` (`dashboard/packActions.ts`, the owner only, audited as `install_task`) calls `installTask`
(`core/pack-install.ts`), which follows the plan `taskPlan` works out (`core/task-install-rules.ts`):

1. **The department.** If the business has a department with the shell's key or name, the task uses it. If not, a new
   one is made from the shell, with an open head seat: the department only, never a department pack's crew.
2. **The seat.** An open seat in that department whose title or line fits the pack (`seatFits`) is filled; a head
   seat never is (a head is offered once a department has two agents). Otherwise a new seat goes under the head,
   titled from the pack's seat, its line what comes back.
3. **The agent.** It goes in as any agent pack does (`seatPlan`): off duty, its playbook proposed, its schedule a
   chain that starts off, no action granted. A pack with a fixed agent id installs under that id.

It's all or nothing: a failed write takes back the agent's rows, then the seats and department it made. It's
refused, with a reason, for a task coming soon, a task whose pack this business already has an agent from
(`agents.pack`), a fixed id that's taken, or a chart with no room (`MAX_DEPARTMENTS`, `MAX_SEATS`).

## Coming soon

A task with `pack: null` shows as coming soon and can't be picked. Answering customer emails, social posts, abandoned
cart follow-up and profit per order have no department yet: no action type can do them today.

## Adding a task later

Decided 2026-11-30 (slice 5). After setup, the owner adds chores from the same list:

- **Where.** **Tasks** is a filter on the Packs page (`/packs?kind=task`), beside Departments and Agents. The Company
  page's **Add a task** (on the Overview and the Departments tab) opens it, and so does the first-run card when the
  founder has no pick to run.
- **The list** (`taskShelf`, `core/add-task-rules.ts`; read by `dashboard/taskShelf.ts` in the page's one round): the
  same departments, rows and order as Pick your tasks (`taskList`), with no pre-checks. Each card has a Uses row with each connection's mark (`docs/connection-marks.md`) and says **Works now**,
  **Needs** a tool (it can still be added; it waits until that's connected), **Added** or **Coming soon**. A task is
  added when an agent here came from its pack (`agents.pack`) or holds the fixed id its pack installs under, the two
  cases `installTask` refuses; its card opens that agent. Search matches the title, the line and the department.
- **Add** (`pickTask`, the owner only, audited as `install_task`) installs it through `installTask` and opens the new
  agent's sheet in its department, where its playbook waits for approval.
- **Ask for it** on a task coming soon (`askTask`, the owner only, audited as `ask_task`) puts it on the build list
  through `askFor`, as on `/start`.

## Adding a task to the list

1. If no built-in agent pack does it, add one (`docs/packs.md`, Adding a pack).
2. Add the task to `tasks/catalog.json` under its department, or add a shell.
3. Run `npm run check:tasks` and `npm run check:packs`. Keep the words generic: no business's name and no one trade's
   words.
