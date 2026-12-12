import Link from "next/link";
import { packsHref } from "@/core/pack-market-view";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense, cache } from "react";
import { getFloor, requireSession, type Floor } from "@/dashboard/data";
import { goalsByDept, type GoalView } from "@/dashboard/goals";
import { GOALS_MISSING } from "@/core/goals";
import { INBOX_HREF, arrange, redOfFloor } from "@/dashboard/inbox-rules";
import { loadInbox } from "@/dashboard/inbox";
import { InboxStrip, InboxStripSkel, OpsLine } from "@/dashboard/components/inboxStrip";
import { readOpsOnce } from "@/core/ops";
import { TodayProjectsRow, TodayProjectsSkel } from "@/dashboard/components/projects";
import { todayProjects } from "@/dashboard/projects";
import { kindLabel } from "@/dashboard/components/inbox";
import { companySeat, deptOf, deptSpent, headOf, latestOutputs, monthSpendByAgent } from "@/core/org";
import { usd } from "@/core/cost-rules";
import { agentNames } from "@/core/org";
import { settingUp } from "@/core/setup";
import { firstJobView } from "@/dashboard/firstJob";
import { FirstJobCard } from "@/dashboard/components/firstJob";
import { followUpsView, skippedFindings } from "@/dashboard/followUps";
import { FollowUpsCard, SkippedFindingsCard } from "@/dashboard/components/followUps";
import { atLeast } from "@/core/roles";
import { loadBusiness } from "@/core/business";
import { UNKNOWN_BUSINESS } from "@/core/business-rules";
import { DeptTabs } from "@/dashboard/components/deptTabs";
import { GoalTiles } from "@/dashboard/components/goalTiles";
import { DraftCard } from "@/dashboard/components/department";
import { currentDraftView } from "@/dashboard/department";
import { asksOpen, deptAgentIds, deptHue, headAgentId, needsByDept, tabHref } from "@/dashboard/dept-rules";
import { COMPANY_HUE, COMPANY_TABS, COMPANY_TAB_LABEL, SCHEDULE_HREF, addDeptHref, companyAskHref, companyHref, companyReportHref, companyTab, deptView, deptViewHref, goalsWord, type CompanyTab, type DeptView } from "@/dashboard/company-rules";
import { OrgChartPane } from "@/dashboard/components/orgChartPane";
import { IntentLink } from "@/dashboard/components/intentLink";
import { controlsOn } from "@/dashboard/session";
import { SkelLine } from "@/dashboard/components/skeletons";
import { ActionButton } from "@/dashboard/components/client";
import { writeCompanyReportNow } from "@/dashboard/actions";
import { readFill } from "@/dashboard/handoff-rules";
import { agentHref, newAgentHref } from "@/dashboard/agent-page-rules";
import { NEW_AGENT } from "@/dashboard/new-agent-rules";
import { seatOf, type Org } from "@/core/org-rules";
import { stateLook, stateOf } from "@/dashboard/status";
import { md, when } from "@/dashboard/format";
import { CompanyOverview, type CoTile, type CompanyOverviewData } from "@/dashboard/components/companyOverview";
import { companyTiles, goalsTile, lastDays, revenueDays } from "@/dashboard/company-overview-rules";
import { flowColumns } from "@/core/chart-rules";
import { ScoreboardCard, ScoreboardSkel } from "@/dashboard/components/scoreboardCard";
import { TeamNeeds } from "@/dashboard/components/teamNeeds";
import { scoreRows } from "@/core/scoreboard";
import { companyRows } from "@/core/scoreboard-rules";
import { reportView } from "@/dashboard/overview-rules";
import { snapshotsSince } from "@/dashboard/overview";
import { latestReports } from "@/core/reports";
import { COMPANY_SCOPE, todayIn } from "@/core/report-rules";
import { loadHandbookRows } from "@/core/handbook";
import { HANDBOOK_HREF, draftsOf, keptOf } from "@/core/handbook-rules";
import { BrandDueCard } from "@/dashboard/components/brandDue";
import { brandDue } from "@/core/brand-onboarding-rules";
import { runLine } from "@/core/run-brief-rules";

// The Company page (docs/department-pages.md, slice 8): home, in place of the Desk and the floating Avery
// panel. The same shape as a department's page: a short header, glass tabs (Overview, the default, built to the
// approved overview canvas in overview slice 3; Departments; Goals; Approvals). Avery's chat, where her runs post,
// opens in a sheet from the header's Ask button. Every count and number on it comes from code.

