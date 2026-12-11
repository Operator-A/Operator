"use server";
// Projects (docs/projects.md, slices 1 to 3): the taps. The owner makes a project (blank, from a pack's template or from
// a draft) or discards a draft, adds tasks (one agent's run or a saved chain), changes the budget or the
// mode, pauses, finishes or drops it; an approver starts a task, checks one in Check (Done, Send back, Reopen) and taps
// Go or Not now on the owner agent's plan. Each checks the member's
// role first with asRole and is logged on Audit. Start makes real model calls, so it also needs real runs on. The client
// never refreshes the page itself: revalidatePath redraws it.
import { revalidatePath } from "next/cache";
import { audit } from "@/core/audit";
import { addTask, createProject, decidePlan, discardDraft, getProject, markDone, reopenTask, sendBack, setBudget, setMode, setState, startTask, takeTask } from "@/core/projects";
import { TEMPLATE_CAPS, budgetChange, cleanNote, modeChange } from "@/core/project-rules";
import { checkMetric, metricDoneWhen, metricTitle, startsAtOnce, type ProjectMetric } from "@/core/project-metric-rules";
import { projectNumbers } from "@/core/goal-form";
import { readMeasures } from "@/core/measures";
import { orgTz } from "@/core/tz";
import { localDate } from "@/core/time";
import { asRole } from "./data";
import { controlsOn } from "./session";
import { selfOrigin } from "./aiConnect";

interface Result { ok: boolean; text: string; href?: string }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = (e: unknown): Result => ({ ok: false, text: e instanceof Error ? e.message : String(e) });
const str = (v: unknown) => (typeof v === "string" ? v : "");
const redraw = (id?: string) => { revalidatePath("/projects"); if (id) revalidatePath(`/projects/${id}`); revalidatePath("/"); revalidatePath("/inbox"); };

/** A value code reads now for New project's number step, when none is saved for the pick. Owner only; no model. */
export async function numberNow(key: string): Promise<{ ok: boolean; value: number | null; text: string }> {
  const { no } = await asRole("owner"); if (no) return { ...no, value: null };
  if (typeof key !== "string" || !/^[a-z0-9_:.-]{1,80}$/i.test(key)) return { ok: false, value: null, text: "Unknown number." };
  try {
    const got = (await readMeasures([key]))[key]?.reading;
    if (!got) return { ok: false, value: null, text: "Nothing counts that number." };
    return "error" in got ? { ok: false, value: null, text: `Couldn’t read it: ${got.error}` } : { ok: true, value: got.value, text: "" };
  } catch (e) { return { ...fail(e), value: null }; }
}

export interface NewProjectInput {
  /** The number step; null when the owner describes the finish line in words instead. */
  metric: { key: string; aim: string; target: string } | null;
  title?: string; doneWhen?: string;
  due: string; budget: string; owner: string; mode: string;
  steps: { title: string; who: string }[];
  template?: string; fromDraft?: boolean;
}

/**
 * Start project (projects from a number, decided 2026-12-11): owner only. Code finds the picked number again, reads where
 * it stands now and writes the name and Done when from it; the steps land in To do, checked like Add task. At Ask me the
 * first steps start at once, up to the Doing cap, each through startTask (real runs on); at Watch none do. Never Go.
 */
