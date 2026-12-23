"use server";
// Department reports (docs/dept-reports.md, department reports slice 1, decided 2026-12-22): Write a report. An approver or the
// owner asks for one department's report over 7 days, 30 days or since the last one (slice 2); it is written in the background (core/dept-reports.ts) and the page, the Feed and
// the pill that follows you across pages show where it stands. It checks the member's role first with asRole and is logged on
// Audit. A report changes nothing: the client never refreshes the page itself, revalidatePath redraws it.
import { revalidatePath } from "next/cache";
import { asRole } from "./data";
import { selfOrigin } from "./aiConnect";
import { startReport } from "@/core/dept-reports";
import { addGoal, dropGoal } from "@/core/dept-goals";
import { reportHref } from "@/core/dept-report-rules";

export async function writeReport(dept: string, range?: string): Promise<{ ok: boolean; text: string; id?: string; href?: string }> {
  const { me, no } = await asRole("approver"); if (no) return no;
  try {
    const res = await startReport(dept, range, me, await selfOrigin());
    if (!res.ok) return res;
    revalidatePath(reportHref(dept));
    revalidatePath("/jobs"); // the Jobs side panel shows it on a wide screen (slice 2)
    return { ...res, href: reportHref(dept) };
  } catch (e) { return { ok: false, text: e instanceof Error ? e.message.slice(0, 300) : String(e) }; }
}

// A department's goals (slice 3): only the owner sets or drops one, on the department's report. A goal is measured in code
// from the numbers the department's jobs save; it changes no job, cap or level. Logged on Audit.
export async function setDeptGoal(dept: string, form: { title: string; number: string; target: string; due: string }): Promise<{ ok: boolean; text: string }> {
  const { me, no } = await asRole("owner"); if (no) return no;
  try {
    const res = await addGoal(dept, form, me);
    if (res.ok) { revalidatePath(reportHref(dept)); revalidatePath("/jobs"); }
    return res;
  } catch (e) { return { ok: false, text: e instanceof Error ? e.message.slice(0, 300) : String(e) }; }
}

export async function dropDeptGoal(dept: string, id: string): Promise<{ ok: boolean; text: string }> {
  const { me, no } = await asRole("owner"); if (no) return no;
  try {
    const res = await dropGoal(dept, id, me);
    if (res.ok) { revalidatePath(reportHref(dept)); revalidatePath("/jobs"); }
    return res;
  } catch (e) { return { ok: false, text: e instanceof Error ? e.message.slice(0, 300) : String(e) }; }
}
