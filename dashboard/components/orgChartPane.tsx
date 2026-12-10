// The org chart on Company > Departments (department pages slice 11; was Crew's Canvas and Edit chart). Chart is the
// board of department boxes and hand-off lines (docs/handoffs.md, slice 3), read only; Edit is the structured chart for
// seats and who sits where (docs/org-chart.md).
import type { Floor } from "@/dashboard/data";
import { deptExtras, orgView, placeDepts } from "@/dashboard/org";
import { chartHandoffs } from "@/core/handoffs";
import { agentsOnProjects } from "@/core/projects";
import { listProposals, proposalsBySeat } from "@/core/proposals";
import { orgAddDepartment, orgAddSeat, orgEditSeat, orgPlaceAgent, orgRemoveSeat, orgSetHolder } from "@/dashboard/orgActions";
import { NotInDepartment } from "./placeAgent";
import { OrgBoard } from "./orgBoard";
import { OrgChart } from "./OrgChart";

const NO_ORG = "The org chart tables aren’t up to date: apply the org chart migrations (20261115090000_org_chart.sql, 20261116090000_department_budgets.sql).";

export async function OrgChartPane({ f, edit }: { f: Floor; edit: boolean }) {
  const org = f.chart; // read once with the floor (card 302)
  if (!org) return <div className="card"><span className="sub">{NO_ORG}</span></div>;
  // the chart's lines are the hand-offs of the last 7 days, read in the same round (none before the migration)
  // "On: <project>" on each card (docs/projects.md, slice 3), in the same round
  const [extras, pending, ho, on] = await Promise.all([deptExtras(org), listProposals(["pending"]).catch(() => null), edit ? null : chartHandoffs().catch(() => null), edit ? {} : agentsOnProjects().catch(() => ({}))]);
  const v = orgView(f, org, extras, pending ? proposalsBySeat(org, pending) : {});
  if (edit) return (
    <OrgChart
      v={v}
      actions={{
        addDept: orgAddDepartment, addSeat: orgAddSeat, editSeat: orgEditSeat, removeSeat: orgRemoveSeat, setHolder: orgSetHolder,
      }}
      notInDept={<NotInDepartment agents={v.offChart} depts={placeDepts(org)} place={orgPlaceAgent} />}
    />
  );
  return (
    <>
      {v.problems.length > 0 && <div className="card" style={{ borderLeft: "4px solid var(--red)", gap: 4 }}>{v.problems.map((p) => <span key={p} style={{ fontSize: 13 }}>{p}</span>)}</div>}
      <OrgBoard f={f} v={v} rows={ho?.rows ?? []} asksBy={ho?.asksBy ?? {}} spend={extras.spend} on={on} />
      <NotInDepartment agents={v.offChart} depts={placeDepts(org)} place={orgPlaceAgent} />
    </>
  );
}
