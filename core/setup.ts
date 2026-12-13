import "server-only";
// First-run setup (docs/setup.md, reordered 2026-12-06, ending on Your first job since 2026-12-13): Your tools, Your AI,
// Brand book, Your first job. The step and the ticked tools live in the setup row of policies. Your tools saves the
// business name and website (no model call) and the tools ticked; connecting Shopify takes a snapshot, counted in code.
// Your first job finishes setup and opens the job editor. No agent is installed but the Chief of Staff, hidden, whose runs
// are the snapshot and the brand interview. Nothing here sends, pays or posts.
import { db } from "@/core/db";
import { withRun } from "@/core/runs";
import { forgetBusiness, loadBusiness, saveBusiness } from "@/core/business";
import { installSetupAgent } from "@/core/install";
import { TILE_BY_ID} from "@/core/tools-step-rules";
import { SNAPSHOT_DAYS, bankFacts, capSnapshot, emailFacts, siteFacts, snapshotPrefix, storeFacts, type SnapshotFact, type SnapshotTile } from "@/core/snapshot-rules";
import {
  MAX_FACTS, NO_SETUP, SETUP_AGENT, SITE_PREFIX,
  cleanFact, isStage, needsSetup, readSetupState, readUses,
  type SetupState, type Stage,
} from "@/core/setup-rules";

export const FACTS_MISSING = "The business facts table isn’t in Supabase yet: apply the migration 20261220090000_business_facts.sql.";
const SETUP_KEY = "setup";

export async function setupState(): Promise<SetupState> {
  const { data, error } = await db().from("policies").select("value_json").eq("key", SETUP_KEY).maybeSingle();
  if (error) return NO_SETUP;
  return readSetupState((data as { value_json?: unknown } | null)?.value_json);
}

