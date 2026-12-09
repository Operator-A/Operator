import "server-only";
// The Ask pages' server parts (docs/department-pages.md, "Pages instead of drawers" slice 3): the chat room of a
// department's head and of the chief of staff (moved here from the sheets on the department and Company pages), and
// "What <name> can see" beside it. The goals read their numbers from the tools, so they stream in behind <Suspense>.
import Link from "next/link";
import { Suspense } from "react";
import { goLive, setEnabled, tryBuilt } from "@/dashboard/actions";
import { changeInChat, hireInChat, proposalDecline } from "@/dashboard/proposalActions";
import { deptHires } from "@/dashboard/hireCards";
import { deptChanges } from "@/dashboard/changeCards";
import { getApprovals, requireSession, rulesFor, type Roster } from "@/dashboard/data";
import { asksForRuns, reachOf, handUse } from "@/core/handoffs";
import { goPlan, skipPlan, stopPlan } from "@/dashboard/handoffActions";
import { atLeast } from "@/core/roles";
import { AskCard } from "./askCard";
import { deptRuns } from "@/dashboard/deptFeed";
import { HEAD_CHAT_MISSING, headHistory } from "@/core/head-chat";
import { CHAT_MISSING, chatHistory } from "@/core/avery-chat";
import { sendToAvery, sendToHead } from "@/dashboard/chatActions";
import { HeadChat } from "./headChat";
import { ApprovalCard } from "./approvalBits";
import { SkelLine } from "./skeletons";
import { controlsOn } from "@/dashboard/session";
import { deptAgentIds, headAgentId } from "@/dashboard/dept-rules";
import { headOf, type Org } from "@/core/org";
import { goalsByDept, type GoalView } from "@/dashboard/goals";
import { agentHref } from "@/dashboard/agent-page-rules";
import { latestByAgent, waitingWords, type SeenRun } from "@/dashboard/ask-page-rules";

/** A department's chat with its head: every run of its agents, the talk, hire and change cards, drafts as cards. */
export async function DeptChat({ id, name, title, roster, tz, say }: { id: string; name: string; title: string; roster: Roster; tz: string; say: string }) {
  const chart = roster.chart!;
  const headId = headAgentId(chart, id), head = headId ? roster.byId[headId] : null;
  const me = await requireSession();
  const ids = deptAgentIds(chart, id).filter((a) => roster.byId[a]);
  const [hires, changes] = await Promise.all([
    deptHires(id, roster).catch(() => ({ cards: [], fresh: new Set<string>() })),
    deptChanges(id, roster).catch(() => ({ cards: [], trying: new Set<string>() })),
  ]);
  // tries post in the chat for a new agent's card and for a draft a change card saved
  const posts = new Set([...hires.fresh, ...changes.trying]);
  const [history, runs, view] = await Promise.all([head ? headHistory(id, 40).catch(() => null) : Promise.resolve([]), deptRuns(ids, roster.byId, undefined, 25, posts), getApprovals().catch(() => null)]);
  const open = new Set(runs.flatMap((r) => r.drafts));
  const items = view ? [...view.pending, ...view.withLead].filter((i) => open.has(i.id)) : [];
  const rules = await rulesFor(items);
  const cards = Object.fromEntries(items.map((i) => [i.id, <ApprovalCard key={i.id} i={i} view={view} byId={roster.byId} tz={tz} rules={rules} look="chat" />]));
  const talk = (history ?? []).map((r) => ({ id: r.id, role: r.role, text: r.text, notes: r.notes, runId: r.run_id, at: r.created_at }));
  const seat = headOf(chart, id);
  // hand-offs (docs/handoffs.md, slice 2): a head hands work to its own team; the plan or the work sits under the reply that planned it
  const asks = await asksForRuns(talk.flatMap((t) => (t.role === "head" && t.runId ? [t.runId] : []))).catch(() => []);
  const canDecide = atLeast(me.role, "approver");
  const handHref = me.role === "owner" && headId ? `${agentHref(headId)}#part-hand` : null;
  const askCards = Object.fromEntries(asks.filter((a) => a.runId).map((a) => [a.runId as string, <AskCard key={a.id} v={a} who={head?.name ?? "The head"} acts={canDecide ? { go: goPlan, skip: skipPlan, stop: stopPlan } : null} canDecide={canDecide} controls={controlsOn()} settingsHref={handHref} />]));
  return (
    <HeadChat deptId={id} dept={name} head={head?.name ?? null} title={title} tz={tz} talk={talk} runs={runs} cards={cards} send={sendToHead.bind(null, id)}
      missing={head ? (history ? null : HEAD_CHAT_MISSING) : seat?.holder === "owner" ? `You lead ${name}, so there’s no head agent to talk to here. Ask Avery about this department instead.` : `${name} has no head yet. Fill its head seat on the Agents tab to talk to one.`}
      starters={[`How is ${name} doing?`, "What needs me here?", "Who is behind?"]}
      hires={hires.cards} hireActs={{ hire: hireInChat, tryIt: tryBuilt, goLive, duty: setEnabled }}
      changes={changes.cards} changeActs={{ approve: changeInChat, decline: proposalDecline, goLive }} controls={controlsOn()} say={say} askCards={askCards} />
  );
}

