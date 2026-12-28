"use server";
// Jobs (docs/job-maps.md, slice 1): the taps. The owner saves or archives a job's map (saving is what gives each step's
// hidden doer its tools, so it is owner only, like Can do); an approver starts a run (real or practice), answers their
// own steps, runs a blocked step again or stops a run. Each checks the member's role first with asRole and is logged on
// Audit (in core/jobmaps.ts). A real run makes real model calls and proposals, so preflight also needs real runs on. The
// client never refreshes the page itself: revalidatePath redraws it.
import { revalidatePath } from "next/cache";
import { atLeast } from "@/core/roles";
import { getJob, answerStep, answerStepOffer as takeOffer, archiveJob, keepWinner, choosePicture, finishUpload, startUpload, retryStep, answerStepAsk, skipStepAsk, saveJob, setStepLevel, startRun, stopRun, setStepNote, pauseRun, carryOnRun } from "@/core/jobmaps";
import { controlsOn } from "./session";
import type { Problem } from "@/core/jobmap-rules";
import { asRole, getTz } from "./data";
import { preflightFacts } from "./jobmaps";
import { selfOrigin } from "./aiConnect";
import { clearLine, startFromRequest } from "./job-starts";
import { forgetToken, makeToken, requestId } from "@/core/start-link";
import { SAMPLE_BODY, readRequest } from "@/core/start-link-rules";
import { readStart } from "@/core/jobmap-rules";
import { readWhenBusy } from "@/core/job-start-rules";
import { keepRequest } from "@/core/events";
import { bringBack, noteEdits, putBackStep, saveFromTalk, talk, undoChange } from "@/core/job-chat";
import type { ChatTurn } from "@/core/job-chat-rules";
import type { JobMap } from "@/core/jobmap-rules";
import { draftInputs } from "./jobmaps";
import { deskUploadSlot, putRunFileOnDesk, putWordsOnDesk, takeDeskUpload, takeOffDesk } from "@/core/job-desk";
import { audit } from "@/core/audit";
import { askAboutRun } from "@/core/run-ask";
import { rememberAsRule, suggestRule } from "@/core/rule-pages";
import { deptRulesHref, isWhere, jobRulesHref } from "@/core/rule-page-rules";

interface Result { ok: boolean; text: string; href?: string; problems?: Problem[] }
const fail = (e: unknown): Result => ({ ok: false, text: e instanceof Error ? e.message.slice(0, 300) : String(e) });
// the whole layout: a step answered here also changes the Inbox and its red count
const redraw = (id?: string) => { revalidatePath("/", "layout"); if (id) revalidatePath(`/jobs/${id}`); };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Saves a job's map, new (id null) or a new version. Owner only. */
export async function saveJobMap(id: string | null, map: unknown): Promise<Result> {
  const { me, no } = await asRole("owner"); if (no) return no;
  try {
    const res = await saveJob(id && UUID.test(id) ? id : null, map, me);
    if (!res.ok) return res;
    // From another app off (job starts slice 2): its token and address are forgotten with the save
    if (!readStart((map as { start?: unknown } | null)?.start).start.link) await forgetToken(res.id).catch(() => undefined);
    redraw(res.id);
    return { ok: true, text: "Saved.", href: `/jobs/${res.id}` };
  } catch (e) { return fail(e); }
}

/**
 * New job's chat (decided 2026-12-14): the owner says something about a job and OPERATOR replies, handing back the whole
 * draft map, cleaned in code against the tools this business has connected. `draftId` null starts a draft; an empty `text`
 * asks again after a reply didn't come back; `live` is the map as the owner left it in the editor, read as data. One model
 * call, at most $0.10. Grants nothing: only the owner's Save map does. Owner only.
 */
