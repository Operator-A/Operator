import { notFound, redirect } from "next/navigation";
import { planningHref } from "@/core/project-plan-rules";
import { getHealth, getRoster, getTz, requireSession } from "@/dashboard/data";
import { projectView } from "@/dashboard/projects";
import { ProjectPage } from "@/dashboard/components/projects";
import { controlsOn } from "@/dashboard/session";
import { atLeast } from "@/core/roles";

// A project (docs/projects.md, slice 1): its header, then the Board (To do, Doing, Check, Done) or the Log. Two read
// rounds: the roster, time zone, session and what is connected, then the project, its tasks and (on the Log) its log side
// by side; a third, only when a task is stuck on a tool (docs/needs.md), reads those agents' live tools.
export default async function Project({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const [r, tz, me, health, { id }, sp] = await Promise.all([getRoster(), getTz(), requireSession(), getHealth(), params, searchParams]);
  const tab = sp.tab === "log" ? "log" : "board";
  const v = await projectView({ byId: r.byId, chart: r.chart, now: r.now, tz, health }, id, tab === "log");
  if (!v) notFound();
  // a project still in Planning (decided 2026-12-11) is finished on New project, by the owner
  if (v.line.state === "planning") redirect(atLeast(me.role, "owner") ? planningHref(id) : "/projects");
  return <ProjectPage v={v} tab={tab} approver={atLeast(me.role, "approver")} owner={atLeast(me.role, "owner")} controls={controlsOn()} />;
}
