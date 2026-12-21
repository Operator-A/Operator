import "server-only";
// Job starts from events (docs/live-events.md, job starts slice 1, decided 2026-12-19): what a kept event starts, as the
// business it was sent to (the hook route wraps this in withOrg after the service has its answer). The rules are in
// core/job-start-rules.ts. An event starts only jobs whose saved map names it, real runs through startRun (the same
// preflight as Start), only while the business is on, within START_CAPS; a start that comes while the job is running
// waits in line (job_start_queue) or is skipped, as the owner saved. It never picks a step, recipient, URL, product or
// category: the steps get its named fields as data.
import { db } from "@/core/db";
import { orgOn } from "@/core/org-switch";
import { readStart } from "@/core/jobmap-rules";
import { startRun, noteStart } from "@/core/jobmaps";
import { isUuid } from "@/core/job-rules";
import { LINK_WORDS, OUTCOME, START_CAPS, busyWords, capWhy, eventStartWords, factRows, isRequest, matchStart, outcomeOf, readWhenBusy, startLabel, type EventStart, type StartFacts } from "@/core/job-start-rules";
import { preflightFacts } from "./jobmaps";

const HOUR = 3600_000;
const NEEDS = "jobs need the migration 20270320090000_job_event_starts.sql applied first";
const EVENT_ACTOR = { email: "event" } as const;

interface Kept { id: string; facts: StartFacts }
interface JobOn { id: string; title: string; on: EventStart; busy: "wait" | "skip" }

async function keptEvent(id: string): Promise<Kept | null> {
  if (!isUuid(id)) return null;
  const { data } = await db().from("inbound_events").select("id, facts").eq("id", id).maybeSingle();
  const f = data?.facts as StartFacts | undefined;
  return data && f && f.type && f.ids && f.numbers ? { id: data.id as string, facts: f } : null;
}

/** Jobs saved with this event as a start (ready ones only). Read from the saved start, never the event. */
async function jobsOn(type: string): Promise<JobOn[]> {
  const { data, error } = await db().from("job_maps").select("id, title, start").eq("state", "ready").eq("start->on->>event", type).limit(50);
  if (error) return [];
  return (data ?? []).flatMap((j) => {
    const st = readStart(j.start).start;
    return st.on ? [{ id: j.id as string, title: j.title as string, on: st.on, busy: readWhenBusy(st.busy) }] : [];
  });
}

/** This job's real starts from events and other apps in the last hour and day, for the caps (a test is a practice run and doesn't count). Null when the columns aren't there yet. */
async function startsOf(jobId: string, now: number): Promise<{ hour: number; day: number } | null> {
  const q = (since: number) => db().from("job_map_runs").select("id", { count: "exact", head: true }).eq("job_id", jobId).eq("practice", false).not("start_event", "is", null).gte("started_at", new Date(since).toISOString());
  const [h, d] = await Promise.all([q(now - HOUR), q(now - 24 * HOUR)]);
  if (h.error || d.error) return null;
  return { hour: h.count ?? 0, day: d.count ?? 0 };
}
async function running(jobId: string): Promise<boolean> {
  const { count } = await db().from("job_map_runs").select("id", { count: "exact", head: true }).eq("job_id", jobId).eq("state", "running").eq("practice", false);
  return (count ?? 0) > 0;
}

type Facts = Awaited<ReturnType<typeof preflightFacts>>;
/** One start, through startRun's preflight. Its words for the event log. */
async function startOne(job: { id: string; title: string }, ev: Kept, facts: Facts, origin: string): Promise<{ started: boolean; words: string; runId?: string; problems?: { step: number; title: string; why: string }[] }> {
  const res = await startRun(job.id, false, facts, EVENT_ACTOR, origin, { event: ev.id, label: startLabel(ev.facts) }).catch((e) => ({ ok: false as const, text: e instanceof Error ? e.message : String(e), problems: undefined }));
  if (res.ok) { await noteStart(job.id, null); return { started: true, words: OUTCOME.started(job.title), runId: res.runId }; }
  const first = res.problems?.[0];
  const why = first ? `step ${first.step}, ${first.title}: ${first.why}` : res.text;
  await noteStart(job.id, `An event start didn't go (${startLabel(ev.facts)}). ${first ? `Step ${first.step}, ${first.title}: ${first.why}` : res.text}`);
  return { started: false, words: OUTCOME.stopped(job.title, why.slice(0, 200)), problems: res.problems?.slice(0, 5).map((p) => ({ step: p.step, title: p.title, why: p.why })) };
}

