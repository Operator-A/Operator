"use server";
// First-run setup actions (docs/setup.md, task-first onboarding slice 3). Each checks the login and role again.
// None makes a model call; the first run itself starts with startFirstJob (dashboard/actions.ts).
import { revalidatePath } from "next/cache";
import { endWrapUp, inSetup, pickTasks, settingUp, planCategory, saveWelcome, setStage, setupState, takeSnapshot } from "@/core/setup";
import { cleanName, cleanSite, isStage } from "@/core/setup-rules";
import { readPicks, taskList } from "@/core/start-rules";
import { AGENT_PACKS } from "@/core/packs";
import { DEPT_SHELLS, TASKS, taskById } from "@/core/tasks";
import { audit } from "@/core/audit";
import { saveSettingsFields, settings } from "@/core/settings";
import { validTz } from "@/core/time";
import { askFor } from "@/core/connector-requests";
import { isCategory } from "@/core/tools-step-rules";
import { shopifyConnectInput } from "@/core/shopify-rules";
import { saveMcpKey } from "@/integrations/mcp";
import { hasSnapshot } from "@/core/snapshot-rules";
import { loadBook } from "@/core/brand";
import { brandCards, brandHref, nextUp } from "@/core/brand-rules";
import { brandWalkHref, isBrandWay, walkNext } from "@/core/brand-onboarding-rules";
import { companyHref } from "@/dashboard/company-rules";
import { asRole, getHealth } from "./data";
import { connectedTiles } from "./toolsStep";
import type { ActionResult } from "./actions";

const fail = (e: unknown): ActionResult => ({ ok: false, text: e instanceof Error ? e.message : String(e) });
const done = (text: string): ActionResult => { revalidatePath("/start"); return { ok: true, text }; };
const NOT_IN_SETUP = "Setup is finished for this business.";

/** A move between steps: Skip for now on Welcome, Back on Pick your tasks. Only a step on the list, never First run (picks install it). */
export async function setupGo(stage: string): Promise<ActionResult> {
  const { no } = await asRole("owner"); if (no) return no;
  if (!isStage(stage) || stage === "first" || stage === "brand") return { ok: false, text: "Unknown step." };
  try {
    if (!(await inSetup())) return { ok: false, text: NOT_IN_SETUP };
    await setStage(stage);
    return done("");
  } catch (e) { return fail(e); }
}

/**
 * Welcome: the business name and website (no model call, never fetched), and the browser's time zone while the
 * business has none. Then Pick your tasks.
 */
export async function setupWelcome(name: string, site: string, tz: string): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  const n = cleanName(name);
  if (typeof n === "object") return { ok: false, text: n.problem };
  const w = cleanSite(site);
  if (w && typeof w === "object") return { ok: false, text: w.problem };
  try {
    if (!(await inSetup())) return { ok: false, text: NOT_IN_SETUP };
    await saveWelcome(n, w);
    const zone = validTz(String(tz ?? ""));
    if (zone && !(await settings()).timeZone) await saveSettingsFields({ timeZone: zone }, ["timeZone"], () => 64);
    await audit(me, "setup_welcome", null, { site: !!w, time_zone: zone ?? null });
    await setStage("tasks");
    return done("");
  } catch (e) { return fail(e); }
}

/**
 * Connect Shopify (slice A, docs/shopify-connect.md), on Welcome and on Connections: the store, a Dev Dashboard
 * app's client id and secret together (or a legacy shpat_ token). The store and client id are saved first
 * because the secret is traded for a token at that store with that id; if Shopify refuses the key, or it opens
 * another store or carries a write scope the profile doesn't name, both go back to what they were and nothing
 * is kept.
 */
export async function setupShopifyConnect(store: string, clientId: string, secret: string): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  const input = shopifyConnectInput(store, clientId, secret);
  if ("problem" in input) return { ok: false, text: input.problem };
  try {
    const before = await settings();
    const fields = { shopifyDomain: input.shop, shopifyClientId: input.clientId ?? before.shopifyClientId ?? "" };
    const r = await saveSettingsFields(fields, ["shopifyDomain", "shopifyClientId"], () => 120);
    if ("problem" in r) return { ok: false, text: r.problem };
    let who: { name: string; workspace: string };
    try { who = await saveMcpKey("shopify", input.key); } catch (e) {
      await saveSettingsFields({ shopifyDomain: before.shopifyDomain ?? "", shopifyClientId: before.shopifyClientId ?? "" }, ["shopifyDomain", "shopifyClientId"], () => 120);
      return fail(e);
    }
    await audit(me, "save_key", "shopify", { shopify: input.shop, via: input.clientId ? "dev_dashboard" : "token" });
    revalidatePath("/", "layout");
    return { ok: true, text: `Connected as “${who.name}” (${who.workspace}).` };
  } catch (e) { return fail(e); }
}

