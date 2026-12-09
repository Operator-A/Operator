import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { deleteChain, discardChainDraft, previewChain, realRun, rehireAgent, runChainNow, saveChain, writeReportNow } from "@/dashboard/actions";
import { getApprovals, getChainOks, getChains, getCounts, getOrgSwitch, getRoster, getTz, requireSession, rulesFor, type ApprovalItem, type ApprovalsView } from "@/dashboard/data";
import { ChainsBoard } from "@/dashboard/components/chains";
import { DEPT_TABS, TAB_LABEL, askHref, asksOpen, deptAgentIds, exportHref, deptHue, deptTab, goalPageHref, headAgentId, newGoalHref, hireHref, needsByDept, settingsHref, tabHref, type DeptTab } from "@/dashboard/dept-rules";
import { oldExport } from "@/dashboard/dept-settings-rules";
import { fillSeatHref, readSeat } from "@/core/pack-market-view";
import { Suspense, cache } from "react";
import { GoalChart, GoalTile, Overview, type OverviewData } from "@/dashboard/components/overview";
import { readingsFor } from "@/core/goal-readings";
import { lineHead, lineView } from "@/core/chart-rules";
import { chainRows, deptCards, deptChains, inClaude } from "@/dashboard/overview";
import { dayKey, draftOutcomes, isWork, lastWeek, recentFailures, reportView, runsPerDay } from "@/dashboard/overview-rules";
import { latestReports } from "@/core/reports";
import { todayIn } from "@/core/report-rules";
import { md } from "@/dashboard/format";
import { trustView } from "@/dashboard/trust";
import { DeptTabs } from "@/dashboard/components/deptTabs";
import { goalsByDept, type GoalView } from "@/dashboard/goals";
import { GOALS_MISSING } from "@/core/goals";
import { headOf, below, deptSpent, latestOutputs, monthSpendByAgent } from "@/core/org";
import { usd } from "@/core/cost-rules";
import { firstSentence } from "@/dashboard/desk";
import { nextRuns, schedWords } from "@/dashboard/schedule";
import { stateLook, stateOf } from "@/dashboard/status";
import { when } from "@/dashboard/format";
import { controlsOn } from "@/dashboard/session";
import { MODEL_LIST } from "@/integrations/models";
import { ActionButton } from "@/dashboard/components/client";
import { ApprovalCard, ChainOkCard } from "@/dashboard/components/approvalBits";
import { okChainHref } from "@/core/chain-ok-rules";
import { agentHref, newAgentHref } from "@/dashboard/agent-page-rules";
import { SkelPane } from "@/dashboard/components/skeletons";
import { readFill } from "@/dashboard/handoff-rules";
import { NEW_AGENT } from "@/dashboard/new-agent-rules";
import { PackBanner } from "@/dashboard/components/packBanner";
import { seatFits } from "@/core/pack-install-rules";
import { GoalTiles } from "@/dashboard/components/goalTiles";
import { MAX_GOALS_PER_DEPT } from "@/core/goal-rules";
import { approvalsHistoryHref } from "@/dashboard/company-rules";
import { RetiredList } from "@/dashboard/components/agentLife";
import { retiredIn } from "@/core/lifecycle";
import { retiredLine } from "@/core/lifecycle-rules";
import { WidgetGrid } from "@/dashboard/components/widgetGrid";
import { ScoreboardCard, ScoreboardSkel } from "@/dashboard/components/scoreboardCard";
import { TeamNeeds } from "@/dashboard/components/teamNeeds";
import { scoreRows } from "@/core/scoreboard";
import { sortRows } from "@/core/scoreboard-rules";
import { deptLayout, lastLayoutSave, layoutEditData } from "@/dashboard/widgets";
import { LayoutEditor, type ResetTo } from "@/dashboard/components/layoutEditor";
import { DEFAULT_LAYOUT, flatten, layoutSource } from "@/core/layout-edit-rules";
import { saveLayout } from "@/dashboard/packActions";
import { packResetLayout } from "@/core/pack-install";
import { widgetNeeds, type Layout } from "@/core/widget-rules";
import { AGENT_PACKS, PACKS } from "@/core/packs";
import { agentPacksHere } from "@/dashboard/packMarket";