export async function newProject(input: NewProjectInput): Promise<Result> {
  const { me, no } = await asRole("owner"); if (no) return no;
  try {
    const tz = await orgTz();
    const today = localDate(tz, 0);
    let title = str(input?.title), doneWhen = str(input?.doneWhen), metric: ProjectMetric | null = null;
    if (input?.metric) {
      const key = str(input.metric.key);
      const nums = await projectNumbers();
      const g = nums?.groups.find((x) => x.rows.some((r) => r.key === key)) ?? null;
      const row = g?.rows.find((r) => r.key === key) ?? null;
      const pick = g && row ? { key: row.key, label: row.label, unit: row.unit, shape: row.shape, from: g.name, server: g.mark && "server" in g.mark ? g.mark.server : null } : null;
      const read = pick ? (await readMeasures([pick.key]))[pick.key]?.reading : null;
      const c = checkMetric({ key, aim: str(input.metric.aim), target: str(input.metric.target) }, pick, read && !("error" in read) ? read.value : null, today, str(input?.due));
      if ("refuse" in c) return { ok: false, text: c.refuse };
      metric = c.ok;
      title = metricTitle(metric, str(input?.due));
      doneWhen = metricDoneWhen(metric, str(input?.due));
    }
    const mode = input?.mode === "watch" ? "watch" : "ask";
    const steps = (Array.isArray(input?.steps) ? input.steps : []).slice(0, TEMPLATE_CAPS.tasks).map((t) => ({ title: str(t?.title), doneWhen: null, who: str(t?.who) || null })).filter((t) => t.title.trim());
    const r = await createProject({ title, doneWhen, owner: str(input?.owner), due: str(input?.due), budget: str(input?.budget), goal: "", mode, tasks: steps, fromDraft: input?.fromDraft === true, metric }, me.email);
    if (!r.ok) return r;
    await audit(me, "project_create", r.id, { title: title.slice(0, 60), tasks: steps.length, mode, ...(metric ? { number: metric.key, aim: metric.aim } : {}), ...(input?.fromDraft === true ? { from: "draft" } : str(input?.template) ? { template: str(input?.template).slice(0, 64) } : {}) });
    // Ask me starts the first steps now (decided 2026-12-11), each checked by startTask like a Start tap
    const n = startsAtOnce(mode, steps.length);
    let started = 0; const why: string[] = [];
    if (n && controlsOn()) {
      const got = await getProject(r.id, false);
      const origin = await selfOrigin();
      for (const t of (got?.tasks ?? []).filter((x) => x.state === "todo").slice(0, n)) {
        const s = await startTask(t.id, me.email, origin);
        if (s.ok) { started++; await audit(me, "project_task_start", t.id); } else why.push(s.text);
      }
    }
    redraw(r.id);
    const note = !n ? "" : !controlsOn() ? " Real runs are off, so the steps wait in To do." : started === n ? ` ${started} step${started === 1 ? "" : "s"} started.` : ` ${started} of ${n} steps started${why[0] ? `: ${why[0]}` : ""}.`;
    return { ok: true, text: `Project created.${note}`, href: `/projects/${r.id}` };
  } catch (e) { return fail(e); }
}

/** Add a task to To do. Owner only. */
export async function newTask(projectId: string, input: { title: string; doneWhen: string; agent: string; due: string; chain?: string }): Promise<Result> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (typeof projectId !== "string" || !UUID.test(projectId)) return { ok: false, text: "Unknown project." };
  try {
    const r = await addTask(projectId, { title: str(input?.title), doneWhen: str(input?.doneWhen), agent: str(input?.agent), due: str(input?.due), chain: str(input?.chain) }, me.email);
    if (r.ok) await audit(me, "project_task_add", projectId, { title: str(input?.title).slice(0, 80), agent: str(input?.agent), ...(str(input?.chain) ? { chain: str(input?.chain).slice(0, 40) } : {}) });
    redraw(projectId);
    return r;
  } catch (e) { return fail(e); }
}

/** Change the budget. Owner only; a raise lets agents spend more, so the button asks a confirm first. */
export async function changeBudget(projectId: string, raw: string): Promise<Result> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (typeof projectId !== "string" || !UUID.test(projectId)) return { ok: false, text: "Unknown project." };
  try {
    const got = await getProject(projectId, false);
    if (!got) return { ok: false, text: "That project isn’t there." };
    const c = budgetChange(got.project.budget_usd, raw);
    if ("refuse" in c) return { ok: false, text: c.refuse };
    if (c.raise && !controlsOn()) return { ok: false, text: "Real runs are switched off on this OPERATOR, so the budget can’t be raised." };
    const r = await setBudget(projectId, c.next, got.project.budget_usd, me.email);
    if (r.ok) await audit(me, "project_budget", projectId, { from: got.project.budget_usd, to: c.next });
    redraw(projectId);
    return r;
  } catch (e) { return fail(e); }
}

/** Pause, Resume, Finish or Drop. Owner only. */
export async function moveProject(projectId: string, next: string): Promise<Result> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (typeof projectId !== "string" || !UUID.test(projectId)) return { ok: false, text: "Unknown project." };
  if (next !== "active" && next !== "paused" && next !== "done" && next !== "dropped") return { ok: false, text: "Unknown move." };
  try {
    const r = await setState(projectId, next, me.email);
    if (r.ok) await audit(me, "project_state", projectId, { to: next });
    redraw(projectId);
    return r;
  } catch (e) { return fail(e); }
}

/** Start on a To do card: the task's agent runs it now. An approver's tap. */
export async function startProjectTask(taskId: string, projectId: string): Promise<Result> {
  const { me, no } = await asRole("approver"); if (no) return no;
  if (typeof taskId !== "string" || !UUID.test(taskId)) return { ok: false, text: "Unknown task." };
  if (!controlsOn()) return { ok: false, text: "Real runs are switched off on this OPERATOR. Whoever runs it can turn them on." };
  try {
    const r = await startTask(taskId, me.email, await selfOrigin());
    if (r.ok) await audit(me, "project_task_start", taskId);
    redraw(UUID.test(projectId) ? projectId : undefined);
    return r;
  } catch (e) { return fail(e); }
}