/** The chief of staff's chat about the whole company, with the chief's own runs. */
export async function CompanyChat({ roster, tz, chiefId, chief, say, autoSend = false, focus = false }: { roster: Roster; tz: string; chiefId: string | null; chief: string; say: string; autoSend?: boolean; focus?: boolean }) {
  const [history, runs, me] = await Promise.all([chatHistory(40).catch(() => null), chiefId ? deptRuns([chiefId], roster.byId, undefined, 15) : Promise.resolve([]), requireSession()]);
  const talk = (history ?? []).map((h) => ({ id: h.id, role: h.role === "owner" ? "owner" as const : "head" as const, text: h.text, notes: h.notes, runId: h.run_id, at: h.created_at }));
  // hand-offs (docs/handoffs.md): the plan or the work under the reply that planned it, read in the same round as the chat
  const asks = await asksForRuns(talk.flatMap((t) => (t.role === "head" && t.runId ? [t.runId] : []))).catch(() => []);
  const canDecide = atLeast(me.role, "approver");
  const settingsHref = me.role === "owner" && chiefId ? `/agents/${chiefId}#part-hand` : null;
  const askCards = Object.fromEntries(asks.filter((a) => a.runId).map((a) => [a.runId as string, <AskCard key={a.id} v={a} who={chief} acts={canDecide ? { go: goPlan, skip: skipPlan, stop: stopPlan } : null} canDecide={canDecide} controls={controlsOn()} settingsHref={settingsHref} />]));
  return (
    <HeadChat deptId="company" dept="the company" head={chief} title="Chief of staff" tz={tz} talk={talk} runs={runs} cards={{}} send={sendToAvery} live={null} askCards={askCards}
      missing={history ? null : CHAT_MISSING} controls={controlsOn()} say={say} autoSend={autoSend} focus={focus}
      starters={["What needs me today?", "How are the goals?", "Add a department"]}
      empty={`Ask ${chief} about the whole company: how the goals stand, what needs you, or to add a department. A question about one department is best asked to its head, on its page.`} />
  );
}

function GoalRows({ goals, withDept }: { goals: GoalView[]; withDept: boolean }) {
  if (!goals.length) return <span className="askp-none">No goal yet.</span>;
  return (
    <>
      {goals.map((g) => (
        <div key={g.id} className="askp-goal">
          <b>{withDept ? `${g.deptName}: ` : ""}{g.title}</b>
          {g.pct != null && <div className="bar" role="img" aria-label={`${Math.round(g.pct)}%`}><i style={{ width: `${Math.max(0, Math.min(100, g.pct))}%` }} /></div>}
          <span>{[g.line, g.pace].filter(Boolean).join(" · ") || g.statusLabel}</span>
        </div>
      ))}
    </>
  );
}