const GEAR = <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1" /></svg>;
const ADD_TASK = packsHref("task");
const PLUS = <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>;
const s = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;


// every Control Room page has the same limit, so a click lands on a warm function (layout.tsx)
export const maxDuration = 300;


export default async function Company({ searchParams }: { searchParams: Promise<{ tab?: string; say?: string; ask?: string; agent?: string; edit?: string; view?: string; at?: string; days?: string; report?: string; add?: string }> }) {
  await cookies(); // per request only, so nothing here is read at build time (no database)
  const [f, setup, me, sp, biz] = await Promise.all([getFloor(), settingUp(), requireSession(), searchParams, loadBusiness().catch(() => UNKNOWN_BUSINESS)]);
  // an agent has its own page now ("Pages instead of drawers" slice 1): an old ?agent= link goes there
  if (typeof sp.agent === "string" && sp.agent !== NEW_AGENT && /^[a-z0-9_]{1,60}$/.test(sp.agent)) redirect(agentHref(sp.agent, null, readFill(sp.at, sp.days)));
  // and so has New agent (slice 2)
  if (sp.agent === NEW_AGENT) redirect(newAgentHref());
  // and so has the chief of staff's chat (slice 3)
  if (asksOpen(sp)) redirect(companyAskHref(companyTab(sp.tab), typeof sp.say === "string" ? sp.say.slice(0, 300) : undefined));
  // and so has Add a department, on the Packs page (slice 5)
  if (sp.add === "dept") redirect(addDeptHref());
  // a new business starts with setup (card 151, docs/setup.md), not an empty Company page
  if (setup) redirect("/start");
  // Company > Brand moved to the Handbook page (handbook slice 1)
  if (sp.tab === "brand") redirect(HANDBOOK_HREF);
  // Company > Approvals became the Inbox (inbox slice 1)
  if (sp.tab === "approvals") redirect(INBOX_HREF);
  const tab = companyTab(sp.tab);
  const dview = deptView(sp.view);
  const week = sp.report === "week";
  const paneKey = `${tab}:${dview}:${week ? "w" : "d"}`; // a new view streams in afresh
  const org = f.chart;
  // the same red count as the bell and the menu's Inbox (inbox slice 1)
  const waiting = redOfFloor(f);
  const seat = org ? companySeat(org) : null;
  const chiefId = seat?.holder === "agent" ? seat.agentId : null;
  // the second round, together: the chief's name if not on the crew, and the month's spend
  const [named, spend] = await Promise.all([
    chiefId && !f.byId[chiefId] ? agentNames([chiefId]).catch(() => ({} as Record<string, string>)) : Promise.resolve({} as Record<string, string>),
    monthSpendByAgent(f.crew.map((a) => a.id)).catch(() => ({} as Record<string, number>)),
  ]);
  const chief = (chiefId && (f.byId[chiefId]?.name ?? named[chiefId])) || "Avery";
  const spent = Object.values(spend).reduce((t, x) => t + x, 0);
  const budgets = org?.departments.map((d) => d.monthlyBudgetUsd) ?? [];
  const budget = budgets.length && budgets.every((b) => b != null) ? budgets.reduce((t: number, b) => t + (b ?? 0), 0) : null;
  const needsWord = `${waiting} wait${waiting === 1 ? "s" : ""} for you`;
  const depts = org?.departments.length ?? 0;

  return (
    <div className="dp co" style={{ "--hue": COMPANY_HUE } as React.CSSProperties}>
      <Link href="/settings" className="dp-ttl" aria-label="Company settings"><b>{biz.name}</b><span className={waiting ? "warn" : undefined}>{chief}{waiting ? ` · ${needsWord}` : ", chief of staff"}</span></Link>
      <div className="dp-head">
        <div className="dp-icon"><i /></div>
        {/* the Today board's header (inbox slice 1): Today, then the business and its chief of staff */}
        <div><h1>Today</h1><div className="dp-led">{biz.name} · {chief}, chief of staff</div></div>
        <div className="dp-stat">
          {waiting > 0 && <Link href={INBOX_HREF} className="dp-pill warn">{needsWord}</Link>}
          <span className="dp-pill">AI spend {usd(spent)}{budget != null ? ` of ${usd(budget)}` : ""}</span>
          {/* while the org is off nothing starts on its own: turning it on stays one tap from home (slice 11) */}
          {!f.org.on && <Link href={SCHEDULE_HREF} className="dp-pill co-org" title="Opens Settings › Schedule">Org is off · Turn on</Link>}
          <Link href="/settings" className="dp-gear" aria-label="Company settings" title="Opens Settings">{GEAR}</Link>
        </div>
      </div>
      <div className="dp-stage">
        <DeptTabs label="Today tabs" open={tab} tabs={COMPANY_TABS.map((t) => ({
          key: t, label: COMPANY_TAB_LABEL[t], href: companyHref(t), icon: t,
          count: t === "departments" ? depts : undefined,
        }))} />
        <div className="dp-pane" key={tab}>
          {/* each tab's own reads (goal numbers come from the tools) stream in under the title and tabs (card 303) */}
          <Suspense key={paneKey} fallback={<PaneSkel />}><Pane tab={tab} dview={dview} f={f} chiefId={chiefId} chief={chief} spend={spend} owner={atLeast(me.role, "owner")} approver={atLeast(me.role, "approver")} week={week} bizName={biz.name} /></Suspense>
        </div>
      </div>
    </div>
  );
}

