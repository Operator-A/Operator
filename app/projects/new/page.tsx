import { redirect } from "next/navigation";
import { getRoster, getTz, requireSession } from "@/dashboard/data";
import { newProjectView } from "@/dashboard/projects";
import { NewProject } from "@/dashboard/components/newProject";
import { atLeast } from "@/core/roles";
import { PROJECTS_MISSING } from "@/core/project-rules";

// New project (docs/projects.md, decided 2026-12-11, slice 1): its own page in the setup look, one step on screen at a time.
// Number: pick one of the business's numbers and hit a target or push it by a date (code writes the name and the pace).
// Plan: who plans it and the steps, each to that agent or one under it on the chart. Start: Watch or Ask me, how it runs,
// then Start project. Ported from the approved mockup. Owner only. Two read rounds: the session, roster and time zone,
// then the numbers and the choices side by side (dashboard/projects.ts). ?draft=1 opens the waiting draft in words.
export default async function NewProjectPage({ searchParams }: { searchParams: Promise<{ draft?: string }> }) {
  const [me, r, tz, sp] = await Promise.all([requireSession(), getRoster(), getTz(), searchParams]);
  if (!atLeast(me.role, "owner")) redirect("/projects");
  const v = await newProjectView({ byId: r.byId, chart: r.chart, now: r.now, tz });
  if (!v) return <div className="wg"><main className="wg-main"><p className="ob-sub">{PROJECTS_MISSING}</p></main></div>;
  return <NewProject v={v} useDraft={sp.draft === "1" && !!v.draft} />;
}
