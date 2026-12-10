// Projects (docs/projects.md, slice 2): the owner agent's three check-in tools, built for one check-in run. Each call is
// checked in code and held; nothing is written during the run. After a run that finishes, core/projects.ts reads the
// held rows: the plan is checked again against the chart, the caps and the budget (checkPlan), a check moves only a task
// still in Check (Go only), and the note goes into the log as the agent's words. Not gateway actions: none of them sends
// anything outside the business. Their names and inputs never change between runs.
import type { ToolDef } from "@/core/tools/types";
import { CHECK_TOOL, NOTE_TOOL, PLAN_TOOL, PROJECT_CAPS } from "@/core/project-rules";

export interface HeldCheckin {
  plan: { title: string; doneWhen: string; who: string }[];
  checks: { task: string; why: string }[];
  note: string | null;
}
export const heldCheckin = (): HeldCheckin => ({ plan: [], checks: [], note: null });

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
    ],
    collect: (input, h) => {
      if (h.length >= PROJECT_CAPS.perCheckin) return { problem: `at most ${PROJECT_CAPS.perCheckin} tasks a check-in` };
      if (!String(input.task ?? "").trim()) return { problem: "the task is empty" };
      if (!team.some((t) => t.name.toLowerCase() === String(input.who ?? "").trim().toLowerCase())) return { problem: `who must be one of: ${team.map((t) => t.name).join(", ")}` };
      return { row: input };
    },
    deliver: async (o) => { held.plan = o.rows.map((r) => ({ title: String(r.task ?? ""), doneWhen: String(r.done_when ?? ""), who: String(r.who ?? "") })); return ""; },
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