/** Done on a Check card. An approver's tap. */
export async function doneProjectTask(taskId: string, projectId: string): Promise<Result> {
  const { me, no } = await asRole("approver"); if (no) return no;
  if (typeof taskId !== "string" || !UUID.test(taskId)) return { ok: false, text: "Unknown task." };
  try {
    const r = await markDone(taskId, me.email);
    if (r.ok) await audit(me, "project_task_done", taskId);
    redraw(UUID.test(projectId) ? projectId : undefined);
    return r;
  } catch (e) { return fail(e); }
}

/** Send back on a Check card, with a note for the next run. An approver's tap. */
export async function sendBackProjectTask(taskId: string, projectId: string, note: string): Promise<Result> {
  const { me, no } = await asRole("approver"); if (no) return no;
  if (typeof taskId !== "string" || !UUID.test(taskId)) return { ok: false, text: "Unknown task." };
  try {
    const r = await sendBack(taskId, cleanNote(note), me.email);
    if (r.ok) await audit(me, "project_task_back", taskId);
    redraw(UUID.test(projectId) ? projectId : undefined);
    return r;
  } catch (e) { return fail(e); }
}

/** The mode switch: Watch, Ask me or Go. Owner only; Go needs real runs on, and its button asks a confirm first. */
export async function changeMode(projectId: string, to: string): Promise<Result> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (typeof projectId !== "string" || !UUID.test(projectId)) return { ok: false, text: "Unknown project." };
  try {
    const got = await getProject(projectId, false);
    if (!got) return { ok: false, text: "That project isn’t there." };
    const c = modeChange(got.project.mode, to, got.project.state, controlsOn());
    if ("refuse" in c) return { ok: false, text: c.refuse };
    const r = await setMode(projectId, c.to, got.project.mode, me.email);
    if (r.ok) await audit(me, "project_mode", projectId, { from: got.project.mode, to: c.to });
    redraw(projectId);
    return r;
  } catch (e) { return fail(e); }
}

/** Go on the owner agent's plan: its tasks are added and start inside the caps. An approver's tap; needs real runs on. */
export async function goProjectPlan(checkinId: string): Promise<Result> {
  const { me, no } = await asRole("approver"); if (no) return no;
  if (typeof checkinId !== "string" || !UUID.test(checkinId)) return { ok: false, text: "Unknown plan." };
  if (!controlsOn()) return { ok: false, text: "Real runs are switched off on this OPERATOR. Whoever runs it can turn them on." };
  try {
    const r = await decidePlan(checkinId, true, me.email, await selfOrigin());
    if (r.ok) await audit(me, "project_plan_go", checkinId);
    redraw(r.projectId); 
    return { ok: r.ok, text: r.text };
  } catch (e) { return fail(e); }
}

/** Not now on the owner agent's plan: it closes and nothing starts. An approver's tap. */
export async function skipProjectPlan(checkinId: string): Promise<Result> {
  const { me, no } = await asRole("approver"); if (no) return no;
  if (typeof checkinId !== "string" || !UUID.test(checkinId)) return { ok: false, text: "Unknown plan." };
  try {
    const r = await decidePlan(checkinId, false, me.email, "");
    if (r.ok) await audit(me, "project_plan_skip", checkinId);
    redraw(r.projectId); 
    return { ok: r.ok, text: r.text };
  } catch (e) { return fail(e); }
}

/** Reopen a task the owner agent checked in Go: back to Check. An approver's tap. */
export async function reopenProjectTask(taskId: string, projectId: string): Promise<Result> {
  const { me, no } = await asRole("approver"); if (no) return no;
  if (typeof taskId !== "string" || !UUID.test(taskId)) return { ok: false, text: "Unknown task." };
  try {
    const r = await reopenTask(taskId, me.email);
    if (r.ok) await audit(me, "project_task_reopen", taskId);
    redraw(UUID.test(projectId) ? projectId : undefined);
    return r;
  } catch (e) { return fail(e); }
}

/** Discard the waiting project draft (Ask your team or the MCP). Owner only. */
export async function discardProjectDraft(): Promise<Result> {
  const { me, no } = await asRole("owner"); if (no) return no;
  try {
    await discardDraft();
    await audit(me, "project_draft_discard", "draft", {});
    redraw();
    return { ok: true, text: "Draft discarded." };
  } catch (e) { return fail(e); }
}

/** Do it myself on a task stuck on a tool nothing in OPERATOR has (docs/needs.md): to Check as the person's. An approver's tap. */
export async function takeProjectTask(taskId: string, projectId: string): Promise<Result> {
  const { me, no } = await asRole("approver"); if (no) return no;
  if (typeof taskId !== "string" || !UUID.test(taskId)) return { ok: false, text: "Unknown task." };
  try {
    const r = await takeTask(taskId, me.email);
    if (r.ok) await audit(me, "project_task_take", taskId);
    redraw(UUID.test(projectId) ? projectId : undefined);
    return r;
  } catch (e) { return fail(e); }
}
