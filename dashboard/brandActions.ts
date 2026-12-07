"use server";
// The Handbook's buttons (docs/handbook.md; the brand book's until handbook slice 1). Each checks the member's role first: any approver may
// save a draft from the Edit form; only an owner keeps or discards one. A draft changes nothing agents read;
// keeping it does, from the next run (core/brand.ts keepDraft clears the cached card). Slice 3 adds the interview:
// any approver can be interviewed (each message a run of the company seat agent) and pick a story line; only an
// owner's pick also keeps it.
import { revalidatePath } from "next/cache";
import { asRole } from "./data";
import { audit } from "@/core/audit";
import { confirmKept, discardDraft, keepDraft, saveDraft } from "@/core/handbook";
import { CONFIRMED_LINE, DEPT_SECTION, handbookHref, cardLinesFor, isSectionId, sectionOf } from "@/core/handbook-rules";
import { cleanMessage } from "@/core/chat-rules";
import { controlsOn } from "@/core/controls";
import { withActor } from "@/core/actor";
import { interviewTurn, type InterviewAnswer } from "@/core/brand-interview";
import { brandInterviewHref, cleanPaste, readPasted, withLine } from "@/core/brand-interview-rules";
import { db } from "@/core/db";
import { atLeast } from "@/core/roles";

type Result = { ok: boolean; text: string; href?: string };

// every Handbook page (the page, chapters, sections, the walk) and the Company page, whose card counts kept sections
const refresh = () => { revalidatePath("/"); revalidatePath("/handbook", "layout"); };

/** Saves the Edit form as a draft version of a section. The fields come as JSON and are checked against the section's shape. */
export async function saveBrandForm(section: string, json: string): Promise<Result> {
  const { me, no } = await asRole("approver");
  if (no) return no;
  if (!isSectionId(section)) return { ok: false, text: "That isn't a handbook section." };
  let raw: unknown;
  try { raw = JSON.parse(String(json ?? "").slice(0, 60_000)); } catch { return { ok: false, text: "The form couldn't be read." }; }
  const got = await saveDraft(section, raw, "edit", me.email);
  if ("problem" in got) return { ok: false, text: got.problem };
  await audit(me, "brand_draft", section, { version: got.version, via: "edit" });
  refresh();
  return { ok: true, text: `Saved as a draft of ${sectionOf(section).title}. Keep it to use it.`, href: handbookHref(section) };
}

/**
 * The walk's paste box (brand book onboarding slice 3): the reply from the founder's own AI. Code reads only its last
 * JSON block (readPasted: this section, its shape and caps, no links) and saves it as a draft, which changes nothing
 * until an owner keeps it. Any approver may paste; no model is called.
 */
export async function pasteBrand(section: string, raw: string): Promise<Result & { id?: string; lines?: string[] }> {
  const { me, no } = await asRole("approver");
  if (no) return no;
  if (!isSectionId(section)) return { ok: false, text: "That isn't a handbook section." };
  const read = readPasted(section, raw);
  if ("problem" in read) return { ok: false, text: read.problem };
  const got = await saveDraft(section, read.fields, "edit", me.email);
  if ("problem" in got) return { ok: false, text: got.problem };
  await audit(me, "brand_draft", section, { version: got.version, via: "own_ai" });
  refresh();
  return { ok: true, text: `Read it. This is a draft of ${sectionOf(section).title}: nothing counts until ${atLeast(me.role, "owner") ? "you keep it" : "an owner keeps it"}.`, id: got.id, lines: cardLinesFor(section, read.fields) };
}

/** Keeps a draft: agents read it from their next run. Owner only. */
export async function keepBrand(id: string): Promise<Result> {
  const { me, no } = await asRole("owner");
  if (no) return no;
  const got = await keepDraft(String(id ?? "").slice(0, 40), me.email);
  if ("problem" in got) return { ok: false, text: got.problem };
  await audit(me, "brand_keep", got.departmentId ? `dept:${got.departmentId}` : got.section, { version: got.version });
  refresh();
  if (got.section === DEPT_SECTION) return { ok: true, text: "Kept. Agents in that department read it from their next run." };
  return { ok: true, text: `Kept. Every agent reads ${sectionOf(got.section).title} from its next run.` };
}

