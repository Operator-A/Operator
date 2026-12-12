import "server-only";
// Projects (docs/projects.md, slices 1 to 3): what the Projects page, a project's page and Today's Projects row show, worked
// out on the server from one read round (core/projects.ts) and the floor already read. Every number comes from code
// (core/project-rules.ts); the components only draw.
import type { Roster } from "@/dashboard/data";

/** What these views read from the floor: names, the chart, the clock and the time zone (getRoster and getTz, card 304). */
export type ProjectFloor = Pick<Roster, "byId" | "chart" | "now"> & { tz: string; health?: Record<IntegrationId, boolean> };
import { blockedTasks, listProjects, getProject, lastCheckin, latestReadings, loadDraft, openingOf, projectReadings, readsWords, savedChains, settleHires, waitingPlans, type CheckinRow, type HireView, type LogRow, type ProjectRow, type TaskRow } from "@/core/projects";
import { projectNumbers } from "@/core/goal-form";
import { AIM_NAMES, metricPace, metricState, numberLight, optimizeAim, startDue, startTargetFor, type ProjectMetric } from "@/core/project-metric-rules";
import { fmt, type MeasureShape, type Unit } from "@/core/goal-rules";
import { PLANNING, planningHref, planningSince, proposerFor, stepAct } from "@/core/project-plan-rules";
import { markOfCustom, markOfServer, type MarkData } from "@/core/connection-marks";
import { projectTemplates } from "@/core/packs";
import { orgOn } from "@/core/org-switch";
import { controlsOn } from "@/core/controls";
import { localDate } from "@/core/time";
import { loadSpec } from "@/core/agent-spec";
import { TOOLS } from "@/core/tools/catalog";
import { actionOpenTo } from "@/core/tools/types";
import { canRunAgain, needState, NONE, type Need, type NeedState } from "@/core/need-rules";
import { builderMenu } from "@/dashboard/builder";
import { CONNECTIONS } from "@/dashboard/connections";
import type { IntegrationId } from "@/dashboard/crew";
import { runLine } from "@/core/run-brief-rules";
import {
  AGENT_CHECK, LIGHT_WORDS, MODE_WORDS, PROJECT_CAPS, boardOf, budgetLeft, checkedWords, dueWords, healthOf, isLiveProject, ownerSeats, planTitle, shortDay, spendSeries, spendWords,
  taskReach, tasksWords, type Block, type BoardCol, type Health, type Light, type Mode,
} from "@/core/project-rules";

export interface Who { id: string; name: string; init: string; tint: number }
const TINTS = 6;
const tintOf = (s: string) => [...s].reduce((t, c) => t + c.charCodeAt(0), 0) % TINTS;
export const whoOf = (f: ProjectFloor, id: string): Who => {
  const name = f.byId[id]?.name ?? id;
  return { id, name, init: (name.trim()[0] ?? "?").toUpperCase(), tint: tintOf(id) };
};

export interface ProjectLine {
  id: string; title: string; light: Light; lightWord: string; why: string; owner: Who; dept: string | null; mode: Mode; modeWord: string; state: string;
  done: number; total: number; tasksWord: string; due: string; late: boolean; spent: number; budget: number; spentWord: string; spendShare: number; checks: number;
  /** A plan of the owner agent waiting for Go (slice 2). */
  planWaits: boolean;
}

const deptName = (f: ProjectFloor, id: string | null) => (id ? f.chart?.departments.find((d) => d.id === id)?.name ?? null : null);

