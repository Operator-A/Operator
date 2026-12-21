// Key use, kept (docs/tenancy.md, "Key use", vault hardening slice 2, decided 2026-12-21): writes, reads and prunes the
// business's vault_uses rows through db(). integrations/mcp.ts counts each opened key here; nothing here opens the vault, and
// a row never holds a key or token. Every write is best effort: a missing table or a failed write never stops a run.
import "server-only";
import { after } from "next/server";
import { db } from "@/core/db";
import { withOrg } from "@/core/tenancy";
import { FLUSH_MS, MAX_WAITING, SHOW_DAYS, addUse, pruneBefore, summarize, todayStart, type UseBy, type UseLine, type UseRow, type Waiting } from "@/core/vault-use-rules";

export const VAULT_USES_MISSING = "The vault_uses table isn't set up yet: apply 20270325090000_vault_uses.sql.";
const missing = (m: string) => /relation .* does not exist|schema cache|column .* does not exist/i.test(m);
const DAY = 86_400_000;

// Waiting uses in this function, written at the end of the request that opened them (next/server after) or within a minute.
const waiting = new Map<string, Waiting>();
let flushing: Promise<void> | null = null;
let scheduledAt = 0;
let warned = false;

/** Counts one opened key for `org`. Never throws. */
export function countUse(org: string, conn: string, by: UseBy, now = Date.now()): void {
  try {
    if (!addUse(waiting, org, conn, by, now)) return;
    if (waiting.size > MAX_WAITING) void flushUses();
    if (scheduledAt && now - scheduledAt < FLUSH_MS) return;
    scheduledAt = now;
    // after(): written once the response is sent; outside a request (a script) it throws, so write now instead
    try { after(flushUses); } catch { void flushUses(); }
  } catch (e) { console.error("[vault uses] count", e instanceof Error ? e.message : e); }
}

/** Writes every waiting use, each as its own business. Never throws. */
export async function flushUses(): Promise<void> {
  if (flushing) await flushing;
  const batch = [...waiting.values()];
  waiting.clear();
  scheduledAt = 0;
  if (!batch.length) return;
  flushing = Promise.all(batch.map((w) => withOrg(w.org, () => writeUse(w)).catch((e) => {
    const m = e instanceof Error ? e.message : String(e);
    if (missing(m)) { if (!warned) console.error("[vault uses]", VAULT_USES_MISSING); warned = true; }
    else console.error("[vault uses] write", m);
  }))).then(() => undefined);
  try { await flushing; } finally { flushing = null; }
}

/** Adds one hour's count onto its row: insert, or add onto the count read (checked, so two functions never lose each other's). */
async function writeUse(w: Waiting, tries = 3): Promise<void> {
  const last = { last_by: w.by, last_run: w.run, last_at: new Date(w.at).toISOString() };
  for (let i = 0; i < tries; i++) {
    const { data, error } = await db().from("vault_uses").select("id, uses").eq("conn", w.conn).eq("hour", w.hour).maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) {
      const ins = await db().from("vault_uses").insert({ conn: w.conn, hour: w.hour, uses: w.n, ...last });
      if (!ins.error) return;
      if (ins.error.code !== "23505") throw new Error(ins.error.message);
      continue; // another function made the row first: add onto it
    }
    const had = Number((data as { uses: number }).uses);
    const up = await db().from("vault_uses").update({ uses: had + w.n, ...last }).eq("id", (data as { id: string }).id).eq("uses", had).select("id");
    if (up.error) throw new Error(up.error.message);
    if (up.data?.length) return;
  }
  throw new Error("busy: the count kept changing underneath, so this batch was dropped");
}

/** This business's rows since `since`, read in one query. Null when the table isn't there yet. */
async function rowsSince(since: number): Promise<UseRow[] | null> {
  const { data, error } = await db().from("vault_uses").select("conn, hour, uses, last_by, last_run, last_at").gte("hour", new Date(Math.floor(since / 3_600_000) * 3_600_000).toISOString()).order("hour", { ascending: false }).limit(5000);
  if (error) { if (missing(error.message)) return null; throw new Error(error.message); }
  return (data ?? []) as UseRow[];
}

/** The names of the runs that opened a key last: the run's agent (a job step's doer is named for its step). One query. */
async function runNames(ids: readonly string[]): Promise<Record<string, string>> {
  const want = [...new Set(ids.filter(Boolean))];
  if (!want.length) return {};
  const { data: runs } = await db().from("agent_runs").select("id, agent_id").in("id", want);
  const agentOf = new Map(((runs ?? []) as { id: string; agent_id: string }[]).map((r) => [r.id, r.agent_id]));
  const agentIds = [...new Set(agentOf.values())];
  const { data: agents } = agentIds.length ? await db().from("agents").select("id, name").in("id", agentIds) : { data: [] };
  const nameOf = new Map(((agents ?? []) as { id: string; name: string }[]).map((a) => [a.id, a.name]));
  const out: Record<string, string> = {};
  for (const [run, agent] of agentOf) { const n = nameOf.get(agent); if (n) out[run] = n; }
  return out;
}

export interface KeyUse { lines: UseLine[]; names: Record<string, string>; now: number }

/** Settings › System's Key use list: the last 7 days, per saved key, with the names of the runs that opened them last. */
export async function keyUse(now = Date.now()): Promise<KeyUse | null> {
  const rows = await rowsSince(now - SHOW_DAYS * DAY);
  if (!rows) return null;
  const lines = summarize(rows, now - SHOW_DAYS * DAY);
  return { lines, names: await runNames(lines.map((l) => l.run ?? "")), now };
}

/** A connection's Sign-ins tab: today's line for each of its ids (in the business's zone). */
export async function keyUseToday(ids: readonly string[], tz: string, now = Date.now()): Promise<KeyUse | null> {
  if (!ids.length) return { lines: [], names: {}, now };
  const start = todayStart(tz, now);
  const rows = await rowsSince(start);
  if (!rows) return null;
  const lines = summarize(rows.filter((r) => ids.includes(r.conn)), start);
  return { lines, names: await runNames(lines.map((l) => l.run ?? "")), now };
}

/** Deletes this business's rows older than 30 days (the scheduler, each round). Returns how many went. */
export async function pruneVaultUses(now = Date.now()): Promise<number> {
  const { data, error } = await db().from("vault_uses").delete().lt("hour", pruneBefore(now)).select("id");
  if (error) { if (missing(error.message)) return 0; throw new Error(error.message); }
  return data?.length ?? 0;
}
