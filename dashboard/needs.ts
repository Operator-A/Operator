// Things on the floor worth the owner's look, worked out from settings: jobs, receipt photos, chain drafts, tools to
// connect. Failed and stuck runs and budgets moved to the Ops check (docs/ops.md, slice 2), one FYI per cause. Since inbox slice 1 (docs/inbox.md) these are the
// Inbox's FYI cards; approvals, proposals, plans and chain OKs are read by the Inbox itself (dashboard/inbox.ts).
import { CONNECTIONS, connHref, usersOfCheck } from "./connections";
import type { Floor } from "./data";

export type Priority = "High" | "Medium" | "Low";
const s = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** Where a line comes from. */
export type Source = { from: "database" | "connection" | "photos" | "job" | "chain_draft" };
export interface Need { pri: Priority; title: string; sub: string; href: string; agentId?: string; source: Source; job?: { planId: string; n: number; words: string } }

/** Everything worth the owner's look, most urgent first. */
export function needs(f: Floor): Need[] {
  const out: Need[] = [];
  if (!f.ok) out.push({ pri: "High", title: "Can’t read the agent database", sub: f.problem ?? "", href: "/connections", source: { from: "database" } });
  // chains drafted from Claude (card 435): they change nothing until used, so they are an FYI
  if (f.chainDrafts) out.push({ pri: "Medium", title: `${s(f.chainDrafts, "chain draft")} from Claude`, sub: "New or changed chains Claude drafted. Open one on the Chains tab to use or discard it; nothing changes until you save it.", href: "/settings/schedule#chains", source: { from: "chain_draft" } });
  for (const j of f.jobsForYou) {
    const head = j.head ? f.byId[j.head]?.name ?? j.head : "A head";
    out.push({ pri: "Low", title: j.title, sub: `A job for you in ${head}’s plan this week.`, href: j.href, ...(j.head ? { agentId: j.head } : {}), source: { from: "job" }, job: { planId: j.planId, n: j.n, words: j.words } });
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

