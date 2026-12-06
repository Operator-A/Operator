import "server-only";
// First-run setup (docs/setup.md, task-first onboarding decided 2026-11-30, reordered 2026-12-06): Your tools, Brand
// book, Pick your tasks, First run. The step, the ticked tools, the picks and the store's counts live in the setup row
// of policies. Your tools saves the business name and website (no model call) and the tools ticked; connecting
// Shopify takes a snapshot, counted in code. Pick your tasks installs each
// pick through installTask (core/pack-install.ts): its department if missing, a seat, then its one agent, off duty
// with no action granted. Nothing here sends, pays or posts; the first run itself starts in dashboard/actions.ts.
import { db } from "@/core/db";
import { withRun } from "@/core/runs";
import { forgetBusiness, loadBusiness, saveBusiness } from "@/core/business";
import { installPacks } from "@/core/install";
import { installTask } from "@/core/pack-install";
import { TILE_BY_ID, readPlans, type CategoryId, type CategoryPlan } from "@/core/tools-step-rules";
import { SNAPSHOT_DAYS, bankFacts, capSnapshot, emailFacts, siteFacts, snapshotPrefix, storeFacts, storeNumbers, type SnapshotFact, type SnapshotTile } from "@/core/snapshot-rules";
import { keepChat } from "@/core/avery-chat";
import {
  MAX_FACTS, NO_SETUP, SETUP_AGENT, SETUP_HANDOFF, SETUP_TEMPLATE, SITE_PREFIX,
  cleanFact, freeSetupOpen, isStage, needsSetup, readPicked, readSetupState, readUses,
  type Picked, type SetupState, type Stage, type StoreNumbers,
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

/** Whether setup's own steps may still change things: in setup, or part way through installing the picks (some went in, one was refused). */
export async function settingUp(): Promise<boolean> {
  const s = await setupState();
  return (!s.done && s.picked.length > 0) || inSetup();
}

/** Whether runs still count as setup for the free allowance (ee/credits.ts): every step before the picks install, and First run. */
export async function setupFreeOpen(): Promise<boolean> {
  const s = await setupState();
  if (!s.done) return inSetup();
  return freeSetupOpen(s, Date.now());
}

/** The step of setup the founder is on. Only a step on the list is kept. */
export async function setStage(stage: Stage, from?: SetupState): Promise<void> {
  if (!isStage(stage)) throw new Error("Unknown step.");
  await saveSetupState({ ...(from ?? (await setupState())), stage });
}

/** The tools ticked on Your tools, kept so a sign-in's way back (and the task list later) still knows them; with a step, both in one write. */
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

/**
 * Set up N agents: each pick installs through installTask, in list order, as the founder. A pick already installed
 * (an earlier tap) is skipped. Avery goes in first, so the first run can wake her morning summary. A refusal stops
 * there with its reason: the picks installed before it are kept, and tapping again installs the rest. Then setup is
 * done with a first run to offer, and /start shows First run.
 */
export async function pickTasks(ids: readonly string[], by: string): Promise<{ installed: number; picked: Picked[] }> {
  await ensureAvery();
  const st = await setupState();
  const picked = [...st.picked];
  let installed = 0, problem: string | null = null;
  for (const id of ids) {
    if (picked.some((p) => p.task === id)) continue;
    try { const r = await installTask(id, by); picked.push({ task: id, agent: r.agentId }); installed++; }
    catch (e) { problem = e instanceof Error ? e.message : String(e); break; }
  }
  await saveSetupState({ ...(await setupState()), picked: readPicked(picked) });
  if (problem) throw new Error(installed ? `Set up ${installed}, then stopped: ${problem}` : problem);
  await finishSetup(true);
  return { installed, picked };
}

/** Setup is over: with picks installed (`offer`), /start keeps First run until Go to your Company page. */
export async function finishSetup(offer = false): Promise<void> {
  const was = await setupState();
  await saveSetupState({ ...was, done: true, offer, wrapUp: offer, ...(offer ? { stage: "first" as const } : {}) });
  // the Company page's chat opens on code's own hand-off line, once
  if (!was.done) await keepChat({ role: "avery", text: SETUP_HANDOFF }).catch(() => false);
}

/** Go to your Company page: First run ends, and /start sends the founder to the Company page from now on. */
export async function endWrapUp(): Promise<void> {
  await saveSetupState({ ...(await setupState()), wrapUp: false });
}

/** What the founder chose for a tool they can't connect today (card 183); null takes the choice back. A plan replaces a skip. */
export async function planCategory(cat: CategoryId, plan: CategoryPlan | null): Promise<void> {
  const s = await setupState();
  const plans = { ...s.plans };
  if (plan) plans[cat] = plan; else delete plans[cat];
  await saveSetupState({ ...s, plans: readPlans(plans), skipped: plan ? s.skipped.filter((c) => c !== cat) : s.skipped });
}

/**
 * The snapshot (card 195 slice B): a few fixed reads from a tool that just connected, every number worked out in
 * code, saved as known facts that replace the tool's last snapshot; for Shopify, its counts are kept too, for Pick
 * your tasks. One logged run (trigger "setup", under Avery) with no model call. Returns the facts saved.
 */
export async function takeSnapshot(tile: SnapshotTile): Promise<SnapshotFact[]> {
  await ensureAvery();
  let facts: SnapshotFact[] = [], store: StoreNumbers | null = null;
  const res = await withRun(SETUP_AGENT, "setup", async () => {
    const r = await readSnapshot(tile);
    facts = capSnapshot(r.facts); store = r.store;
    return { status: "ok", summary: `Snapshot from ${TILE_BY_ID[tile].name}: ${facts.length} fact${facts.length === 1 ? "" : "s"}.`, tokensIn: 0, tokensOut: 0, costUsd: 0 };
  });
  if (res.status !== "ok") throw new Error(res.summary);
  if (store) await saveSetupState({ ...(await setupState()), store });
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
async function readSnapshot(tile: SnapshotTile): Promise<{ facts: SnapshotFact[]; store: StoreNumbers | null }> {
  const ctx = { agentId: SETUP_AGENT, notionPages: [], outputSources: [] };
  const { callTool } = await import("@/core/tools/call");
  const numbers = async (id: string, input: Record<string, string | number> = {}) => (await callTool(id, input, ctx)).numbers ?? {};
  if (tile === "shopify") {
    const { orgDate } = await import("@/core/tz");
    const { ordersBetween } = await import("@/integrations/shopify/orders");
    const [orders, open] = await Promise.all([ordersBetween(await orgDate(SNAPSHOT_DAYS), await orgDate(0)), numbers("shopify_open_orders").catch(() => ({} as Record<string, number>))]);
    const rows = orders.map((o) => ({ total: Number(o.totalPriceSet.shopMoney.amount), repeat: Number(o.customer?.numberOfOrders ?? 0) > 1 }));
    return { facts: storeFacts(rows, open.to_ship ?? null), store: storeNumbers(rows, open.to_ship ?? null) };
  }
  if (tile === "mercury") return { facts: bankFacts(await numbers("calc_burn_rate", { days: 90 })), store: null };
  if (tile === "klaviyo") {
    const [lists, campaigns] = await Promise.all([numbers("klaviyo_lists"), numbers("klaviyo_campaigns", { period: "last_30_days" })]);
    return { facts: emailFacts(lists.lists ?? null, campaigns), store: null };
  }
  return { facts: siteFacts(await numbers("analytics_overview", { period: "last_30_days" })), store: null };
}

async function factCount(): Promise<number> {
  const { count, error } = await db().from("business_facts").select("id", { count: "exact", head: true });
  if (error) throw new Error(FACTS_MISSING);
  return count ?? 0;
}

/** The first run started: which agent, and when. */
export async function markFirstJob(agentId: string): Promise<void> {
  await saveSetupState({ ...(await setupState()), firstJob: { agentId, at: new Date().toISOString() } });
}

/** Avery, off duty in the company seat, for the morning summary and the snapshot's run. Only into an empty business. */
export async function ensureAvery(): Promise<void> {
  const { data, error } = await db().from("agents").select("id").limit(1);
  if (error) throw new Error(error.message);
  if (data?.length) return;
  await installPacks([SETUP_TEMPLATE]);
}
