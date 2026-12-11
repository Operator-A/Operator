import { redirect } from "next/navigation";
import { getRoster, getTz, requireSession } from "@/dashboard/data";
import { projectsView } from "@/dashboard/projects";
import { ProjectsPage } from "@/dashboard/components/projects";
import { atLeast } from "@/core/roles";
import { DRAFT_HREF, NEW_PROJECT_HREF } from "@/core/project-rules";

// Projects (docs/projects.md, slice 1): every project with its light, owner, mode, tasks, due date and spend. Two read
// rounds: the roster, time zone and session, then the projects and their tasks side by side (dashboard/projects.ts). The chip is
// in the address, so Back works. New project is its own page now (decided 2026-12-11); the old ?new addresses go there.
export default async function Projects({ searchParams }: { searchParams: Promise<{ show?: string; new?: string }> }) {
  const sp = await searchParams;
  if (sp.new === "draft") redirect(DRAFT_HREF);
  if (sp.new) redirect(NEW_PROJECT_HREF);
  const [r, tz, me] = await Promise.all([getRoster(), getTz(), requireSession()]);
  const v = await projectsView({ byId: r.byId, chart: r.chart, now: r.now, tz });
  return <ProjectsPage v={v} show={sp.show === "done" ? "done" : "active"} owner={atLeast(me.role, "owner")} />;
}
