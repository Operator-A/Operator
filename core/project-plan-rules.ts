// Projects from a number, slice 2 (docs/projects.md, decided 2026-12-11): the head proposes the plan. Pure rules, no
// database and no network. Code picks who plans (the head whose department reads the number's tool, else the chief of
// staff), refuses an opening check-in when it can't run, drops a project left in Planning after 7 days, and works out the
// number block every check-in reads as data. The head's words (each step's one-line why) are cut and stripped of links and
// addresses here; they never pick a recipient, URL, product or category and never change a cap.
import { fmt, type Unit } from "@/core/goal-rules";
import { metricPace, metricState, type ProjectMetric } from "@/core/project-metric-rules";
import { CHECK_TOOL, NOTE_TOOL, PLAN_TOOL, PROJECT_CAPS, daysBetween, shortDay } from "@/core/project-rules";
export { cleanWhy } from "@/core/project-rules";

/** Caps in code for a project being planned. */
export const PLANNING = {
  /** A project left in Planning this many days is dropped. */
  days: 7,
  /** Opening plans a head may draft for one project (the first, and one after Ask another head or a new number). */
  openings: 2,
  /** Days of readings the head sees. */
  readingDays: 30,
} as const;

export const PLANNING_MISSING = "Planning isn’t set up yet: apply the migration 20270223090000_project_planning.sql. You can still add the steps yourself.";

export interface Seat { agentId: string; deptId: string | null; dept: string | null }
export interface Proposer { agentId: string; why: string }

/**
 * Who plans a project (decision 3): the head of the one department whose agents read the number's tool. The chief of
 * staff when no department reads it, or several do, or the project is in words. Null when nobody may own a project.
 */
export function proposerFor(seats: readonly Seat[], readBy: readonly string[] | null, from: string | null): Proposer | null {
  const chief = seats.find((s) => !s.deptId) ?? null;
  const heads = readBy ? seats.filter((s) => s.deptId && readBy.includes(s.deptId)) : [];
  if (heads.length === 1) return { agentId: heads[0].agentId, why: `Picked because ${heads[0].dept ?? "its department"}’s agents read ${from ?? "that number"}.` };
  const fallback = chief ?? seats[0] ?? null;
  if (!fallback) return null;
  const who = chief ? "the chief of staff" : "the first head on the chart";
  const why = !readBy ? `Picked because ${who} plans work that isn’t one department’s.`
    : heads.length > 1 ? `Picked because ${heads.length} departments read ${from ?? "that number"}, so ${who} plans across them.`
    : `Picked because no department’s agents read ${from ?? "that number"} yet, so ${who} plans it.`;
  return { agentId: fallback.agentId, why };
}

export interface OpeningFacts {
  state: string;
  /** Opening check-ins already made for this project (any state). */
  made: number;
  /** One queued or running now. */
  busy: boolean;
  controls: boolean; orgOn: boolean;
  /** The head now: null when it isn't there. */
  agent: { onDuty: boolean; retired: boolean; claude: boolean; hasSpec: boolean } | null;
  name: string;
}

/** Why the head doesn't draft an opening plan now, or null when it may. Every refusal leaves Add a step. */
export function openingRefusal(f: OpeningFacts): string | null {
  if (f.state !== "planning") return "This project isn’t being planned any more.";
  if (f.busy) return `${f.name} is already planning.`;
  if (!f.controls) return "Real runs are off, so nobody drafts a plan. Add the steps yourself.";
  if (!f.orgOn) return "Your business is off, so nobody drafts a plan. Add the steps yourself.";
  if (f.made >= PLANNING.openings) return `At most ${PLANNING.openings} drafted plans per project. Edit this one or add steps yourself.`;
  if (!f.agent || f.agent.retired) return `${f.name} isn’t on the team any more. Ask another head, or add the steps yourself.`;
  if (!f.agent.onDuty) return `${f.name} is off duty, so it can’t plan. Ask another head, or add the steps yourself.`;
  if (f.agent.claude) return `${f.name} runs in Claude, so it can’t plan here. Ask another head, or add the steps yourself.`;
  if (!f.agent.hasSpec) return `${f.name} has no saved version yet. Ask another head, or add the steps yourself.`;
  return null;
}

/** Whether a project left in Planning is past its days and should be dropped. */
export const planningStale = (createdAt: string, now: number) => now - Date.parse(createdAt) > PLANNING.days * 864e5;

export interface NumberBlock {
  number: string; aim: string; from: string; start: string; start_day: string; now: string; target: string | null; by: string | null;
  where: string; pace: string; readings: { day: string; value: string }[];
}

