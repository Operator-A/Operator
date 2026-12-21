import { NextResponse } from "next/server";
import { isUuid } from "@/core/job-rules";
import { IDEM_KEY, LINK_CAPS, START_ID, bearerOf, readRequest } from "@/core/start-link-rules";
import { readStart } from "@/core/jobmap-rules";
import { readWhenBusy } from "@/core/job-start-rules";
import { checkToken, requestId } from "@/core/start-link";
import { keepRequest } from "@/core/events";
import { db } from "@/core/db";
import { startFromRequest } from "@/dashboard/job-starts";
import { withOrg } from "@/core/tenancy";

export const maxDuration = 60;

// Start a job from another app (docs/live-events.md, job starts slice 2, decided 2026-12-19): a job's start address,
// /api/start/<org>/<job>/<start id>. The org id names the business, so everything runs as that org through withOrg and no
// read crosses businesses. The job's own token (Authorization: Bearer) is checked against its stored hash before the body
// is read; a wrong one gets 401 and nothing is kept. The job must be saved with From another app on. The body (a note and
// named facts) is cut in code and kept in the event log (source 'api'), then the job starts like an event start
// (dashboard/job-starts.ts): business on, caps, wait in line or skip, preflight. It never picks a step, recipient, URL,
// product or category.
const notFound = () => NextResponse.json({ error: "Not found" }, { status: 404 });

export async function POST(req: Request, { params }: { params: Promise<{ org: string; job: string; start: string }> }) {
  const { org, job, start } = await params;
  if (!isUuid(org) || !isUuid(job) || !START_ID.test(start)) return notFound();
  const token = bearerOf(req.headers.get("authorization"));
  if (!token) return NextResponse.json({ error: "Send the job's start token: Authorization: Bearer op_start_…" }, { status: 401 });
  if (Number(req.headers.get("content-length") ?? 0) > LINK_CAPS.bodyBytes) return NextResponse.json({ error: "Too large" }, { status: 413 });
  const key = req.headers.get("idempotency-key");
  if (key !== null && !IDEM_KEY.test(key)) return NextResponse.json({ error: "Idempotency-Key must be 8 to 64 letters, digits or _ . : -" }, { status: 400 });
  const origin = new URL(req.url).origin;
  return withOrg(org, async () => {
    let ok: boolean;
    try { ok = await checkToken(job, start, token); }
    catch (e) { console.error("[start] check", e instanceof Error ? e.message : e); return NextResponse.json({ error: "Can't check it now" }, { status: 503 }); }
    if (!ok) return NextResponse.json({ error: "That token isn't this job's." }, { status: 401 });
    const { data: row } = await db().from("job_maps").select("id, title, state, start").eq("id", job).maybeSingle();
    const st = row ? readStart(row.start).start : null;
    if (!row || row.state !== "ready" || !st?.link) return notFound();
    const raw = await req.text();
    const read = readRequest(raw, row.title as string);
    if ("problem" in read) return NextResponse.json({ error: read.problem }, { status: 400 });
    let id: string | null;
    try { id = await keepRequest(requestId(job, key), read.facts); }
    catch (e) { console.error("[start] keep", e instanceof Error ? e.message : e); return NextResponse.json({ error: "Not kept" }, { status: 500 }); }
    if (!id) return NextResponse.json({ duplicate: true, started: false });
    const a = await startFromRequest(origin, { id: job, title: row.title as string, busy: readWhenBusy(st.busy) }, id, false);
    const run = a.body.run ? `${origin}/jobs/${job}?run=${a.body.run}` : undefined;
    return NextResponse.json({ ...a.body, ...(run ? { run } : {}), ...(read.left.length ? { left_out: read.left } : {}) }, { status: a.status });
  });
}