// Try it on the Chains tab dry-runs up to eight agents in a row.
export const maxDuration = 300;

const GEAR = <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1" /></svg>;

// A department's page (docs/department-pages.md), built to the approved mockups: a short header, glass tabs
// floating over the content (Overview, the default; Agents; Goals; Chains; Approvals). The chat with the head,
// where every run of the department posts its checklist, result and drafts, opens in a sheet from the header's
// Ask button (overview slice 1). Every count and number on it is worked out in code.

const NO_ORG = "The org chart tables aren’t up to date: apply the org chart migrations.";
const s = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const ASK = <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" /></svg>;
const PLUS = <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>;

export default async function DeptPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string; agent?: string; say?: string; ask?: string; edit?: string; settings?: string; at?: string; days?: string; chain?: string; new?: string; report?: string; installed?: string; fill?: string; pack?: string; layout?: string; export?: string }> }) {
  // the pieces this page shows, in one round (card 304): the crew and its runs, what waits on you, the time zone, the org switch
  const [{ id }, sp, roster, counts, tz, org, me] = await Promise.all([params, searchParams, getRoster(), getCounts(), getTz(), getOrgSwitch(), requireSession()]);
  // an agent has its own page now ("Pages instead of drawers" slice 1): an old ?agent= link goes there
  if (typeof sp.agent === "string" && sp.agent !== NEW_AGENT && /^[a-z0-9_]{1,60}$/.test(sp.agent)) redirect(agentHref(sp.agent, null, readFill(sp.at, sp.days)));
  // and so has New agent (slice 2)
  if (sp.agent === NEW_AGENT) redirect(newAgentHref(id));
  // and so has the head's chat (slice 3)
  if (asksOpen(sp)) redirect(askHref(id, deptTab(sp.tab), typeof sp.say === "string" ? sp.say.slice(0, 300) : null));
  // and so have its settings and Export (slice 4)
  if (sp.settings != null) redirect(settingsHref(id, deptTab(sp.tab)));
  const exp = oldExport(sp.export);
  if (exp) redirect(exportHref(id, exp.agent));
  // and so has Fill from a pack, on the Packs pages (slice 5)
  const fillSeat = readSeat(sp.fill);
  if (fillSeat) redirect(fillSeatHref(fillSeat, typeof sp.pack === "string" && /^[a-z0-9-]{1,40}$/.test(sp.pack) ? sp.pack : null));
  const chart = roster.chart;
  if (!chart) return <div className="card"><span className="sub">{NO_ORG}</span></div>;
  const index = chart.departments.findIndex((d) => d.id === id);
  if (index < 0) notFound();
  const dept = chart.departments[index];
  const tab = deptTab(sp.tab);
  const waiting = needsByDept(chart.departments.map((d) => d.id), counts.approvalOwners.map((o) => o.dept)).byDept[id] ?? 0;
  const headId = headAgentId(chart, id), head = headId ? roster.byId[headId] : null, headSeat = headOf(chart, id);
  const ids = deptAgentIds(chart, id).filter((a) => roster.byId[a]);
  // together, not one after the other (click-speed slice 3)
  const [spend, goals, look] = await Promise.all([monthSpendByAgent(ids).catch(() => ({} as Record<string, number>)), tab === "goals" ? goalsByDept(chart) : undefined, deptLayout(id).catch(() => ({ layout: null, pack: null }))]);
  const pack = look.pack ? PACKS.find((p) => p.id === look.pack!.id) : undefined;
  const spent = deptSpent(chart, id, spend);
  const goalCount = goals ? (goals[id] ?? []).length : undefined;
  const title = headSeat?.title ?? "head";
  const led = head ? `Led by ${head.name}, your ${title}` : headSeat?.holder === "owner" ? `You lead ${dept.name}` : "No head yet";
  const needs = `${waiting} need${waiting === 1 ? "s" : ""} you`;

  return (
    <div className="dp" style={{ "--hue": deptHue(index) } as React.CSSProperties}>
      <Link href={settingsHref(id, tab)} className="dp-ttl" aria-label={`${dept.name} settings`}><b>{dept.name}</b><span className={waiting ? "warn" : undefined}>{head ? `${head.name}, ${title}` : led}{waiting ? ` · ${needs}` : ""}</span></Link>
      <div className="dp-head">
        <div className="dp-icon"><i /></div>
        <div><h1>{dept.name}</h1><div className="dp-led">{led} · {s(ids.length, "agent")}{look.pack && <span className="dp-from"> · From the {pack?.name ?? look.pack.id} pack, version {look.pack.version}</span>}</div></div>
        <div className="dp-stat">
          <span className="dp-pill">AI spend {usd(spent)}{dept.monthlyBudgetUsd != null ? ` of ${usd(dept.monthlyBudgetUsd)}` : ""} this month</span>
          {waiting > 0 && <Link href={tabHref(id, "approvals")} className="dp-pill warn">{needs}</Link>}
          <Link href={askHref(id, tab)} className="dp-ask">{ASK}{head ? `Ask ${head.name}` : "Ask"}</Link>
          <Link href={settingsHref(id, tab)} className="dp-gear" aria-label={`${dept.name} settings`} title="Department settings">{GEAR}</Link>
        </div>
      </div>
      <div className="dp-stage">
        <DeptTabs label={`${dept.name} tabs`} open={tab} tabs={DEPT_TABS.map((t) => ({
          key: t, label: TAB_LABEL[t], href: tabHref(id, t), icon: t,
          count: t === "agents" ? ids.length : t === "goals" ? goalCount : t === "approvals" ? waiting : undefined, red: t === "approvals",
        }))} />
        <div className="dp-pane" key={tab}>
          {/* the tabs and header draw first; the pane streams in (click-speed slice 4) */}
          <Suspense key={tab} fallback={<SkelPane />}><Pane tab={tab} id={id} name={dept.name} title={title} roster={roster} counts={counts} tz={tz} orgOn={org.on} owner={me.role === "owner"} goals={goals} layout={look.layout} waiting={waiting} chain={typeof sp.chain === "string" ? sp.chain.slice(0, 40) : undefined} startWith={typeof sp.new === "string" ? sp.new.slice(0, 80) : undefined} week={sp.report === "week"} fromPack={!!look.pack} installed={sp.installed != null} canEdit={me.role !== "viewer"} editing={tab === "overview" && sp.layout === "edit" && me.role !== "viewer"} me={me.email} /></Suspense>
        </div>
      </div>
      <Link href={askHref(id, tab)} className="dp-askfab" aria-label={head ? `Ask ${head.name}` : `Ask about ${dept.name}`}>{ASK}</Link>
    </div>
  );
}

