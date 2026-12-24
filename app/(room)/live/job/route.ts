// What a running job's steps are doing now (docs/speed.md rule 18, decided 2026-12-24): a job's page asks this every
// PULSE_MS while a run goes. A GET route and not a server action, so the poll never waits in, or holds up, the line of
// the person's own taps (Next.js runs a page's server actions one at a time). Reads only, the run's steps' states and a
// line for each working step; the Control Room login guards it like every page.
import { cookies } from "next/headers";
import { SESSION_COOKIE } from "@/dashboard/session";
import { memberFromCookie } from "@/dashboard/data";
import { jobPulse } from "@/core/jobmaps";

export async function GET(req: Request) {
  if (!(await memberFromCookie((await cookies()).get(SESSION_COOKIE)?.value))) return Response.json({ error: "Sign in again." }, { status: 401 });
  const run = new URL(req.url).searchParams.get("run") ?? "";
  const pulse = await jobPulse(run).catch(() => null);
  return Response.json({ pulse }, { headers: { "cache-control": "no-store" } });
}
