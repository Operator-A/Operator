import { notFound, redirect } from "next/navigation";
import { inSetup } from "@/core/setup";
import { requireSession } from "@/dashboard/data";
import { atLeast } from "@/core/roles";
import { reportPage } from "@/core/dept-reports";
import { REPORT_CAPS, readDept } from "@/core/dept-report-rules";
import { orgTz } from "@/core/tz";
import { modelDef } from "@/integrations/models";
import { ReportPage } from "@/dashboard/components/deptReport";

// A department's report (docs/dept-reports.md, department reports slice 1, decided 2026-12-22): Write a report, the writing
// screen while it is written in the background, then Results, Job runs and Suggestions. Every member can read it; approvers
// and owners write one. One read round: the session, the business's time zone and the department's newest report beside what
// a new one would read.
// every Control Room page has the same limit, so a click lands on a warm function (layout.tsx)
export const maxDuration = 300;

export default async function DeptReport({ params }: { params: Promise<{ dept: string }> }) {
  if (await inSetup()) redirect("/start");
  const dept = readDept(decodeURIComponent((await params).dept));
  if (!dept) notFound();
  const [me, tz, got] = await Promise.all([requireSession(), orgTz(), reportPage(dept, REPORT_CAPS.start)]);
  if (!got.jobs && !got.report) notFound();
  const r = got.report;
  const time = (iso: string | null) => (iso ? new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(Date.parse(iso)) : "");
  const report = r ? { id: r.id, state: r.state, stage: r.stage, runs: r.runs, body: r.body, error: r.error, written: time(r.endedAt ?? r.at),
    model: r.model ? modelDef(r.model)?.label ?? r.model : "", cents: `${Math.max(1, Math.round(r.usd * 100))}¢` } : null;
  return <ReportPage dept={dept} report={report} canWrite={atLeast(me.role, "approver")} owner={atLeast(me.role, "owner")} jobs={got.jobs} titles={got.titles} runs={got.runs} days={REPORT_CAPS.start} missing={got.missing} />;
}
