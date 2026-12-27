// What is moving on the Jobs map (docs/speed.md rule 18, decided 2026-12-24): the map asks this every PULSE_MS while a
// step works. A GET route and not a server action, so the poll never waits in, or holds up, the line of the person's own
// taps. Reads only, the running steps' states as one key; the Control Room login guards it like every page.
import { cookies } from "next/headers";
import { SESSION_COOKIE } from "@/dashboard/session";
import { memberFromCookie } from "@/dashboard/data";
import { overviewPulse } from "@/core/jobmaps";

export async function GET() {
  if (!(await memberFromCookie((await cookies()).get(SESSION_COOKIE)?.value))) return Response.json({ error: "Sign in again." }, { status: 401 });
  return Response.json({ sig: await overviewPulse().catch(() => null) }, { headers: { "cache-control": "no-store" } });
}
