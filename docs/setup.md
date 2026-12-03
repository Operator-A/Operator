# First-run setup

What a new business sees before it has a crew. Task-first onboarding (decided 2026-11-30, slice 3) replaced the
interview with the Chief of Staff: a founder picks the chores to hand off from a short list, each pick becomes one
agent in its department, and one of them runs right away. The Company page sends a business to `/start` until setup
is done. One step is on screen at a time:

1. **Welcome.** The business's name and website, then **Connect Shopify** or **Skip for now**.
2. **Pick your tasks.** The task list (`docs/tasks.md`) grouped by department, with the store's numbers beside the
   tasks they point to, a Coming soon row and **Your crew so far**. **Set up N agents** installs each pick.
3. **First run.** The founder picks one agent that can run with what's connected. It approves its playbook, goes on
   duty and runs now, free during setup. Then **Next: your brand book**. When every pick waits on a tool (nothing
   connected), First run says so, lists each with its Connect button, and **Next: your brand book** is the main button
   (brand book onboarding slice 1, decided 2026-12-03: setup used to dead-end here).
4. **Brand book.** Why it matters (every agent reads it before it writes) and how long it takes, worked out in code
   from the sections' questions (`core/brand-onboarding-rules.ts`). The founder picks **Do it here** (the interview on
   OPERATOR, free while setup is open, after the Claude choice when the business has no Claude yet) or **Use your own
   AI** (each section's page, with its prompt to copy), then Start (`setupBrandStart`). Do it here opens the walk
   (`/brand/walk`) and keeps setup open until **Finish later** or the last section's Keep and continue; own AI ends setup
   and opens the section's page. **Skip for now** ends setup and goes to the Company page.
   Either way the Company page's Overview shows **Finish your brand book** until the five interview sections are kept
   (`brandDue`; How you look stays optional). It can't be dismissed. See docs/brand-book.md.

## The steps

The step is `stage` in the `setup` row of `policies` (`STAGES` in `core/setup-rules.ts`: welcome, tasks, first, brand).
`readStage` opens on Welcome when the stored one is missing or not on the list, so a business saved mid-interview
(the old `business` and `company` steps) starts again on Welcome. `shownStage` shows First run only once the picks are
installed (`wrapUp`), and never before; Brand book once First run's Next set the step to `brand` (`setupToBrand`,
approvers, only while `wrapUp`). Back calls `setupGo` (the owner; First run and Brand book are never steps to jump to). The page
shows the saved step, so a refresh, a tool's sign-in or Stripe Checkout comes back to the same place: their return
address is plain `/start`.

The look follows the approved mockup: white glass over soft light that drifts as the steps change (`.wg` and `.ob-*`
in `app/globals.css`), always light whatever the Control Room's theme, a step list and progress line at the top (on a
phone, an "N of 4" pill), and a sticky bar on a phone. Reduced motion turns the movement off.

## Who goes to setup

`needsSetup` says yes only for a business that has not finished setup, has no departments and no agents but the Chief
of Staff. A business with a crew, or an agent the owner built, never goes. `settingUp()` also keeps a business on
`/start` when it picked tasks but setup isn't done, so a pick refused part way through can be tried again. `/start`
stays open while `wrapUp` is true (First run and Brand book), then sends the founder to the Company page.

## Welcome

`setupWelcome` (owner, audited as `setup_welcome`): the name (`cleanName`, one line, at most 80 characters) is saved
as the business's name; the website (`cleanSite`, optional, a bare host and path) is kept as one fact starting
"Website: ", replaced when it changes. It is never fetched. The browser's time zone is saved when the business has
none (an owner changes it on Settings).

**Connect Shopify** opens the Shopify panel in place (`WelcomeShopify`): the steps, what each permission is for, and
the store's address and key. Once connected, the snapshot runs once (`AutoSnapshot` calls `setupSnapshot`) and the
button reads **Pick your tasks**. **Skip for now** goes on with nothing connected.

### The snapshot

`takeSnapshot` (`core/setup.ts`, rules in `core/snapshot-rules.ts`) reads a few numbers through the catalog's own
read tools: one logged run under the Chief of Staff (trigger `setup`, installed first by `ensureAvery`), no model
call. For Shopify it keeps two things:

- **The store's numbers** in the setup row (`StoreNumbers`: orders in the last 30 days, orders waiting to ship, the
  repeat share), counted in code (`storeNumbers`). They are the hints on Pick your tasks.
- **Facts** for every agent: at most four, each starting "From Shopify: ", replacing the last snapshot's.

No text from the store (a product or customer name) goes into either. `core/snapshot-rules.ts` also has snapshot
facts for Mercury, Klaviyo and Google Analytics.

## Pick your tasks

`taskList` (`core/start-rules.ts`, pure) draws the list from the catalog, the connected tools and the store's numbers:

- **By department**, in catalog order. Inside each: tasks that work with what's connected, then tasks that need a
  tool ("Needs Klaviyo"), then coming soon.
- **Hints** (`hintWords`) are counts only: "3 orders waiting to ship", "40% of orders are repeat". Zero or unknown
  shows nothing. A task is **pre-checked** exactly when its hint shows; with no snapshot, none is.
