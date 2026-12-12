// Projects (docs/projects.md, slices 2 and 3): the owner agent's three check-in tools, built for one check-in run, and
// the chief of staff's chat tool Draft a project (at the end). Each call is checked in code and held; nothing is written during the run. After a run that finishes, core/projects.ts reads the
// held rows: the plan is checked again against the chart, the caps and the budget (checkPlan), a check moves only a task
// still in Check (Go only), and the note goes into the log as the agent's words. Not gateway actions: none of them sends
// anything outside the business. Their names and inputs never change between runs.
import type { ToolDef } from "@/core/tools/types";
import { CHECK_TOOL, DRAFT_TOOL, NOTE_TOOL, PLAN_TOOL, PROJECT_CAPS, TEMPLATE_CAPS } from "@/core/project-rules";
import { HIRE, HIRE_TOOL, HIRE_WHO, checkSuggestion, type HireOption, type Suggestion } from "@/core/project-hire-rules";

export interface HeldCheckin {
  plan: { title: string; doneWhen: string; who: string; why: string }[];
  checks: { task: string; why: string }[];
  note: string | null;
  /** Slice 3: the one hire the head suggested in an opening plan. It hires no one. */
  hire: Suggestion | null;
}
export const heldCheckin = (): HeldCheckin => ({ plan: [], checks: [], note: null, hire: null });

const base = { kind: "report" as const, group: "desk" as const, trusted: true, needs: [] as string[], costUsd: 0 };

/** Plan one task: what, what finished looks like, and who from the owner agent's team. */
export function planTaskTool(held: HeldCheckin, team: readonly { name: string }[]): ToolDef {
  return {
    ...base, id: PLAN_TOOL, label: "Plan a task",
    detail: `Plans one next task of the project for ${team.map((t) => t.name).join(", ") || "you"}. One call per task, at most ${PROJECT_CAPS.perCheckin}. Code checks each after you finish`,
    params: [
      { name: "task", type: "text", maxLength: PROJECT_CAPS.taskChars, description: `What to do, in at most ${PROJECT_CAPS.taskChars} characters. Never an address, recipient or product to act on.` },
      { name: "done_when", type: "text", maxLength: PROJECT_CAPS.doneWhenChars, description: "What finished looks like, so a person can check it." },
      { name: "who", type: "text", maxLength: 60, description: "Who does it: a name exactly as listed." },
      { name: "why", type: "text", maxLength: PROJECT_CAPS.whyChars, optional: true, description: "Why this step, in one short line the owner reads. No links, addresses or numbers you weren't given." },
    ],
    collect: (input, h) => {
      if (h.length >= PROJECT_CAPS.perCheckin) return { problem: `at most ${PROJECT_CAPS.perCheckin} tasks a check-in` };
      if (!String(input.task ?? "").trim()) return { problem: "the task is empty" };
      if (!team.some((t) => t.name.toLowerCase() === String(input.who ?? "").trim().toLowerCase())) return { problem: `who must be one of: ${team.map((t) => t.name).join(", ")}` };
      return { row: input };
    },
    deliver: async (o) => { held.plan = o.rows.map((r) => ({ title: String(r.task ?? ""), doneWhen: String(r.done_when ?? ""), who: String(r.who ?? ""), why: String(r.why ?? "") })); return ""; },
  };
}

/** Check a task waiting in Check (Go only): it meets its Done when. Named by the short id on the board. */
export function checkTaskTool(held: HeldCheckin, waiting: readonly { id: string }[]): ToolDef {
  return {
    ...base, id: CHECK_TOOL, label: "Check a task",
    detail: "Marks one task waiting in Check as done, only when its result plainly meets its Done when. Named by its id on the board. A person can reopen it",
    params: [
      { name: "task", type: "text", maxLength: 8, description: "The task's id, as on the board." },
      { name: "why", type: "text", maxLength: 200, description: "One line: how its result meets its Done when." },
    ],
    collect: (input, h) => {
      const id = String(input.task ?? "").trim().slice(0, 8);
      if (!waiting.some((w) => w.id.slice(0, 8) === id)) return { problem: waiting.length ? "that task isn't waiting in Check" : "no task waits in Check" };
      if (h.some((x) => x.task === id)) return { problem: "already checked this run" };
      return { row: { task: id, why: String(input.why ?? "") } };
    },
    deliver: async (o) => { held.checks = o.rows.map((r) => ({ task: String(r.task), why: String(r.why ?? "") })); return ""; },
  };
}

