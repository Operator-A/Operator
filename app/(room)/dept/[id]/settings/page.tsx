import { notFound } from "next/navigation";
import { getRoster, getTz, requireSession } from "@/dashboard/data";
import { deptHue, deptTab, exportHref, tabHref } from "@/dashboard/dept-rules";
import { monthName } from "@/dashboard/dept-settings-rules";
import { DEPT_BUDGET_CEILING, LEAD_REVIEW_HOURS, deptSpent, headOf } from "@/core/org-rules";
import { deptExtras } from "@/dashboard/org";
import { packOffer } from "@/core/pack-install";
import { orgAddDeptRule, orgForgetDeptRule, orgRemoveDepartment, orgRenameDepartment, orgSetDeptBudget, orgSetDeptEmails, orgSetLeadChecks } from "@/dashboard/orgActions";
import { savePackDrafts } from "@/dashboard/packActions";
import { DeptSettingsPage } from "@/dashboard/components/deptSettingsPage";

// A department's settings page (docs/department-pages.md, "Pages instead of drawers" slice 4), in place of the sheet
// that opened over its tabs: rows that save one at a time, through the same owner-only actions Crew's department
// editor used, so every check stays where it was. ?from= is the tab Back returns to. Old ?settings links land here.
export default async function DeptSettings({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string }> }) {
  const [{ id }, sp, roster, tz, me] = await Promise.all([params, searchParams, getRoster(), getTz(), requireSession()]);
  const chart = roster.chart;
  const index = chart ? chart.departments.findIndex((d) => d.id === id) : -1;
  if (!chart || index < 0) notFound();
  const dept = chart.departments[index];
  const owner = me.role === "owner";
  const [x, offer] = await Promise.all([deptExtras(chart), owner ? packOffer(id).catch(() => null) : null]);
  const seats = chart.seats.filter((s) => s.departmentId === id);
  const head = headOf(chart, id);
  const name = (a: string) => roster.byId[a]?.name ?? a;
  const agents = seats.filter((s) => s.holder === "agent" && s.agentId).map((s) => name(s.agentId as string));
  return (
    <div style={{ "--hue": deptHue(index) } as React.CSSProperties}>
      <DeptSettingsPage key={id} owner={owner} back={{ label: dept.name, href: tabHref(id, deptTab(sp.from)) }} d={{
        id, name: dept.name, head: head?.holder === "agent" && head.agentId ? name(head.agentId) : null, agents,
        budget: dept.monthlyBudgetUsd, spent: deptSpent(chart, id, x.spend), ceiling: DEPT_BUDGET_CEILING, month: monthName(roster.now, tz),
        emails: dept.maxEmailsPerDay, companyEmails: x.companyEmails, leadChecks: dept.leadChecksDrafts, reviewHours: LEAD_REVIEW_HOURS,
        rules: x.rules.filter((r) => r.departmentId === id).map((r) => ({ id: r.id, text: r.text })),
        removable: seats.every((s) => s.holder === "open"),
        offer: offer && { to: offer.to, name: offer.name, lines: offer.lines, warns: offer.warns, drafts: offer.drafts.length },
        exportHref: owner ? exportHref(id) : null,
      }} act={{
        rename: orgRenameDepartment.bind(null, id), budget: orgSetDeptBudget.bind(null, id), emails: orgSetDeptEmails.bind(null, id),
        leadChecks: orgSetLeadChecks.bind(null, id), addRule: orgAddDeptRule.bind(null, id), forgetRule: orgForgetDeptRule, remove: orgRemoveDepartment.bind(null, id), savePack: savePackDrafts.bind(null, id),
      }} />
    </div>
  );
}