type Roster = Awaited<ReturnType<typeof getRoster>>;
type Counts = Awaited<ReturnType<typeof getCounts>>;
type P = { id: string; name: string; title: string; roster: Roster; counts: Counts; tz: string; orgOn: boolean; owner?: boolean; goals?: Record<string, GoalView[]> | null; say?: string; chain?: string; startWith?: string; waiting?: number; week?: boolean; layout?: Layout | null; fromPack?: boolean; installed?: boolean; canEdit?: boolean; editing?: boolean; me?: string };

async function Pane({ tab, ...p }: P & { tab: DeptTab }) {
  if (tab === "goals") return <Goals {...p} />;
  if (tab === "approvals") return <Approvals {...p} />;
  if (tab === "overview") return <OverviewPane {...p} />;
  if (tab === "chains") return <Chains {...p} />;
  return <Agents {...p} />;
}

/** The Overview (overview slice 1): what needs you, the Scoreboard, tiles, charts, the agents and the chains, all counted in code. */
async function OverviewPane({ id, name, roster, tz, orgOn, waiting = 0, owner, week: weekView = false, layout = null, fromPack = false, installed = false, canEdit = false, editing = false, me = "" }: P) {
  const chart = roster.chart!;
  const now = roster.now;
  if (editing) return <LayoutEditPane id={id} roster={roster} tz={tz} layout={layout} fromPack={fromPack} />;
  const ids = deptAgentIds(chart, id).filter((a) => roster.byId[a]);
  const mine = new Set(ids);
  const runs = roster.runs.filter((r) => mine.has(r.agent_id));
  const names = Object.fromEntries(Object.values(roster.byId).map((a) => [a.id, a.name]));
  const chains = deptChains(roster.chains, id, ids);
  // only what the widgets on the page show (packs slice 2); the default Overview reads all of it, as before
  const need = widgetNeeds(layout);
  const [claude, cards, chainList, trust, reports] = await Promise.all([
    need.has("claude") ? inClaude(ids) : new Set<string>(), need.has("cards") ? deptCards(id, now).catch(() => []) : [],
    need.has("chains") ? chainRows(chains, names, now).catch(() => []) : [],
    need.has("trust") ? trustView(ids).catch(() => null) : null, need.has("reports") ? latestReports(id).catch(() => ({ day: null, week: null })) : { day: null, week: null },
  ]);
  const week = lastWeek(runs, now);
  const bars = runsPerDay(runs, now, tz, 14);
  const dayWord = (k: string) => md(`${k}T12:00:00Z`, "UTC");
  const failures = recentFailures(runs, now);
  const pendingCards = cards.filter((c) => c.status === "pending").sort((a, b) => a.created_at.localeCompare(b.created_at));
  const oldest = pendingCards[0]?.created_at;
  // the action type in this department nearest its next trust level, while it is still at Draft
  const near = (trust?.lines ?? []).filter((l) => mine.has(l.agentId) && l.level === "draft" && l.clean > 0).sort((a, b) => b.clean - a.clean)[0];
  const reportHref = (w: boolean) => (w ? `${tabHref(id, "overview")}?report=week` : tabHref(id, "overview"));
  const report = reportView(weekView ? reports.week : reports.day, {
    week: weekView, name, today: todayIn(tz, now), tz,
    coming: ids.flatMap((aid) => nextRuns(roster.byId[aid].schedule, now, weekView ? 7 : 2, tz).map((at) => ({ agent: roster.byId[aid].name, at }))),
    agentsHref: tabHref(id, "agents"), dayHref: reportHref(false), weekHref: reportHref(true), allHref: `/activity?dept=${encodeURIComponent(id)}`,
  });
  const controls = controlsOn();
  const write = (
    <ActionButton className="dp-btn" action={writeReportNow.bind(null, id)} disabled={!owner || !controls}
      title={!controls ? "Real runs are off on this OPERATOR" : !owner ? "Only the owner can write the report now" : "One small model call for each period, paid by the department head"}>Write it now</ActionButton>
  );
  const d: OverviewData = {
    name, report,
    needs: [
      ...(waiting > 0 ? [{ kind: "approve" as const, title: `${waiting} draft${waiting === 1 ? "" : "s"} waiting for your OK.`, sub: `Everything ${name}’s agents drafted, in one place.`, href: tabHref(id, "approvals"), btn: "Review" }] : []),
      ...failures.map((r) => ({ kind: "failed" as const, title: `${names[r.agent_id] ?? r.agent_id}’s run on ${when(r.started_at, tz)} stopped.`, sub: firstSentence(r.error ?? r.summary ?? "It failed.", 140), href: `/runs/${r.id}`, btn: "Open run" })),
    ],
    week, waiting,
    waitingSub: waiting === 0 ? "Nothing waiting" : oldest ? `Oldest from ${dayKey(oldest, tz) === dayKey(now, tz) ? "today" : when(oldest, tz)}` : "Drafts and chain OKs",
    claudeCount: ids.filter((a) => claude.has(a)).length,
    bars: bars.map((b) => ({ ...b, tip: `${dayWord(b.key)}: ${b.finished} finished${b.failed ? `, ${b.failed} failed` : ""}` })),
    barLabels: [dayWord(bars[0].key), dayWord(bars[Math.floor(bars.length / 2)].key), "Today"],
    drafts: draftOutcomes(cards, now),
    trust: near ? `${near.name}’s ${near.what}: ${near.words}` : null,
    agents: ids.map((aid) => {
      const a = roster.byId[aid];
      const last = runs.find((r) => r.agent_id === aid && isWork(r));
      const next = nextRuns(a.schedule, now, 1, tz)[0];
      const model = MODEL_LIST.find((m) => m.id === (a.model ?? roster.agents[aid]?.model))?.label ?? null;
      return {
        id: aid, name: a.name, initial: (a.name.trim()[0] ?? "?").toUpperCase(), hue: a.hue ?? "#C9C9D0",
        where: claude.has(aid) ? "runs in Claude" : model ?? "in OPERATOR",
        next: next ? `Next: ${when(next, tz)}` : schedWords(a.schedule) === "Manual only" ? "By hand" : schedWords(a.schedule),
        last: last ? firstSentence(last.summary ?? (last.status === "failed" ? last.error ?? "The run failed." : "Working now."), 160) : a.job,
        state: !last ? "Never run" : last.status === "running" ? "Running now" : `${last.status === "failed" ? "Failed" : "Finished"} ${when(last.started_at, tz)}`,
        bad: last?.status === "failed", href: agentHref(aid),
      };
    }),
    agentsHref: tabHref(id, "agents"),
    chains: chainList.map((c) => ({
      key: c.key, name: c.name, on: c.on, href: `${tabHref(id, "chains")}&chain=${encodeURIComponent(c.key)}`,
      steps: c.steps.map((n, i) => ({ name: n, state: c.last?.steps[i] ?? "not_reached" })),
      when: c.last ? when(c.last.at, tz) : null,
    })),
    chainsHref: tabHref(id, "chains"),
  };
  const goal = <Suspense fallback={<div className="ov-card ov-tile"><span className="ov-tl">Goal</span><span className="ov-ts">Measuring…</span></div>}><GoalOf id={id} chart={chart} /></Suspense>;
  const goalChart = <Suspense fallback={null}><GoalChartOf id={id} chart={chart} tz={tz} now={now} orgOn={orgOn} /></Suspense>;
  // a department from a pack: what's left to turn it on, streamed in on its own (packs slice 3)
  const banner = (
    <>
      {fromPack && <Suspense fallback={null}><PackBanner deptId={id} name={name} installed={installed} names={names} /></Suspense>}
      {canEdit && (layout ? <Suspense fallback={<LayoutTop id={id} source="" />}><LayoutSource id={id} layout={layout} fromPack={fromPack} me={me} /></Suspense> : <LayoutTop id={id} source="The usual Overview" />)}
    </>
  );
  // the Scoreboard (scoreboard slice 2): every agent here, on duty or not, its own reads streamed in their own frame
  const board = <Suspense fallback={<ScoreboardSkel />}><DeptScoreboard ids={ids} roster={roster} tz={tz} name={name} /></Suspense>;
  if (layout) return <WidgetGrid layout={layout} d={d} write={write} goal={goal} goalChart={goalChart} banner={banner} ctx={{ today: todayIn(tz, now), names, agentsHref: tabHref(id, "agents"), board }} />;
  return <Overview d={d} write={write} goal={goal} goalChart={goalChart} banner={banner} board={board} />;
}

