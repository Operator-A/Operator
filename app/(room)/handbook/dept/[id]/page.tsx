import { notFound } from "next/navigation";
import { getTz, requireSession } from "@/dashboard/data";
import { atLeast } from "@/core/roles";
import { agentNames, loadOrg } from "@/core/org";
import { agentsIn, headOf } from "@/core/org-rules";
import { departmentRules } from "@/core/memory";
import { handbookNow, loadDeptDrafts, loadDeptPages } from "@/core/handbook";
import { readByLine } from "@/core/handbook-rules";
import { DeptPageView } from "@/dashboard/components/handbookDept";

// A department's Handbook page (handbook slice 3): one read round (session, chart, this department's rules, kept
// department pages, and from slice 4 its waiting draft), then the agents' names. The view is dashboard/components/handbookDept.tsx.
export default async function DeptHandbookPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ edit?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const dept = decodeURIComponent(id);
  const [me, o, rules, pages, drafts, tz, now] = await Promise.all([requireSession(), loadOrg(), departmentRules([dept]), loadDeptPages(), loadDeptDrafts().catch(() => ({} as Awaited<ReturnType<typeof loadDeptDrafts>>)), getTz(), handbookNow()]);
  const d = o?.departments.find((x) => x.id === dept);
  if (!o || !d) notFound();
  const head = headOf(o, d.id);
  const agents = agentsIn(o, d.id);
  const names = await agentNames(agents);
  const headId = head?.holder === "agent" ? head.agentId : null;
  const page = pages[d.id];
  return (
    <DeptPageView id={d.id} name={d.name} owner={atLeast(me.role, "owner")}
      readBy={readByLine(headId ? names[headId] ?? headId : null, agents.filter((a) => a !== headId).length)}
      fields={page ? (page.fields as Record<string, string>) : null} keptRow={page?.row ?? null} draft={drafts[d.id] ?? null}
      editing={sp.edit != null} now={now} tz={tz}
      rules={rules.map((r) => ({ id: r.id, text: r.text }))} />
  );
}