type TalkResult = { ok: boolean; text: string; id?: string; turns?: ChatTurn[]; map?: JobMap; left?: string[]; gone?: true };
export async function talkJob(draftId: string | null, text: string, live?: unknown, seed?: "library" | "blank" | "job", jobId?: string, foldId?: string): Promise<TalkResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (draftId !== null && !UUID.test(draftId)) return { ok: false, text: "That draft isn’t one OPERATOR knows." };
  if (seed === "job" && !(typeof jobId === "string" && UUID.test(jobId))) return { ok: false, text: "That job isn’t one OPERATOR knows." };
  try {
    // merge jobs (decided 2026-12-27): the job to fold in names one of the business's saved jobs, read again on the server
    const fold = typeof foldId === "string" && UUID.test(foldId) ? foldId : undefined;
    const res = await talk({ draftId, text, live, seed: seed === "library" || seed === "blank" || seed === "job" ? seed : undefined, jobId: seed === "job" ? jobId : undefined, foldId: fold, ...(await draftInputs()), by: me.email });
    return res.ok ? { ...res, text: "Replied." } : res;
  } catch (e) { return fail(e); }
}

/**
 * Save map / Save changes from a chat (decided 2026-12-14): the same save as the editor (the save is the grant); a chat
 * about a saved job saves a new version of it, else a new job, and the chat is marked saved. Owner only.
 */
export async function saveTalkJob(draftId: string, map: unknown, archive?: string): Promise<Result & { archived?: string; turns?: ChatTurn[] }> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (!UUID.test(draftId)) return { ok: false, text: "That draft isn’t one OPERATOR knows." };
  try {
    // merge jobs (decided 2026-12-27): the owner's Also archive tick names the job folded in; the save archives it after saving
    const res = await saveFromTalk(draftId, map, me, typeof archive === "string" && UUID.test(archive) ? archive : null);
    if (!res.ok) return res;
    redraw(res.id);
    if (res.archived) redraw(res.archived.id);
    return { ok: true, text: res.archived ? `Saved, and archived ${res.archived.title}.` : "Saved.", href: `/jobs/${res.id}`, ...(res.archived ? { archived: res.archived.id, turns: res.turns ?? [] } : {}) };
  } catch (e) { return fail(e); }
}

/** Bring it back (merge jobs, decided 2026-12-27): the job a chat's save archived goes back on the list. No model call. Owner only. */
export async function bringBackJob(draftId: string, turnId: string): Promise<TalkResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (!UUID.test(draftId) || !UUID.test(turnId)) return { ok: false, text: "That job isn’t one OPERATOR knows." };
  try { const res = await bringBack(draftId, turnId, me); if (res.ok) redraw(); return res.ok ? { ...res, text: "Brought back." } : res; } catch (e) { return fail(e); }
}

/** New job's chat, slice 2: the owner closed the map, and what they changed by hand goes into the talk as notes. No model call. Owner only. */
export async function noteJobEdits(draftId: string, live: unknown): Promise<TalkResult> {
  const { no } = await asRole("owner"); if (no) return no;
  if (!UUID.test(draftId)) return { ok: false, text: "That draft isn’t one OPERATOR knows." };
  try { const res = await noteEdits(draftId, live); return res.ok ? { ...res, text: "Noted." } : res; } catch (e) { return fail(e); }
}

/**
 * Put back on a change card (decided 2026-12-15): a step that reply took off goes back on the map at its old place. No model
 * call. Owner only.
 */
export async function putBackJobStep(draftId: string, turnId: string, key: string): Promise<TalkResult> {
  const { no } = await asRole("owner"); if (no) return no;
  if (!UUID.test(draftId) || !UUID.test(turnId) || typeof key !== "string" || !/^[\w-]{1,30}$/.test(key)) return { ok: false, text: "That step isn’t one OPERATOR knows." };
  try { const res = await putBackStep(draftId, turnId, key); return res.ok ? { ...res, text: "Put back." } : res; } catch (e) { return fail(e); }
}

/** New job's chat, slice 2: Undo on the newest change card puts the map back as it was before that reply. No model call. Owner only. */
export async function undoJobChange(draftId: string, turnId: string): Promise<TalkResult> {
  const { no } = await asRole("owner"); if (no) return no;
  if (!UUID.test(draftId) || !UUID.test(turnId)) return { ok: false, text: "That change isn’t one OPERATOR knows." };
  try { const res = await undoChange(draftId, turnId); return res.ok ? { ...res, text: "Undone." } : res; } catch (e) { return fail(e); }
}