/** A department's Scoreboard: all of its agents, off-duty ones last, each with its stage chip, under the team lines of
 *  What needs you (hire, train and retire slice 3; the chip replaced the off-duty chip). */
async function DeptScoreboard({ ids, roster, tz, name }: { ids: string[]; roster: Roster; tz: string; name: string }) {
  const rows = await scoreRows(ids, roster, () => null, tz).catch(() => null);
  if (rows == null) return <ScoreboardCard rows={[]} empty="The scoreboard can’t be read right now." />;
  return <><TeamNeeds rows={rows} tz={tz} /><ScoreboardCard rows={sortRows(rows)} empty={`No agents in ${name} yet.`} /></>;
}

/** Edit layout above the Overview, for the owner and approvers (packs slice 5), with where the layout came from. */
const LayoutTop = ({ id, source }: { id: string; source: string }) => (
  <div className="le-top"><span className="t">{source}</span><Link href={`${tabHref(id, "overview")}?layout=edit`} scroll={false} className="dp-btn sm">✎ Edit layout</Link></div>
);

async function LayoutSource({ id, layout, fromPack, me }: { id: string; layout: Layout; fromPack: boolean; me: string }) {
  const [last, pack] = await Promise.all([lastLayoutSave(id).catch(() => null), fromPack ? packResetLayout(id).catch(() => null) : null]);
  return <LayoutTop id={id} source={layoutSource(layout, pack, last, me)} />;
}

