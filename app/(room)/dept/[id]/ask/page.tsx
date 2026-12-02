import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getCounts, getRoster, getTz } from "@/dashboard/data";
import { deptAgentIds, deptHue, deptTab, headAgentId, needsByDept, tabHref } from "@/dashboard/dept-rules";
import { headOf } from "@/core/org";
import { readSay } from "@/dashboard/ask-page-rules";
import { AskPage } from "@/dashboard/components/askPage";
import { DeptChat, Sees, seenRuns } from "@/dashboard/components/askChats";
import { SkelPane } from "@/dashboard/components/skeletons";

// A department's Ask page (docs/department-pages.md, "Pages instead of drawers" slice 3), in place of the sheet that
// opened over its tabs: the chat with its head, and what the head can see. ?from= is the tab Back returns to;
// ?say= types words into the box. Old ?ask=1 and ?say= links on the department page land here.
export default async function DeptAsk({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string; say?: string }> }) {
  const [{ id }, sp, roster, counts, tz] = await Promise.all([params, searchParams, getRoster(), getCounts(), getTz()]);
  const chart = roster.chart;
  const index = chart ? chart.departments.findIndex((d) => d.id === id) : -1;
  if (!chart || index < 0) notFound();
  const dept = chart.departments[index];
  const headId = headAgentId(chart, id), head = headId ? roster.byId[headId] : null;
  const title = headOf(chart, id)?.title ?? "head";
  const ids = deptAgentIds(chart, id).filter((a) => roster.byId[a] && a !== headId);
  const waiting = needsByDept(chart.departments.map((d) => d.id), counts.approvalOwners.map((o) => o.dept)).byDept[id] ?? 0;
  const who = head?.name ?? dept.name;
  const from = deptTab(sp.from);
  return (
    <AskPage who={who} hue={deptHue(index)} back={{ label: dept.name, href: tabHref(id, from) }}
      sub={head ? `${title} of ${dept.name} · answers from what ${dept.name} has done` : `Every run in ${dept.name}`} short={head ? `${title} of ${dept.name}` : "Department chat"}
      chat={<Suspense fallback={<SkelPane />}><DeptChat id={id} name={dept.name} title={title} roster={roster} tz={tz} say={readSay(sp.say)} /></Suspense>}
      sees={<Sees who={who} chart={chart} deptId={id} latest={seenRuns(roster, ids, tz)} waiting={waiting} approvalsHref={tabHref(id, "approvals")} latestLabel="Latest from each agent" />} />
  );
}