/** Once Shopify is connected on Welcome, code reads its counts (no model call): facts for agents and the hints on the list. */
export async function setupSnapshot(tile: string): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (!hasSnapshot(tile)) return { ok: false, text: "That tool has no snapshot." };
  try {
    if (!(await inSetup())) return { ok: false, text: NOT_IN_SETUP };
    if (!(await connectedTiles(await getHealth())).has(tile)) return { ok: false, text: "Connect it first." };
    const facts = await takeSnapshot(tile);
    await audit(me, "snapshot_tool", tile, { facts: facts.length });
    return done(facts.length ? `Read ${facts.length} number${facts.length === 1 ? "" : "s"} from it.` : "Nothing to read from it yet.");
  } catch (e) { return fail(e); }
}

/**
 * Set up N agents: the picks, checked against the list worked out in code now, each installed through installTask
 * (its department if missing, a seat, then its one agent, off duty with no action granted). Then First run.
 */
export async function setupPickTasks(ids: string[]): Promise<ActionResult & { href?: string }> {
  const { me, no } = await asRole("owner"); if (no) return no;
  try {
    if (!(await settingUp())) return { ok: false, text: NOT_IN_SETUP };
    const [connected, st] = await Promise.all([connectedTiles(await getHealth()), setupState()]);
    const pick = readPicks(ids, taskList(TASKS, DEPT_SHELLS, AGENT_PACKS, connected, st.store).groups);
    if ("problem" in pick) return { ok: false, text: pick.problem };
    const r = await pickTasks(pick.ids, me.email);
    await audit(me, "setup_pick_tasks", pick.ids.join(","), { installed: r.installed });
    revalidatePath("/", "layout");
    return { ok: true, href: "/start", text: "" };
  } catch (e) { return fail(e); }
}

/** A Coming soon task, tapped: it goes on the build list as a connection request does. Nothing is installed. */
export async function setupAskTask(taskId: string): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  const t = taskById(String(taskId ?? ""));
  if (!t || t.pack) return { ok: false, text: "That isn’t a task coming soon." };
  try {
    await askFor({ name: t.title, what: "A task asked for in setup", by: me.email });
    await audit(me, "ask_task", t.id);
    return { ok: true, text: `Noted. “${t.title}” is on our build list.` };
  } catch (e) { return fail(e); }
}

/** Takes back a tool plan (card 183): "Not now" on the Company page's follow-ups. */
export async function setupPlanClear(cat: string): Promise<ActionResult> {
  const { no } = await asRole("approver"); if (no) return no;
  if (!isCategory(cat)) return { ok: false, text: "Unknown part of the company." };
  try {
    await planCategory(cat, null);
    revalidatePath("/");
    return { ok: true, text: "Removed from your Company page. You can connect it any time on Connections." };
  } catch (e) { return fail(e); }
}

/** Go to your Company page: ends First run. Changes nothing else. */
/**
 * First run's Next: your brand book (brand book onboarding slice 1, decided 2026-12-03): setup's last step, while the
 * picks are installed and /start still shows First run.
 */
export async function setupToBrand(): Promise<ActionResult> {
  const { no } = await asRole("approver"); if (no) return no;
  try {
    if (!(await setupState()).wrapUp) return { ok: false, text: NOT_IN_SETUP };
    await setStage("brand");
    return done("");
  } catch (e) { return fail(e); }
}

/**
 * The brand book step's Start (brand book onboarding slices 1 and 2). Do it here opens the walk at the next open
 * section and keeps setup open, so the interview stays free until Finish later or the walk's end. Use your own AI ends
 * setup (as Go to your Company page does) and opens the section's page with its prompt. With nothing left to do, it
 * goes to Company > Brand.
 */
export async function setupBrandStart(way: string): Promise<ActionResult & { href?: string }> {
  const { no } = await asRole("approver"); if (no) return no;
  if (!isBrandWay(way)) return { ok: false, text: "Pick how you'd like to build it." };
  try {
    const [book] = await Promise.all([loadBook(), way === "own" ? endWrapUp() : Promise.resolve()]);
    const cards = brandCards(book.kept, book.drafts);
    const next = way === "here" ? walkNext(book.kept, book.drafts, null) : nextUp(cards)?.id ?? null;
    revalidatePath("/", "layout");
    const href = !next ? companyHref("brand") : way === "here" ? brandWalkHref(next) : brandHref(next);
    return { ok: true, href, text: "" };
  } catch (e) { return fail(e); }
}

export async function setupToCompany(): Promise<ActionResult & { href?: string }> {
  const { no } = await asRole("approver"); if (no) return no;
  try {
    await endWrapUp();
    revalidatePath("/", "layout");
    return { ok: true, href: "/", text: "" };
  } catch (e) { return fail(e); }
}
