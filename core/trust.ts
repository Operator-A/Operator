import "server-only";
// Levels (docs/trust.md): reading and changing each agent's level for each write tool, through db() (scoped to
// the org). The rules are in core/trust-rules.ts. Only the gateway and the Control Room's server actions call
// this. The owner sets a level (setLevel, from an owner-only action, decided 2026-12-05) or accepts OPERATOR's
// suggestion (acceptOffer); a cap breach or breaker, or anyone's "Back to Ask me", lowers it through demote.
import { db } from "@/core/db";
import { allowLocked, allowLockedWhy, readStage } from "@/core/lifecycle-rules";
import { TOOLS, type ToolName } from "@/core/gateway/policy";
import { effectiveLevel, isLevel, isRejectKind, standing, type Level, type Outcome, type RejectKind, type Standing } from "@/core/trust-rules";

export interface TrustRow {
  agent_id: string; tool: string; level: Level; changed_at: string; changed_by: string; reason: string | null;
  offer_level: Level | null; offer_at: string | null; declined_at: string | null;
}
const COLS = "agent_id, tool, level, changed_at, changed_by, reason, offer_level, offer_at, declined_at";
export const TRUST_MISSING = "The trust levels table isn’t in Supabase yet: apply the migration 20261225090000_trust_levels.sql.";
const missing = (m: string) => (/trust_levels|reject_kind|execute_after|cancel_kind|schema cache/.test(m) ? TRUST_MISSING : m);
const suggests = (tool: string) => !!(TOOLS as Record<string, { suggestsAllow: boolean }>)[tool]?.suggestsAllow;

/** Every stored level. Empty before the migration, so every action stays at Draft. */
export async function listTrust(): Promise<TrustRow[]> {
  const { data, error } = await db().from("trust_levels").select(COLS).limit(500);
  if (error) return [];
  return (data ?? []) as TrustRow[];
}

async function rowOf(agentId: string, tool: string): Promise<TrustRow | null> {
  const { data, error } = await db().from("trust_levels").select(COLS).eq("agent_id", agentId).eq("tool", tool).maybeSingle();
  if (error) return null;
  return (data as TrustRow | null) ?? null;
}

/** The level an action of this agent and tool runs at now: what the owner set, Draft (Ask me) without a row. */
export async function levelOf(agentId: string, tool: ToolName): Promise<Level> {
  return effectiveLevel((await rowOf(agentId, tool))?.level);
}

interface Dated extends Outcome { at: string }

/**
 * The approvals that count at Draft: approved (clean unless edited), rejected, and sent back for a revision by an approver
 * (not clean, approval cards slice 2, decided 2026-12-11). A lead's send-back (decided_by "<id> (lead)") doesn't count.
 */
const DECIDED = ["approved", "edited", "rejected", "sent_back"];
const byPerson = (r: { status: string; decided_by: string | null }) => r.status !== "sent_back" || !/\(lead\)$/.test(r.decided_by ?? "");

/** Decided outcomes at this level since it last changed, newest first (core/trust-rules.ts Outcome). */
async function outcomes(agentId: string, tool: string, level: Level, since: string | null): Promise<Dated[]> {
  if (level === "draft") {
    let q = db().from("approvals").select("action_id, status, reject_kind, decided_at, decided_by").eq("agent_id", agentId).in("status", DECIDED).order("decided_at", { ascending: false }).limit(120);
    if (since) q = q.gt("decided_at", since);
    const { data, error } = await q;
    if (error) throw new Error(missing(error.message));
    const rows = ((data ?? []) as { action_id: string; status: string; reject_kind: string | null; decided_at: string; decided_by: string | null }[]).filter(byPerson);
    if (!rows.length) return [];
    const { data: acts, error: e2 } = await db().from("agent_actions").select("id").eq("tool", tool).in("id", rows.map((r) => r.action_id));
    if (e2) throw new Error(e2.message);
    const mine = new Set((acts ?? []).map((a) => a.id as string));
    return rows.filter((r) => mine.has(r.action_id)).map((r) => ({ clean: r.status === "approved", kind: r.status === "rejected" ? (isRejectKind(r.reject_kind) ? r.reject_kind : "other") : null, at: r.decided_at }));
  }
  let q = db().from("agent_actions").select("status, cancel_kind, decided_at, created_at").eq("agent_id", agentId).eq("tool", tool).eq("level", level).in("status", ["applied", "cancelled"]).order("created_at", { ascending: false }).limit(120);
  if (since) q = q.gt("created_at", since);
  const { data, error } = await q;
  if (error) throw new Error(missing(error.message));
  return ((data ?? []) as { status: string; cancel_kind: string | null; decided_at: string | null; created_at: string }[])
    .map((r) => ({ clean: r.status === "applied", kind: r.status === "cancelled" ? (isRejectKind(r.cancel_kind) ? r.cancel_kind : "other") : null, at: r.decided_at ?? r.created_at }));
}