const PaneSkel = () => <div className="dp-scroll"><div className="dp-panel"><SkelLine width="45%" /><SkelLine width="70%" /></div></div>;

type P = {
  dview: DeptView; f: Floor; chiefId: string | null; chief: string; spend: Record<string, number>; owner: boolean; approver: boolean;
  week: boolean; bizName: string;
};

async function Pane({ tab, ...p }: P & { tab: CompanyTab }) {
  if (tab === "departments") return <Departments {...p} />;
  if (tab === "goals") return <Goals {...p} />;
  return <OverviewPane {...p} />;
}

/**
 * The Overview (overview slice 3), to the canvas's Company artboard: setup's leftovers and the department being
 * drafted, the Inbox strip (inbox slice 1), the Scoreboard (scoreboard slice 2), the company report, four tiles and
 * revenue per day. Every number is worked out in code (dashboard/company-overview-rules.ts).
 */
async function OverviewPane({ f, chiefId, owner, approver, week, bizName }: P) {
  const org = f.chart;
  const now = f.now, tz = f.tz;
  const today = todayIn(tz, now);
  const from = lastDays(now, tz, 62)[0];
  const [draft, first, finish, skipped, reports, snaps, brandRows] = await Promise.all([
    currentDraftView().catch(() => null), firstJobView(f).catch(() => null), followUpsView(f).catch(() => []), skippedFindings().catch(() => []),
    latestReports(COMPANY_SCOPE).catch(() => ({ day: null, week: null })), snapshotsSince(from).catch(() => null),
    loadHandbookRows().catch(() => null),
  ]);
  const deptName = (id: string | null | undefined) => (id ? org?.departments.find((d) => d.id === id)?.name : null) ?? "Company";
  const agentDept = (aid: string) => (org ? deptOf(org, aid)?.id ?? null : null);

  const report = reportView(week ? reports.week : reports.day, {
    week, name: bizName, today, tz, coming: [], company: true,
    agentsHref: companyHref("departments"), dayHref: companyReportHref(false), weekHref: companyReportHref(true), allHref: null,
  });
  const controls = controlsOn();
  const seatOn = !!(chiefId && f.agents[chiefId]?.enabled);
  const write = (
    <ActionButton className="dp-btn" action={writeCompanyReportNow} disabled={!owner || !controls}
      title={!controls ? "Real runs are off on this OPERATOR" : !owner ? "Only the owner can write the report now" : seatOn ? "One small model call for each period, paid by the chief of staff" : "The company report is paid by the chief of staff, who is off duty"}>Write it now</ActionButton>
  );

  const t = companyTiles(snaps ?? [], now, tz);
  const tiles: CoTile[] = [
    { label: "Revenue this month", ...t.revenue },
    { label: "Cash in the bank", ...t.cash },
    { label: "Orders this month", ...t.orders },
  ];
  // goal numbers are read from the tools, so the Goals tile and each card's goal stream in after the rest (card 303)
  const goalTile = <Suspense fallback={<div className="ov-card ov-tile"><span className="ov-tl">Goals</span><b className="sm">Measuring…</b><span className="ov-ts">Reading each goal’s number</span></div>}><GoalsTileOf org={org} /></Suspense>;

  // 60 days, so the chart's 7-day average starts on its first day and the total can be set against the 30 before
  const rev = revenueDays(snaps ?? [], now, tz, 60);
  const dayWord = (k: string) => md(`${k}T12:00:00Z`, "UTC");
  const skippedDays = rev.slice(-30).filter((r) => r.usd == null).length;

  const d: CompanyOverviewData = {
    report, tiles,
    rev: flowColumns(rev.map((r) => ({ key: r.key, v: r.usd })), { window: 30, money: true, noun: "revenue", dayWord }),
    revGaps: skippedDays > 0,
    revNote: snaps == null ? "The daily numbers can’t be read right now." : null,
    revEmpty: skippedDays === 30,
  };
  // the handbook card stays until the walk's interview sections are kept (brand book onboarding slice 1, handbook slice 1); a failed read shows none
  const due = brandRows ? brandDue(keptOf(brandRows), draftsOf(brandRows)) : null;
  const before = (due || draft || first || finish.length > 0 || skipped.length > 0) ? (
    <>
      {due && <BrandDueCard d={due} />}
      {draft && <DraftCard v={draft} owner={owner} />}
      {first && <FirstJobCard v={first} owner={owner} />}
      {finish.length > 0 && <FollowUpsCard items={finish} owner={owner} />}
      {skipped.length > 0 && <SkippedFindingsCard items={skipped} approver={approver} />}
    </>
  ) : null;
  const addTask = <Link href={ADD_TASK} className="dp-newline">{PLUS}<span><b>Add a task.</b> Pick another chore from the task list for an agent to take on.</span></Link>;
  // the Scoreboard (scoreboard slice 2): every agent on duty, its own reads streamed in their own frame
  const board = <Suspense fallback={<ScoreboardSkel />}><CompanyScoreboard f={f} agentDept={(aid) => { const id = agentDept(aid); return id ? deptName(id) : null; }} /></Suspense>;
  // the Inbox strip (inbox slice 1): the Inbox's own cards and order, read in its own frame so the rest draws first
  const inbox = <Suspense fallback={<InboxStripSkel />}><TodayInbox f={f} approver={approver} /></Suspense>;
  // Projects (docs/projects.md, slice 1): up to four active projects under the Scoreboard; it streams in its own frame
  const projects = <Suspense fallback={<TodayProjectsSkel />}><TodayProjects f={f} /></Suspense>;
  return <CompanyOverview d={d} write={write} before={before} after={addTask} goalTile={goalTile} board={board} inbox={inbox} projects={projects} />;
}

