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
- **Who does it** colours a square by its doer (`whoOf` in `core/overview-rules.ts`):
  - AI does it: a model step, or a tool step whose doer is at Allow.
  - AI drafts, you check: a tool step at Ask me (every new write tool starts there), or a model step with Check it first.
  - You do it: your own step. Code works it out: a code step.
- **Right now** colours it by its row in the latest run (`nowOf`): Working (queued or doing; it pulses), Waiting on you
  (your step, or a card it holds on), Blocked, Done, Not yet (no run yet, waiting, or an unfinished step of a stopped run).
- The legend counts each colour; code works out every count. The person's last pick is kept on their browser
  (`ov-lens`); the first visit shows Right now.
- **Tap a square** for the step: its department and job, who does it with its level, where it stands and why (a blocked
  step's reason in one line, the run's words, shown as data), with Open in Inbox for a card, Do it for your own step, and
  Open job.

## List

`/?view=list` is the jobs list with the step each is on and the Waiting on you strip. `/jobs` opens it.

## On a phone (decided 2026-12-13, header 2026-12-14)

The floating pill at the top of every phone page says "Overview", so the page drops its own title. One filled control:
New job is a round + at the end of the light row that holds Map / List (as icons) and the lens (on the list, at the end
of the Map / List row). The legend is one row of chips that scrolls sideways. The tapped step is a sheet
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