/** The goals: one department's, or the first of each department's on Company (at most three). */
async function SeesGoals({ chart, deptId }: { chart: Org; deptId: string | null }) {
  const all = await goalsByDept(chart).catch(() => null);
  if (!all) return <span className="askp-none">Goals can’t be read right now.</span>;
  const goals = deptId ? (all[deptId] ?? []).slice(0, 2) : chart.departments.flatMap((d) => (all[d.id] ?? []).slice(0, 1)).slice(0, 3);
  return <GoalRows goals={goals} withDept={!deptId} />;
}

/** "What <name> can see": the goal, each agent's latest result, what waits on you. */
export function Sees({ who, chart, deptId, latest, waiting, approvalsHref, latestLabel }: {
  who: string; chart: Org | null; deptId: string | null; latest: SeenRun[]; waiting: number; approvalsHref: string; latestLabel: string;
}) {
  const wait = waitingWords(waiting);
  return (
    <>
      <div className="askp-blk">
        <span className="lbl">{deptId ? "Goal" : "Goals"}</span>
        {chart ? <Suspense fallback={<SkelLine width="80%" />}><SeesGoals chart={chart} deptId={deptId} /></Suspense> : <span className="askp-none">No goal yet.</span>}
      </div>
      <div className="askp-blk">
        <span className="lbl">{latestLabel}</span>
        {latest.length ? latest.map((r) => (
          <Link key={r.runId} href={agentHref(r.agentId)} className="askp-run"><b>{r.name} · {r.when}</b><span>{r.line}</span></Link>
        )) : <span className="askp-none">No runs yet.</span>}
      </div>
      <div className="askp-blk">
        <span className="lbl">Waiting on you</span>
        {wait ? <Link href={approvalsHref} className="askp-wait">{wait}</Link> : <span className="askp-none">Nothing right now.</span>}
      </div>
      <span className="askp-foot">{who} can look these up each time you ask. Each answer is one run, logged on Activity.</span>
    </>
  );
}

/** Each agent's latest result for the panel, worked out in code. */
export const seenRuns = (roster: Roster, ids: readonly string[], tz: string) =>
  latestByAgent(roster.runs, ids.map((id) => ({ id, name: roster.byId[id]?.name ?? id })), tz, roster.now);

/**
 * "<name> can hand work to" and its Hand out work level (docs/handoffs.md, slice 1), on the chief of staff's Ask page
 * as in the approved mockup: the heads under it on the chart, a department with no head in its seat, and the level.
 */
export async function HandPanel({ chart, chiefId, chief }: { chart: Org | null; chiefId: string | null; chief: string }) {
  if (!chart || !chiefId) return null;
  const [reach, use, me] = await Promise.all([reachOf(chiefId, chart).catch(() => []), handUse(chiefId), requireSession()]);
  const headless = chart.departments.filter((d) => !reach.some((r) => r.deptId === d.id));
  const words = { off: "Off", ask: "Ask me", allow: "Allow" } as const;
  return (
    <>
      <div className="askp-blk ho-reach">
        <span className="lbl">{chief} can hand work to</span>
        <span className="askp-none">The heads under it on the chart</span>
        {reach.map((r) => <span key={r.seatId} className="ho-reach-r"><i className="ho-dot grey" /><b>{r.name}</b><span>{r.dept ?? r.seat}</span></span>)}
        {headless.map((d) => <span key={d.id} className="ho-reach-r none"><i className="ho-dot open" /><span>{d.name}</span><span>No head yet</span></span>)}
      </div>
      <div className="askp-blk">
        <span className="lbl">Hand out work</span>
        <span className="ho-seg" aria-label={`Hand out work: ${words[use]}`}>{(["off", "ask", "allow"] as const).map((u) => <span key={u} className={u === use ? "on" : ""}>{words[u]}</span>)}</span>
        <span className="askp-none">Each ask: up to $1.00 and 30 minutes. Each agent keeps its own tools and budget.{me.role === "owner" && <> <Link href={`/agents/${chiefId}#part-hand`} className="ho-lnk">Change</Link></>}</span>
      </div>
    </>
  );
}
