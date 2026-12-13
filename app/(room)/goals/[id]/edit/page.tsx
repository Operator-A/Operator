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
// page's Edit. A new number or direction starts its pace again from today.
export default async function EditGoal({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }, me] = await Promise.all([params, requireSession()]);
  const [f, today] = await Promise.all([goalForm(null, id), orgDate(0)]);
  if (!f) notFound();
  return <GoalForm v={goalFormView(f, today, true, goalPageHref(id))} save={saveGoal.bind(null, null, id)} refresh={refreshGoalNumbers} canEdit={atLeast(me.role, "approver")} />;
}