/** The layout editor (packs slice 5): the layout's widgets, or the usual Overview's, never an empty page. */
async function LayoutEditPane({ id, roster, tz, layout, fromPack }: { id: string; roster: Roster; tz: string; layout: Layout | null; fromPack: boolean }) {
  const chart = roster.chart!;
  const agents = deptAgentIds(chart, id).filter((a) => roster.byId[a]).map((a) => ({ id: a, name: roster.byId[a].name }));
  const today = todayIn(tz, roster.now);
  const from = dayKey(Date.parse(`${today}T12:00:00Z`) - 92 * 864e5, "UTC");
  const [data, pack] = await Promise.all([layoutEditData(agents, from), fromPack ? packResetLayout(id).catch(() => null) : null]);
  const reset: ResetTo = pack ? {
    label: "Reset to the pack’s layout", title: "Reset to the pack’s layout?", sub: `${pack.name} pack, version ${pack.version}`, items: flatten(pack.layout),
    body: `Your changes are replaced by the ${s(flatten(pack.layout).length, "widget")} the pack lays out. Nothing else in the department changes.`,
  } : {
    label: "Reset to the usual Overview", title: "Reset to the usual Overview?", sub: "What a department shows with no layout of its own", items: null,
    body: "Your changes are replaced by the usual Overview, and saving clears this department’s own layout. Nothing else in the department changes.",
  };
  return (
    <div className="dp-scroll">
      <LayoutEditor deptId={id} start={flatten(layout ?? DEFAULT_LAYOUT)} agents={data.agents} snaps={data.snaps} today={today} reset={reset}
        backHref={tabHref(id, "overview")} agentsHref={tabHref(id, "agents")} save={saveLayout} />
    </div>
  );
}

