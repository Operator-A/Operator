# First-run setup

What a new business sees before it has a crew. Task-first onboarding (decided 2026-11-30, slice 3) replaced the
interview with the Chief of Staff; tools-first onboarding (decided 2026-12-06, slice 1) put the tools a founder already
uses and the brand book before the task list, so both can build on them, and (slice 2) the founder's own AI connected
to OPERATOR in between. The Company page sends a business to `/start`
until setup is done. One step is on screen at a time:

1. **Your tools.** "Which of these do you use?" The business's name and website, then every tool that is built
   (`TOOL_TILES`), each with its mark. The founder ticks the ones they use; a ticked tool shows its Connect. Next (or
   **I'll connect my tools later**) saves and goes on.
2. **Your AI.** OPERATOR's MCP server added to Claude or ChatGPT, click by click, with a status that turns to Connected
   by itself (see Your AI below). Next or **Skip for now** goes on.
3. **Your handbook** (Brand book until handbook slice 1). Why first: the handbook gives OPERATOR a real understanding of the business and every agent more
   context, so do it before picking tasks. About how long it takes, worked out in code from the sections' questions
   (`core/brand-onboarding-rules.ts`), and what it covers. The founder picks **Do it here** (the interview on
   OPERATOR, free while setup is open, after the Claude choice when the business has no Claude yet) or, for an owner
   whose AI is connected, **In Claude** (one prompt; their AI saves each section as a draft), otherwise **Use your own
   AI** (the whole-section prompt to copy, and a box to paste the answer back), then Start (`setupBrandStart`), which
   opens the walk (`/handbook/walk`: About us first, then the Voice sections) for that way. **Skip for now**, the walk's **Finish later** and the last section's
   Keep and continue all call `setupBrandDone`, which goes on to Pick your tasks.
   Either way the Company page's Overview shows **Finish your handbook** until About us and the five Voice interview sections are kept
   (`brandDue`; How you look stays optional). It can't be dismissed. See docs/handbook.md.
4. **Pick your tasks.** The tasks that use the founder's connected tools, pre-checked, then the rest folded under More
   tasks with a Connect chip each (`docs/tasks.md`), a Coming soon row and **Your crew so far**. **Set up N agents** installs each pick.
5. **First run.** The founder picks one agent that can run with what's connected. It approves its playbook, goes on
   duty and runs now, free during setup. Then **Go to your Company page**. When every pick waits on a tool, First run
   says so, lists each with its Connect button, and **Go to your Company page** is the main button.

## The steps

The step is `stage` in the `setup` row of `policies` (`STAGES` in `core/setup-rules.ts`: tools, ai, brand, tasks, first).
`readStage` opens on Your tools when the stored one is missing or not on the list, so a business saved on the old
Welcome or mid-interview (the old `business` and `company` steps) starts again on Your tools. `shownStage` shows First
run only once the picks are installed (`wrapUp`), and never before. Back calls `setupGo` (the owner; First run is never
a step to jump to; Your tools' Next, Your AI's Next and Back to the Brand book install the Chief of Staff first,
`ensureAvery`, so someone holds the company seat to interview the founder). The page shows the saved step, so a refresh, a tool's sign-in or Stripe Checkout comes
back to the same place: their return address is plain `/start`.

The look follows the approved mockups: white glass over soft light that drifts as the steps change (`.wg` and `.ob-*`
in `app/globals.css`), always light whatever the Control Room's theme, a step list and progress line at the top (on a
phone, an "N of 5" pill), and a sticky bar on a phone. Reduced motion turns the movement off.

## Who goes to setup

`needsSetup` says yes only for a business that has not finished setup, has no departments and no agents but the Chief
of Staff. A business with a crew, or an agent the owner built, never goes. `settingUp()` also keeps a business on
`/start` when it picked tasks but setup isn't done, so a pick refused part way through can be tried again. `/start`
stays open while `wrapUp` is true (First run), then sends the founder to the Company page.

## Your tools

`setupTools` (owner, audited as `setup_tools`): the name (`cleanName`, one line, at most 80 characters) is saved as the
business's name; the website (`cleanSite`, optional, a bare host and path) is kept as one fact starting "Website: ",
replaced when it changes. It is never fetched. The ticked tools are kept in the setup row (`uses`, `readUses`: known
tiles only, in tile order). The browser's time zone is saved when the business has none (an owner changes it on
Settings). Then the Chief of Staff goes in (`ensureAvery`) and the step moves to Brand book.

A connected tool is always ticked and shows **Connected** (and who, when code can tell). A ticked one that isn't shows
its Connect (`setupConnectHref` in `core/tools-step-rules.ts`):

- **Shopify** opens its panel under the grid (`WelcomeShopify`): the steps, what each permission is for, and the
  store's address and key. Once connected, the snapshot runs once (`AutoSnapshot` calls `setupSnapshot`).
