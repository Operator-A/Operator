import { notFound } from "next/navigation";
import { getTz, requireSession } from "@/dashboard/data";
import { atLeast } from "@/core/roles";
import { RULES_MISSING, loadJobRules, loadWaiting } from "@/core/rule-pages";
import { JobRulesView } from "@/dashboard/components/rules";

// A job's own rules (docs/rules.md, saved rules slice 1, decided 2026-12-22): /jobs/<id>/rules. Every step of the job reads
// them after its department's. One read round, then the view.
export default async function JobRules({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ edit?: string }> }) {
  const [{ id }, sp, me, tz] = await Promise.all([params, searchParams, requireSession(), getTz()]);
  // slice 3: a job with no department keeps its own suggestions here (a department's wait on the department's page)
  const [r, waiting] = await Promise.all([loadJobRules(id, tz), loadWaiting({ scope: "job", jobId: id }).catch(() => [])]);
  if (r === "missing") return <div className="dp rl"><p className="rl-small">{RULES_MISSING}</p></div>;
  if (!r) notFound();
  const owner = atLeast(me.role, "owner");
  return <JobRulesView r={r} owner={owner} editing={sp.edit != null && owner} tz={tz} waiting={waiting} />;
}
