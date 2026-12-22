"use server";
// Department reports (docs/dept-reports.md, department reports slice 1, decided 2026-12-22): Write a report. An approver or the
// owner asks for one department's report; it is written in the background (core/dept-reports.ts) and the page, the Feed and
// the pill that follows you across pages show where it stands. It checks the member's role first with asRole and is logged on
// Audit. A report changes nothing: the client never refreshes the page itself, revalidatePath redraws it.
import { revalidatePath } from "next/cache";
import { asRole } from "./data";
import { selfOrigin } from "./aiConnect";
import { startReport } from "@/core/dept-reports";
import { reportHref } from "@/core/dept-report-rules";

export async function writeReport(dept: string, days?: number): Promise<{ ok: boolean; text: string; id?: string; href?: string }> {
  const { me, no } = await asRole("approver"); if (no) return no;
  try {
    const res = await startReport(dept, days, me, await selfOrigin());
    if (!res.ok) return res;
    revalidatePath(reportHref(dept));
    return { ...res, href: reportHref(dept) };
  } catch (e) { return { ok: false, text: e instanceof Error ? e.message.slice(0, 300) : String(e) }; }
}