/** The goal tile: the department's first goal, measured in code (streams in after the rest of the page). */
/** Each goal measured once per request, shared by the goal tile and the goal line. */
const goalsOnce = cache((chart: NonNullable<Roster["chart"]>) => goalsByDept(chart).catch(() => null));

async function GoalOf({ id, chart }: { id: string; chart: NonNullable<Roster["chart"]> }) {
  const goals = await goalsOnce(chart);
  const g = goals?.[id]?.[0];
  return <GoalTile title={g?.title ?? null} line={g ? g.line : goals == null ? GOALS_MISSING : "Set one from the Goals tab."} pct={g?.pct ?? null} href={tabHref(id, "goals")} />;
}

/** The goal line (overview slice 4): the department's first goal, one saved reading a day, against its target. */
async function GoalChartOf({ id, chart, tz, now, orgOn }: { id: string; chart: NonNullable<Roster["chart"]>; tz: string; now: number; orgOn: boolean }) {
  const goals = await goalsOnce(chart);
  const g = goals?.[id]?.[0];
  if (!g) return null;
  const today = todayIn(tz, now);
  const from = dayKey(Date.parse(`${today}T12:00:00Z`) - 29 * 864e5, "UTC");
  const readings = (await readingsFor([g.id], from).catch(() => ({} as Record<string, { day: string; value: number }[]>)))[g.id] ?? [];
  const fmt = (v: number) => (Math.abs(v) >= 1000 ? Math.round(v).toLocaleString("en-US") : String(Math.round(v * 100) / 100));
  const day = (ms: number) => md(new Date(ms).toISOString(), "UTC");
  // one reading a day, placed at noon UTC of its day; a paused goal draws no target
  const pts = readings.filter((r) => Number.isFinite(r.value)).map((r) => ({ t: Date.parse(`${r.day}T12:00:00Z`), v: r.value }));
  const target = g.paused ? null : g.target;
  const view = lineView({ pts, now, target, better: g.better, word: fmt, dayWord: day, quietWhy: { orgOn, onDuty: null, lastRunAt: null, name: null } });
  if (view.quiet && orgOn) view.quiet.sub = g.paused ? "The goal is paused" : "No reading was saved";
  const head = lineHead(view.pts, { target, better: g.better, word: fmt, dayWord: day, now });
  const n = view.pts.length;
  return (
    <GoalChart title={g.title} href={goalPageHref(g.id)} view={view} head={head} value={n ? view.pts[n - 1].value : null}
      status={n && !g.paused && g.statusLabel ? { word: g.statusLabel, good: ["on_track", "reached", "done"].includes(g.status) } : null}
      note={n >= 2 ? `${n} readings in the last 30 days, one saved each morning and measured in code.${n < 30 ? " Days with no reading are dotted." : ""}`
        : n === 1 ? "One reading so far. The line draws from the second day, as one reading is saved each morning."
        : "No readings yet. One is saved each morning from now on, and the line draws from the second day."} />
  );
}