function lineOf(f: ProjectFloor, p: ProjectRow, tasks: readonly TaskRow[], today: string, plan: CheckinRow | null = null, reading: { value: number } | null = null): ProjectLine & { health: Health } {
  // a project that starts from a number (decided 2026-12-11): its latest reading moves the light
  const num = p.metric ? numberLight(metricState(p.metric, reading?.value ?? null, today, p.due_on)) : null;
  const health = healthOf(p, tasks, today, f.now, plan?.created_at ?? null, num);
  const ended = p.state === "done" || p.state === "dropped";
  const planWaits = !!plan && !ended;
  const owner = whoOf(f, p.owner_agent).name;
  return {
    planWaits,
    id: p.id, title: p.title, light: health.light, lightWord: LIGHT_WORDS[health.light], why: ended ? `Finished ${p.finished_at ? shortDay(p.finished_at.slice(0, 10)) : ""} · ${tasksWords(health)} · $${p.spent_usd.toFixed(2)}` : planWaits ? `${health.why} · ${owner}’s plan waits on you` : health.why,
    owner: whoOf(f, p.owner_agent), dept: deptName(f, p.department_id), mode: p.mode, modeWord: p.state === "dropped" ? "Dropped" : ended ? "Done" : MODE_WORDS[p.mode], state: p.state,
    done: health.done, total: health.total, tasksWord: tasksWords(health), due: p.due_on ? shortDay(p.due_on) : "None", late: !ended && !!p.due_on && p.due_on < today,
    spent: p.spent_usd, budget: p.budget_usd, spentWord: spendWords(p.spent_usd, p.budget_usd), spendShare: p.budget_usd > 0 ? Math.min(1, p.spent_usd / p.budget_usd) : 0,
    checks: tasks.filter((t) => t.state === "check").length, health,
  };
}

export interface OwnerChoice { id: string; label: string; reach: string; reachIds: string[] }
/** A template or a draft as New project fills it in (slice 3). `who` is an agent id; the form names it, or the owner when it isn't in reach. */
export interface Starter { id: string; label: string; title: string; doneWhen: string; owner: string | null; due: string | null; budget: number | null; tasks: { title: string; doneWhen: string | null; who: string | null }[] }
export interface ProjectsView {
  lines: ProjectLine[]; active: number; atRisk: number; offTrack: number;
  /** The waiting draft from Ask your team or the MCP (slice 3), opened on New project. */
  draft: { title: string; tasks: number; from: string } | null;
  /** Projects saved in Planning on New project and not started yet (decided 2026-12-11): the Finish setting up strip. */
  planning: { id: string; title: string; since: string; href: string }[];
}

/** Who may own a project, with who each hands tasks to; the packs' templates; the waiting draft. For New project. */
export interface ProjectChoices { owners: OwnerChoice[]; templates: Starter[]; draft: (Starter & { from: string }) | null; names: Record<string, string> }
async function projectChoices(f: ProjectFloor): Promise<ProjectChoices> {
  const draft = await loadDraft().catch(() => null);
  const owners = ownerSeats(f.chart).map((o) => {
    const reach = taskReach(f.chart, o.agentId).slice(1).map((id) => whoOf(f, id).name);
    const name = whoOf(f, o.agentId).name;
    return { id: o.agentId, label: `${name} · ${o.dept ? `head of ${o.dept}` : "chief of staff"}`, reach: reach.length ? `${name} hands steps to ${listWords(reach)}, the agents under ${name} on the chart.` : `Only ${name} takes steps: nobody sits under ${name} on the chart yet.`, reachIds: taskReach(f.chart, o.agentId) };
  });
  const names: Record<string, string> = {};
  for (const o of owners) for (const id of o.reachIds) names[id] = whoOf(f, id).name;
  const ownerIds = owners.map((o) => o.id);
  return {
    owners, names,
    templates: projectTemplates().map((t) => ({ id: t.id, label: `${t.title} · ${t.pack}`, title: t.title, doneWhen: t.doneWhen, owner: t.owner && ownerIds.includes(t.owner) ? t.owner : null, due: null, budget: t.budgetUsd, tasks: t.tasks })),
    draft: draft ? { id: "draft", label: "Draft", title: draft.title, doneWhen: draft.doneWhen, owner: draft.owner && ownerIds.includes(draft.owner) ? draft.owner : null, due: draft.dueOn, budget: draft.budgetUsd, tasks: draft.tasks, from: draft.from } : null,
  };
}

/** The Projects page: every project as a line, and the waiting draft. Null when the tables aren't there. */
export async function projectsView(f: ProjectFloor): Promise<ProjectsView | null> {
  const [d, plans, draft] = await Promise.all([listProjects(), waitingPlans(), loadDraft().catch(() => null)]);
  if (!d) return null;
  const readings = await latestReadings(d.projects.filter((p) => p.metric && isLiveProject(p.state)).map((p) => p.id));
  const today = localDate(f.tz, 0, new Date(f.now));
  const by = new Map<string, TaskRow[]>();
  for (const t of d.tasks) by.set(t.project_id, [...(by.get(t.project_id) ?? []), t]);
  const planOf = new Map(plans.map((c) => [c.project_id, c]));
  const lines = d.projects.map((p) => lineOf(f, p, by.get(p.id) ?? [], today, planOf.get(p.id) ?? null, readings[p.id] ?? null));
  const live = lines.filter((l) => isLiveProject(l.state));
  const planning = d.projects.filter((p) => p.state === "planning").map((p) => ({ id: p.id, title: p.title, since: planningSince(p.created_at), href: planningHref(p.id) }));
  return { lines, active: live.length, atRisk: live.filter((l) => l.light === "risk").length, offTrack: live.filter((l) => l.light === "off").length, draft: draft ? { title: draft.title, tasks: draft.tasks.length, from: draft.from } : null, planning };
}

