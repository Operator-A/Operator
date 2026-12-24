# Speed: a click answers right away

Card 201 (and the cards after it). Why the Control Room and setup felt slow, and the rules that keep
them fast. `npm run check:speed` enforces the rules marked (checked).

## What we measured (Nov 20, from the Supabase API logs of one setup session)

- One click in setup was three trips to the server, one after another: the server action, the page
  rebuilt in the action's own reply (its `revalidatePath`), then the page rebuilt again because the
  button also called `router.refresh()`.
- One page build ran about 40 database queries (eleven of them one per tool connection). Sent at once,
  they queue: the same query took 130 ms or 760 ms within one click. A slow click spent about 1.4 s in
  the database, a warm one about 0.3 s.
- No route had a `loading.tsx`, so a menu click showed nothing until the server answered, and Next.js
  pre-loaded none of the (dynamic) Control Room pages.

## Rules

1. **One trip per click** (checked). A server action that changes something calls `revalidatePath` (or
   `refresh()` from `next/cache`) itself. In a server action that comes back in the same reply, so client
   code never calls `router.refresh()` after an action. A refresh with another reason (a cookie only the
   browser wrote, polling a live run) ends its line with `// refresh-ok: <reason>`. An action that changes
   nothing on screen is named in `READ_ONLY` in `scripts/check-speed.ts`.
2. **Something moves at once** (checked). `app/(room)/loading.tsx` fills the main column while the next
   page renders; the sidebar, top bar and Avery's chat stay. Buttons show their own busy state
   (`useTransition`) while an action runs.
3. **Load what the screen shows** (checked where it bit us). A page reads what it draws, in one parallel
   round. Card 202: every connection's status is one query (`mcpStatuses()` in integrations/mcp.ts, no
   secret read), not one per server; `getHealth()` (dashboard/data.ts) answers "which tools are set up" on
   its own, and setup uses it instead of the Desk's whole floor; the Control Room layout and the setup page
   start all their loads at once; the Mercury account name on the setup tools step (a call to Mercury) is
   kept 10 minutes per business.
4. **Pages you just saw come back at once** (checked, card 301). Next 16 keeps a visited Control Room page in
   the browser for 0 seconds by default, so every back-and-forth waited on the server again. `next.config.ts`
   sets `experimental.staleTimes` to 30 s (check:speed keeps it between 1 and 60). A save still shows fresh data
   at once: an action's `revalidatePath`, and the live-run refresher's `router.refresh()`, clear this cache.
5. **Navigation loads on intent** (checked, card 301). The sidebar and phone menu (`SideLink`), agent tabs (`AgentTabs`), Crew views and Settings sections use `IntentLink`
   (dashboard/components/intentLink.tsx): it loads the whole page, data too, the moment the pointer enters,
   a finger touches or the keyboard focuses the link, so the server starts before the click. Before that it
   pre-loads only up to the loading frame, so pages nobody points at cost nothing.

## What we measured (Nov 23, card 301)

From the Supabase API logs of the owner's own clicks: navigation already used `Link` everywhere (router.push only
after a save), so no page reloaded in full. Each click was a fresh server render: 20 to 27 queries in 4 to 6
rounds one after another (sign-in check, time zone, the floor, the page's own loads, sometimes the vault), about
0.4 s of database time warm and 1.5 s on a slow click. In a test app on the same Next.js version with a page that
takes 400 ms on the server: a plain click took 798 ms; a click after hovering 49 ms; going back to a page just
seen 68 ms with no server render. Cards 302-304 shorten the server render itself (one round of loads, page frame
first, each page reads only what it shows).

## The page frame draws first (card 303)

7. **Slow parts stream in** (checked). Anything that calls the business's tools waits on another service, so it
   sits in a `<Suspense>` with a small skeleton (dashboard/components/skeletons.tsx) while the rest of the page
   draws. That covers goal numbers (core/measures.ts) on the Desk and the Crew chart, a connection's detail on
   Connections (lists, account name, properties, setup check) and the AI models row and each AI page's card. The Desk starts its goal reads
   without awaiting them: `DeskLine` and `DeskGoals` both wait on the same promise. In a test app on Next 16.3.6
   with a 1.2 s slow part, the title showed after 0.86 s instead of 1.88 s.

## Each page reads only what it shows (card 304)

8. **The floor is pieces** (checked). `getFloor` is five cached pieces sent in one round: `getRoster` (agents, live
   setups, chains, org chart, the last 60 days of runs), `getCounts` (what waits on the owner), `getHealth` (which
   tools are set up), `getTz` and `getOrgSwitch`. Each runs once per request however many places ask for it. Only
   the frame, the Desk, an agent, a run's replay, Crew and the first-job action take the whole floor, because they
   show all of it. Settings asks only for the org switch, People only for the time zone, Runs and Approvals for the
   crew, Connections and the builder for `getCrewFloor` (crew, tools, time zone). On a client click the frame
   (app/(room)/layout.tsx) is not rendered again, so a click costs only the page's own pieces.

## Still 3 to 5 seconds (Nov 27): what we measured, and the fix in five slices

Timed in the owner's signed-in browser and in the Supabase and Vercel logs. Warm pages took 0.3 s (Settings,
Connections) to 1.9 s (a department page). The 3 to 5 s clicks came from four things on top of that: about 60 queries
per department page sent into Supabase's API pool of 10 connections (1 ms queries queued 3 to 5 s, about 7 times a
day); a timer that rendered the whole app every 4 s while a run was live, with every button click queued behind it;
saves that render every page (`revalidatePath("/", "layout")`) and wipe the browser's pre-loaded pages; and tabs and
sheets with no loading frame. Slices: 1 the live poll, 2 saves that answer fast, 3 the department page's queries,
4 something on screen at every click, 5 fewer cold starts.