/** Where this agent's tool stands on the way up, worked out in code from its record. */
export async function standingOf(agentId: string, tool: string, row?: TrustRow | null): Promise<{ level: Level; standing: Standing; row: TrustRow | null }> {
  const r = row === undefined ? await rowOf(agentId, tool) : row;
  const level = effectiveLevel(r?.level);
  const list = await outcomes(agentId, tool, level, r?.changed_at ?? null);
  const sinceDecline = r?.declined_at ? list.filter((o) => o.at > r.declined_at!).length : null;
  return { level, row: r, standing: standing({ level, suggests: suggests(tool), outcomes: list, sinceDecline }) };
}

/**
 * Where many agent and tool pairs stand at once (click-speed slice 3): the same answer as standingOf for each pair, in
 * one round. Pairs at Draft read every Draft agent's decided approvals in one query, with each action's tool alongside
 * (decidedOf, docs/speed.md rule 19), instead of two queries per pair one after another. Each agent keeps the oldest
 * `since` among its pairs, so every pair's newest 120 are in it (newer rows come first). A pair that fails carries its error.
 */
export async function standingsOf(pairs: { agentId: string; tool: string }[], rows: TrustRow[]): Promise<{ agentId: string; tool: string; level: Level; standing: Standing; row: TrustRow | null; error?: string }[]> {
  const rowFor = (a: string, t: string) => rows.find((r) => r.agent_id === a && r.tool === t) ?? null;
  const items = pairs.map((p) => { const row = rowFor(p.agentId, p.tool); return { ...p, row, level: effectiveLevel(row?.level) }; });
  const draftAgents = [...new Set(items.filter((i) => i.level === "draft").map((i) => i.agentId))];
  const byAgent = await decidedOf(draftAgents, items);
  const toolOf = (d: Decided) => (Array.isArray(d.agent_actions) ? d.agent_actions[0]?.tool : d.agent_actions?.tool) ?? null;
  return Promise.all(items.map(async (i) => {
    try {
      let list: Dated[];
      if (i.level === "draft") {
        const got = byAgent.get(i.agentId);
        if (got instanceof Error) throw got;
        const since = i.row?.changed_at ?? null;
        list = (got ?? []).filter((d) => (!since || d.decided_at > since) && toolOf(d) === i.tool)
          .map((d) => ({ clean: d.status === "approved", kind: d.status === "rejected" ? (isRejectKind(d.reject_kind) ? d.reject_kind : "other") : null, at: d.decided_at }));
      } else list = await outcomes(i.agentId, i.tool, i.level, i.row?.changed_at ?? null);
      const sinceDecline = i.row?.declined_at ? list.filter((o) => o.at > i.row!.declined_at!).length : null;
      return { agentId: i.agentId, tool: i.tool, level: i.level, row: i.row, standing: standing({ level: i.level, suggests: suggests(i.tool), outcomes: list, sinceDecline }) };
    } catch (e) {
      return { agentId: i.agentId, tool: i.tool, level: i.level, row: i.row, standing: standing({ level: i.level, suggests: suggests(i.tool), outcomes: [], sinceDecline: null }), error: e instanceof Error ? e.message : String(e) };
    }
  }));
}

type Decided = { action_id: string; status: string; reject_kind: string | null; decided_at: string; decided_by: string | null; agent_actions: { tool: string } | { tool: string }[] | null };
const DECIDED_COLS = "action_id, status, reject_kind, decided_at, decided_by, agent_actions(tool)";
/** At most this many decided cards in the one read for every agent (docs/speed.md rule 19); past it, one read per agent. */
export const DECIDED_ONE_READ = 2000;