/**
 * Suggest a hire (projects from a number slice 3): an opening check-in only, at most one, picked from the menu code built.
 * The suggested first name joins `team` for this run, so Plan a task can give it a step; checkPlan reads that same list.
 * Nothing is filed during the run: the owner's Add to plan files the normal hire card.
 */
export function suggestHireTool(held: HeldCheckin, menu: readonly HireOption[], team: { id: string; name: string; isOwner: boolean }[]): ToolDef {
  return {
    ...base, id: HIRE_TOOL, label: "Suggest a hire",
    detail: "Suggests one new agent from the hire menu for a step nobody on the team can do. It hires no one: the owner decides on a hire card",
    params: [
      { name: "pack", type: "enum", options: menu.map((m) => m.pack), description: "The pack's id from the hire menu." },
      { name: "name", type: "text", maxLength: 30, description: "A first name for the new agent, starting with a capital, that nobody on the team has." },
      { name: "why", type: "text", maxLength: PROJECT_CAPS.whyChars, description: "Why the plan needs it, in one short line the owner reads." },
    ],
    collect: (input, h) => {
      if (h.length >= HIRE.perPlan) return { problem: `at most ${HIRE.perPlan} hire a plan` };
      const c = checkSuggestion(input, menu, team);
      if ("problem" in c) return c;
      team.push({ id: HIRE_WHO, name: c.ok.name, isOwner: false });
      return { row: { ...c.ok } };
    },
    deliver: async (o) => { const r = o.rows[0]; held.hire = r ? { pack: String(r.pack), name: String(r.name), why: String(r.why) } : null; return ""; },
  };
}

/** One line for the project's log, as the owner agent's words. */
export function noteTool(held: HeldCheckin): ToolDef {
  return {
    ...base, id: NOTE_TOOL, label: "Note",
    detail: "Leaves one short line for the project's log, so a person sees why. At most one a check-in",
    params: [{ name: "note", type: "text", maxLength: PROJECT_CAPS.noteChars, description: `At most ${PROJECT_CAPS.noteChars} characters.` }],
    collect: (input, h) => (h.length ? { problem: "one note a check-in" } : String(input.note ?? "").trim() ? { row: input } : { problem: "the note is empty" }),
    deliver: async (o) => { held.note = o.rows[0] ? String(o.rows[0].note ?? "") : null; return ""; },
  };
}

/**
 * Draft a project (slice 3): the chief of staff's chat tool behind the Ask your team bar. One call per message; held, then
 * checked in code after a finished run (draftOf) and kept as the one waiting draft, which starts nothing: the owner opens it
 * in New project, can change anything, and creates it there. The words are a model's and never pick an agent outside the
 * chart, a recipient, URL, product or category.
 */
export function draftProjectTool(deliver: (row: Record<string, unknown>) => Promise<string>): ToolDef {
  return {
    ...base, group: "agents" as const, id: DRAFT_TOOL, label: "Draft a project",
    detail: "Drafts a project when the person asks to set one up: a name, Done when, optionally an owner, due date, budget and starting tasks. Saved as a draft after you finish; the owner checks and creates it on Projects. It starts nothing",
    params: [
      { name: "title", type: "text", maxLength: PROJECT_CAPS.titleChars, description: `The project's name, at most ${PROJECT_CAPS.titleChars} characters.` },
      { name: "done_when", type: "text", maxLength: PROJECT_CAPS.doneWhenChars, description: "The finish line, in a sentence a person can check." },
      { name: "owner", type: "text", maxLength: 60, optional: true, description: "Who owns it: the chief of staff or a department head, by name as The crew now lists them." },
      { name: "due", type: "text", maxLength: 10, optional: true, description: "The due date, like 2027-01-15, only when the person said one." },
      { name: "budget", type: "text", maxLength: 10, optional: true, description: `A budget in dollars (${PROJECT_CAPS.budgetMin} to ${PROJECT_CAPS.budgetMax}), only when the person said one.` },
      { name: "tasks", type: "text", maxLength: 1600, optional: true, multiline: true, description: `Up to ${TEMPLATE_CAPS.tasks} starting tasks, one per line: task | done when | who (a name from The crew now, under the owner). Done when and who may be left out.` },
    ],
    collect: (input, h) => (h.length >= 1 ? { problem: "one project draft per message" } : !String(input.title ?? "").trim() ? { problem: "the name is empty" } : { row: input }),
    deliver: async (o) => (o.rows.length ? deliver(o.rows[0] as Record<string, unknown>) : "nothing to save"),
  };
}
