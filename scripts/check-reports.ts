// Old department reports (decided 2026-12-15): nothing writes the old `reports` table since the clean slate; Claude's
// get_report still reads the saved ones. New reports live in dept_reports (check:dept-report). Run: npm run check:reports
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { COMPANY_SCOPE } from "../core/report-rules";

const src = (f: string) => readFileSync(f, "utf8");
assert.equal(COMPANY_SCOPE, "company");
const reports = src("core/reports.ts");
assert.match(reports, /export async function latestReports\(/, "get_report still reads the saved reports");
assert.doesNotMatch(reports, /withRun|modelClient|enqueue|queueReports|writeReports|writeCompanyReport/, "nothing writes or queues a report");
const dispatch = src("app/api/dispatch/route.ts");
assert.doesNotMatch(dispatch, /queueReports|core\/reports/, "the scheduler queues no reports");
const worker = src("app/api/jobs/[id]/route.ts");
// the report kind now writes the new department reports (department reports slice 1, decided 2026-12-22; check:dept-report)
assert.match(worker, /job\.kind === "report"\) \{[\s\S]{0,500}runReportJob\(p\)/, "a report job writes a new department report");
assert.doesNotMatch(worker, /writeReports|writeCompanyReport/);
assert.ok(existsSync("supabase/migrations/20270112090000_reports.sql"), "the reports table stays (old reports are still read)");
console.log("check:reports ok");