/**
 * What a kept event starts. Runs after the service has its answer. Each job saved with this event: matched in code, then
 * the business must be on, then the caps, then busy (wait in line or skip), then startRun. Writes the event's outcome.
 */
export async function startJobsForEvent(origin: string, eventId: string, now = Date.now()): Promise<string> {
  const ev = await keptEvent(eventId);
  if (!ev || isRequest(ev.facts)) return OUTCOME.none;
  const jobs = await jobsOn(ev.facts.type);
  const parts: string[] = [];
  if (jobs.length) {
    const on = await orgOn().catch(() => false);
    let facts: Facts | null = null;
    for (const j of jobs) {
      const m = matchStart(j.on, ev.facts);
      if ("skip" in m) { parts.push(OUTCOME.skipped(j.title, m.skip)); continue; }
      if (!on) { parts.push(OUTCOME.off(j.title)); continue; }
      const c = await startsOf(j.id, now);
      if (!c) { parts.push(OUTCOME.stopped(j.title, NEEDS)); continue; }
      const cap = capWhy(c);
      if (cap) { parts.push(OUTCOME.skipped(j.title, cap)); continue; }
      if (await running(j.id)) {
        if (j.busy === "skip") { parts.push(OUTCOME.skipped(j.title, "it was already running")); continue; }
        const { count } = await db().from("job_start_queue").select("id", { count: "exact", head: true }).eq("job_id", j.id);
        if ((count ?? 0) >= START_CAPS.waiting) { parts.push(OUTCOME.skipped(j.title, `${START_CAPS.waiting} starts were already waiting in line`)); continue; }
        const { error } = await db().from("job_start_queue").insert({ job_id: j.id, event_id: ev.id });
        parts.push(error && error.code !== "23505" ? OUTCOME.stopped(j.title, NEEDS) : OUTCOME.waiting(j.title));
        continue;
      }
      facts ??= await preflightFacts(false);
      parts.push((await startOne(j, ev, facts, origin)).words);
    }
  }
  const outcome = outcomeOf(parts);
  const { error } = await db().from("inbound_events").update({ outcome }).eq("id", ev.id);
  if (error) console.error("[job starts] outcome", error.message);
  return outcome;
}

/**
 * Starts the oldest waiting start of each job that is no longer running (Wait in line), within the caps; one per job a
 * round. Only while the business is on (the caller checks). Each start's event line changes from waiting to what happened.
 */
export async function drainStartLines(origin: string, now = Date.now()): Promise<number> {
  const { data, error } = await db().from("job_start_queue").select("id, job_id, event_id, created_at").order("created_at").limit(100);
  if (error || !data?.length) return 0;
  const first = new Map<string, { id: string; event_id: string }>();
  for (const r of data) if (!first.has(r.job_id as string)) first.set(r.job_id as string, { id: r.id as string, event_id: r.event_id as string });
  let n = 0;
  let facts: Facts | null = null;
  for (const [jobId, q] of first) {
    if (await running(jobId)) continue;
    const c = await startsOf(jobId, now);
    if (!c || capWhy(c)) continue; // waits until the hour or day has room
    // claim it: only the round that deletes the row starts it
    const { data: got } = await db().from("job_start_queue").delete().eq("id", q.id).select("id");
    if (!got?.length) continue;
    const [ev, job] = await Promise.all([keptEvent(q.event_id), db().from("job_maps").select("id, title, state").eq("id", jobId).maybeSingle()]);
    if (!ev || !job.data || job.data.state !== "ready") continue;
    facts ??= await preflightFacts(false);
    const r = await startOne({ id: jobId, title: job.data.title as string }, ev, facts, origin);
    if (r.started) n++;
    const { data: row } = await db().from("inbound_events").select("outcome").eq("id", ev.id).maybeSingle();
    const was = (row?.outcome as string | null) ?? "";
    const line = OUTCOME.waiting(job.data.title as string);
    await db().from("inbound_events").update({ outcome: (was.includes(line) ? was.replace(line, r.words) : outcomeOf([was, r.words].filter(Boolean))).slice(0, 1000) }).eq("id", ev.id);
  }
  return n;
}