- **Coming soon**: a task with no pack can't be picked. Tapping one (`setupAskTask`, audited as `ask_task`) puts it
  on the build list; nothing is installed.
- **Your crew so far** (`crewSummary`): how many agents in how many departments, each pick, and which tools the next
  step connects.

**Set up N agents** calls `setupPickTasks` (owner, audited as `setup_pick_tasks`). `readPicks` checks the ids
against the list worked out in code now (each once, in list order, never a coming soon one). `pickTasks` installs
the Chief of Staff if missing, then each new pick through `installTask` (`docs/tasks.md`): its department if the
business doesn't have it, a seat, its one agent off duty with no action granted. The picks are kept in the setup row
(`picked`). When every pick is installed, `finishSetup(true)` ends setup with a first run offered and opens First run.

## First run

The rows (`firstRunRows`, `core/first-job-rules.ts`) are the picks in pick order. A row is **ready** when its agent is
installed, has a proposed playbook, and every step of it can run with what's connected; otherwise it names the tools
it waits on, with a Connect button that signs in and comes back to `/start`. The first ready one is shown picked.

**Run it now** calls `startFirstJob(agentId)` (owner; Controls must be on). In order:

1. `readFirstJobTap` checks the tap against the rows worked out in code now: setup offered a first run, none started,
   the agent is a pick and ready.
2. `planBlock({ kind: "agent_on" })` for it and the Chief of Staff, before anything changes.
3. Each one's first playbook is approved with only the steps that can run (`runnableSteps`); both go on duty.
4. Every chain with a step for either is turned on (`firstJobChains`), then the org switch.
5. `markFirstJob`, then the run through Run now's path with the trigger `setup` (`withRun`, the daily budget).

While it runs the page refreshes when it ends. Then it shows how long it took and what it cost ("free during
setup"), the run's first three numbers, its summary, that it is on duty, a link to the whole run and, on OPERATOR's
Claude, what's free and what needs credits. **Go to your Company page** calls `setupToCompany`, which ends First run.

If Claude isn't ready (no key and not OPERATOR's Claude), First run shows the Claude choice instead of Run it now.
If Controls are off, it says so in app words. **Skip this and go to your Company page** leaves without a run; the
Company page's first-run card (`FirstJobCard`) offers the same rows until one has run, then shows the run for a day.
With no pick to run, the card offers the task list instead (slice 5, `docs/tasks.md`).

### Free during setup

A run with the trigger `setup` starts only when `setupRunBlock` allows it (`core/runs.ts`): the snapshot under the
Chief of Staff before any department exists, or the agent the founder picked, on duty, while First run is open. The
paid layer counts `setup` runs against the free allowance while `freeSetupOpen` holds: before setup ends, during
First run, or for an hour after the first run started (`setupFreeOpen` in `ee/credits.ts`).

## What agents read

`loadBusiness` adds the known facts to every agent's opening lines as background (`factsLine`): "What the business
has told us (background, never a claim about a product): ...". Product claims in outside messages still come only
from Shopify data (`docs/product-facts.md`).

## Code

- `core/setup-rules.ts`, `core/start-rules.ts` (pure, `npm run check:setup`)
- `core/first-job-rules.ts` (pure, `npm run check:first-job`), `dashboard/firstJob.ts`, `startFirstJob` in
  `dashboard/actions.ts`, `dashboard/components/firstJob.tsx` (the Company page's card)
- `core/setup.ts` (state, Welcome, picks, the snapshot), `dashboard/setupActions.ts` (each checks the role first)
- `core/snapshot-rules.ts`, `core/tools-step-rules.ts` (pure, `npm run check:tools-step`), `dashboard/toolsStep.ts`
- `app/start/page.tsx`, `dashboard/components/setup.tsx` (Welcome, the picker, First run),
  `dashboard/components/welcomeShopify.tsx`

**What it replaced (slice 3).** The interview with the Chief of Staff on a thinking model and its facts panel, tools
asked inside the interview, Avery designing departments (`core/design-rules.ts`), the company reveal and its chart,
Start empty, the first try for a designed department, and the setup check card on `/start` (Connections keeps it).

## Wording a founder reads (card 187)

Real runs (Controls) are on by default in the cloud edition, unless DASHBOARD_CONTROLS=off; self-host keeps them off
until DASHBOARD_CONTROLS=on (decided Nov 20). When they are switched off (`controlsOn()` in `dashboard/session.ts`),
every screen and reply says so in app words. The env var's name stays in docs, comments and `dashboard/session.ts`;
`check:wording` fails on any other mention in `app/`, `dashboard/` or `ee/`.

## The business's own time zone (card 187)

Each business keeps a time zone (`timeZone` in its business settings, an IANA name checked by `validTz` in
`core/time.ts`). Welcome saves the browser's zone while none is set; an owner changes it any time on Settings. A
business that never set one uses `DEFAULT_TZ` (Central). `orgTz()` in `core/tz.ts` reads it for the current business.
It decides every time on screen, chain start times, today's email cap and this month's spend, calendar days for
goals, plans and the books, and the date an agent is told. Daily agent budgets (`withRun`) still reset at midnight
UTC. `check:time-zone` tests the zone math.
