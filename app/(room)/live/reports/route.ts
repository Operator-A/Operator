// Where the reports started in the last 30 minutes stand (department reports slice 1, decided 2026-12-22): the pill that
// follows you across pages, and a report's writing screen, ask this every few seconds while one is writing. One small
// query, no report words; the Control Room login guards it like every page.
import { cookies } from "next/headers";
import { SESSION_COOKIE } from "@/dashboard/session";
import { memberFromCookie } from "@/dashboard/data";
import { liveReports } from "@/core/dept-reports";

export async function GET() {
  if (!(await memberFromCookie((await cookies()).get(SESSION_COOKIE)?.value))) return Response.json({ error: "Sign in again." }, { status: 401 });
  return Response.json({ reports: await liveReports().catch(() => []) }, { headers: { "cache-control": "no-store" } });
}