/** The Inbox strip's read: the same loader as the Inbox, without History. */
async function TodayInbox({ f, approver }: { f: Floor; approver: boolean }) {
  const d = await loadInbox(f, false).catch(() => null);
  if (!d) return <InboxStripSkel />;
  // the Ops check line streams in its own frame, so the full check never holds up the cards
  return <InboxStrip rows={arrange(d.cards, null, kindLabel)} now={f.now} approver={approver} ops={<Suspense fallback={null}><TodayOps /></Suspense>} />;
}

/** Today's Ops check line (docs/ops.md, slice 2): Fix-now and Worth-a-look counts from the full check. */
async function TodayOps() {
  const ops = await readOpsOnce().catch(() => null);
  if (!ops) return null;
  return <OpsLine fix={ops.findings.filter((x) => x.level === "fix").length} look={ops.findings.filter((x) => x.level === "look").length} />;
}

/** Each goal measured once per request, shared by the Goals tile and the department cards. */
const goalsOnce = cache((org: Org) => goalsByDept(org).catch(() => null));

/** The Goals tile: how many goals are on track and which are behind, measured in code (streams in). */
async function GoalsTileOf({ org }: { org: Org | null }) {
  const goals = org ? await goalsOnce(org) : null;
  if (!org || goals == null) return <Link href={companyHref("goals")} className="ov-card ov-tile"><span className="ov-tl">Goals</span><b className="sm">Not measured</b><span className="ov-ts">{GOALS_MISSING}</span></Link>;
  const g = goalsTile(org.departments.flatMap((d) => goals[d.id] ?? []));
  return (
    <Link href={companyHref("goals")} className="ov-card ov-tile">
      <span className="ov-tl">Goals</span>
      {g.total ? <b>{g.ok}<span className="co-unit"> of {g.total} on track</span></b> : <b className="sm">None yet</b>}
      <span className="ov-ts">{g.sub}</span>
    </Link>
  );
}

/** The Company Scoreboard: a row per agent on duty, behind first (scoreboard slice 2; decided 2026-12-07), under the
 *  team lines of What needs you from the same rows (hire, train and retire slice 3). */