/**
 * The compare score card's "Use X only" (jobs slice 5b): the step becomes a plain writing step on the model that won,
 * worked out in code from the picks, through the same save as Edit map (the save is the grant). Owner only.
 */
export async function keepCompareWinner(jobId: string, key: string): Promise<Result> {
  const { me, no } = await asRole("owner"); if (no) return no;
  try {
    const res = await keepWinner(jobId, typeof key === "string" ? key.slice(0, 30) : "", me);
    if (res.ok) redraw(jobId);
    return res;
  } catch (e) { return fail(e); }
}

/** Takes a job off the list. Owner only. */
export async function archiveJobMap(id: string): Promise<Result> {
  const { me, no } = await asRole("owner"); if (no) return no;
  try { const res = await archiveJob(id, me); if (res.ok) redraw(); return res.ok ? { ...res, href: "/jobs" } : res; } catch (e) { return fail(e); }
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
export async function answerJobStep(jobId: string, stepId: string, answer: string, makeRule = false): Promise<Result> {
  const { me, no } = await asRole("approver"); if (no) return no;
  try {
    const res = await answerStep(stepId, answer, me, await selfOrigin());
    if (res.ok) redraw(jobId);
    // Make this a rule? on a send-back note (saved rules slice 3): the owner's only; the note waits as a suggestion for their Keep
    if (res.ok && makeRule === true && answer !== "ok" && atLeast(me.role, "owner")) {
      const said = await suggestRule({ jobId, from: "send_back", text: answer, by: me.email, tz: await getTz() });
      await audit(me, "rule_suggest", jobId, { from: "send_back" });
      revalidatePath("/handbook", "layout"); revalidatePath(jobRulesHref(jobId));
      return { ok: true, text: `${res.text} ${said}` };
    }
    return res;
  } catch (e) { return fail(e); }
}

/**
 * The answer to a step's question (jobs unblock slice 2): the owner or an approver answers. Remember this for next time
 * (saved rules slice 2) is the owner's only: "step" is a line ready on Edit map that only the owner's Save puts in the map;
 * "job" and "dept" add the owner's (edited) line to that job's or its department's rules, with the answer as its source.
 * The answer goes first; a rule that can't be saved is said, and the answer still stands.
 */
export async function answerJobAsk(jobId: string, stepId: string, answer: string, where: string, rule = ""): Promise<Result> {
  const { me, no } = await asRole("approver"); if (no) return no;
  const owner = atLeast(me.role, "owner");
  const w = owner && isWhere(where) ? where : "none";
  try {
    const res = await answerStepAsk(stepId, answer, { remember: w === "step" }, me, await selfOrigin());
    if (!res.ok) return res;
    redraw(jobId);
    if (w !== "job" && w !== "dept") return { ok: true, text: w === "step" ? "Answered. The line waits on Edit map for your Save." : "Answered. Nothing was saved." };
    const kept = await rememberAsRule(jobId, w, rule, me.email, res.runId ?? null);
    if (!kept.ok) return { ok: true, text: `Answered. The rule wasn’t saved: ${kept.text}` };
    if (kept.version !== null) {
      const t = kept.target;
      await audit(me, "rules_add", t.scope === "dept" ? `dept:${t.key}` : `job:${t.jobId}`, { page: t.scope === "dept" ? t.name : "this job", version: kept.version, from: "answer" });
      revalidatePath(t.scope === "dept" ? deptRulesHref(t.name) : jobRulesHref(t.jobId));
      revalidatePath("/handbook");
    }
    return { ok: true, text: `Answered. ${kept.text}`, href: kept.target.scope === "dept" ? deptRulesHref(kept.target.name) : jobRulesHref(kept.target.jobId) };
  } catch (e) { return fail(e); }
}

/** Skip a step that asked (jobs unblock slice 2): it finishes with nothing. Approver. */
export async function skipJobAsk(jobId: string, stepId: string): Promise<Result> {
  const { me, no } = await asRole("approver"); if (no) return no;
  try { const res = await skipStepAsk(stepId, me, await selfOrigin()); if (res.ok) redraw(jobId); return res; } catch (e) { return fail(e); }
}

/**
 * Your upload step (jobs slice 5a): where to send the file. Checked first (size, kind, the run's room); the path is picked
 * by code, and the file is checked again from its own bytes when it arrives. Approver, like any answer to a step.
 */
export async function startJobUpload(stepId: string, size: number, type: string): Promise<{ ok: true; id: string; url: string } | { ok: false; text: string }> {
  const { no } = await asRole("approver"); if (no) return { ok: false, text: no.text };
  try { return await startUpload(stepId, size, type); } catch (e) { return { ok: false, text: fail(e).text }; }
}

/** The upload arrived: it is read and checked, kept, and the step is done. Approver. */
export async function finishJobUpload(jobId: string, stepId: string, fileId: string, type: string, name: string): Promise<Result> {
  const { me, no } = await asRole("approver"); if (no) return no;
  try { const res = await finishUpload(stepId, fileId, type, name, me, await selfOrigin()); if (res.ok) redraw(jobId); return res; } catch (e) { return fail(e); }
}

/** Your pick of one of an earlier step's pictures (jobs slice 5a). Approver. */
export async function chooseJobPicture(jobId: string, stepId: string, fileId: string): Promise<Result> {
  const { me, no } = await asRole("approver"); if (no) return no;
  try { const res = await choosePicture(stepId, fileId, me, await selfOrigin()); if (res.ok) redraw(jobId); return res; } catch (e) { return fail(e); }
}

/**
 * A tool step's level (slice 3, decided 2026-12-13): Ask me or Allow on its doer's one action. Allow lets it do more, so
 * it is owner only, needs real runs on and the caller's confirm; Ask me is a safety stop any approver may pull.
 */
export async function setJobStepLevel(jobId: string, key: string, use: string, confirmed: boolean): Promise<Result> {
  if (use !== "ask" && use !== "allow") return { ok: false, text: "Pick Ask me or Allow." };
  const { me, no } = await asRole(use === "allow" ? "owner" : "approver"); if (no) return no;
  if (use === "allow") {
    if (!controlsOn()) return { ok: false, text: "Turn real runs on first: a step on Allow acts without a card." };
    if (confirmed !== true) return { ok: false, text: "Confirm first: its cards go ahead after the undo window unless you stop them." };
  }
  try { const res = await setStepLevel(jobId, key, use, me); if (res.ok) redraw(jobId); return res; } catch (e) { return fail(e); }
}

/** OPERATOR's Allow suggestion for a tool step: Allow it (owner) or Keep asking. */
export async function answerStepOffer(jobId: string, key: string, take: boolean): Promise<Result> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (take && !controlsOn()) return { ok: false, text: "Turn real runs on first: a step on Allow acts without a card." };
  try { const res = await takeOffer(jobId, key, take === true, me); if (res.ok) redraw(jobId); return res; } catch (e) { return fail(e); }
}

