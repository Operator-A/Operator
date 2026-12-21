# Overview

Home (`/`) is the Overview (decided 2026-12-13): a bird's-eye map of the business. Each department is a panel, each job in
it a bundle of soft squares, one square per step. It answers two questions at a glance: which steps AI already does and
which are still yours, and where every job stands right now. Spec: "OPERATOR: Overview map spec" (Build Board epic 820).

## The map

- **Panels** are the department labels on jobs (`job_maps.department`), A to Z, with "No department" last
  (`byDept` in `core/jobmap-rules.ts`). A panel says how many of its steps AI does.
- **Squares** are the steps of a job's latest run (that run's own copy of the map), else of the saved map. Each carries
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
- On a phone the line and Run sit under the squares. The List view shows the same line and Run.
- A job that starts on its own (`startsOf`): the line opens with its first start, with an icon (a clock for a schedule,
  a bolt for a connector event, "When Shopify sends a new order", a link for its start link, "From another app") and
  "+N more" when it has others; the job page lists them all. Last ran then says what started that run, from code's line
  on the run (`ranBy`: "order #1042", "from another app", "on its schedule", "by you" for the member looking, else "by
  hand"), and, while starts wait in line, "· 2 waiting" (counted from `job_start_queue` in `listJobs`). Run shows only on
  a job with no start of its own.

## List

`/?view=list` is the jobs list with the step each is on and the Waiting on you strip. `/jobs` opens it.

## On a phone (decided 2026-12-13, header 2026-12-14)

The floating pill at the top of every phone page says "Overview", so the page drops its own title. One filled control:
New job is a round + at the end of the row that holds Map / List, each with its icon and word (on the list, at the end of
the Map / List row). The legend is one row of chips that scrolls sideways. The tapped step is a sheet
from the bottom that shows only after a tap and closes with ×; nothing covers the map until then. Desktop is unchanged.

## Moving

While a step works, the map asks `overviewPulseOf` every `PULSE_MS` (3 s) with the tab visible. It only reads: the
steps of every running run, as one signature (`overviewSig`). The page is drawn again only when it changed; with nothing
working, nothing polls. The pulse stops under prefers-reduced-motion.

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
- Home reads in one parallel round (session, time zone, `listJobs()`, `handoffHistory()`); the steps of the latest runs are
  one more read, and every tool step's level and suggestion one trust read (`jobHandoffs`). A level that can't be read
  reads as Ask me.

`npm run check:overview`.