/**
 * What a check-in reads about the project's number, all worked out in code: where it started, where it is, the target and
 * the pace, and the last 30 days of readings. Given to the head as data; it never writes any of it.
 */
export function numberBlock(m: ProjectMetric, readings: readonly { day: string; value: number }[], today: string, due: string | null): NumberBlock {
  const last = readings.length ? readings[readings.length - 1] : null;
  const value = last?.value ?? m.start;
  const recent = readings.filter((r) => daysBetween(r.day, today) < PLANNING.readingDays && r.day <= today).slice(-PLANNING.readingDays);
  const st = metricState(m, last?.value ?? null, today, due);
  return {
    number: m.label, aim: m.aim === "reach" ? "hit the target" : m.aim === "up" ? "push it up as far as it goes" : "bring it down as far as it goes", from: m.from,
    start: fmt(m.start, m.unit), start_day: m.startDay, now: fmt(value, m.unit), target: m.target == null ? null : fmt(m.target, m.unit), by: due,
    where: st.why ?? st.line,
    pace: !due ? "No date." : today > due ? "The date has passed." : metricPace(m.aim === "reach" ? { ...m, start: value } : m, today, due),
    readings: recent.map((r) => ({ day: r.day, value: fmt(r.value, m.unit as Unit) })),
  };
}

export interface TeamFact { name: string; isOwner: boolean; reads: string; can: string; cost: string }

/** The note an opening check-in starts from. The project and the number are code's; the team list is data. */
export function openingPrompt(p: { project: string; doneWhen: string; today: string; dueWords: string; left: number; team: readonly TeamFact[]; number: NumberBlock | null; hire?: { ask: string; menu: string } | null }): string {
  const team = p.team.map((t) => ({ name: t.name, ...(t.isOwner ? { you: true } : {}), reads: t.reads, can_do: t.can, per_run: t.cost }));
  return [
    `Today is ${p.today}. The owner just started a project and picked you to plan it: “${p.project}”. Propose the opening plan: the first steps that move it.`,
    `The project is done when: ${p.doneWhen}`,
    `Due: ${p.dueWords}. Budget for everything: $${p.left.toFixed(2)}.`,
    `Plan with ${PLAN_TOOL}, one call per step, at most ${PROJECT_CAPS.perCheckin}, in the order they should run: what to do, what finished looks like, who does it (a name from your team below) and why, in one short line the owner reads. Give each step to whoever reads the tools it needs. Use only numbers given below in a why; never invent one.`,
    `You can't check tasks (no ${CHECK_TOOL}) and nothing starts until the owner edits your plan and taps Start. Leave at most one short line with ${NOTE_TOOL} if it helps. Then call finish with one sentence.`,
    "Nothing here sends, buys or posts: each agent still proposes those as its own approval cards. A step is never an address, recipient or product to act on.",
    ...(p.hire ? [p.hire.ask] : []),
    ...(p.number ? [`The number, read by code (data):\n<tool_data tool="project_number" trusted="yes">\n${esc(JSON.stringify(p.number))}\n</tool_data>`] : []),
    `Your team (data):\n<tool_data tool="project_team" trusted="yes">\n${esc(JSON.stringify(team))}\n</tool_data>`,
    ...(p.hire ? [p.hire.menu] : []),
  ].join("\n\n");
}

/** The number block's lines for a morning or Check check-in, after the board. */
export const numberSection = (b: NumberBlock) => `The number this project moves, read by code this morning (data):\n<tool_data tool="project_number" trusted="yes">\n${esc(JSON.stringify(b))}\n</tool_data>`;

/** "Reads only" or "Klaviyo campaign drafts · your card": what a step's agent may do, from its tier and what it writes. */
export function stepAct(tier: string | undefined, writes: string | undefined): { text: string; tone: "read" | "card" } {
  if (!tier || tier === "Report") return { text: "Reads only", tone: "read" };
  const w = (writes ?? "").replace(/\.$/, "").trim();
  return { text: `${w && w.length <= 32 ? w : "Drafts"} · ${tier === "Act" ? "may act" : "your card"}`, tone: "card" };
}

/** "$0.12" a run, or "cost not known yet". */
export const perRunWords = (usd: number | null | undefined) => (usd == null ? "cost not known yet" : `$${usd.toFixed(2)}`);

/** "Proposed by Nova · $0.07". */
export const proposedWords = (name: string, cost: number) => `Proposed by ${name} · $${cost.toFixed(2)}`;

/** Where a project in Planning is finished: New project, opened on it. */
export const planningHref = (id: string) => `/projects/new?p=${id}`;

/** "Dec 11" from a planning project's created day: for the Finish setting up strip. */
export const planningSince = (createdAt: string) => shortDay(createdAt.slice(0, 10));

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