/** Run again: a blocked step goes back to waiting. Approver. */
export async function retryJobStep(jobId: string, stepId: string): Promise<Result> {
  const { me, no } = await asRole("approver"); if (no) return no;
  try { const res = await retryStep(stepId, me, await selfOrigin()); if (res.ok) redraw(jobId); return res; } catch (e) { return fail(e); }
}

/** Stops a run. Approver. */
/** A note to a step that hasn't started (run feed slice 2): the owner's words, told to that step. Approver. */
export async function noteJobStep(jobId: string, runId: string, stepKey: string, text: string): Promise<Result> {
  const { me, no } = await asRole("approver"); if (no) return no;
  try { const res = await setStepNote(runId, stepKey, text, me); if (res.ok) redraw(jobId); return res; } catch (e) { return fail(e); }
}

/** Pause after this step and Carry on (run feed slice 2). Approver. */
export async function pauseJobRun(jobId: string, runId: string): Promise<Result> {
  const { me, no } = await asRole("approver"); if (no) return no;
  try { const res = await pauseRun(runId, me); if (res.ok) redraw(jobId); return res; } catch (e) { return fail(e); }
}
/**
 * Ask about this run (run feed slice 3, decided 2026-12-20): one question, one model turn with no tools on the business's
 * own key, answered only from the run's own feed. The answer changes nothing. Approver.
 */
