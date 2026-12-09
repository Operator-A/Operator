// Things on the floor worth the owner's look, worked out from real runs and settings: failed and stuck runs, budgets,
// jobs, lessons, receipt photos, chain drafts, tools to connect. Since inbox slice 1 (docs/inbox.md) these are the
// Inbox's FYI cards; approvals, proposals, plans and chain OKs are read by the Inbox itself (dashboard/inbox.ts).
import { liveFor } from "@/core/long-run-rules";
import { CONNECTIONS, connHref, usersOfCheck } from "./connections";
import type { Floor } from "./data";
import type { Seen } from "./seen";
import { stateOf } from "./status";

export type Priority = "High" | "Medium" | "Low";
const s = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** Where a line comes from. */
export type Source = { from: "run_failed" | "run_stuck" | "budget" | "database" | "connection" | "lesson" | "photos" | "job" | "chain_draft" };
/** `run` marks an alert about one run. Those clear once the owner opens the agent or the run; the rest stay until fixed. */
export interface Need { pri: Priority; title: string; sub: string; href: string; agentId?: string; run?: boolean; source: Source }

/** Everything worth the owner's look, most urgent first. */
export function needs(f: Floor, now = Date.now(), seen: Seen = {}): Need[] {
  const out: Need[] = [];
  // the latest real (not dry) run that worked, per agent: a failure before it is old news
  const lastOk: Record<string, number> = {};
  for (const r of f.runs) {
    if (r.status !== "ok" || r.summary?.startsWith("[dry run")) continue;
    lastOk[r.agent_id] = Math.max(lastOk[r.agent_id] ?? 0, Date.parse(r.started_at));
  }
  if (!f.ok) out.push({ pri: "High", title: "Can’t read the agent database", sub: f.problem ?? "", href: "/connections", source: { from: "database" } });
  for (const r of f.runs) {
    const a = f.byId[r.agent_id];
    if (!a) continue;
    const at = Date.parse(r.started_at);
    const age = now - at;
    if (at <= (seen[a.id] ?? 0) || at < (lastOk[a.id] ?? 0)) continue;
    if (r.status === "failed" && age < 864e5) out.push({ pri: "High", title: `${a.name}’s run failed`, sub: r.error ?? r.summary ?? "", href: `/runs/${r.id}`, agentId: a.id, run: true, source: { from: "run_failed" } });
    if (r.status === "running" && age > liveFor(r.hops) && age < 7 * 864e5) out.push({ pri: "Medium", title: `${a.name}’s run never finished`, sub: r.hops ? "It passed the long run’s time limit without writing a result." : "It passed the 5 minute limit without writing a result.", href: `/runs/${r.id}`, agentId: a.id, run: true, source: { from: "run_stuck" } });
  }
  for (const a of f.crew) {
    if (f.ok && stateOf(a, f.agents[a.id], f.runs, f.spentToday[a.id] ?? 0) === "over") out.push({ pri: "High", title: `${a.name} reached today’s budget`, sub: "Further runs today are skipped.", href: `/agents/${a.id}?change=runs`, agentId: a.id, source: { from: "budget" } });
  }
  // chains drafted from Claude (card 435): they change nothing until used, so they are an FYI
  if (f.chainDrafts) out.push({ pri: "Medium", title: `${s(f.chainDrafts, "chain draft")} from Claude`, sub: "New or changed chains Claude drafted. Open one on the Chains tab to use or discard it; nothing changes until you save it.", href: "/settings/schedule#chains", source: { from: "chain_draft" } });
  for (const j of f.jobsForYou) {
    const head = j.head ? f.byId[j.head]?.name ?? j.head : "A head";
    out.push({ pri: "Low", title: j.title, sub: `A job for you in ${head}’s plan this week. Mark it done on the goal page.`, href: j.href, ...(j.head ? { agentId: j.head } : {}), source: { from: "job" } });
  }
  for (const [agentId, n] of Object.entries(f.lessonsWaiting)) {
    const a = f.byId[agentId];
    if (a && n) out.push({ pri: "Low", title: `Review ${n} lesson${n === 1 ? "" : "s"} for ${a.name}`, sub: "Proposed from your rejections. Keep, edit or discard each one.", href: `/agents/${agentId}?tab=memory`, agentId, source: { from: "lesson" } });
  }
  if (f.photosWaiting) out.push({ pri: "Medium", title: `${f.photosWaiting} charge${f.photosWaiting === 1 ? "" : "s"} need a receipt photo`, sub: "The bookkeeper couldn’t find a receipt for these. The list is in its latest run and the latest Books page in Notion.", href: "/agents/bookkeeper", agentId: "bookkeeper", source: { from: "photos" } });
  for (const c of CONNECTIONS) {
    for (const k of c.checks) {
      if (f.health[k.key] || k.key === "supabase") continue;
      const users = usersOfCheck(c, k, f.grants);
      if (!users.length) continue;
      const names = users.map((u) => f.byId[u]?.name ?? u);
      const what = c.checks.length > 1 ? `${c.name} ${k.label.toLowerCase()}` : c.name;
      out.push({
        pri: c.id === "gmail" || c.id === "email" ? "Low" : "Medium",
        title: `Connect ${what}`,
        sub: `${names.join(" and ")} ${names.length > 1 ? "need" : "needs"} it. ${k.setup}`,
        href: connHref(c.id),
        agentId: users[0],
        source: { from: "connection" },
      });
    }
  }
  const order: Record<Priority, number> = { High: 0, Medium: 1, Low: 2 };
  return out.sort((a, b) => order[a.pri] - order[b.pri]);
}

/**
 * What may put a red mark on the frame (an agent's badge, the bell): everything but "connect a tool".
 * A tool not connected yet is setup, not a fault: it shows on Connections (card 189), not in the Inbox.
 */
export const alerting = (list: readonly Need[]) => list.filter((x) => x.source.from !== "connection");

export const PRI_COLOR: Record<Priority, string> = { High: "var(--acc)", Medium: "var(--yel)", Low: "var(--mint)" };