/** The chat: the conversation with the head and every run of the department, with its drafts as approval cards. */
/** Who works here, as rows: state, the model it runs on, its last run and result, what needs you, its next run, Run now. */
async function Agents({ id, name, roster, counts, tz, orgOn, owner }: P) {
  const chart = roster.chart!;
  const ids = deptAgentIds(chart, id).filter((a) => roster.byId[a]);
  const head = headOf(chart, id);
  const open = head ? [head, ...below(chart, head.id)].filter((x) => x.holder === "open") : [];
  // the agent packs a seat can be filled from: built in, this business's own (packs slice 6) and the community's (slice 7)
  const [agentPacks, retired] = await Promise.all([owner && open.length ? agentPacksHere() : AGENT_PACKS, retiredIn(id).catch(() => [])]);
  const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: tz });
  const headName = (head?.agentId && roster.byId[head.agentId]?.name) || "the head";
  const controls = controlsOn();
  return (
    <div className="dp-scroll">
      <div className="dp-panel">
        <div className="dp-panel-h"><h3>{name} agents</h3><span className="sp" /><span className="dp-note">Tap an agent to open its page.</span>{owner && <Link href={newAgentHref(id)} className="dp-btn dark sm">+ New agent</Link>}</div>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {ids.map((aid) => {
            const a = roster.byId[aid];
            const st = stateOf(a, roster.agents[aid], roster.runs, roster.spentToday[aid] ?? 0);
            const last = roster.runs.find((r) => r.agent_id === aid && r.status !== "skipped");
            const model = MODEL_LIST.find((m) => m.id === (a.model ?? roster.agents[aid]?.model))?.label ?? null;
            const need = counts.approvalOwners.filter((o) => o.agent === aid).length;
            const next = nextRuns(a.schedule, roster.now, 1, tz)[0];
            const dot = st === "running" ? "live" : st === "over" ? "bad" : st === "active" || st === "manual" ? "" : "off";
            return (
              <div key={aid} className="dp-agent">
                <span className={`dp-dot ${dot}`} title={stateLook(st, orgOn).label} />
                <Link href={agentHref(aid)} className="dp-hit" aria-label={`Open ${a.name}`} /><div className="dp-nm"><b>{a.name}</b><span>{a.role}{head?.agentId === aid ? ` · head of ${name}` : ""}</span>{model && <><br /><span className="dp-where">Runs on {model}</span></>}</div>
                <div className="dp-last"><small>{last ? when(last.started_at, tz) : "Never run"}</small>{last ? firstSentence(last.summary ?? (last.status === "failed" ? last.error ?? "The run failed." : "Working now."), 200) : a.job}</div>
                <div className="dp-act">
                  {need > 0 && <Link href={tabHref(id, "approvals")} className="dp-need">{need} need{need === 1 ? "s" : ""} you</Link>}
                  <span className="dp-note">{next ? `Next: ${when(next, tz)}` : schedWords(a.schedule) === "Manual only" ? "By hand" : schedWords(a.schedule)}</span>
                  <ActionButton className="dp-btn" action={realRun.bind(null, aid)} disabled={!controls} title={!controls ? "Real runs are off on this OPERATOR" : undefined}>Run now</ActionButton>
                </div>
              </div>
            );
          })}
        </div>
        {/* an open seat: ask the head to hire, or fill it from an agent pack that fits (packs slice 3) */}
        {open.map((x) => (
          <div key={x.id} className="pk-open"><span className="t"><b>{x.title} is open.</b>{x.sub ? ` ${x.sub}` : ""}</span>
            <Link href={hireHref(id, x)} className="dp-btn">Ask {headName} to hire</Link>
            {owner && agentPacks.some((p) => seatFits(p, x)) && <Link href={fillSeatHref(x.id)} className="dp-btn dark">Fill from a pack</Link>}</div>
        ))}
        {/* retired agents (hire, train and retire slice 2): folded, nothing deleted, Rehire for the owner */}
        <RetiredList rows={retired.map((r) => ({ id: r.id, name: r.name, line: retiredLine(day.format(new Date(r.at)), r.why) }))} rehire={owner ? rehireAgent : null} />
        {!ids.length && !open.length && <span className="dp-note">No agents in {name} yet. Ask {headName} in the chat to hire one{owner ? ", or press New agent to build one yourself" : ""}.</span>}
      </div>
    </div>
  );
}