/** What Ask about this run hands back: on the Overview's Feed, the answer itself (the model's words, as data). */
type AskReply = Result & { answer?: string; steps?: number[] };
export async function askJobRun(jobId: string, runId: string, question: string): Promise<AskReply> {
  const { me, no } = await asRole("approver"); if (no) return no;
  try {
    const res = await askAboutRun(jobId, runId, question, me, (await draftInputs()).models);
    if (res.ok) redraw(jobId);
    // the Overview's Feed shows the answer in place (Overview feed slice 2): the model's words, as data
    return { ok: res.ok, text: res.text, ...(res.ok && "ask" in res && res.ask ? { answer: res.ask.a, steps: res.ask.steps } : {}) };
  } catch (e) { return fail(e); }
}
export async function carryOnJobRun(jobId: string, runId: string): Promise<Result> {
  const { me, no } = await asRole("approver"); if (no) return no;
  try { const res = await carryOnRun(runId, me, await selfOrigin()); if (res.ok) redraw(jobId); return res; } catch (e) { return fail(e); }
}

/**
 * Makes the job's start token (job starts slice 2): shown once, only its hash kept; a new one replaces the old and keeps
 * the address. Owner only, like saving the map, and logged on Audit. The job must be saved with From another app on.
 */
export async function makeStartToken(jobId: string): Promise<Result & { token?: string; startId?: string }> {
  const { me, no } = await asRole("owner"); if (no) return no;
  try {
    const got = await getJob(jobId);
    if (!got || "missing" in got) return { ok: false, text: "That job isn't here." };
    if (!readStart(got.job.start).start.link) return { ok: false, text: "Turn on From another app and save the map first." };
    const res = await makeToken(jobId, me.email);
    if (!res.ok) return res;
    await audit(me, "make_start_token", jobId, { start: res.startId });
    redraw(jobId);
    return { ok: true, text: "Token made. Copy it now: it isn't shown again.", token: res.token, startId: res.startId };
  } catch (e) { return fail(e); }
}

/** Send a test (job starts slice 2): a sample request, kept like one from another app, starts a practice run. Approver. */
export async function sendStartTest(jobId: string): Promise<Result> {
  const { me, no } = await asRole("approver"); if (no) return no;
  try {
    const got = await getJob(jobId);
    if (!got || "missing" in got) return { ok: false, text: "That job isn't here." };
    const st = readStart(got.job.start).start;
    if (!st.link) return { ok: false, text: "Turn on From another app and save the map first." };
    const read = readRequest(SAMPLE_BODY, got.job.title, true);
    if ("problem" in read) return { ok: false, text: read.problem };
    const id = await keepRequest(requestId(jobId, null), read.facts);
    if (!id) return { ok: false, text: "Try again." };
    const a = await startFromRequest(await selfOrigin(), { id: jobId, title: got.job.title, busy: readWhenBusy(st.busy) }, id, true);
    await audit(me, "send_start_test", jobId, { started: a.body.started === true });
    redraw(jobId);
    return a.body.started ? { ok: true, text: "Test sent. A practice run started; nothing is sent.", href: `/jobs/${jobId}?run=${a.body.run}` }
      : { ok: false, text: a.body.why ?? "It didn't start.", problems: undefined };
  } catch (e) { return fail(e); }
}

