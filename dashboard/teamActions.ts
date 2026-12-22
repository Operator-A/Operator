"use server";
// Born teammates (docs/job-maps.md, jobs slice 3b, decided 2026-12-13): the owner's taps. Making a teammate, Not now,
// editing how one works and turning it back into a plain step are owner only, like saving a map (a teammate's how reaches
// every job it works in). Each checks the role first with asRole and is logged on Audit (in core/teammates.ts). The client
// never refreshes the page itself: revalidatePath redraws it.
import { revalidatePath } from "next/cache";
import { editTeammate, makeTeammate, skipOffer, unTeammate } from "@/core/teammates";
import { asRole } from "./data";

interface Result { ok: boolean; text: string; href?: string }
const fail = (e: unknown): Result => ({ ok: false, text: e instanceof Error ? e.message.slice(0, 300) : String(e) });
const redraw = () => revalidatePath("/", "layout");
const DOER = /^s_[a-z0-9_]{1,58}$/;

/** Makes a step that came back clean 10 runs in a row a teammate, under the owner's name for it. Owner only. */
export async function makeTeammateNow(doer: string, name: string): Promise<Result> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (!DOER.test(String(doer))) return { ok: false, text: "That step isn't here." };
  try { const res = await makeTeammate(doer, name, me); if (res.ok) { redraw(); return { ...res, href: `/jobs/teammates/${doer}` }; } return res; } catch (e) { return fail(e); }
}

/** Not now: OPERATOR asks again after 10 more clean runs. Owner only. */
export async function skipTeammateOffer(doer: string): Promise<Result> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (!DOER.test(String(doer))) return { ok: false, text: "That step isn't here." };
  try { const res = await skipOffer(doer, me); if (res.ok) redraw(); return res; } catch (e) { return fail(e); }
}

/** Edits a teammate's name, instructions and model, once for every job it works in. Owner only. */
export async function editTeammateNow(id: string, fields: { name: string; instructions: string; model: string }): Promise<Result> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (!DOER.test(String(id))) return { ok: false, text: "That teammate isn't here." };
  try { const res = await editTeammate(id, fields ?? {}, me); if (res.ok) redraw(); return res; } catch (e) { return fail(e); }
}

/** Back to a plain step: every job keeps its step as it is. Owner only. */
export async function unTeammateNow(id: string): Promise<Result> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (!DOER.test(String(id))) return { ok: false, text: "That teammate isn't here." };
  try { const res = await unTeammate(id, me); if (res.ok) { redraw(); return { ...res, href: "/jobs" }; } return res; } catch (e) { return fail(e); }
}
