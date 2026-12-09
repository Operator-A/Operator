import "server-only";
// Projects (docs/projects.md, slice 1): what the Projects page, a project's page and Today's Projects row show, worked
// out on the server from one read round (core/projects.ts) and the floor already read. Every number comes from code
// (core/project-rules.ts); the components only draw.
import type { Roster } from "@/dashboard/data";

/** What these views read from the floor: names, the chart, the clock and the time zone (getRoster and getTz, card 304). */
export type ProjectFloor = Pick<Roster, "byId" | "chart" | "now"> & { tz: string };
import { listProjects, getProject, type LogRow, type ProjectRow, type TaskRow } from "@/core/projects";
import { listGoals } from "@/core/goals";
import { localDate } from "@/core/time";
import {
  LIGHT_WORDS, MODE_WORDS, PROJECT_CAPS, boardOf, budgetLeft, dueWords, healthOf, isLiveProject, ownerSeats, shortDay, spendSeries, spendWords, taskReach, tasksWords,
  type Health, type Light, type Mode,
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
}

const deptName = (f: ProjectFloor, id: string | null) => (id ? f.chart?.departments.find((d) => d.id === id)?.name ?? null : null);

function lineOf(f: ProjectFloor, p: ProjectRow, tasks: readonly TaskRow[], today: string): ProjectLine & { health: Health } {
  const health = healthOf(p, tasks, today, f.now);
  const ended = p.state === "done" || p.state === "dropped";
  return {
    id: p.id, title: p.title, light: health.light, lightWord: LIGHT_WORDS[health.light], why: ended ? `Finished ${p.finished_at ? shortDay(p.finished_at.slice(0, 10)) : ""} · ${tasksWords(health)} · $${p.spent_usd.toFixed(2)}` : health.why,
    owner: whoOf(f, p.owner_agent), dept: deptName(f, p.department_id), mode: p.mode, modeWord: p.state === "dropped" ? "Dropped" : ended ? "Done" : MODE_WORDS[p.mode], state: p.state,
    done: health.done, total: health.total, tasksWord: tasksWords(health), due: p.due_on ? shortDay(p.due_on) : "None", late: !ended && !!p.due_on && p.due_on < today,
    spent: p.spent_usd, budget: p.budget_usd, spentWord: spendWords(p.spent_usd, p.budget_usd), spendShare: p.budget_usd > 0 ? Math.min(1, p.spent_usd / p.budget_usd) : 0,
    checks: tasks.filter((t) => t.state === "check").length, health,
  };
}

export interface OwnerChoice { id: string; label: string; reach: string }
export interface ProjectsView { lines: ProjectLine[]; active: number; atRisk: number; offTrack: number; owners: OwnerChoice[]; goals: { id: string; label: string }[]; budgetStart: number }

/** The Projects page: every project as a line, and the New project form's choices. Null when the tables aren't there. */
export async function projectsView(f: ProjectFloor): Promise<ProjectsView | null> {
  const [d, goals] = await Promise.all([listProjects(), listGoals().catch(() => null)]);
  if (!d) return null;
  const today = localDate(f.tz, 0, new Date(f.now));
  const by = new Map<string, TaskRow[]>();
  for (const t of d.tasks) by.set(t.project_id, [...(by.get(t.project_id) ?? []), t]);
  const lines = d.projects.map((p) => lineOf(f, p, by.get(p.id) ?? [], today));
  const live = lines.filter((l) => isLiveProject(l.state));
  const owners = ownerSeats(f.chart).map((o) => {
    const reach = taskReach(f.chart, o.agentId).slice(1).map((id) => whoOf(f, id).name);
    const name = whoOf(f, o.agentId).name;
    return { id: o.agentId, label: `${name} · ${o.dept ? `head of ${o.dept}` : "chief of staff"}`, reach: reach.length ? `${name} hands tasks to ${listWords(reach)}, the agents under ${name} on the chart.` : `Only ${name} takes tasks: nobody sits under ${name} on the chart yet.` };
  });
  return {
    lines, active: live.length, atRisk: live.filter((l) => l.light === "risk").length, offTrack: live.filter((l) => l.light === "off").length, owners,
    goals: (goals ?? []).filter((g) => g.state === "active").map((g) => ({ id: g.id, label: `${deptName(f, g.department_id) ?? "Company"} · ${g.title}` })), budgetStart: PROJECT_CAPS.budgetStart,
  };
}