/** The starts waiting in line for a job, oldest first, with code's line for each (the job's Runs box). */
export async function waitingLine(jobId: string): Promise<{ id: string; label: string }[]> {
  if (!isUuid(jobId)) return [];
  const { data, error } = await db().from("job_start_queue").select("id, event_id, created_at").eq("job_id", jobId).order("created_at").limit(START_CAPS.waiting);
  if (error || !data?.length) return [];
  const { data: evs } = await db().from("inbound_events").select("id, facts").in("id", data.map((r) => r.event_id as string));
  const by = new Map((evs ?? []).map((e) => [e.id as string, e.facts as StartFacts]));
  return data.map((r) => { const f = by.get(r.event_id as string); return { id: r.id as string, label: f?.type ? startLabel(f) : "An event" }; });
}

/** Clears a job's line (an approver's tap; the caller checks the role). Each event's line says it was cleared. */
export async function clearLine(jobId: string, title: string): Promise<number> {
  if (!isUuid(jobId)) return 0;
  const { data } = await db().from("job_start_queue").delete().eq("job_id", jobId).select("event_id");
  const ids = (data ?? []).map((r) => r.event_id as string);
  if (ids.length) {
    const { data: evs } = await db().from("inbound_events").select("id, outcome").in("id", ids);
    const line = OUTCOME.waiting(title);
    await Promise.all((evs ?? []).map((e) => db().from("inbound_events").update({ outcome: ((e.outcome as string | null) ?? "").replace(line, OUTCOME.skipped(title, "the line was cleared")).slice(0, 1000) }).eq("id", e.id)));
  }
  return ids.length;
}

/** The run page's "What started this run" card (job starts slice 1): code's rows from the kept event, and its note as untrusted. */
export async function startedCard(eventId: string): Promise<{ rows: { k: string; v: string }[]; note: string | null } | null> {
  const ev = await keptEvent(eventId);
  return ev ? { rows: factRows(ev.facts), note: ev.facts.untrusted } : null;
}

/** Live events' lists (job starts slice 1): the jobs that start on events with their starts in the last day, and the last 20 events with what each did. One round. */
export async function liveEventsView(now = Date.now()): Promise<{ jobs: { id: string; title: string; words: string; today: number }[]; events: { id: string; at: string; label: string; outcome: string | null }[] }> {
  const [j, r, e] = await Promise.all([
    db().from("job_maps").select("id, title, start").eq("state", "ready").order("title").limit(200),
    db().from("job_map_runs").select("job_id").not("start_event", "is", null).gte("started_at", new Date(now - 24 * HOUR).toISOString()).limit(1000),
    db().from("inbound_events").select("id, received_at, facts, outcome").order("received_at", { ascending: false }).limit(20),
  ]);
  const today = new Map<string, number>();
  for (const x of r.error ? [] : r.data ?? []) today.set(x.job_id as string, (today.get(x.job_id as string) ?? 0) + 1);
  const jobs = (j.error ? [] : j.data ?? []).flatMap((x) => {
    const st = readStart(x.start).start;
    if (!st.on && !st.link) return [];
    const words = [st.on ? eventStartWords(st.on) : null, st.link ? LINK_WORDS[0].toUpperCase() + LINK_WORDS.slice(1) : null, busyWords(readWhenBusy(st.busy))].filter(Boolean).join(" · ");
    return [{ id: x.id as string, title: x.title as string, words, today: today.get(x.id as string) ?? 0 }];
  });
  const events = (e.error ? [] : e.data ?? []).map((x) => { const f = x.facts as StartFacts; return { id: x.id as string, at: x.received_at as string, label: f?.type ? startLabel(f) : "An event", outcome: (x.outcome as string | null) ?? null }; });
  return { jobs, events };
}

