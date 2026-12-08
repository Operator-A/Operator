import { notFound } from "next/navigation";
import { requireSession } from "@/dashboard/data";
import { atLeast } from "@/core/roles";
import { orgDate } from "@/core/tz";
import { goalForm } from "@/core/goal-form";
import { goalFormView } from "@/dashboard/goals";
import { tabHref } from "@/dashboard/dept-rules";
import { refreshGoalNumbers, saveGoal } from "@/dashboard/goalActions";
import { GoalForm } from "@/dashboard/components/goalForm";

// A new goal for a department (goals from connector numbers slice 2, docs/company-mode.md), from the Goals tab's New
// goal or a head's goal card (?from=<proposal>). It reads only what code saved (no connector is called), in one round.
export default async function NewGoal({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string }> }) {
  const [{ id }, sp, me] = await Promise.all([params, searchParams, requireSession()]);
  const from = typeof sp.from === "string" ? sp.from : null;
  const [f, today] = await Promise.all([goalForm(id, null, from), orgDate(0)]);
  if (!f) notFound();
  return <GoalForm v={goalFormView(f, today, false, tabHref(f.deptId, "goals"))} save={saveGoal.bind(null, f.deptId, null)} refresh={refreshGoalNumbers} from={f.fromProposal} canEdit={atLeast(me.role, "approver")} />;
}
