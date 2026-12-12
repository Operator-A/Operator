import { notFound } from "next/navigation";
import { getTz, requireSession } from "@/dashboard/data";
import { getJob } from "@/core/jobmaps";
import { JobPage } from "@/dashboard/components/jobs";
import { atLeast } from "@/core/roles";
import { MODEL_LIST } from "@/integrations/models";
import { TOOL_LIST } from "@/core/tools/catalog";

// A job's live map (docs/job-maps.md, slice 1): its steps with what each is doing in the run picked (?run=, else the latest),
// the owner's own steps answered in place, a blocked step's Run again, and the job's recent runs. One read round.
const MODELS = Object.fromEntries(MODEL_LIST.map((m) => [m.id, m.label]));
const TOOLS = Object.fromEntries(TOOL_LIST.map((t) => [t.id, t.label]));

export default async function Job({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ run?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const [me, tz, got] = await Promise.all([requireSession(), getTz(), getJob(id, sp.run ?? null)]);
  if (!got) notFound();
  if ("missing" in got) return <div className="dp jb"><p className="jb-note">{got.missing}</p></div>;
  return <JobPage job={got.job} runs={got.runs} run={got.run} steps={got.steps} tz={tz} canAct={atLeast(me.role, "approver")} owner={atLeast(me.role, "owner")} models={MODELS} tools={TOOLS} />;
}