/**
 * "Yes, still true" on a kept section or department page (handbook slice 4): only the date the owner last looked at it
 * changes, so Still true? asks again in 90 days. Owner only, audited.
 */
export async function confirmStillTrue(id: string): Promise<Result> {
  const { me, no } = await asRole("owner");
  if (no) return no;
  const got = await confirmKept(String(id ?? "").slice(0, 40));
  if ("problem" in got) return { ok: false, text: got.problem };
  await audit(me, "handbook_still_true", got.departmentId ? `dept:${got.departmentId}` : got.section, { id });
  refresh();
  return { ok: true, text: CONFIRMED_LINE };
}

/** Discards a waiting draft. Owner only. */
export async function discardBrand(id: string, section: string): Promise<Result> {
  const { me, no } = await asRole("owner");
  if (no) return no;
  const got = await discardDraft(String(id ?? "").slice(0, 40));
  if ("problem" in got) return { ok: false, text: got.problem };
  await audit(me, "brand_discard", isSectionId(section) ? section : "brand", { id });
  refresh();
  return { ok: true, text: "Draft discarded." };
}

/** One message, or a pasted document, on a section's interview page (slice 3). A real model call, so it needs DASHBOARD_CONTROLS. */
export async function sendInterview(section: string, raw: string, kind: "say" | "paste" = "say"): Promise<InterviewAnswer> {
  const none = (reply: string): InterviewAnswer => ({ ok: false, reply, notes: [], runId: null, draftId: null, step: null, kept: false });
  const { me, no } = await asRole("approver");
  if (no) return none(no.text);
  if (!isSectionId(section)) return none("That isn't a handbook section.");
  if (!controlsOn()) return none("Real runs are switched off on this OPERATOR, so the interview can't answer: each message is a real model call. Whoever runs it can turn them on.");
  const m = kind === "paste" ? cleanPaste(raw) : cleanMessage(raw);
  if ("problem" in m) return none(m.problem);
  try {
    const a = await withActor(me.email, () => interviewTurn(section, { role: "owner", kind: kind === "paste" ? "paste" : "say", text: m.text }, me.email));
    if (a.draftId) await audit(me, "brand_draft", section, { via: "interview", run: a.runId });
    revalidatePath(brandInterviewHref(section)); revalidatePath(`/handbook/walk/${section}`);
    if (a.draftId) refresh();
    return a;
  } catch (e) { return none(`Something went wrong: ${(e instanceof Error ? e.message : String(e)).slice(0, 200)}`); }
}

/**
 * The story line the person picked on the interview's draft card (slice 3): one of the drafted lines or their own.
 * It saves a new draft with that line; an owner's pick also keeps it. Code never picks.
 */
export async function pickStoryLine(draftId: string, line: string): Promise<Result> {
  const { me, no } = await asRole("approver");
  if (no) return no;
  const { data: row } = await db().from("handbook_sections").select("id, section, state, fields").eq("id", String(draftId ?? "").slice(0, 40)).maybeSingle();
  if (!row || row.section !== "story" || row.state !== "draft") return { ok: false, text: "That draft isn't waiting any more." };
  const picked = withLine(row.fields as Record<string, unknown>, String(line ?? "").slice(0, 200));
  if ("problem" in picked) return { ok: false, text: picked.problem };
  const got = await saveDraft("story", picked.fields, "edit", me.email);
  if ("problem" in got) return { ok: false, text: got.problem };
  await audit(me, "brand_draft", "story", { version: got.version, via: "line_pick" });
  const owner = atLeast(me.role, "owner");
  if (owner) {
    const kept = await keepDraft(got.id, me.email);
    if ("problem" in kept) { refresh(); return { ok: false, text: kept.problem }; }
    await audit(me, "brand_keep", "story", { version: kept.version });
  }
  refresh(); revalidatePath(brandInterviewHref("story"));
  return { ok: true, text: owner ? `Kept. Every agent reads your line, "${picked.fields.line}", from its next run.` : `Saved your pick as a draft. An owner keeps it.` };
}