/** Clears the starts waiting in line for a job (job starts slice 1). Approver; each event's line says it was cleared. */
export async function clearJobLine(jobId: string): Promise<Result> {
  const { me, no } = await asRole("approver"); if (no) return no;
  try {
    const got = await getJob(jobId);
    if (!got || "missing" in got) return { ok: false, text: "That job isn't here." };
    const n = await clearLine(jobId, got.job.title);
    await audit(me, "clear_job_line", jobId, { cleared: n });
    redraw(jobId);
    return { ok: true, text: n ? `Cleared ${n === 1 ? "1 waiting start" : `${n} waiting starts`}.` : "Nothing was waiting." };
  } catch (e) { return fail(e); }
}

export async function stopJobRun(jobId: string, runId: string): Promise<Result> {
  const { me, no } = await asRole("approver"); if (no) return no;
  try { const res = await stopRun(runId, me, await selfOrigin()); if (res.ok) redraw(jobId); return res; } catch (e) { return fail(e); }
}

// ---- The job desk (picture references slice 2, decided 2026-12-15): owner only, like the map. Each is logged on Audit.
type Up = { ok: true; id: string; ext: string; url: string } | { ok: false; text: string };

/** Where to send a desk upload: checked first (size, type, the desk's room); the path is code's, the bytes checked on arrival. Owner. */
export async function startDeskUpload(jobId: string, size: number, type: string, name: string): Promise<Up> {
  const { no } = await asRole("owner"); if (no) return { ok: false, text: no.text };
  if (!UUID.test(jobId)) return { ok: false, text: "That job isn't here." };
  try { return await deskUploadSlot(jobId, size, type, name); } catch (e) { return { ok: false, text: fail(e).text }; }
}

/** The desk upload arrived: read and checked again, then kept on the desk. Owner. */
export async function finishDeskUpload(jobId: string, id: string, ext: string, name: string): Promise<Result> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (!UUID.test(jobId) || !UUID.test(id)) return { ok: false, text: "That upload isn't here." };
  try {
    const res = await takeDeskUpload(jobId, id, ext, name);
    if (!res.ok) return res;
    await audit(me, "desk_upload", jobId, { name: res.file.name, kind: res.file.kind, bytes: res.file.bytes });
    redraw(jobId);
    return { ok: true, text: `${res.file.name} is on the desk.` };
  } catch (e) { return fail(e); }
}

/** Puts a run's picture, clip or upload on its job's desk (a copy, kept until taken off). Owner. */
export async function putFileOnDesk(jobId: string, runId: string, fileId: string): Promise<Result> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (![jobId, runId, fileId].every((x) => UUID.test(x))) return { ok: false, text: "That file isn't here." };
  try {
    const res = await putRunFileOnDesk(jobId, runId, fileId);
    if (!res.ok) return { ok: false, text: res.text };
    await audit(me, "desk_put_file", jobId, { run: runId, file: fileId });
    redraw(jobId);
    return { ok: true, text: "On the desk." };
  } catch (e) { return fail(e); }
}

/** Puts a done step's words on its job's desk as a Markdown file. Owner. */
export async function putStepWordsOnDesk(jobId: string, runId: string, stepKey: string): Promise<Result> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (!UUID.test(jobId) || !UUID.test(runId) || !/^[\w-]{1,30}$/.test(stepKey)) return { ok: false, text: "That step isn't here." };
  try {
    const res = await putWordsOnDesk(jobId, runId, stepKey);
    if (!res.ok) return { ok: false, text: res.text };
    await audit(me, "desk_put_words", jobId, { run: runId, step: stepKey });
    redraw(jobId);
    return { ok: true, text: "On the desk." };
  } catch (e) { return fail(e); }
}

/** Takes a file off a job's desk. A step that still looks at it can't start until the map picks another. Owner. */
export async function takeDeskFileOff(jobId: string, id: string): Promise<Result> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (!UUID.test(jobId) || !UUID.test(id)) return { ok: false, text: "That file isn't here." };
  try {
    const res = await takeOffDesk(jobId, id);
    if (!res.ok) return { ok: false, text: res.text };
    await audit(me, "desk_take_off", jobId, { file: id });
    redraw(jobId);
    return { ok: true, text: "Taken off the desk." };
  } catch (e) { return fail(e); }
}