async function saveSetupState(s: SetupState): Promise<void> {
  const { error } = await db().from("policies").upsert({ key: SETUP_KEY, value_json: s, updated_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
}

/** Whether the current business goes to setup instead of the Company page. */
export async function inSetup(): Promise<boolean> {
  const [s, agents, depts] = await Promise.all([setupState(), db().from("agents").select("id"), db().from("departments").select("id", { count: "exact", head: true })]);
  if (agents.error || depts.error) return false;
  return needsSetup({ done: s.done, departments: depts.count ?? 0, agentIds: (agents.data ?? []).map((a) => String(a.id)) });
}

/** Whether runs still count as setup for the free allowance (ee/credits.ts): every step until setup is finished. */
export async function setupFreeOpen(): Promise<boolean> {
  const s = await setupState();
  return !s.done && inSetup();
}

/** The step of setup the founder is on. Only a step on the list is kept. */
export async function setStage(stage: Stage, from?: SetupState): Promise<void> {
  if (!isStage(stage)) throw new Error("Unknown step.");
  await saveSetupState({ ...(from ?? (await setupState())), stage });
}

/** The tools ticked on Your tools, kept so a sign-in's way back still knows them; with a step, both in one write. */
export async function saveUses(ids: readonly string[], stage?: Stage): Promise<void> {
  const was = await setupState();
  await saveSetupState({ ...was, uses: readUses(ids), ...(stage ? { stage } : {}) });
}

/**
 * Your tools: the business name goes on the org (Settings can change it), the website is kept as one fact agents read,
 * replacing the last one. Never fetched. Then the Brand book.
 */
export async function saveNameSite(name: string, site: string | null): Promise<void> {
  const b = await loadBusiness();
  await saveBusiness({ name, about: b.about ?? "", ownerName: b.ownerName ?? "" });
  const old = await db().from("business_facts").select("id, text").eq("source", "owner");
  if (old.error) throw new Error(FACTS_MISSING);
  for (const f of (old.data ?? []).filter((r) => String(r.text).startsWith(SITE_PREFIX))) await db().from("business_facts").delete().eq("id", f.id);
  if (site && (await factCount()) < MAX_FACTS) {
    const { error } = await db().from("business_facts").insert({ topic: "business", text: cleanFact(`${SITE_PREFIX}${site}`), state: "known", source: "owner" });
    if (error) throw new Error(error.message);
  }
  await forgetBusiness();
}

/** The website Your tools saved, for its field, or "" when none. */
export async function welcomeSite(): Promise<string> {
  const { data, error } = await db().from("business_facts").select("text").eq("source", "owner").like("text", `${SITE_PREFIX}%`).limit(1);
  return error ? "" : String(data?.[0]?.text ?? "").slice(SITE_PREFIX.length);
}

/** Your first job: setup is over, and the founder goes on to the job editor. */
export async function finishSetup(): Promise<void> {
  await saveSetupState({ ...(await setupState()), done: true, stage: "job" });
}

/**
 * The snapshot (card 195 slice B): a few fixed reads from a tool that just connected, every number worked out in
 * code, saved as known facts that replace the tool's last snapshot. One logged run (trigger "setup", under Avery) with no model call. Returns the facts saved.
 */
export async function takeSnapshot(tile: SnapshotTile): Promise<SnapshotFact[]> {
  await ensureAvery();
  let facts: SnapshotFact[] = [];
  const res = await withRun(SETUP_AGENT, "setup", async () => {
    const r = await readSnapshot(tile);
    facts = capSnapshot(r.facts);
    return { status: "ok", summary: `Snapshot from ${TILE_BY_ID[tile].name}: ${facts.length} fact${facts.length === 1 ? "" : "s"}.`, tokensIn: 0, tokensOut: 0, costUsd: 0 };
  });
  if (res.status !== "ok") throw new Error(res.summary);
  const prefix = snapshotPrefix(TILE_BY_ID[tile].name);
  const old = await db().from("business_facts").select("id, text").eq("source", "owner");
  if (old.error) throw new Error(FACTS_MISSING);
  for (const f of (old.data ?? []).filter((r) => String(r.text).startsWith(prefix))) await db().from("business_facts").delete().eq("id", f.id);
  const keep = facts.slice(0, Math.max(0, MAX_FACTS - (await factCount())));
  if (keep.length) {
    const { error } = await db().from("business_facts").insert(keep.map((f) => ({ topic: f.topic, text: cleanFact(f.text), state: "known", source: "owner", run_id: res.runId })));
    if (error) throw new Error(error.message);
    await forgetBusiness();
  }
  return keep;
}

/** The fixed reads for each tool: the catalog's own read tools (numbers in code) or Shopify's orders query. */
async function readSnapshot(tile: SnapshotTile): Promise<{ facts: SnapshotFact[] }> {
  const ctx = { agentId: SETUP_AGENT, notionPages: [], outputSources: [] };
  const { callTool } = await import("@/core/tools/call");
  const numbers = async (id: string, input: Record<string, string | number> = {}) => (await callTool(id, input, ctx)).numbers ?? {};
  if (tile === "shopify") {
    const { orgDate } = await import("@/core/tz");
    const { ordersBetween } = await import("@/integrations/shopify/orders");
    const [orders, open] = await Promise.all([ordersBetween(await orgDate(SNAPSHOT_DAYS), await orgDate(0)), numbers("shopify_open_orders").catch(() => ({} as Record<string, number>))]);
    const rows = orders.map((o) => ({ total: Number(o.totalPriceSet.shopMoney.amount), repeat: Number(o.customer?.numberOfOrders ?? 0) > 1 }));
    return { facts: storeFacts(rows, open.to_ship ?? null) };
  }
  if (tile === "mercury") return { facts: bankFacts(await numbers("calc_burn_rate", { days: 90 })) };
  if (tile === "klaviyo") {
    const [lists, campaigns] = await Promise.all([numbers("klaviyo_lists"), numbers("klaviyo_campaigns", { period: "last_30_days" })]);
    return { facts: emailFacts(lists.lists ?? null, campaigns) };
  }
  return { facts: siteFacts(await numbers("analytics_overview", { period: "last_30_days" })) };
}

async function factCount(): Promise<number> {
  const { count, error } = await db().from("business_facts").select("id", { count: "exact", head: true });
  if (error) throw new Error(FACTS_MISSING);
  return count ?? 0;
}

/** Avery, off duty in the company seat, for the morning summary and the snapshot's run. Only into an empty business. */
export async function ensureAvery(): Promise<void> {
  const { data, error } = await db().from("agents").select("id").limit(1);
  if (error) throw new Error(error.message);
  if (data?.length) return;
  await installSetupAgent();
}
