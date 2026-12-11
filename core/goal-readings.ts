import "server-only";
// Goal readings (overview slice 4, docs/department-pages.md): the scheduler queues one job a day per business, from 9 AM
// in its time zone while the org is on; the job measures every active goal in code (core/goals.ts, the same reads as
// the Goals tab) and saves one row per goal for the day. The Overview reads them back to draw each goal's line.
// No model, nothing sent, nothing written outside OPERATOR.
import { db } from "@/core/db";
import { enqueue } from "@/core/jobs";
import { orgOn } from "@/core/org-switch";
import { orgTz } from "@/core/tz";
import { goalsNow, listGoals } from "@/core/goals";
import { saveProjectReadings } from "@/core/projects";
import { refreshOwnNumbers } from "@/core/tools/custom";
import { sampleBuiltinNumbers } from "@/core/builtin-numbers";
import { todayIn } from "@/core/report-rules";
import { READING_KIND, readingDedupe, readingDue, readingPayload, readingRows } from "@/core/goal-reading-rules";

/** Queues today's reading job once it is due. Returns the day queued, or null. */
export async function queueGoalReadings(now: number): Promise<string | null> {
  if (!(await orgOn())) return null;
  const tz = await orgTz();
  const day = todayIn(tz, now);
  const { data, error } = await db().from("goal_readings").select("id").eq("day", day).limit(1);
  if (error) return null; // the table isn't there yet: nothing to queue
  if (!readingDue(now, tz, !!data?.length)) return null;
  return (await enqueue(READING_KIND, readingPayload(day), readingDedupe(day))) ? day : null;
}

/** Measures every active goal and saves today's reading of each. Returns what happened, in words. */
export async function saveGoalReadings(now = Date.now()): Promise<{ ok: boolean; text: string }> {
  const goals = await listGoals();
  if (goals == null) return { ok: false, text: "The goals table isn’t there yet." };
  // the goal picker lists what code last found in each tool's reply: find it again once a day (no model)
  // and in built-in connectors' tools agents hold (slice 3), when the last look is over 20 hours old
  await Promise.all([refreshOwnNumbers(now).catch(() => undefined), sampleBuiltinNumbers(false, now).catch(() => undefined)]);
  const day = todayIn(await orgTz(), now);
  // projects that start from a number (decided 2026-12-11) are read the same morning, in code
  const projects = await saveProjectReadings(day, now).catch((e) => ` Project numbers weren’t read: ${String(e instanceof Error ? e.message : e).slice(0, 120)}`);
  const active = goals.filter((g) => g.state === "active");
  if (!active.length) return { ok: true, text: `No active goals, so nothing to read.${projects}` };
  const rows = readingRows(await goalsNow(active, new Date(now)), day);
  if (rows.length) {
    const { error } = await db().from("goal_readings").upsert(rows.map((r) => ({ ...r, read_at: new Date(now).toISOString() })), { onConflict: "org_id,goal_id,day" });
    if (error) return { ok: false, text: `Readings couldn’t be saved: ${error.message.slice(0, 120)}` };
  }
  const missed = active.length - rows.length;
  return { ok: true, text: `Saved ${rows.length} goal reading${rows.length === 1 ? "" : "s"} for ${day}${missed ? `; ${missed} goal${missed === 1 ? "" : "s"} gave no number` : ""}.${projects}` };
}

/** The saved readings of these goals from `fromDay` on, oldest first, by goal, each with the goal's status that day. */
export async function readingsFor(goalIds: readonly string[], fromDay: string, opts: { toDay?: string; perGoal?: number } = {}): Promise<Record<string, { day: string; value: number; status: string }[]>> {
  if (!goalIds.length) return {};
  let q = db().from("goal_readings").select("goal_id, day, value, status").in("goal_id", [...goalIds]).gte("day", fromDay);
  if (opts.toDay) q = q.lte("day", opts.toDay);
  const { data, error } = await q.order("day").limit(goalIds.length * (opts.perGoal ?? 40));
  if (error) return {};
  const out: Record<string, { day: string; value: number; status: string }[]> = {};
  for (const r of data ?? []) (out[r.goal_id as string] ??= []).push({ day: String(r.day), value: Number(r.value), status: String(r.status) });
  return out;
}
