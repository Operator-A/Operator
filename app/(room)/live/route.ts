// Which runs are live now (slice 1 of the click-speed fix, docs/speed.md rule 10). The frame's LiveRefresher asks
// this every few seconds while a run is live and renders the page again only when the answer changes. One small
// query, the ids only; the Control Room login guards it like every page. On a live run's own page it also asks where
// that run stands (?run=<id>: its state and how many steps it logged, rule 18), so the page is drawn again only when
// a step arrived, not on every tick.
import { cookies } from "next/headers";
import { SESSION_COOKIE } from "@/dashboard/session";
import { memberFromCookie, type Run } from "@/dashboard/data";
import { db } from "@/core/db";
import { isLive } from "@/dashboard/status";
import { LONG_LIVE_MS } from "@/core/long-run-rules";
import { runSig } from "@/dashboard/live-rules";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function GET(req: Request) {
  if (!(await memberFromCookie((await cookies()).get(SESSION_COOKIE)?.value))) return Response.json({ error: "Sign in again." }, { status: 401 });
  const now = Date.now();
  // a long run that hopped stays live up to 35 minutes (docs/desk.md); without its migration, hops isn't there yet
  const q = (cols: string) => db().from("agent_runs").select(cols).eq("status", "running").gte("started_at", new Date(now - LONG_LIVE_MS).toISOString()).limit(50);
  const run = new URL(req.url).searchParams.get("run");
  const [{ data, error }, sig] = await Promise.all([
    q("id, status, started_at, hops").then((x) => (x.error ? q("id, status, started_at") : x)),
    run && UUID.test(run) ? runNow(run) : Promise.resolve(null),
  ]);
  if (error) return Response.json({ error: "Couldn’t read the runs." }, { status: 500 });
  const live = ((data ?? []) as unknown as Run[]).filter((r) => isLive(r, now)).map((r) => r.id);
  return Response.json({ live, sig }, { headers: { "cache-control": "no-store" } });
}

/** Where one run stands: its state and how many steps it has logged (a count, no step's words). Null when unreadable. */
async function runNow(id: string): Promise<string | null> {
  const [r, s] = await Promise.all([
    db().from("agent_runs").select("status").eq("id", id).maybeSingle(),
    db().from("run_steps").select("run_id", { count: "exact", head: true }).eq("run_id", id),
  ]);
  if (r.error || s.error || !r.data) return null;
  return runSig((r.data as { status: string }).status, s.count ?? 0);
}
