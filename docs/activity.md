# Activity

`/activity` (decided 2026-12-15, after the clean slate): the Ops check (`docs/ops.md`) and its Spend card at the top, then
every real run of the last 60 days, newest first, each opening its replay at `/runs/<id>`.

- **Who a run was.** A job step's run reads as the job and its step ("Restock list · Find what runs out soon"), coloured by
  the job's department label. A teammate reads as itself, the Job drafter by its name. A doer that no saved job names reads
  "A step of a job that was changed". Worked out in code from the saved maps and the agents' names, live jobs first
  (`core/run-who-rules.ts`, read once per request by `core/run-who.ts`, shared with the Ops check).
- **Filters** (in the address, `dashboard/activity-rules.ts`): the department labels on jobs (`dept=<label>`, or
  `dept=none`), the result (`status`), how it started (`trigger=job`, `approval` or `other`) and a search over the job,
  step, summary and error. Old links (`dept=company`, `trigger=chain`, `cron`, `handoff`) read as All.
- **A run's replay** names its start from one list (`runTitle`, `runWhy`), so a job step's run is "Job step run".
- Gone with the agents: the org chart's department chips, the Schedule, Chain and Hand-offs starts, and the Live events
  list (an event starts nothing since chains were removed; `docs/live-events.md`).

`npm run check:activity` tests the rules and the wiring.
