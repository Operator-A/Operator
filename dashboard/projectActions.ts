"use server";
// Projects (docs/projects.md, slice 1): the taps. The owner makes a project, adds tasks, changes the budget, pauses,
// finishes or drops it; an approver starts a task and checks one in Check (Done or Send back). Each checks the member's
// role first with asRole and is logged on Audit. Start makes real model calls, so it also needs real runs on. The client
// never refreshes the page itself: revalidatePath redraws it.
import { revalidatePath } from "next/cache";
import { audit } from "@/core/audit";
import { addTask, createProject, getProject, markDone, sendBack, setBudget, setState, startTask } from "@/core/projects";
import { budgetChange, cleanNote } from "@/core/project-rules";
import { asRole } from "./data";
import { controlsOn } from "./session";
import { selfOrigin } from "./aiConnect";

interface Result { ok: boolean; text: string; href?: string }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = (e: unknown): Result => ({ ok: false, text: e instanceof Error ? e.message : String(e) });
const str = (v: unknown) => (typeof v === "string" ? v : "");
const redraw = (id?: string) => { revalidatePath("/projects"); if (id) revalidatePath(`/projects/${id}`); revalidatePath("/"); };

/** New project: saved at Watch; the page then opens it. Owner only. */
export async function newProject(input: { title: string; doneWhen: string; owner: string; due: string; budget: string; goal: string }): Promise<Result> {
  const { me, no } = await asRole("owner"); if (no) return no;
  try {
    const r = await createProject({ title: str(input?.title), doneWhen: str(input?.doneWhen), owner: str(input?.owner), due: str(input?.due), budget: str(input?.budget), goal: str(input?.goal) }, me.email);
    if (!r.ok) return r;
    await audit(me, "project_create", r.id, { title: str(input?.title).slice(0, 60) });
    redraw();
    return { ok: true, text: "Project created.", href: `/projects/${r.id}` };
  } catch (e) { return fail(e); }
}

/** Add a task to To do. Owner only. */
export async function newTask(projectId: string, input: { title: string; doneWhen: string; agent: string; due: string }): Promise<Result> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (typeof projectId !== "string" || !UUID.test(projectId)) return { ok: false, text: "Unknown project." };
  try {
    const r = await addTask(projectId, { title: str(input?.title), doneWhen: str(input?.doneWhen), agent: str(input?.agent), due: str(input?.due) }, me.email);
    if (r.ok) await audit(me, "project_task_add", projectId, { title: str(input?.title).slice(0, 80), agent: str(input?.agent) });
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