- **A sign-in** (OAuth, Google, Meta, Intuit, Square, GitHub) goes to `/connections/<id>/connect?from=start` and comes
  back to `/start`. Before leaving, `setupUses` saves the ticks, so they are still there on the way back.
- **A key** (Stripe, Mailchimp, HubSpot, WooCommerce) and Google Analytics' property pick go to that connection on
  Connections, where the key form is.

A paused tool shows **Reconnect**. "Use something that isn't here?" goes to Connections, where a connection can be
asked for.

### The snapshot

`takeSnapshot` (`core/setup.ts`, rules in `core/snapshot-rules.ts`) reads a few numbers through the catalog's own
read tools: one logged run under the Chief of Staff (trigger `setup`, installed first by `ensureAvery`), no model
call. For Shopify it keeps two things:

- **The store's numbers** in the setup row (`StoreNumbers`: orders in the last 30 days, orders waiting to ship, the
  repeat share), counted in code (`storeNumbers`). They are the hints on Pick your tasks.
- **Facts** for every agent: at most four, each starting "From Shopify: ", replacing the last snapshot's.

No text from the store (a product or customer name) goes into either. `core/snapshot-rules.ts` also has snapshot
facts for Mercury, Klaviyo and Google Analytics.

## Your AI

Setup's second step (tools-first onboarding slice 2, decided 2026-12-06): the founder adds OPERATOR's own MCP server
(`docs/operator-mcp.md`) to Claude or ChatGPT, so their AI can fill in the brand book with them and draft agents and
chains. Two tabs, each four steps naming the business (`aiSteps` in `core/ai-connect-rules.ts`), the address with
Copy (`dashboard/aiConnect.ts`, from `MCP_PATH`), and a status that turns to Connected by itself: `AiConnect` asks
`myAppStatus` (read only, the member's own live grant, `myApp`) every 4 seconds while the tab is visible, for at most
20 minutes, and stops once one is there. No page refresh. ChatGPT's tab says it needs Business, Enterprise or Edu on
the web (Pro only reads). Next and Skip both call `setupAiDone` (owner, only from this step) on to the Brand book;
connecting itself happens on OPERATOR's sign-in page and changes nothing here. Settings > Connected apps shows the same
steps without the status.

With their AI connected, the Brand book step's second way is "In Claude" (or ChatGPT): one prompt
(`aiBrandPrompt`) copied in the browser, which names only `get_brand` and `draft_brand`; each section it saves waits
on Company > Brand for the owner's Keep. The walk then stops offering an owner copy and paste ("Use your own AI
instead"); approvers keep it, since `draft_brand` is the owner's. A section's own page still offers its prompt to copy.
Where the browser can't copy, the prompt is shown to select by hand. The status also asks at once when the tab comes
back into view.

## Pick your tasks

`taskList` (`core/start-rules.ts`, pure) works out every task from the catalog, the connected tools and the store's
numbers, and `pickLists` lays it out (tools-first onboarding slice 3, decided 2026-12-06):

- **Suggested for your tools**: every live task whose tools are all connected, with the connected tools' marks. A task
  is **pre-checked** when it uses at least one tool and every tool it needs is connected. A task that needs no outside
  tool is suggested but not pre-checked. With nothing connected, nothing is pre-checked.
- **More tasks that need another tool**: the rest, by the first tool each still needs (tools ticked on Your tools first,
  "Needs Meta Ads, which you ticked"), then in tile order. Folded unless nothing is suggested. Each has a Connect chip
  that comes back to /start, and can still be picked: its agent waits for the tool.
- **Hints** (`hintWords`) are counts only: "3 orders waiting to ship", "40% of orders are repeat". Zero or unknown
  shows nothing. Hints no longer pre-check anything.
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
- `core/setup.ts` (state, Your tools, picks, the snapshot), `dashboard/setupActions.ts` (each checks the role first)
- `core/snapshot-rules.ts`, `core/tools-step-rules.ts` (pure, `npm run check:tools-step`), `dashboard/toolsStep.ts`
- `app/start/page.tsx`, `dashboard/components/setup.tsx` (Your tools, the picker, First run), `dashboard/components/brandStep.tsx`,
  `dashboard/components/welcomeShopify.tsx`

**What tools-first onboarding replaced (2026-12-06).** Welcome and its Shopify-only Connect, the brand book as the last
step after First run (`setupToBrand`), and First run's "your brand book needs no tool" panel.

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
`core/time.ts`). Your tools saves the browser's zone while none is set; an owner changes it any time on Settings. A
business that never set one uses `DEFAULT_TZ` (Central). `orgTz()` in `core/tz.ts` reads it for the current business.
It decides every time on screen, chain start times, today's email cap and this month's spend, calendar days for
goals, plans and the books, and the date an agent is told. Daily agent budgets (`withRun`) still reset at midnight
UTC. `check:time-zone` tests the zone math.
