import { notFound, redirect } from "next/navigation";
import { getTz, requireSession } from "@/dashboard/data";
import { atLeast } from "@/core/roles";
import { RULES_MISSING, loadDeptPage, loadWaiting } from "@/core/rule-pages";
import { deptKey, deptRulesHref } from "@/core/rule-page-rules";
import { readDept } from "@/core/jobmap-rules";
import { DeptRulesView } from "@/dashboard/components/rules";

// A department's rules (docs/rules.md, saved rules slice 1, decided 2026-12-22): /handbook/dept/<label>. The department is the
// label on its jobs, matched with case aside; its rules go to every job with that label. One read round, then the view.
// the segment may come still encoded ("Sales%20team"); a name that only looks encoded ("100%") is taken as it is
const decoded = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };

export default async function DeptRules({ params, searchParams }: { params: Promise<{ name: string }>; searchParams: Promise<{ edit?: string }> }) {
  const [{ name }, sp, me, tz] = await Promise.all([params, searchParams, requireSession(), getTz()]);
  const label = readDept(decoded(name));
  // slice 3: what waits for the owner's Keep is read in the same round as the page
  const [d, waiting] = await Promise.all([loadDeptPage(decoded(name), tz), label ? loadWaiting({ scope: "dept", key: deptKey(label), name: label }).catch(() => []) : Promise.resolve([])]);
  if (d === "missing") return <div className="dp rl"><p className="rl-small">{RULES_MISSING}</p></div>;
  if (!d) notFound();
  // one address per department, spelled as its jobs spell it ("finance" goes to "Finance"), so the phone header's title matches
  if (decoded(name) !== d.name) redirect(`${deptRulesHref(d.name)}${sp.edit != null ? "?edit=1" : ""}`);
  const owner = atLeast(me.role, "owner");
  return <DeptRulesView d={d} owner={owner} editing={sp.edit != null && owner} tz={tz} waiting={waiting} />;
}