/** "Kit", "Kit and Ivy", "Kit, Ivy and Ada". */
export const listWords = (xs: readonly string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

export interface TaskCard {
  id: string; title: string; doneWhen: string | null; who: Who; state: string; chip: { text: string; tone: "plain" | "late" | "run" | "warn" } | null; result: string | null; runId: string | null; note: string | null;
}
export interface LogLine { id: string; when: string; who: string; what: string; cost: string; runId: string | null }
export interface ProjectView {
  line: ProjectLine; health: Health; doneWhen: string; dueWord: string; left: number; series: number[]; ownerSeat: string;
  board: Record<"todo" | "doing" | "check" | "done", TaskCard[]>; reach: Who[]; log: LogLine[]; live: boolean;
}

function cardOf(f: ProjectFloor, t: TaskRow, today: string): TaskCard {
  const late = t.state === "todo" && t.due_on && t.due_on < today;
  const chip: TaskCard["chip"] =
    t.state === "doing" ? { text: "Running", tone: "run" }
    : t.state === "check" ? { text: `$${t.cost_usd.toFixed(2)}`, tone: "plain" }
    : t.state === "done" ? { text: t.checked_by ? "Checked" : "Done", tone: "plain" }
    : t.failed ? { text: "Run failed", tone: "late" }
    : late ? { text: `Due ${shortDay(t.due_on!)}`, tone: "late" }
    : t.note ? { text: "Sent back", tone: "warn" }
    : t.due_on ? { text: `Due ${shortDay(t.due_on)}`, tone: "plain" }
    : null;
  return { id: t.id, title: t.title, doneWhen: t.done_when, who: whoOf(f, t.agent_id), state: t.state, chip, result: t.state === "check" || (t.state === "todo" && t.failed) ? t.result : null, runId: t.run_id, note: t.state === "todo" ? t.note : null };
}

/** A project's page: its header, the board (or the log) and who a new task may go to. Null when it isn't there. */
export async function projectView(f: ProjectFloor, id: string, withLog: boolean): Promise<ProjectView | null> {
  const got = await getProject(id, withLog);
  if (!got) return null;
  const { project: p, tasks } = got;
  const today = localDate(f.tz, 0, new Date(f.now));
  const line = lineOf(f, p, tasks, today);
  const b = boardOf(tasks);
  const seat = ownerSeats(f.chart).find((o) => o.agentId === p.owner_agent);
  const costs = tasks.filter((t) => t.cost_usd > 0 && t.ended_at).map((t) => ({ at: t.ended_at as string, usd: t.cost_usd }));
  const fmt = new Intl.DateTimeFormat("en-US", { timeZone: f.tz, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return {
    line, health: line.health, doneWhen: p.done_when, dueWord: dueWords(p.due_on, today), left: budgetLeft(p),
    series: spendSeries(costs, p.created_at.slice(0, 10), today), ownerSeat: seat ? (seat.dept ?? "Chief of staff") : "Not on the chart",
    board: { todo: b.todo.map((t) => cardOf(f, t, today)), doing: b.doing.map((t) => cardOf(f, t, today)), check: b.check.map((t) => cardOf(f, t, today)), done: b.done.map((t) => cardOf(f, t, today)) },
    reach: taskReach(f.chart, p.owner_agent).map((a) => whoOf(f, a)),
    log: got.log.map((l: LogRow) => ({ id: l.id, when: fmt.format(new Date(l.at)), who: l.who, what: l.what, cost: l.cost_usd ? `$${l.cost_usd.toFixed(2)}` : "", runId: l.run_id })),
    live: isLiveProject(p.state),
  };
}

/** Today's Projects row: up to four active projects, the ones that need a look first. Null when there are none. */
export async function todayProjects(f: ProjectFloor): Promise<{ lines: ProjectLine[]; active: number } | null> {
  const d = await listProjects();
  if (!d) return null;
  const today = localDate(f.tz, 0, new Date(f.now));
  const by = new Map<string, TaskRow[]>();
  for (const t of d.tasks) by.set(t.project_id, [...(by.get(t.project_id) ?? []), t]);
  const rank: Record<string, number> = { off: 0, risk: 1, on: 2, paused: 3 };
  const lines = d.projects.filter((p) => isLiveProject(p.state)).map((p) => lineOf(f, p, by.get(p.id) ?? [], today))
    .sort((a, b) => (rank[a.light] ?? 9) - (rank[b.light] ?? 9) || b.checks - a.checks);
  return lines.length ? { lines: lines.slice(0, 4), active: lines.length } : null;
}