/** "Kit", "Kit and Ivy", "Kit, Ivy and Ada". */
export const listWords = (xs: readonly string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

export interface TaskCard {
  id: string; title: string; doneWhen: string | null; who: Who; state: string; chip: { text: string; tone: "plain" | "late" | "run" | "warn" | "ok" } | null; result: string | null; runId: string | null; note: string | null;
  /** The owner agent checked it (Go): a person may Reopen it. */
  reopen: boolean;
  /** Added by the owner agent's plan, labelled. */
  byAgent: boolean;
  /** Slice 3: the saved chain it runs, by name, or null. */
  chain: string | null;
  /** Needs a tool (docs/needs.md): what its last run named, each with what the owner can do now; empty when none. */
  needs: NeedView[];
  /** Every need is given (or is Ask you questions): Run again is offered. */
  runAgain: boolean;
  /** In the Blocked column (decided 2026-12-11): why it can't go ahead, or null. */
  block: Block | null;
}
export interface NeedView { tool: string; label: string; why: string; state: NeedState; conn: { id: string; name: string } | null; who: string; write: boolean }
export interface LogLine { id: string; when: string; who: string; what: string; cost: string; runId: string | null }
export interface ProjectView {
  line: ProjectLine; health: Health; doneWhen: string; dueWord: string; left: number; series: number[]; ownerSeat: string;
  board: Record<BoardCol, TaskCard[]>; reach: Who[]; log: LogLine[]; live: boolean;
  /** The owner agent's plan waiting for Go, or null (slice 2). */
  plan: PlanView | null;
  /** The line under the header: what the mode does now. */
  strip: string;
  /** For Go's confirm: who the owner agent may hand to, and the caps. */
  goFacts: { reach: string; left: string; caps: string };
  /** Slice 3: the business's saved chains, for Add task's "Run a saved chain". */
  chains: { key: string; name: string }[];
  /** The number it moves (decided 2026-12-11), or null for a project made from words. */
  number: NumberView | null;
}
export interface NumberView {
  label: string; from: string; mark: MarkData | null; now: string; start: string; target: string | null; aim: string;
  line: string; pace: string; status: string; tone: "ok" | "warn" | "bad" | "plain"; pct: number | null;
  /** The saved readings, oldest first, for the line; the target as its own line when there is one. */
  series: number[]; days: string[]; targetValue: number | null;
}
const STATUS_WORDS = { reached: "Reached", on: "On pace", behind: "Behind", missed: "Missed", ended: "Date passed", unread: "Not read yet" } as const;

/** The number on a project's page: where it stands, against where it started and the target, with its line. */
export function numberView(m: ProjectMetric, readings: readonly { day: string; value: number }[], today: string, due: string | null): NumberView {
  const last = readings[readings.length - 1] ?? null;
  const s = metricState(m, last?.value ?? null, today, due);
  return {
    label: m.label, from: m.from, mark: m.server ? markOfServer(m.server) : null,
    now: last ? fmt(last.value, m.unit) : "—", start: fmt(m.start, m.unit), target: m.target == null ? null : fmt(m.target, m.unit),
    aim: m.aim === "reach" ? AIM_NAMES.reach : AIM_NAMES[m.aim], line: s.line,
    pace: due && today <= due ? metricPace({ ...m, start: last?.value ?? m.start }, today, due) : s.why ?? "",
    status: STATUS_WORDS[s.status], tone: s.status === "reached" ? "ok" : s.status === "behind" ? "warn" : s.status === "missed" ? "bad" : "plain", pct: s.pct,
    series: readings.map((r) => r.value), days: readings.map((r) => r.day), targetValue: m.target,
  };
}
export interface PlanView { id: string; title: string; when: string; cap: string; rows: { id: string; who: Who; title: string; doneWhen: string | null }[]; dropped: string[] }

/** The plan card's words, from the check-in row. */
export function planViewOf(f: ProjectFloor, c: CheckinRow, owner: string): PlanView {
  const fmt = new Intl.DateTimeFormat("en-US", { timeZone: f.tz, hour: "numeric", minute: "2-digit" });
  const day = localDate(f.tz, 0, new Date(f.now)) === localDate(f.tz, 0, new Date(c.created_at)) ? "Today" : "Yesterday";
  return {
    id: c.id, title: planTitle(whoOf(f, owner).name, c.tasks.length), when: `${day} ${fmt.format(new Date(c.created_at)).toLowerCase()}`, cap: `up to $${c.cap_usd.toFixed(2)}`,
    rows: c.tasks.map((t, i) => ({ id: `${c.id}-${i}`, who: whoOf(f, t.agentId), title: t.title, doneWhen: t.doneWhen })),
    dropped: c.dropped.map((d) => `${d.title}: ${d.why}`),
  };
}

/** What the mode does now, in one line, from the last check-in. */
export function stripOf(p: { mode: Mode; state: string }, owner: string, last: CheckinRow | null, on: boolean, names: (id: string) => string, fmtTime: (iso: string) => string): string {
  if (p.state === "paused") return "Paused: nothing starts until you resume it.";
  if (!isLiveProject(p.state)) return "This project has ended.";
  if (p.mode === "watch") return "Watch: nothing starts on its own. Tap Start on a To do card.";
  if (!on) return `Your business or real runs are off, so ${owner} doesn’t check in on its own. Tap Start on a To do card.`;
  const started = last && last.state === "started" ? last.tasks.map((t) => `${names(t.agentId)}’s “${t.title}”`) : [];
  if (p.mode === "go") return started.length ? `Go: ${owner} started ${listWords(started)} at ${fmtTime(last!.decided_at ?? last!.created_at)}. Next check-in when a task reaches Check, or tomorrow morning.` : `Go: ${owner} starts the next tasks inside the budget. Next check-in when a task reaches Check, or tomorrow morning.`;
  if (started.length) return `Started: ${listWords(started)}. ${owner} checks in again when one reaches Check.`;
  if (last && (last.state === "skipped" || last.state === "expired")) return `Not now: the plan is closed. ${owner} checks in again tomorrow morning.`;
  return `Ask me: ${owner} checks the board each morning and when a task reaches Check, then proposes the next tasks for your Go.`;
}

/** What each of a stuck task's needs offers now: given since, locked by code, waiting on a connection, or Give it. */
export function needViews(needs: readonly Need[], agentId: string, who: string, held: readonly string[], connected: ReadonlyMap<string, { conn: string; on: boolean }>): NeedView[] {
  return needs.map((n) => {
    const t = n.tool === NONE ? null : TOOLS[n.tool] ?? null;
    const c = connected.get(n.tool);
    const state = needState(n.tool, { known: !!t, held: held.includes(n.tool), open: !t || t.kind !== "action" || actionOpenTo(t, agentId), connected: !!c?.on });
    const conn = c ? { id: c.conn, name: CONNECTIONS.find((x) => x.id === c.conn)?.name ?? c.conn } : null;
    return { tool: n.tool, label: t?.label ?? (n.tool === NONE ? "a tool OPERATOR doesn’t have yet" : "Ask you questions"), why: n.why, state, conn, who, write: t?.kind === "action" };
  });
}

function cardOf(f: ProjectFloor, t: TaskRow, today: string, names: Record<string, string>, chains: Record<string, string> = {}, needs: NeedView[] = [], block: Block | null = null, hire: string | null = null): TaskCard {
  const stuck = t.state === "todo" && needs.length > 0;
  const late = t.state === "todo" && t.due_on && t.due_on < today;
  const chip: TaskCard["chip"] =
    stuck ? (canRunAgain(needs.map((n) => n.state)) ? { text: "Ready to run", tone: "ok" } : needs.every((n) => n.state === "none") ? { text: "No tool yet", tone: "plain" } : { text: "Needs a tool", tone: "warn" })
    : block?.kind === "start" ? { text: "Can’t start", tone: "warn" }
    : t.state === "doing" ? { text: "Running", tone: "run" }
    : t.state === "check" ? { text: `$${t.cost_usd.toFixed(2)}`, tone: "plain" }
    : t.state === "done" ? { text: checkedWords(t.checked_by, names), tone: "plain" }
    : t.failed ? { text: "Run failed", tone: "late" }
    : late ? { text: `Due ${shortDay(t.due_on!)}`, tone: "late" }
    : t.note ? { text: "Sent back", tone: "warn" }
    : t.due_on ? { text: `Due ${shortDay(t.due_on)}`, tone: "plain" }
    : null;
  // a step waiting on its hire card (slice 3) shows the hire's name, not the head's it sits under until then
  const who = hire ? { id: "hire", name: hire, init: (hire[0] ?? "?").toUpperCase(), tint: 4 } : whoOf(f, t.agent_id);
  return { id: t.id, title: t.title, doneWhen: t.done_when, who, state: t.state, chip, result: t.state === "check" || (t.state === "todo" && t.failed) ? runLine({ summary: t.result }) || null : null, runId: t.run_id, note: t.state === "todo" ? t.note : null,
    reopen: t.state === "done" && !!t.checked_by?.startsWith(AGENT_CHECK), byAgent: t.by_agent, chain: t.chain_key ? chains[t.chain_key] ?? t.chain_key : null,
    needs: stuck ? needs : [], runAgain: stuck && canRunAgain(needs.map((n) => n.state)), block };
}

/** A project's page: its header, the board (or the log) and who a new task may go to. Null when it isn't there. */
export async function projectView(f: ProjectFloor, id: string, withLog: boolean): Promise<ProjectView | null> {
  const [got, plans, last, on, saved, readings] = await Promise.all([getProject(id, withLog), waitingPlans(id), lastCheckin(id), orgOn().catch(() => false), savedChains(), projectReadings(id, "2000-01-01")]);
  if (!got) return null;
  const { project: p, tasks } = got;
  const today = localDate(f.tz, 0, new Date(f.now));
  const plan = plans[0] ?? null;
  const line = lineOf(f, p, tasks, today, plan, readings[readings.length - 1] ?? null);
  const ownerName = whoOf(f, p.owner_agent).name;
  const names: Record<string, string> = { [p.owner_agent]: ownerName };
  const tfmt = new Intl.DateTimeFormat("en-US", { timeZone: f.tz, hour: "numeric", minute: "2-digit" });
  const team = taskReach(f.chart, p.owner_agent).slice(1).map((a) => whoOf(f, a).name);
  const chainNames = Object.fromEntries(saved.map((c) => [c.key, c.name]));
  // stuck tasks only (docs/needs.md): their agents' live tools, side by side, to show what each need offers now
  const stuck = tasks.filter((t) => t.state === "todo" && t.needs.length);
  const stuckAgents = [...new Set(stuck.map((t) => t.agent_id))];
  const specs = await Promise.all(stuckAgents.map((a) => loadSpec(a).catch(() => null)));
  const heldBy = new Map(stuckAgents.map((a, i) => [a, specs[i]?.spec.tools ?? []]));
  const connected = stuck.length ? new Map(builderMenu([], f.health).tools.map((b) => [b.id, { conn: String(b.conn), on: b.connected }])) : new Map<string, { conn: string; on: boolean }>();
  const needsOf = new Map(stuck.map((t) => [t.id, needViews(t.needs, t.agent_id, whoOf(f, t.agent_id).name, heldBy.get(t.agent_id) ?? [], connected)]));
  // Blocked (decided 2026-12-11): a To do task that can't go ahead. One whose every need is given since is ready for Run
  // again, so it is back in To do.
  // slice 3: steps waiting on a hire card; once the agent is hired they move to it here (settleHires)
  const hires = await settleHires(tasks);
  const blocked = await blockedTasks(p, tasks, { org: f.chart, chains: saved, hires });
  for (const [id, n] of needsOf) if (canRunAgain(n.map((x) => x.state))) blocked.delete(id);
  const b = boardOf(tasks, (t) => blocked.has(t.id));
  const card = (t: TaskRow) => cardOf(f, t, today, names, chainNames, needsOf.get(t.id) ?? [], blocked.get(t.id) ?? null, hires.get(t.id)?.name ?? null);
  const seat = ownerSeats(f.chart).find((o) => o.agentId === p.owner_agent);
  const costs = tasks.filter((t) => t.cost_usd > 0 && t.ended_at).map((t) => ({ at: t.ended_at as string, usd: t.cost_usd }));
  const fmt = new Intl.DateTimeFormat("en-US", { timeZone: f.tz, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return {
    line, health: line.health, doneWhen: p.done_when, dueWord: dueWords(p.due_on, today), left: budgetLeft(p),
    series: spendSeries(costs, p.created_at.slice(0, 10), today), ownerSeat: seat ? (seat.dept ?? "Chief of staff") : "Not on the chart",
    board: { todo: b.todo.map(card), doing: b.doing.map(card), blocked: b.blocked.map(card), check: b.check.map(card), done: b.done.map(card) },
    reach: taskReach(f.chart, p.owner_agent).map((a) => whoOf(f, a)),
    log: got.log.map((l: LogRow) => ({ id: l.id, when: fmt.format(new Date(l.at)), who: l.who, what: l.what, cost: l.cost_usd ? `$${l.cost_usd.toFixed(2)}` : "", runId: l.run_id })),
    live: isLiveProject(p.state),
    plan: plan && isLiveProject(p.state) ? planViewOf(f, plan, p.owner_agent) : null,
    strip: stripOf(p, ownerName, last, on && controlsOn(), (a) => whoOf(f, a).name, (iso) => tfmt.format(new Date(iso)).toLowerCase()),
    chains: saved.map((c) => ({ key: c.key, name: c.name })),
    number: p.metric ? numberView(p.metric, readings, today, p.due_on) : null,
    goFacts: { reach: team.length ? `${listWords(team)} (under ${ownerName})` : `Only ${ownerName}`, left: `$${budgetLeft(p).toFixed(2)} of $${p.budget_usd.toFixed(2)}`, caps: `${PROJECT_CAPS.perCheckin} tasks a check-in · ${PROJECT_CAPS.doing} at once` },
  };
}

/** Today's Projects row: up to four active projects, the ones that need a look first. Null when there are none. */
export async function todayProjects(f: ProjectFloor): Promise<{ lines: ProjectLine[]; active: number } | null> {
  const [d, plans] = await Promise.all([listProjects(), waitingPlans()]);
  if (!d) return null;
  const readings = await latestReadings(d.projects.filter((p) => p.metric && isLiveProject(p.state)).map((p) => p.id));
  const today = localDate(f.tz, 0, new Date(f.now));
  const by = new Map<string, TaskRow[]>();
  for (const t of d.tasks) by.set(t.project_id, [...(by.get(t.project_id) ?? []), t]);
  const planOf = new Map(plans.map((c) => [c.project_id, c]));
  const rank: Record<string, number> = { off: 0, risk: 1, on: 2, paused: 3 };
  const lines = d.projects.filter((p) => isLiveProject(p.state)).map((p) => lineOf(f, p, by.get(p.id) ?? [], today, planOf.get(p.id) ?? null, readings[p.id] ?? null))
    .sort((a, b) => (rank[a.light] ?? 9) - (rank[b.light] ?? 9) || b.checks + Number(b.planWaits) - a.checks - Number(a.planWaits));
  return lines.length ? { lines: lines.slice(0, 4), active: lines.length } : null;
}

// ---- New project (projects from a number, decided 2026-12-11)

export interface PickRow { key: string; label: string; sub: string; unit: Unit; shape: MeasureShape; value: number | null; valueText: string; aim: "up" | "down"; target: number | null; due: string; month: boolean }
export interface PickGroup { id: string; name: string; note: string; mark: MarkData | null; init: string; from: string; server: string | null; rows: PickRow[]; owner: string | null; ownerWhy: string }
export interface PlanAgent { id: string; name: string; init: string; tint: number; reads: string; role: string; act: { text: string; tone: "read" | "card" }; can: string; cost: string }
/** A project saved in Planning, opened again from Finish setting up (decided 2026-12-11). */
export interface PlanningResume {
  id: string; title: string; doneWhen: string; owner: string; due: string; budget: number;
  metric: { key: string; aim: "reach" | "opt"; target: string } | null;
  status: { state: string; tasks: { title: string; doneWhen: string | null; agentId: string; why: string | null }[]; cost: number; made: number; hire: HireView | null } | null;
}
export interface NewProjectView {
  groups: PickGroup[]; owners: OwnerChoice[]; agents: Record<string, PlanAgent>; templates: Starter[]; draft: (Starter & { from: string }) | null;
  budgetStart: number; today: string; budgetMin: number; budgetMax: number;
  /** Who plans a project in words, and why (the chief of staff). */
  wordsOwner: string | null; wordsWhy: string;
  resume: PlanningResume | null;
  /** The most plans a head drafts per project, and how long Planning lasts. */
  openings: number; planningDays: number;
}

/**
 * New project's page: every number to pick (each with where it starts, its date and its first target), who may plan it
 * (code picks the head whose department reads the number, else the chief of staff), the agents each could hand steps to,
 * templates and the waiting draft. One read round beside the Projects list's.
 */
export async function newProjectView(f: ProjectFloor, resumeId: string | null = null): Promise<NewProjectView | null> {
  const [v, nums, got, opening] = await Promise.all([
    projectChoices(f), projectNumbers().catch(() => null),
    resumeId ? getProject(resumeId, false) : Promise.resolve(null),
    resumeId ? openingOf(resumeId).catch(() => null) : Promise.resolve(null),
  ]);
  const today = localDate(f.tz, 0, new Date(f.now));
  const seats = ownerSeats(f.chart);
  const words = proposerFor(seats, null, null);
  const groups: PickGroup[] = (nums?.groups ?? []).map((g) => {
    const mark = !g.mark ? null : "server" in g.mark ? markOfServer(g.mark.server) : markOfCustom(g.mark.custom, g.mark.url);
    // who plans it (decision 3): the head whose department reads the number's tool, else the chief of staff
    const who = proposerFor(seats, nums?.readBy[g.id] ?? [], g.name);
    return {
      id: g.id, name: g.name, note: g.note, mark, init: (g.name.trim()[0] ?? "?").toUpperCase(), from: g.name, server: g.mark && "server" in g.mark ? g.mark.server : null, owner: who?.agentId ?? null, ownerWhy: who?.why ?? "",
      rows: g.rows.map((r) => {
        const aim = optimizeAim(r.shape), month = r.shape === "month";
        return { key: r.key, label: r.label, sub: r.sub === "Built in" ? `Built in · from ${g.name}` : r.sub, unit: r.unit, shape: r.shape, value: r.value, valueText: r.value == null ? "—" : fmt(r.value, r.unit), aim, target: startTargetFor(r.unit, r.value, aim), due: startDue(today, month), month };
      }),
    };
  });
  const agents: Record<string, PlanAgent> = {};
  for (const o of v.owners) for (const id of o.reachIds) {
    const w = whoOf(f, id), m = f.byId[id];
    const act = stepAct(m?.tier, m?.writes);
    agents[id] = { id, name: w.name, init: w.init, tint: w.tint, reads: readsWords(nums?.toolsOf[id] ?? []), role: m?.role ?? "", act, can: act.tone === "read" ? "Reads only" : act.text.replace(/ · .*$/, ""), cost: m?.perRun == null ? "cost not known yet" : `$${m.perRun.toFixed(2)} a run` };
  }
  const p = got?.project.state === "planning" ? got.project : null;
  const resume: PlanningResume | null = p ? {
    id: p.id, title: p.title, doneWhen: p.done_when, owner: p.owner_agent, due: p.due_on ?? "", budget: p.budget_usd,
    metric: p.metric ? { key: p.metric.key, aim: p.metric.aim === "reach" ? "reach" : "opt", target: p.metric.target == null ? "" : String(p.metric.target) } : null,
    status: opening ? { state: opening.state, tasks: opening.tasks.map((t) => ({ title: t.title, doneWhen: t.doneWhen, agentId: t.agentId, why: t.why ?? null })), cost: opening.cost, made: opening.made, hire: opening.hire } : null,
  } : null;
  return {
    groups, owners: v.owners, agents, templates: v.templates, draft: v.draft, budgetStart: PROJECT_CAPS.budgetStart, today, budgetMin: PROJECT_CAPS.budgetMin, budgetMax: PROJECT_CAPS.budgetMax,
    wordsOwner: words?.agentId ?? null, wordsWhy: words?.why ?? "", resume, openings: PLANNING.openings, planningDays: PLANNING.days,
  };
}
