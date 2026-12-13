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

## Moving

While a step works, the map asks `overviewPulseOf` every `PULSE_MS` (3 s) with the tab visible. It only reads: the
steps of every running run, as one signature (`overviewSig`). The page is drawn again only when it changed; with nothing
working, nothing polls. The pulse stops under prefers-reduced-motion.

## Rules

- The page only reads. It starts, approves and sends nothing; its buttons go to the Inbox and the job's page.
- No model is asked anything to draw it: `core/overview-rules.ts` is pure and reads nothing.
- Home reads in one parallel round (session, time zone, `listJobs()`); the steps of the latest runs are one more read.

`npm run check:overview`.
