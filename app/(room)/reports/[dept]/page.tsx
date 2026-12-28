import { notFound, redirect } from "next/navigation";
import { inSetup } from "@/core/setup";
import { requireSession } from "@/dashboard/data";
import { atLeast } from "@/core/roles";
import { reportView } from "@/core/dept-reports";
import { readDept } from "@/core/dept-report-rules";
import { orgTz } from "@/core/tz";
import { ReportPage } from "@/dashboard/components/deptReport";

// A department's report (docs/dept-reports.md, department reports slice 1, decided 2026-12-22): Write a report, the writing
// screen while it is written in the background, then Results, Job runs and Suggestions. Every member can read it; approvers
// and owners write one. Slice 2: range chips, earlier reports (`?id=` opens one). One read round: the session and the business's
// time zone, the department's reports beside what a new one would read (reportView).
// every Control Room page has the same limit, so a click lands on a warm function (layout.tsx)
export const maxDuration = 300;

export default async function DeptReport({ params, searchParams }: { params: Promise<{ dept: string }>; searchParams: Promise<{ id?: string }> }) {
  if (await inSetup()) redirect("/start");
  const [{ dept: raw }, { id }] = await Promise.all([params, searchParams]);
  const dept = readDept(decodeURIComponent(raw));
  if (!dept) notFound();
  // the session is already read by the layout (cached), so the view waits on it and the time zone together
  const [me, got] = await Promise.all([requireSession(), orgTz()]).then(async ([m, tz]) => [m, await reportView(dept, typeof id === "string" ? id : null, tz, m.email)] as const);
  if (!got.jobs && !got.report) notFound();
  return <ReportPage dept={dept} view={got} canWrite={atLeast(me.role, "approver")} owner={atLeast(me.role, "owner")} />;
}