10. **No timer renders the whole app** (checked, slice 1). While a run is live, `LiveRefresher`
    (dashboard/components/client.tsx) asks `/live` (app/(room)/live/route.ts: one query, the live run ids) every 4 s
    and asks for a render only when that set changes, a run started or finished (dashboard/live-rules.ts), or
    on a live run's own page when that run logged a step (rule 18). Setup's first job keeps a render on every tick (`watch`).
    check:speed refuses `router.refresh()` inside a `setInterval`.

11. **A tap shows at once** (checked, slice 2). An approval card fades and stops taking taps the moment Approve or
    Reject is pressed (`ActionButton dim`, `RejectButton`, `dimCard` in dashboard/components/client.tsx) and comes
    back if the action refuses. A start that runs in the background answers as soon as its row is
    logged, not after the work. A button with a confirm says it is working after the confirm too. Approve still waits for the
    gateway's own call (Gmail, Shopify, Stripe…) before it answers, so its result, or its failure, shows right there.

12. **The department page's queries stay few** (checked, slice 3). The trust line read each agent's spec with its own
    query and each agent and action pair's record with two queries one after another: about 27 spec reads and dozens
    of serial reads per department page in the logs. `trustView` (dashboard/trust.ts) now reads in two rounds whatever
    the number of agents: specs in one query, and every pair's standing at once (`standingsOf` in core/trust.ts, one
    approvals read per agent with each action's tool alongside). A department page asks only for its own agents. The
    roster's up to 1,000 runs leave out each run's memory record (`ROSTER_RUN_COLS`; a run's own page still reads it),
    the org chart is read once per request (`orgChartOnce`), and the department page reads its spend and goals together.

13. **Something shows at every click** (checked, slice 4). The loading frame only showed when the first page under
    the Control Room changed, so moving from one department, run, goal, proposal or Settings section to another
    showed nothing until the server finished. Each of those now has its own `loading.tsx` (the same frame). A
    department's pane streams in behind `<Suspense>` keyed by tab, so a tab click draws the header and tabs first.
    A sheet closes and its page loads at the same moment instead of 320 ms later. An agent's own page
    (`/agents/<id>`, pages instead of drawers slice 1) has its own frame (`AgentSkel`) and reads what it shows in one
    parallel round; so does the New agent page (`/agents/new`, slice 2). The Ask pages (`/dept/<id>/ask`, `/ask`, slice 3) draw their frame (`AskSkel`) at once and stream the chat room and goals in behind `<Suspense>`. The settings and Export pages (slice 4) have their own frame (`SettingsSkel`). The `IntentLink` just clicked shows a small pulsing dot
    until its page arrives (`useLinkStatus`).

14. **Fewer, shorter cold starts and less to download** (checked, slice 5). Control Room pages had two time limits
    (120 s and 300 s); Vercel groups pages by their settings, so moving between the groups could land on a copy that
    had to start first. Every room page now shares the layout's 300 s. `core/mcp-rules.ts`, which some client
    components import for constants, hashed tool fingerprints with `node:crypto`, and the browser polyfills for it
    added a 492 KB (147 KB compressed) chunk to Connections and setup. It now uses `core/sha256.ts`, plain TypeScript
    that gives node's exact bytes (check:mcp compares them), so stored fingerprints don't change.
    Left as is: tracing (`instrumentation.node.ts`) loads on every start, since a Vercel trace drain may depend on it.
15. **The Scoreboard card streams** (checked, scoreboard slice 2). The Company and department Overviews draw the
    Scoreboard card (`CompanyScoreboard`, `DeptScoreboard`) behind `<Suspense>` with its own skeleton, and
    `core/scoreboard.ts` reads every agent's rows in one `Promise.all` round, one query per table, never a read
    per agent. The Overview's own round never awaits it.
16. **Ratings and evidence stay off the page load** (checked, learning loop slice 1). A work run's "Since your last
    run" evidence (`core/learning.ts`) is read beside `loadMemory` in one round, and no page or dashboard file imports
    it (nor `core/desk.ts`); the Desk's "Since its last run" asks for it through the read-only `deskSince` action once the
    Desk opens (slice 2). Did it help (slice 3) reads only kept lessons, at most 20, from `core/learning-effects.ts`, in two
    rounds with one query per table; the agent page never waits on it (the Desk reads it with `deskSince` once it opens), and
    the Monday card's rows are read only when the Inbox's Learned chip is picked, when the Inbox skips History and the rest. A report's run chip reads its run (`runGlance`) only when tapped, once. The Rate row shows a rating at once and
    saves it in a transition; the action revalidates, so nothing calls `router.refresh()`.
17. **Loading screens match their pages** (checked, `check:skeletons`, decided 2026-12-15). A loading screen is the
    page's own outer frame: its wrapper classes, its fixed title and the layout of its cards, with grey bars where its
    words come from data, so the page arrives in place instead of jumping. Each page under `app/(room)` that draws
    something has its own `loading.tsx`, drawing one skeleton from `dashboard/components/pageSkels.tsx`;
    `dashboard/skeleton-rules.ts` names which skeleton stands for which page component, and the check fails when the
    page's frame or title changes without its skeleton. The Overview's skeleton draws the map or the list as the link
    asks (`?view=`), New job's the chat's first screen or a map (`?draft=`, `?job=`, `?from=`, `?blank=`), the Inbox's only
    the open card on a phone when the link opens one (`?open=`), and a handbook chapter's
    Products at its own path. A page that draws its parts straight into the column (Settings sections, Connections, a run's
    replay) gets a skeleton that does the same. A
    loading screen imports only React, Next's navigation hooks and the skeleton modules, and never waits on anything.
    Inside a `.dp` page the grey bars are a shade of the page's ink, so they show on the glass cards.

## A running job slowed every page (Dec 24): what we measured, and slice 1

The owner noticed the app got slower while jobs ran. In the Supabase API logs of one 7-step practice run (Dec 24,
17:15:30 to 17:18 UTC) the app sent about 1,600 database requests in 2.5 minutes, up to 54 a second. Most were page
renders, not the job's own work: the job's page was drawn again about 22 times (each doer's approvals read, one per
render, shows up 22 times), each render about 80 queries sent at once into Supabase's API pool. At 17:17:39 a burst
queued behind itself: one-row reads (`HEAD departments`, `policies key=setup`) took 5 to 7.5 s, against 30 to 80 ms
when quiet. Three things stacked:

- Three polls could each render the whole page: the frame's `LiveRefresher` (every agent run that started or ended,
  and every tick on a run's own page), the job page's `JobPulse` (every step state change) and the Jobs map. One change
  was often two renders, and a step's queued, doing, holding and done each one more.
- The job page's and the map's polls were server actions. Next.js runs a page's server actions one at a time, in one
  line with `router.refresh()`, so every Approve, Save or Send back tapped during a run waited behind a poll or a
  render that was itself waiting on the busy database.
- Page renders and the job's own steps share one small database (Supabase Micro, 60 connections, the API pool of 10
  connections from rule 3), so a render burst also slowed the job.

