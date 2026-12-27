# Overview

Since the simpler menu (decided 2026-12-22) the Overview is two pages, each in the menu: Home (`/`) is the **Feed** of job
runs and **Jobs** (`/jobs`) is the map, with the named teammates under it. There is no Map / Feed switch; an old `?view=map`
link opens Jobs and `?view=feed` or `?view=list` opens Home (`HOME_VIEWS` in `dashboard/nav-rules.ts`). Tested by `check:nav`.

Jobs (`/jobs`, was Home's Map view) is a bird's-eye map of the business. Each department is a panel, each job in
it a bundle of soft squares, one square per step. It answers two questions at a glance: which steps AI already does and
which are still yours, and where every job stands right now. Spec: "OPERATOR: Overview map spec" (Build Board epic 820).

## The map

- **Panels** are the department labels on jobs (`job_maps.department`), A to Z, with "No department" last
  (`byDept` in `core/jobmap-rules.ts`). A panel says how many of its steps AI does.
- **Squares** are the steps of a job's latest run (that run's own copy of the map), else of the saved map; once that run
  has ended and the job was saved since (`changedSince`, fix 2026-12-21), the saved map, not yet run, and the job's page opens
  on it too (the old run stays under Runs). Each carries
  its doer's mark (spark, eye, person, hash), so who does it reads without colour too. On a phone the step names under
  the squares are hidden; tap a square to see it.
- One view (decided 2026-12-21): a square's colour says who does the step, and where it stands now is drawn on top of
  that colour. There is no lens to flip.
- **Who does it** is the square's colour, by its doer (`whoOf` in `core/overview-rules.ts`):
  - AI does it: a model step, or a tool step whose doer is at Allow.
  - AI drafts, you check: a tool step at Ask me (every new write tool starts there), or a model step with Check it first.
  - You do it: your own step. Code works it out: a code step.
- **Right now** is drawn on top, from its row in the latest run (`nowOf`): Working pulses (queued or doing); Waiting on
  you gets an orange ring and an orange dot top right (your step, or a card it holds on); Blocked gets a red ring and a
  red "!" top right; Not yet is faded (no run yet, waiting, or an unfinished step of a stopped run); Done is the plain
  colour. The connection's badge keeps the bottom right corner, so the two never cover each other.
- The key is one row: the who colours with their counts (Code only once a job has a code step, `keyWho`), then Needs you
  and Blocked with theirs (`KEY_NOW`). Code works out every count.
- **Tap a square** for the step: its department and job, who does it with its level, where it stands and why (a blocked
  step's reason in one line, the run's words, shown as data), with Open in Inbox for a card, Do it for your own step, and
  Open job.

## When a job last ran, and Run (decided 2026-12-19)

- Under each job's name a line says how it starts (By hand, or its schedule with a clock), when it last ran, and, for a
  schedule, when it runs next: "By hand · Last ran Thu 3:40 PM", "Tuesdays at 9:00 AM · Last ran Tue 9:00 AM · Next Tue
  9 AM". "Last ran" is the job's latest run of either kind and links to it; a practice run says "Practice run …", a run
  still open says "Started …", a job with no run says "Never run". Times are in the business's time zone, worked out in
  code (`whenWords`, `jobLine` in `core/overview-rules.ts`, `nextStart` in `core/jobmap-rules.ts`).
- **Run** shows on a job started by hand, to members who may start runs (approver and up), while no run of it is open.
  It is the job page's own Run it (`StartRun`, `startJobRun`: the role again, preflight, one going run per job), but the
  person stays on the Overview: the map redraws from the action, its squares start to pulse, and a note offers Open run.
  If preflight finds a problem, the same "Before it can start" box shows and nothing starts. A scheduled job shows Next
  instead; every job keeps Run it and Practice run on its own page.
