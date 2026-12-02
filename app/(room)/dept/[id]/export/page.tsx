import { notFound, redirect } from "next/navigation";
import { getRoster, requireSession } from "@/dashboard/data";
import { deptHue, settingsHref, tabHref } from "@/dashboard/dept-rules";
import { readExportAgent } from "@/dashboard/dept-settings-rules";
import { agentHref } from "@/dashboard/agent-page-rules";
import { exportPack } from "@/dashboard/packActions";
import { exportStart } from "@/dashboard/packExport";
import { ExportPage } from "@/dashboard/components/exportPage";

// Export as a pack, on its own page (docs/department-pages.md, "Pages instead of drawers" slice 4), in place of the
// sheet: the department, or one agent in it (?agent=<id>, from the agent's page). Owner only, like the exportPack
// action, which checks again. Works out the first screen from what's live (dashboard/packExport.ts); nothing here writes.
export default async function DeptExport({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ agent?: string }> }) {
  const [{ id }, sp, roster, me] = await Promise.all([params, searchParams, getRoster(), requireSession()]);
  const chart = roster.chart;
  const index = chart ? chart.departments.findIndex((d) => d.id === id) : -1;
  if (!chart || index < 0) notFound();
  const agent = readExportAgent(sp.agent);
  if (me.role !== "owner") redirect(agent ? agentHref(agent) : tabHref(id, "overview"));
  const dept = chart.departments[index];
  const target = agent ? `agent:${agent}` : "dept";
  const start = await exportStart(agent ? { agent } : { dept: id }).catch(() => null);
  if (!start) notFound();
  const name = agent ? roster.byId[agent]?.name ?? agent : null;
  const crumbs = agent
    ? [{ label: dept.name, href: tabHref(id, "agents") }, { label: name!, href: agentHref(agent) }]
    : [{ label: dept.name, href: tabHref(id, "overview") }, { label: "Settings", href: settingsHref(id) }];
  return (
    <div style={{ "--hue": deptHue(index) } as React.CSSProperties}>
      <ExportPage key={target} start={start} crumbs={crumbs} act={exportPack.bind(null, id, target)} />
    </div>
  );
}