/**
 * Every Draft agent's decided approvals (its newest 120, after the oldest `since` among its pairs), in one query for all
 * of them (docs/speed.md rule 19, decided 2026-12-24): a job page or the Jobs map read one per doer, about 15 queries a
 * render. The one read takes the oldest `since` of all the agents, and each agent's own is applied in code. When the one
 * read fills (DECIDED_ONE_READ), an agent's newest 120 may not all be in it, so it reads one query per agent as before.
 */
async function decidedOf(agents: string[], items: { agentId: string; level: Level; row: TrustRow | null }[]): Promise<Map<string, Decided[] | Error>> {
  if (!agents.length) return new Map();
  const sinceOf = (a: string) => {
    const sinces = items.filter((i) => i.agentId === a && i.level === "draft").map((i) => i.row?.changed_at ?? null);
    return sinces.includes(null) ? null : (sinces as string[]).sort()[0];
  };
  const sinces = new Map(agents.map((a) => [a, sinceOf(a)] as const));
  const one = async (a: string, since: string | null) => {
    let q = db().from("approvals").select(DECIDED_COLS).eq("agent_id", a).in("status", DECIDED).order("decided_at", { ascending: false }).limit(120);
    if (since) q = q.gt("decided_at", since);
    const { data, error } = await q;
    return [a, error ? new Error(missing(error.message)) : ((data ?? []) as Decided[]).filter(byPerson)] as const;
  };
  const all = [...sinces.values()];
  const oldest = all.includes(null) ? null : (all as string[]).sort()[0];
  let q = db().from("approvals").select(`agent_id, ${DECIDED_COLS}`).in("agent_id", agents).in("status", DECIDED).order("decided_at", { ascending: false }).limit(DECIDED_ONE_READ);
  if (oldest) q = q.gt("decided_at", oldest);
  const { data, error } = await q;
  if (error) return new Map(agents.map((a) => [a, new Error(missing(error.message))] as const));
  const rows = (data ?? []) as (Decided & { agent_id: string })[];
  if (rows.length >= DECIDED_ONE_READ) return new Map(await Promise.all(agents.map((a) => one(a, sinces.get(a) ?? null))));
  return new Map(agents.map((a) => {
    const since = sinces.get(a) ?? null;
    const mine = rows.filter((d) => d.agent_id === a && (!since || d.decided_at > since)).slice(0, 120);
    return [a, mine.filter(byPerson) as Decided[]] as const;
  }));
}

/** After a decision: opens a promotion card when the record earns one. Never moves a level by itself. */
export async function refreshOffer(agentId: string, tool: string): Promise<boolean> {
  const { level, standing: s, row } = await standingOf(agentId, tool);
  if (s.kind !== "offer" || row?.offer_level) return false;
  const now = new Date().toISOString();
  const { error } = await db().from("trust_levels").upsert({ agent_id: agentId, tool, level, changed_at: row?.changed_at ?? now, changed_by: row?.changed_by ?? "system", reason: row?.reason ?? null, offer_level: s.to, offer_at: now, declined_at: row?.declined_at ?? null }, { onConflict: "org_id,agent_id,tool" });
  if (error) throw new Error(missing(error.message));
  return true;
}

/** Open promotion cards. */
export async function openOffers(): Promise<TrustRow[]> {
  return (await listTrust()).filter((r) => r.offer_level && suggests(r.tool));
}

/**
 * The owner accepted a promotion card: the level moves up one, only if the record still earns exactly
 * that step (checked again here, in code). The count starts again from the new level.
 */
/** Allow waits until an agent finishes training (docs/lifecycle.md); the owner's Skip training opens it. A backstop under planUse. */
async function mayAllow(agentId: string): Promise<void> {
  // read here, not through core/lifecycle.ts (which calls demote): before the migration the read fails and nothing is locked
  const { data, error } = await db().from("agents").select("stage").eq("id", agentId).maybeSingle();
  const st = error ? null : readStage(data?.stage);
  if (allowLocked(st)) throw new Error(allowLockedWhy("This agent", st));
}