18. **A running job doesn't slow the app** (checked, decided 2026-12-24). Polls ask small GET routes, never server
    actions: `/live` (the frame), `/live/job?run=` (a job's page, `jobPulse`) and `/live/map` (the Jobs map,
    `overviewPulse`), each reading only and checking the sign-in first. Every render a poll asks for goes through the
    refresh gate (dashboard/refresh-gate.ts): at most one every `REFRESH_GAP_MS` (5 s), and asks inside the gap become one
    render at its end. A page with its own poll (`pagePoller`) is left to it by the frame's poll. A run's own page is
    drawn again only when that run logged a step or changed state (`/live?run=`: its state and step count), not every
    tick. Setup's first job keeps its every-tick render.

## Slice 2 (Dec 24): each render reads less

In the same practice run's logs, the two reads that took the most database time overall were the frame's: up to 1,000
agent runs of the last 60 days (26 ms on average, up to 2.2 s) and every agent's whole setup, the hidden doers' too, read
on every page and every refresh to draw the header's working pill and the Inbox count. And the Jobs map and a job's page
read each doer's decided approvals with its own query, about 15 queries a render.

19. **A render reads little** (checked, decided 2026-12-24). The frame (app/(room)/layout.tsx) reads `getFrame`
    (dashboard/data.ts): the runs of the last `LONG_LIVE_MS` (at most 200) and the names of the agents with a live setup,
    with the org chart, beside `getCounts` and `getHealth`. The pages that show the whole crew (the Inbox, a run's page,
    Activity, Connections) still read the roster themselves. `standingsOf` (core/trust.ts) reads every Draft agent's
    decided approvals in one query (`decidedOf`), each agent's own `since` and newest 120 applied in code; past
    `DECIDED_ONE_READ` rows it reads one query per agent as before, so the answer never changes.