/** The department's chains and its agents' chains (chains slice 1), as a list and the open chain's lane. */
async function Chains({ id, name, roster, tz, owner, chain, startWith }: P) {
  const d = await getChains(roster, tz);
  return (
    <div className="dp-scroll">
      <ChainsBoard d={d} scope={{ dept: id }} place={name} pick={chain} startWith={startWith} newAgentHref={owner ? newAgentHref(id) : undefined}
        actions={{ save: saveChain, remove: deleteChain, runNow: runChainNow, preview: previewChain, discardDraft: discardChainDraft }} />
    </div>
  );
}

/** The numbers the department is held to, measured in code, each with its head's latest line. */
async function Goals({ id, name, roster, goals, canEdit = false }: P) {
  if (goals == null) return <div className="dp-scroll"><div className="dp-panel"><span className="dp-note">{GOALS_MISSING}</span></div></div>;
  const mine = goals[id] ?? [];
  const head = headOf(roster.chart!, id);
  const headId = head?.holder === "agent" ? head.agentId : null;
  const outs = headId ? await latestOutputs([headId]).catch(() => ({} as Awaited<ReturnType<typeof latestOutputs>>)) : {};
  const word = headId && outs[headId] ? { who: roster.byId[headId]?.name ?? headId, text: firstSentence(outs[headId].summary) } : null;
  // goals from connector numbers slice 2: New goal opens the goal form, in place of asking the head in the chat
  return (
    <div className="dp-scroll">
      <div className="gl-head"><h3>Goals</h3>{canEdit && mine.length < MAX_GOALS_PER_DEPT && <Link href={newGoalHref(id)} className="gl-new">{PLUS}New goal</Link>}</div>
      {mine.length > 0 ? <GoalTiles goals={mine} word={word} /> : <span className="dp-note">{name} has no goals yet.{canEdit ? " Press New goal and pick a number its agents read." : ""}</span>}
      <span className="gl-cap">Up to {MAX_GOALS_PER_DEPT} goals per department.</span>
    </div>
  );
}

/** Every draft from this department waiting on an approver: the same card and the same tap as the chat and the Approvals page. */
async function Approvals({ id, name, roster, tz }: P) {
  const view: ApprovalsView | null = await getApprovals();
  if (!view) return <div className="dp-scroll"><div className="dp-panel"><span className="dp-note">The approvals tables aren’t there yet. Apply the gateway migration to your Supabase project.</span></div></div>;
  const mine = (i: ApprovalItem) => i.department_id === id;
  const pending = view.pending.filter(mine), withLead = view.withLead.filter(mine);
  const [rules, allOks] = await Promise.all([rulesFor([...pending, ...withLead]), getChainOks()]);
  const oks = (allOks ?? []).filter((c) => c.dept === id);
  const card = (i: ApprovalItem) => <ApprovalCard key={i.id} i={i} view={view} byId={roster.byId} tz={tz} rules={rules} look="tab" chatHref={askHref(id, "approvals")} />;
  return (
    <div className="dp-scroll">
      <div className="dp-panel">
        <div className="dp-panel-h"><h3>Waiting for your OK</h3><span className="sp" /><span className="dp-note">Everything {name}’s agents drafted, in one place. Approving here or in the chat is the same tap. <Link href={approvalsHistoryHref()} style={{ color: "var(--ink2)", textDecoration: "underline" }}>History and trust levels</Link></span></div>
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {!pending.length && !withLead.length && !oks.length && <div className="dp-note" style={{ padding: "28px 16px", textAlign: "center", fontSize: 14 }}>Nothing from {name} is waiting for your OK.</div>}
          {oks.map((c) => <ChainOkCard key={c.id} c={c} tz={tz} chainHref={okChainHref(c)} />)}
          {pending.map(card)}
          {withLead.length > 0 && <span className="dp-note">With the lead first ({withLead.length}): the lead adds a note or sends a draft back once; only your tap approves.</span>}
          {withLead.map(card)}
        </div>
      </div>
    </div>
  );
}