export async function acceptOffer(agentId: string, tool: string, by: string): Promise<Level> {
  await mayAllow(agentId);
  const { level, standing: s, row } = await standingOf(agentId, tool);
  if (!row?.offer_level) throw new Error("That promotion isn’t open any more.");
  if (s.kind !== "offer" || s.to !== row.offer_level) {
    await db().from("trust_levels").update({ offer_level: null, offer_at: null }).eq("agent_id", agentId).eq("tool", tool);
    throw new Error("Its record changed since the card was made, so the promotion was withdrawn.");
  }
  const { data, error } = await db().from("trust_levels").update({ level: s.to, changed_at: new Date().toISOString(), changed_by: by.slice(0, 120), reason: `Promoted from ${level} after ${s.clean} of the last 30 clean.`, offer_level: null, offer_at: null, declined_at: null })
    .eq("agent_id", agentId).eq("tool", tool).eq("level", level).eq("offer_level", s.to).select("level");
  if (error) throw new Error(missing(error.message));
  if (!data?.length) throw new Error("That promotion was already decided.");
  return s.to;
}

/** "Not yet": the card closes, and is suggested again after TRUST.cooldown more decisions. */
export async function declineOffer(agentId: string, tool: string): Promise<void> {
  const { error } = await db().from("trust_levels").update({ offer_level: null, offer_at: null, declined_at: new Date().toISOString() }).eq("agent_id", agentId).eq("tool", tool);
  if (error) throw new Error(missing(error.message));
}

/**
 * The owner's pick (decided 2026-12-05): Ask me (draft) or Allow (act_undo; an older act stays). Only an owner-only
 * server action calls it, after the tool is granted. Lowering to Ask me goes through demote, so whatever waits in
 * its undo window is cancelled. Returns whether the level moved.
 */
export async function setLevel(agentId: string, tool: ToolName, level: Level, by: string): Promise<boolean> {
  if (level === "draft") return demote(agentId, tool, `Set to Ask me by ${by}.`, by);
  await mayAllow(agentId);
  const row = await rowOf(agentId, tool);
  if (row?.level === level) return false;
  const now = new Date().toISOString();
  const { error } = await db().from("trust_levels").upsert({ agent_id: agentId, tool, level, changed_at: now, changed_by: by.slice(0, 120), reason: `Set to Allow by ${by}.`.slice(0, 300), offer_level: null, offer_at: null, declined_at: row?.declined_at ?? null }, { onConflict: "org_id,agent_id,tool" });
  if (error) throw new Error(missing(error.message));
  return true;
}

/**
 * Back to Ask me (Draft), at once: a cap breach, a breaker, the owner's pick or anyone's "Back to Ask me". Any open promotion card closes, and whatever was still waiting in the undo window for this
 * agent and tool is cancelled, so nothing goes out at the old level; the agent proposes it again.
 */
export async function demote(agentId: string, tool: string, why: string, by = "system"): Promise<boolean> {
  const row = await rowOf(agentId, tool);
  if (!row) return false; // no row: already Draft, with no card open
  if (row.level === "draft" && !row.offer_level) return false;
  const { error } = await db().from("trust_levels").update({
    level: "draft", offer_level: null, offer_at: null,
    ...(row.level !== "draft" ? { changed_at: new Date().toISOString(), changed_by: by.slice(0, 120), reason: why.slice(0, 300) } : {}),
  }).eq("agent_id", agentId).eq("tool", tool);
  if (error) throw new Error(missing(error.message));
  await db().from("agent_actions").update({ status: "cancelled", decided_at: new Date().toISOString(), reason: "Back to Draft before its undo window ended." })
    .eq("agent_id", agentId).eq("tool", tool).eq("status", "scheduled");
  return row.level !== "draft";
}

/**
 * After an approval decision or a cancel: it may open a suggestion card. It never moves the level (decided
 * 2026-12-05: the owner does); a wrong or policy one only holds the suggestion back. Never throws.
 */
export async function afterDecision(agentId: string, tool: string, kind: RejectKind | null, by: string): Promise<string> {
  void kind; void by;
  try {
    return (await refreshOffer(agentId, tool)) ? " OPERATOR suggests Allow for it: see Approvals." : "";
  } catch { return ""; }
}

export { isLevel };
