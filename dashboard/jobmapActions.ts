"use server";
// Jobs (docs/job-maps.md, slice 1): the taps. The owner saves or archives a job's map (saving is what gives each step's
// hidden doer its tools, so it is owner only, like Can do); an approver starts a run (real or practice), answers their
// own steps, runs a blocked step again or stops a run. Each checks the member's role first with asRole and is logged on
// Audit (in core/jobmaps.ts). A real run makes real model calls and proposals, so preflight also needs real runs on. The
// client never refreshes the page itself: revalidatePath redraws it.
import { revalidatePath } from "next/cache";
import { answerStep, archiveJob, jobPulse, overviewPulse, retryStep, saveJob, startRun, stopRun } from "@/core/jobmaps";
import type { Problem } from "@/core/jobmap-rules";
import { asRole } from "./data";
import { preflightFacts } from "./jobmaps";
import { selfOrigin } from "./aiConnect";

interface Result { ok: boolean; text: string; href?: string; problems?: Problem[] }
const fail = (e: unknown): Result => ({ ok: false, text: e instanceof Error ? e.message.slice(0, 300) : String(e) });
const redraw = (id?: string) => { revalidatePath("/"); if (id) revalidatePath(`/jobs/${id}`); };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Saves a job's map, new (id null) or a new version. Owner only. */
export async function saveJobMap(id: string | null, map: unknown): Promise<Result> {
  const { me, no } = await asRole("owner"); if (no) return no;
  try {
    const res = await saveJob(id && UUID.test(id) ? id : null, map, me);
    if (!res.ok) return res;
    redraw(res.id);
    return { ok: true, text: "Saved.", href: `/jobs/${res.id}` };
  } catch (e) { return fail(e); }
}

/** Takes a job off the list. Owner only. */
export async function archiveJobMap(id: string): Promise<Result> {
  const { me, no } = await asRole("owner"); if (no) return no;
  try { const res = await archiveJob(id, me); if (res.ok) redraw(); return res.ok ? { ...res, href: "/?view=list" } : res; } catch (e) { return fail(e); }
}

/** Starts a run after preflight: practice (nothing is sent or written) or real. Approver. */
export async function startJobRun(id: string, practice: boolean): Promise<Result> {
  const { me, no } = await asRole("approver"); if (no) return no;
  try {
    const [facts, origin] = await Promise.all([preflightFacts(), selfOrigin()]);
    const res = await startRun(id, practice === true, facts, me, origin);
    if (!res.ok) return res;
    redraw(id);
    return { ok: true, text: practice ? "Practice run started. Nothing is sent." : "Started.", href: `/jobs/${id}?run=${res.runId}` };
  } catch (e) { return fail(e); }
}

/** The member's answer to one of their own steps. Approver. */
export async function answerJobStep(jobId: string, stepId: string, answer: string): Promise<Result> {
  const { me, no } = await asRole("approver"); if (no) return no;
  try { const res = await answerStep(stepId, answer, me, await selfOrigin()); if (res.ok) redraw(jobId); return res; } catch (e) { return fail(e); }
}

/** Run again: a blocked step goes back to waiting. Approver. */
export async function retryJobStep(jobId: string, stepId: string): Promise<Result> {
  const { me, no } = await asRole("approver"); if (no) return no;
  try { const res = await retryStep(stepId, me, await selfOrigin()); if (res.ok) redraw(jobId); return res; } catch (e) { return fail(e); }
}

/** Stops a run. Approver. */
export async function stopJobRun(jobId: string, runId: string): Promise<Result> {
  const { me, no } = await asRole("approver"); if (no) return no;
  try { const res = await stopRun(runId, me); if (res.ok) redraw(jobId); return res; } catch (e) { return fail(e); }
}

/** What a running job's working steps are doing now, polled by its page for movement (step editor slice). Reads only:
 *  any member may look; the page draws itself again only when a step's state changed. */
export async function pulseOf(runId: string): Promise<{ sig: string; going: boolean; lines: Record<string, string> } | null> {
  const { no } = await asRole("viewer"); if (no) return null;
  try { return await jobPulse(runId); } catch { return null; }
}

/** What is moving on the Overview map, polled while a step works (docs/overview.md). Reads only: any member may look; the
 *  map is drawn again only when a running step's state changed. */
export async function overviewPulseOf(): Promise<string | null> {
  const { no } = await asRole("viewer"); if (no) return null;
  try { return await overviewPulse(); } catch { return null; }
}
