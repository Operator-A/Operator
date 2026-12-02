import { notFound, redirect } from "next/navigation";
import { createAgentByHand } from "@/dashboard/actions";
import { newAgentPage } from "@/dashboard/agentPage";
import { requireSession } from "@/dashboard/data";
import { controlsOn } from "@/dashboard/session";
import { deptHue, tabHref } from "@/dashboard/dept-rules";
import { companyHref } from "@/dashboard/company-rules";
import { readDept } from "@/dashboard/agent-page-rules";
import { NewAgentPage } from "@/dashboard/components/newAgentPage";

// The New agent page (docs/department-pages.md, "Pages instead of drawers" slice 2), in place of the blank sheet that
// opened over a department or Company. Owner only, like the action it calls. ?dept= presets the department the
// button was pressed in; old ?agent=new links land here.
export default async function NewAgent({ searchParams }: { searchParams: Promise<{ dept?: string }> }) {
  const [sp, me] = await Promise.all([searchParams, requireSession()]);
  const dept = readDept(sp.dept);
  const home = dept ? tabHref(dept, "agents") : companyHref("departments");
  if (me.role !== "owner") redirect(home);
  const d = await newAgentPage(dept);
  if (!d) notFound();
  const at = dept ? d.places.findIndex((p) => p.id === dept) : -1;
  const crumbs = at >= 0 ? [{ label: d.places[at].name, href: tabHref(dept!, "overview") }, { label: "Agents", href: home }] : [{ label: "Company", href: home }];
  return <NewAgentPage d={d} controls={controlsOn()} create={createAgentByHand} crumbs={crumbs} back={crumbs[crumbs.length - 1]} hue={at >= 0 ? deptHue(at) : "var(--acc)"} />;
}
