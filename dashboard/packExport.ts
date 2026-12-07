import "server-only";
// Export a department or an agent as a pack (packs slice 6): reads what's live in one round and hands it to the
// export rules (core/pack-export-rules.ts), which work out the file in code. Reads only: nothing here writes.
import { db } from "@/core/db";
import { loadOrg } from "@/core/org";
import { loadCrew } from "@/agents/registry";
import { loadFlow } from "@/core/flow";
import { loadBusiness } from "@/core/business";
import { settings } from "@/core/settings";
import { listMembers } from "@/core/members";
import { orgPacks } from "@/core/org-packs";
import { PACKS } from "@/core/packs";
import { OPERATOR_VERSION } from "@/core/version";
import { agentDraft, brandWords, deptDraft, findWords, linkWords, packPreview, placesWords, type ExportDraft, type LiveAgentRow, type PackPreview } from "@/core/pack-export-rules";
import type { Chain } from "@/core/flow-rules";

/** What to export: a department ("dept:<id>") or one agent ("agent:<id>"). */
export type ExportTarget = { dept: string } | { agent: string };
export function readTarget(raw: string, deptId: string): ExportTarget | null {
  if (raw === "dept") return { dept: deptId };
  if (raw.startsWith("agent:") && /^[a-z0-9_]{1,60}$/.test(raw.slice(6))) return { agent: raw.slice(6) };
  return null;
}

/** The Export page's first screen: the draft's name and line, each word found with its places, what the file holds and what's left out. */
export interface ExportStart { title: string; name: string; about: string; author: string; words: { word: string; places: string }[]; left: string[]; kept: string; preview: PackPreview }

async function agentRows(ids: string[]): Promise<LiveAgentRow[]> {
  if (!ids.length) return [];
  const [a, d, p] = await Promise.all([
    // its number (agents.score) goes into the pack; before the scoreboard migration there is none to read
    db().from("agents").select("id, name, role, model, icon, hue, daily_budget_usd, manual_only, score").in("id", ids)
      .then((x) => (x.error && /score/.test(x.error.message) ? db().from("agents").select("id, name, role, model, icon, hue, daily_budget_usd, manual_only").in("id", ids) : x)),
    db().from("agent_defs").select("agent_id, spec").eq("active", true).in("agent_id", ids),
    db().from("agent_playbooks").select("agent_id, version, steps, status").in("agent_id", ids).order("version", { ascending: false }),
  ]);
  if (a.error) throw new Error(a.error.message);
  if (d.error) throw new Error(d.error.message);
  const spec = new Map((d.data ?? []).map((r) => [String(r.agent_id), r.spec]));
  const books = (p.data ?? []) as { agent_id: string; steps: unknown; status: string }[];
  return (a.data ?? []).map((r) => {
    const mine = books.filter((b) => b.agent_id === r.id);
    const book = mine.find((b) => b.status === "approved") ?? mine[0];
    return {
      id: String(r.id), name: String(r.name), role: String(r.role ?? ""), model: String(r.model ?? ""), icon: (r.icon as string | null) ?? null, hue: (r.hue as string | null) ?? null,
      daily_budget_usd: Number(r.daily_budget_usd), manual_only: !!r.manual_only, score: (r as { score?: unknown }).score ?? null, spec: spec.get(String(r.id)) ?? {},
      playbook: Array.isArray(book?.steps) ? (book!.steps as LiveAgentRow["playbook"]) : [],
    };
  });
}

/** The words to look for in this business: its name, website, owner and people. */
async function wordsHere(): Promise<string[]> {
  const [b, st, members] = await Promise.all([loadBusiness().catch(() => null), settings().catch(() => null), listMembers().catch(() => [])]);
  return brandWords({ business: b?.name ?? "", owner: b?.ownerName ?? "", site: st?.siteUrl ?? "", emails: members.map((m) => m.email) });
}

/** The draft for a target, and the words that name this business. Null when the department or agent isn't there. */
export async function exportDraftFor(t: ExportTarget, head?: { name: string; about: string; author?: string }): Promise<{ draft: ExportDraft; words: string[]; title: string } | null> {
  const [org, crew, words] = await Promise.all([loadOrg(), loadCrew(), wordsHere()]);
  if (!org) return null;
  const chains = ((await loadFlow(crew).catch(() => null))?.flow.chains ?? []) as Chain[];
  if ("dept" in t) {
    const dept = org.departments.find((d) => d.id === t.dept);
    if (!dept) return null;
    const seats = org.seats.filter((x) => x.departmentId === t.dept);
    const [row, agents, goals] = await Promise.all([
      db().from("departments").select("overview").eq("id", t.dept).maybeSingle(),
      agentRows(seats.filter((x) => x.agentId).map((x) => x.agentId!)),
      db().from("goals").select("title, measure, target").eq("department_id", t.dept).eq("state", "active"),
    ]);
    const draft = deptDraft({
      dept: { id: dept.id, name: dept.name, leadChecksDrafts: dept.leadChecksDrafts, overview: row.data?.overview ?? null },
      seats: seats.map((x) => ({ id: x.id, parentId: x.parentId, title: x.title, sub: x.sub, holder: x.holder, agentId: x.agentId, sort: x.sort })),
      agents, chains,
      goals: ((goals.data ?? []) as { title: string; measure: string | null; target: number | null }[]).map((g) => ({ title: String(g.title), measure: g.measure ?? null, target: g.target == null ? null : Number(g.target) })),
    }, { name: head?.name ?? dept.name, about: head?.about ?? `${dept.name}, exported from OPERATOR.`, author: head?.author, appVersion: OPERATOR_VERSION });
    return { draft, words: [...words, ...linkWords(draft.pack)], title: `Export ${dept.name} as a pack` };
  }
  const seat = org.seats.find((x) => x.holder === "agent" && x.agentId === t.agent);
  const [agent] = await agentRows([t.agent]);
  if (!agent) return null;
  const draft = agentDraft({ agent, seat: { title: seat?.title ?? agent.role, sub: seat?.sub ?? "" }, chains },
    { name: head?.name ?? agent.role, about: head?.about ?? `${agent.role}, exported from OPERATOR.`, author: head?.author, appVersion: OPERATOR_VERSION });
  return { draft, words: [...words, ...linkWords(draft.pack)], title: `Export ${agent.name} as a pack` };
}

/** The Export page's first screen for a target. */
export async function exportStart(t: ExportTarget): Promise<ExportStart | null> {
  const r = await exportDraftFor(t);
  if (!r) return null;
  return {
    title: r.title, name: r.draft.pack.name, about: r.draft.pack.about, author: r.draft.pack.author,
    words: findWords(r.draft.pack, r.words, r.draft.names).map((f) => ({ word: f.word, places: placesWords(f.places) })),
    left: r.draft.left, kept: r.draft.kept, preview: packPreview(r.draft.pack),
  };
}

/** What finishExport needs from this business: the built-in ids and its own packs' kinds and versions. */
export async function exportContext() {
  const own = await orgPacks();
  return { builtIn: PACKS.map((p) => p.id), own: new Map(own.map((o) => [o.pack.id, { kind: o.pack.kind, version: o.pack.version }])), appVersion: OPERATOR_VERSION };
}
