# Department reports

Decided 2026-12-22 (department reports slice 1). Spec: "OPERATOR: Department reports spec"; design: the approved
"Department reports from runs" mockup.

A department report tells the owner what one department's jobs achieved over the last 30 days. It reads the runs of every
job saved with that department label (`job_maps.department`) and is laid out in three parts, in this order:

1. **Results**: a headline about the results, up to four number tiles, and "What it means" lines, each pointing at the job it
   comes from. It is about what the jobs are for (each job's *why*), not whether runs finished.
2. **Job runs**: each job with its runs as dots (finished or stopped), how many finished, and a short note; jobs that didn't
   run are listed together.
3. **Suggestions**: For you (opens the Inbox), Change a job (opens that job's chat with the suggestion waiting in the box,
   unsent: `/jobs/new?job=<id>&say=...`) and New job (opens New job's chat the same way). Nothing changes until the owner
   sends the chat and saves the job.

## Where you find it

- **Feed**: tap a department chip; its report card sits above the runs, with Write a report and the last report's headline.
- **Jobs**: each department has a Report link.
- **The report page**, `/reports/<department>`: Write a report, the writing screen, then the report. On a phone the back
  arrow goes to the Feed.

## Writing in the background

Write a report (approvers and owners, `dashboard/reportActions.ts`, `asRole("approver")`) keeps a `dept_reports` row and
queues one `report` job. The worker (`app/api/jobs/[id]`) runs it as one run of the business's hidden **Department reports**
agent (`dr_` id, `shown = false`) through `withRun` (trigger `dept_report`): one model turn with no tools on the business's
thinking model, or the cheapest of its maker when that is over the cap. The row's `stage` moves as it goes: reading the
runs, pulling result numbers, checking them against what each job is for, writing.

The writing screen shows the runs flying into a page that writes itself and the four stages ticking. You can leave: a pill
follows you across pages ("Writing Finance report", then "Finance report is ready · Open"). The pill and the writing screen
ask `/live/reports` every few seconds while a report writes (ids, states and stages only, no words) and stop when none does.
A report still writing after 8 minutes is shown as stopped.

## Rules

- `REPORT_CAPS` in `core/dept-report-rules.ts`: at most 10¢ a report, 20 a day per business, one writing at a time per
  department, at most 60 runs read, 7 or 30 days (30 by default).
- Every number is worked out in code from the runs' own numbers (`runNumbers` in `core/recap-rules.ts`): the latest reading,
  the first in the range and the change in words. The model only picks which numbers become tiles, by reference.
- The runs (their AI summaries and stop reasons) and the jobs' titles and aims are fenced as data in the prompt.
- Code reads the reply (`readReport`): a headline with a number the runs don't hold, or a link, email address or phone
  number, drops the whole report; any other line that fails is dropped; a Change a job suggestion must name one of the
  department's own jobs; every link is built in code from the department's own job ids. A saved report read back keeps
  only links on this site.
- A report is the model's words and data. It never approves, starts, sends or changes anything, and never picks a recipient,
  URL, product or category. The gateway and integrations never read reports (lint, `check:dept-report`).
- Tenancy: `dept_reports` has `org_id`, row level security with `org_rows`, and is in `TENANT_TABLES`.

The old `reports` table (written until 2026-12-15) is still read by MCP `get_report`; slice 2 moves that tool to these
reports and removes the old reader.

## Coming next

- Slice 2: the report in the Jobs page's right-hand panel on desktop, ranges (7 days, 30 days, since the last report),
  past reports, MCP `get_report` on these reports.
- Slice 3: goals per department, with progress worked out in code.

Run: `npm run check:dept-report`.
