import { notFound } from "next/navigation";
import { requireSession } from "@/dashboard/data";
import { atLeast } from "@/core/roles";
import { orgDate } from "@/core/tz";
import { goalForm } from "@/core/goal-form";
import { goalFormView } from "@/dashboard/goals";
import { goalPageHref } from "@/dashboard/dept-rules";
import { refreshGoalNumbers, saveGoal } from "@/dashboard/goalActions";
import { GoalForm } from "@/dashboard/components/goalForm";

// Edit a goal (goals from connector numbers slice 2, docs/company-mode.md) on the same form as a new one, from the goal
// page's Edit or a head's change card (?from=<proposal>). A new number or direction starts its pace again from today.
export default async function EditGoal({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string }> }) {
  const [{ id }, sp, me] = await Promise.all([params, searchParams, requireSession()]);
  const from = typeof sp.from === "string" ? sp.from : null;
  const [f, today] = await Promise.all([goalForm(null, id, from), orgDate(0)]);
  if (!f) notFound();
  return <GoalForm v={goalFormView(f, today, true, goalPageHref(id))} save={saveGoal.bind(null, null, id)} refresh={refreshGoalNumbers} from={f.fromProposal} canEdit={atLeast(me.role, "approver")} />;
}
