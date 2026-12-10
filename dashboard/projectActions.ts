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
import { asRole } from "./data";
import { controlsOn } from "./session";
import { selfOrigin } from "./aiConnect";

interface Result { ok: boolean; text: string; href?: string }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = (e: unknown): Result => ({ ok: false, text: e instanceof Error ? e.message : String(e) });
const str = (v: unknown) => (typeof v === "string" ? v : "");
const redraw = (id?: string) => { revalidatePath("/projects"); if (id) revalidatePath(`/projects/${id}`); revalidatePath("/"); revalidatePath("/inbox"); };

/** New project: saved at Ask me (or Watch when picked; never Go); the page then opens it. Owner only. */
export async function newProject(input: { title: string; doneWhen: string; owner: string; due: string; budget: string; goal: string; mode?: string; tasks?: { title: string; doneWhen: string | null; who: string | null }[]; fromDraft?: boolean; template?: string }): Promise<Result> {
  const { me, no } = await asRole("owner"); if (no) return no;
  try {
    // tasks from a template or a draft (slice 3): words only; createProject checks each one like Add task
    const tasks = (Array.isArray(input?.tasks) ? input.tasks : []).slice(0, TEMPLATE_CAPS.tasks).map((t) => ({ title: str(t?.title), doneWhen: str(t?.doneWhen) || null, who: str(t?.who) || null }));
    const r = await createProject({ title: str(input?.title), doneWhen: str(input?.doneWhen), owner: str(input?.owner), due: str(input?.due), budget: str(input?.budget), goal: str(input?.goal), mode: str(input?.mode), tasks, fromDraft: input?.fromDraft === true }, me.email);
    if (!r.ok) return r;
    await audit(me, "project_create", r.id, { title: str(input?.title).slice(0, 60), tasks: tasks.length, ...(input?.fromDraft === true ? { from: "draft" } : str(input?.template) ? { template: str(input?.template).slice(0, 64) } : {}) });
    redraw();
    return { ok: true, text: "Project created.", href: `/projects/${r.id}` };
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