async function CompanyScoreboard({ f, agentDept }: { f: Floor; agentDept: (agentId: string) => string | null }) {
  const on = f.crew.filter((a) => f.agents[a.id]?.enabled).map((a) => a.id);
  const rows = await scoreRows(on, f, agentDept, f.tz).catch(() => null);
  if (rows == null) return <ScoreboardCard rows={[]} empty="The scoreboard can’t be read right now." />;
  return <><TeamNeeds rows={rows} tz={f.tz} /><ScoreboardCard rows={companyRows(rows)} empty="No agents on duty yet. Put one on duty from its page and its number shows here." /></>;
}

/** One card per department: its head, who is on duty, what needs you, its goals and spend, its head's latest line. */
/** Cards or the living org chart (and its editor), switched in the address (slice 11). */
function DeptViews({ dview }: { dview: DeptView }) {
  return (
    <div className="co-dtools">
      <nav className="co-vseg" aria-label="Departments view">
        {(["cards", "chart"] as const).map((v) => <IntentLink key={v} href={deptViewHref(v)} className={dview === v || (v === "chart" && dview === "edit") ? "on" : ""} aria-current={dview === v ? "page" : undefined}>{v === "cards" ? "Cards" : "Chart"}</IntentLink>)}
      </nav>
      <span className="sp" />
      {dview === "chart" && <Link href={deptViewHref("edit")} className="co-linkbtn">Edit seats and who sits where</Link>}
    </div>
  );
}

async function Departments({ f, spend, dview, owner }: P) {
  const org = f.chart;
  if (dview !== "cards") return <div className="dp-scroll"><DeptViews dview={dview} /><OrgChartPane f={f} edit={dview === "edit"} /></div>;
  if (!org) return <div className="dp-scroll"><div className="dp-panel"><span className="dp-note">The org chart tables aren’t up to date: apply the org chart migrations.</span></div></div>;
  const goals = await goalsByDept(org).catch(() => null);
  const heads = org.departments.map((d) => headAgentId(org, d.id)).filter((x): x is string => !!x);
  const outs = await latestOutputs(heads).catch(() => ({} as Awaited<ReturnType<typeof latestOutputs>>));
  const byDept = needsByDept(org.departments.map((d) => d.id), f.approvalOwners.map((o) => o.dept)).byDept;
  return (
    <div className="dp-scroll">
      <DeptViews dview={dview} />
      <div className="co-cards">
        {org.departments.map((d, i) => {
          const headId = headAgentId(org, d.id), seat = headOf(org, d.id), head = headId ? f.byId[headId] : null;
          const ids = deptAgentIds(org, d.id).filter((a) => f.byId[a]);
          const onDuty = ids.filter((a) => f.agents[a]?.enabled).length;
          const need = byDept[d.id] ?? 0;
          const mine = goals?.[d.id] ?? [];
          const used = deptSpent(org, d.id, spend);
          const pct = d.monthlyBudgetUsd ? Math.min(100, (used / d.monthlyBudgetUsd) * 100) : null;
          const word = headId && outs[headId] ? runLine({ summary: outs[headId].summary }) : null;
          return (
            <Link key={d.id} href={tabHref(d.id, "overview")} className="co-card" style={{ "--hue": deptHue(i) } as React.CSSProperties}>
              <div className="co-card-h"><i /><b>{d.name}</b>{need > 0 ? <span className="co-chip warn">{need} need{need === 1 ? "s" : ""} you</span> : <span className="co-chip ok">All clear</span>}</div>
              <div className="co-led">{head ? `${head.name}, ${seat?.title ?? "head"}` : seat?.holder === "owner" ? "You lead it" : "No head yet"} · {s(onDuty, "agent")} on duty</div>
              <div className="co-goal">{goals == null ? GOALS_MISSING : <><b>{goalsWord(mine.map((g) => g.status))}</b>{mine[0] ? ` ${mine[0].title}: ${mine[0].line}` : ""}</>}</div>
              <div className="co-spend"><span>AI spend {usd(used)}{d.monthlyBudgetUsd != null ? ` of ${usd(d.monthlyBudgetUsd)}` : ""}</span>{pct != null && <div className="dp-bar"><i style={{ width: `${Math.max(2, pct)}%` }} /></div>}</div>
              {word && head && <div className="co-word"><b>{head.name}:</b> {word}</div>}
            </Link>
          );
        })}
      </div>
      <Unplaced f={f} />
      <Link href={ADD_TASK} className="dp-newline">{PLUS}<span><b>Add a task.</b> Pick a chore from the task list. It becomes an agent in its department, off duty until you approve its playbook.</span></Link>
      <Link href={addDeptHref()} className="dp-newline">{PLUS}<span><b>Add a department.</b> Start from a pack, or Avery interviews you in the chat (what to track, goals, which tools), then proposes a head, agents and a monthly cost for your OK.</span></Link>
      {owner && <Link href={newAgentHref()} className="dp-newline">{PLUS}<span><b>New agent.</b> Build one yourself on a blank agent page: its job, what it runs on, reads, when it runs and where it sits. It starts off duty.</span></Link>}
    </div>
  );
}

