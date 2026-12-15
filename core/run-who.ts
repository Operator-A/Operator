import "server-only";
// Who each run was, for Activity and the Ops check (decided 2026-12-15). One read round: the saved maps (live ones first)
// and the agents' names. The words are worked out in core/run-who-rules.ts.
import { cache } from "react";
import { db } from "@/core/db";
import type { JobStep } from "@/core/jobmap-rules";
import { deptLabels, whoOf, type Who, type WhoJob } from "@/core/run-who-rules";

export interface RunWho { who: (id: string) => Who; depts: string[] }

async function read(): Promise<RunWho> {
  const [j, a] = await Promise.all([
    db().from("job_maps").select("id, title, department, steps, state").in("state", ["ready", "archived"]).order("state", { ascending: false }).order("updated_at", { ascending: false }).limit(500),
    db().from("agents").select("id, name, teammate_at")
      .then((x) => (x.error ? db().from("agents").select("id, name") : x)),
  ]);
  const rows = ((j.error ? [] : j.data ?? []) as { id: string; title: string; department: string | null; steps: unknown; state: string }[])
    .map((r): WhoJob & { state: string } => ({ id: r.id, title: r.title, department: r.department, steps: Array.isArray(r.steps) ? (r.steps as JobStep[]) : [], state: r.state }));
  const agents = (a.error ? [] : a.data ?? []) as { id: string; name: string; teammate_at?: string | null }[];
  const names = Object.fromEntries(agents.map((x) => [x.id, x.name]));
  const mates = new Set(agents.filter((x) => x.teammate_at).map((x) => x.id));
  return { who: whoOf(rows, names, mates), depts: deptLabels(rows.filter((r) => r.state === "ready")) };
}

/** Read once per request, however many pieces ask (Activity and its Ops check share it). */
export const getRunWho = cache(read);