- On a phone the line and Run sit under the squares.
- A job that starts on its own (`startsOf`): the line opens with its first start, with an icon (a clock for a schedule,
  a bolt for a connector event, "When Shopify sends a new order", a link for its start link, "From another app") and
  "+N more" when it has others; the job page lists them all. Last ran then says what started that run, from code's line
  on the run (`ranBy`: "order #1042", "from another app", "on its schedule", "by you" for the member looking, else "by
  hand"), and, while starts wait in line, "· 2 waiting" (counted from `job_start_queue` in `listJobs`). Run shows only on
  a job with no start of its own.

## Feed (Overview feed slice 2, decided 2026-12-21)

The Feed is Home (`/`, simpler menu, decided 2026-12-22; it replaced the List): one card per job run of the last 7 days (and any still running), at most 40, newest first
under day headings (Today, Yesterday, a weekday, then a date), running runs on top of Today. Every Jobs back link opens
Jobs (`/jobs`). Its loading screen is a feed (`OverviewSkel view="feed"`), and Jobs' a map (`OverviewSkel view="map"`).

- A card (`feedCard` in `core/overview-feed-rules.ts`, pure; clearer run cards slice 1, decided 2026-12-22) says what
  happened to you, what it did and didn't do, and the one next move: the job, the time in the business's zone, a chip
  (Done, "Done, N gaps", Running, Needs you, Stuck, "Stopped by you" or Stopped; Practice beside it), a headline, up to
  four lines with a mark each (did, didn't, a gap), a See each step list, the recap's picture if it has one, up to three
  number tiles only when the owner picked numbers or one changed since the last run (never Spent), Ask (an icon) and one
  button.
- Headlines are code's: "Step 3 of 5 is stuck: T", "Step 2 of 4, T, waits for you", "2 cards wait for your OK",
  "Working on step 2 of 4, T", "You stopped this at step 4 of 7, T", "Finished all 5 steps, with 1 gap to fill",
  "Practice run finished all 4 steps. Nothing was sent or saved." A done run keeps its Recap's headline only when the owner
  picked one in the Recap panel; the last step's raw first line is no longer a headline.
- Lines are code's: the stuck step's why, each done step's gaps (its `gaps`, or an action step's "had nothing to propose:
  why"), the steps a stopped run didn't get to, that a practice run's tool steps only made previews, then the done steps.
- An ended real run's short summary (clearer run cards slice 2, decided 2026-12-22; `core/run-summary-rules.ts`,
  `core/run-summary.ts`) writes the headline and lines when it has one: queued once as a `run_summary` job when a run ends
  (done, or stopped after a step was done; never a practice run), one turn of the business's hidden Run summary agent through
  `withRun` with no tools, on its thinking model within `SUMMARY_CAPS` ($0.01 a run, 200 a day, one try), reading only the
  run's own steps fenced as data. Code reads the reply: a line with a number the run doesn't hold, a link, an email address
  or a phone number is dropped; a headline that fails, or no line left, drops the summary and the card keeps code's words.
  It is kept on the run (`job_map_runs.summary`, migration `20270327090000_run_summaries.sql`) and shows on the Feed, the
  Runs list and Overview rows (the recap's line), the run's Recap header (labelled "Run summary · written by AI") and
  `get_job_run` (`run_summary`, its words as `agent_words`). The owner's picked headline step still wins. The chip, the button
  and every tile stay code's.
- Who stopped a run is read from the audit log (`stop_job`, `stoppedByOf` in `core/jobmaps.ts`): "Stopped by you" when it
  was the member looking. A done real run with gaps counts as needing you.
- The button: Fix it, Answer, Review N cards, Watch it, Run again (a stopped run, same practice or real), Run it for real
  (a finished practice run), See what's missing (gaps), else Open run. Run again and Run it for real start the job in place
  (`StartRun`, approvers; others get Open run).
- What a run waits on (`waitsOn`): a blocked step first, then a step for you or a card in the Inbox; a Claude task step
  holding is the session's, not the owner's. Practice runs keep their chip and never count as needing you (`needsYou`).
- Filters: All, Needs you with its count, each department the cards name. The Feed tab shows the same count in orange
  (each job's latest run, one going run per job).
- How the jobs did this week (All only; a right rail on wide screens, under Today's cards else): real runs, finished,
  waiting, stopped, a mark per run; AI's share of the saved steps and the 4 weeks line from the daily counts (`thenNow`);
  AI spend for every run, on the business's own keys. Numbers worked out in code (`feedWeek`).
- Ask is Ask about this run (run feed slice 3): approvers only, `askJobRun` with its role check and `FEED_TALK_CAPS`; the
  answer shows on the card, labelled as the model's words, and stays on the run's own feed. Inline picks (compare, Use A)
  are not on the Feed yet: the button opens the run.

## On a phone (decided 2026-12-13, header 2026-12-14)

The floating pill at the top of every phone page names it ("Feed" or "Jobs"), so the page drops its own title. One filled
control on Jobs: New job is a round + at the end of the key's row (the Feed has no New job). The legend is one row of chips that scrolls sideways. The tapped step is a sheet
from the bottom that shows only after a tap and closes with ×; nothing covers the map until then. Desktop is unchanged.

## Moving

While a step works, the map asks `/live/map` (a GET route, docs/speed.md rule 18) every `PULSE_MS` (3 s) with the tab visible. It only reads: the
steps of every running run, as one signature (`overviewSig`). The page is drawn again only when it changed, at most once every 5 seconds
through the refresh gate; with nothing working, nothing polls. The pulse stops under prefers-reduced-motion.

## Jobs change over time (slice 2)

Once a day the scheduler (`/api/dispatch`, `snapHandoffDay`) counts who does each step of the saved maps and keeps one
row per business per day in `handoff_days`. A tool step counts as "AI does it" only while its hidden doer is on Allow for
its action (read from the doer's level, `allowedOf`), never from the map. The Overview draws today's bar beside the
latest row from at least 4 weeks back (`thenNow`, `THEN_DAYS` 28), with visx through the shared `SplitBar`; until the
rows go back that far it shows today's bar and says when the comparison starts. Counts only, worked out in code.

## Ready to hand off (slice 2)

Tool steps with an open Allow suggestion (28 of the last 30 cards approved unedited, `core/trust-rules.ts`; kinds OPERATOR
never suggests, such as money, refunds, stock and first emails, never get one), most clean first, at most 5
(`readyOf`). Hand off and Not now are the job page's own suggestion buttons (`answerStepOffer`): owner only, real runs on,
logged on Audit. Nothing moves until the owner taps.

## Rules

- The map starts, approves and sends nothing; its buttons go to the Inbox and the job's page. The one change it offers is
  Hand off, the owner's own tap on OPERATOR's suggestion.
- No model is asked anything to draw it: `core/overview-rules.ts` is pure and reads nothing.
- Home reads in one parallel round (session, time zone, `listJobs()`, `handoffHistory()`, and on the Feed `feedRuns()`); the
  steps of those runs are one more read each, and every tool step's level and suggestion one trust read (`jobHandoffs`)
  beside the runs' recaps (`recapCards`). A level that can't be read reads as Ask me.

`npm run check:overview`, `npm run check:overview-feed` and `npm run check:run-summary`.
