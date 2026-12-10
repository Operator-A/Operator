import { getRoster, getTz, requireSession } from "@/dashboard/data";
import { projectsView } from "@/dashboard/projects";
import { ProjectsPage } from "@/dashboard/components/projects";
import { atLeast } from "@/core/roles";

// Projects (docs/projects.md, slice 1): every project with its light, owner, mode, tasks, due date and spend. Two read
// rounds: the roster, time zone and session, then the projects and their tasks side by side (dashboard/projects.ts). The chip and
// the New project panel are in the address, so Back works; ?new=draft opens it filled in from the waiting draft (slice 3).
export default async function Projects({ searchParams }: { searchParams: Promise<{ show?: string; new?: string }> }) {
  const [r, tz, me, sp] = await Promise.all([getRoster(), getTz(), requireSession(), searchParams]);
  const v = await projectsView({ byId: r.byId, chart: r.chart, now: r.now, tz });
  return <ProjectsPage v={v} show={sp.show === "done" ? "done" : "active"} newOpen={sp.new === "1" || sp.new === "draft"} useDraft={sp.new === "draft"} owner={atLeast(me.role, "owner")} />;
}