/** The chief of staff and every agent in no department: a row each, opening its sheet here (slice 9). */
function Unplaced({ f }: { f: Floor }) {
  const org = f.chart;
  const ids = f.crew.filter((a) => !(org && seatOf(org, a.id)?.departmentId && org.departments.some((d) => d.id === seatOf(org, a.id)!.departmentId))).map((a) => a.id);
  if (!ids.length) return null;
  return (
    <div className="dp-panel co-unplaced">
      <div className="dp-panel-h"><h3>Not in a department</h3><span className="sp" /><span className="dp-note">Your chief of staff and any agent without a department. Ask in the chat to move one into a department.</span></div>
      {ids.map((aid) => {
        const a = f.byId[aid];
        const st = stateOf(a, f.agents[aid], f.runs, f.spentToday[aid] ?? 0);
        const last = f.runs.find((r) => r.agent_id === aid && r.status !== "skipped");
        const dot = st === "running" ? "live" : st === "over" ? "bad" : st === "active" || st === "manual" ? "" : "off";
        return (
          <div key={aid} className="dp-agent">
            <span className={`dp-dot ${dot}`} title={stateLook(st, f.org.on).label} />
            <Link href={agentHref(aid)} className="dp-hit" aria-label={`Open ${a.name}`} /><div className="dp-nm"><b>{a.name}</b><span>{a.role}</span></div>
            <div className="dp-last"><small>{last ? when(last.started_at, f.tz) : "Never run"}</small>{last ? (last.status === "running" ? "Working now." : runLine(last, 200) || (last.status === "failed" ? "The run failed." : "Done.")) : a.job}</div>
          </div>
        );
      })}
    </div>
  );
}

/** Every goal, by department: the same tiles as each department's Goals tab. */
async function Goals({ f }: P) {
  const org = f.chart;
  const goals = org ? await goalsByDept(org).catch(() => null) : null;
  if (!org || goals == null) return <div className="dp-scroll"><div className="dp-panel"><span className="dp-note">{GOALS_MISSING}</span></div></div>;
  const heads = org.departments.map((d) => headAgentId(org, d.id)).filter((x): x is string => !!x);
  const outs = await latestOutputs(heads).catch(() => ({} as Awaited<ReturnType<typeof latestOutputs>>));
  const shown = org.departments.map((d, i) => ({ d, i, mine: goals[d.id] ?? [] as GoalView[] })).filter((x) => x.mine.length);
  return (
    <div className="dp-scroll">
      {shown.map(({ d, i, mine }) => {
        const headId = headAgentId(org, d.id);
        const word = headId && outs[headId] ? { who: f.byId[headId]?.name ?? headId, text: runLine({ summary: outs[headId].summary }) } : null;
        return (
          <section key={d.id} className="co-gsec" style={{ "--hue": deptHue(i) } as React.CSSProperties}>
            <header><i />{d.name}<Link href={tabHref(d.id, "goals")} className="dp-btn">Open</Link></header>
            <GoalTiles goals={mine} word={word} dept={d.name} />
          </section>
        );
      })}
      {!shown.length && <div className="dp-panel"><span className="dp-note">No goals yet. Give each department one, with a measure code can count, by telling its head in its chat.</span></div>}
      {shown.length > 0 && <span className="dp-note">Every number is measured in code. To set or change a goal, tell that department’s head in its chat: a goal steers its agents, so it comes back as a card for your OK.</span>}
    </div>
  );
}

/** Today's Projects row (projects slice 1): nothing when there are none, or before the migration. */
async function TodayProjects({ f }: { f: Floor }) {
  return <TodayProjectsRow d={await todayProjects(f).catch(() => null)} />;
}