/** What the start address answers (job starts slice 2): its HTTP status and a small JSON body, code's words. */
export interface LinkAnswer { status: 202 | 409 | 422 | 429; body: { started?: boolean; waiting?: boolean; run?: string; test?: boolean; why?: string; problems?: { step: number; title: string; why: string }[] } }

/**
 * A kept request from another app (job starts slice 2): starts the job the address names, as the business it belongs to
 * (the route checked the token and runs this in withOrg). Same order as an event: business on, caps, busy (wait in line or
 * skip), then startRun's preflight. A test (Send a test) starts a practice run, which delivers nothing and isn't capped.
 */
export async function startFromRequest(origin: string, job: { id: string; title: string; busy: "wait" | "skip" }, eventId: string, test: boolean, now = Date.now()): Promise<LinkAnswer> {
  const ev = await keptEvent(eventId);
  if (!ev || !isRequest(ev.facts)) return { status: 409, body: { why: "The request wasn't kept." } };
  const done = async (words: string, a: LinkAnswer) => { await db().from("inbound_events").update({ outcome: outcomeOf([words]) }).eq("id", ev.id); return a; };
  const label = startLabel(ev.facts);
  if (test) {
    const res = await startRun(job.id, true, await preflightFacts(false), { email: "start link test" }, origin, { event: ev.id, label }).catch((e) => ({ ok: false as const, text: e instanceof Error ? e.message : String(e), problems: undefined }));
    if (res.ok) return done(`Started a practice run of “${job.title}”`, { status: 202, body: { started: true, test: true, run: res.runId } });
    return done(OUTCOME.stopped(job.title, res.text.slice(0, 200)), { status: 422, body: { started: false, test: true, why: res.text.slice(0, 300), problems: res.problems?.slice(0, 5).map((p) => ({ step: p.step, title: p.title, why: p.why })) } });
  }
  if (!(await orgOn().catch(() => false))) return done(OUTCOME.off(job.title), { status: 409, body: { started: false, why: "The business is off in OPERATOR." } });
  const c = await startsOf(job.id, now);
  if (!c) return done(OUTCOME.stopped(job.title, NEEDS), { status: 409, body: { started: false, why: "Not set up yet." } });
  const cap = capWhy(c);
  if (cap) return done(OUTCOME.skipped(job.title, cap), { status: 429, body: { started: false, why: cap } });
  if (await running(job.id)) {
    if (job.busy === "skip") return done(OUTCOME.skipped(job.title, "it was already running"), { status: 409, body: { started: false, why: "The job is already running, and it skips starts while it runs." } });
    const { count } = await db().from("job_start_queue").select("id", { count: "exact", head: true }).eq("job_id", job.id);
    if ((count ?? 0) >= START_CAPS.waiting) return done(OUTCOME.skipped(job.title, `${START_CAPS.waiting} starts were already waiting in line`), { status: 429, body: { started: false, why: `${START_CAPS.waiting} starts are already waiting in line.` } });
    const { error } = await db().from("job_start_queue").insert({ job_id: job.id, event_id: ev.id });
    if (error && error.code !== "23505") return done(OUTCOME.stopped(job.title, NEEDS), { status: 409, body: { started: false, why: "Not set up yet." } });
    return done(OUTCOME.waiting(job.title), { status: 202, body: { started: false, waiting: true } });
  }
  const r = await startOne(job, ev, await preflightFacts(false), origin);
  return done(r.words, r.started ? { status: 202, body: { started: true, run: r.runId } } : { status: 422, body: { started: false, why: r.words, problems: r.problems } });
}
