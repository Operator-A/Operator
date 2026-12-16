"use server";
// First-run setup actions (docs/setup.md). Each checks the login and role again. None makes a model call. Setup ends on
// Your first job (decided 2026-12-13), which finishes setup and opens the job editor.
import { HANDBOOK_HREF } from "@/core/handbook-rules";
import { revalidatePath } from "next/cache";
import { ensureAvery, finishSetup, inSetup, saveNameSite, saveUses, setStage, setupState, takeSnapshot } from "@/core/setup";
import { brandStepOpen, cleanName, cleanSite, readUses } from "@/core/setup-rules";
import { audit } from "@/core/audit";
import { saveSettingsFields, settings } from "@/core/settings";
import { validTz } from "@/core/time";
import { shopifyConnectInput } from "@/core/shopify-rules";
import { saveMcpKey } from "@/integrations/mcp";
import { hasSnapshot } from "@/core/snapshot-rules";
import { loadBook } from "@/core/handbook";
import { brandWalkHref, isBrandWay, walkNext } from "@/core/brand-onboarding-rules";
import { atLeast } from "@/core/roles";
import { asRole, getHealth } from "./data";
import { connectedTiles } from "./toolsStep";
import type { ActionResult } from "./actions";
import { libraryJob } from "@/core/job-library";
import { readLibraryId } from "@/core/job-library-rules";

const fail = (e: unknown): ActionResult => ({ ok: false, text: e instanceof Error ? e.message : String(e) });
const done = (text: string): ActionResult => { revalidatePath("/start"); return { ok: true, text }; };
const NOT_IN_SETUP = "Setup is finished for this business.";

/**
 * Back from Your first job to the Brand book, the one move between steps. The Brand book needs the company seat to
 * interview the founder, so Avery goes in first.
 */
export async function setupGo(stage: string): Promise<ActionResult> {
  const { no } = await asRole("owner"); if (no) return no;
  // the one way back is Your first job's Back to the Brand book; every other step moves on through its own action
  if (stage !== "brand") return { ok: false, text: "Unknown step." };
  try {
    if (!(await inSetup())) return { ok: false, text: NOT_IN_SETUP };
    // Back from Your first job only: Your tools' Next names the business first
    if ((await setupState()).stage !== "job") return { ok: false, text: "Finish Your tools first." };
    await ensureAvery();
    await setStage("brand");
    return done("");
  } catch (e) { return fail(e); }
}

/**
 * Your AI key's Next and Skip (decided 2026-12-16): on to Your tools. The key itself is saved by the Claude key card's own
 * action (claudeSaveKey), so nothing here touches the vault.
 */
export async function setupKeyDone(): Promise<ActionResult> {
  const { no } = await asRole("owner"); if (no) return no;
  try {
    if (!(await inSetup())) return { ok: false, text: NOT_IN_SETUP };
    const st = await setupState();
    if (st.stage !== "key") return { ok: false, text: "That step is already done." };
    await setStage("tools", st);
    return done("");
  } catch (e) { return fail(e); }
}

/**
 * Your tools' Next (decided 2026-12-06): the business name and website (no model call, never fetched), the tools
 * ticked, and the browser's time zone while the business has none. Avery goes in the company seat (the Brand book
 * interviews the founder through it), then Your AI.
 */
export async function setupTools(name: string, site: string, tz: string, uses: string[]): Promise<ActionResult> {
  const { me, no } = await asRole("owner"); if (no) return no;
  const n = cleanName(name);
  if (typeof n === "object") return { ok: false, text: n.problem };
  const w = cleanSite(site);
  if (w && typeof w === "object") return { ok: false, text: w.problem };
  try {
    if (!(await inSetup())) return { ok: false, text: NOT_IN_SETUP };
    const ticked = readUses(uses);
    const zone = validTz(String(tz ?? ""));
    const [, cur] = await Promise.all([saveNameSite(n, w), zone ? settings() : null, ensureAvery()]);
    if (zone && !cur?.timeZone) await saveSettingsFields({ timeZone: zone }, ["timeZone"], () => 64);
    await audit(me, "setup_tools", null, { site: !!w, uses: ticked.join(","), time_zone: zone ?? null });
    // the ticks and the step in one write, last, so Avery is in the seat before the Brand book
    await saveUses(ticked, "ai");
    return done("");
  } catch (e) { return fail(e); }
}

/**
 * Your AI's Next and Skip (tools-first onboarding slice 2): on to the Brand book. Connecting happens in the member's own
 * AI and OPERATOR's sign-in page, so nothing here changes a connection.
 */
export async function setupAiDone(): Promise<ActionResult> {
  const { no } = await asRole("owner"); if (no) return no;
  try {
    if (!(await inSetup())) return { ok: false, text: NOT_IN_SETUP };
    const st = await setupState();
    if (st.stage !== "ai") return { ok: false, text: "That step is already done." };
    await ensureAvery();
    await setStage("brand", st);
    return done("");
  } catch (e) { return fail(e); }
}

/** The tools ticked on Your tools, saved before a Connect leaves /start for a sign-in, so the ticks are there when it comes back. */
export async function setupUses(uses: string[]): Promise<ActionResult> {
  const { no } = await asRole("owner"); if (no) return no;
  try {
    if (!(await inSetup()) || (await setupState()).stage !== "tools") return { ok: false, text: NOT_IN_SETUP };
    await saveUses(uses);
    return { ok: true, text: "" };
  } catch (e) { return fail(e); }
}

/**
 * Connect Shopify (slice A, docs/shopify-connect.md), on Your tools and on Connections: the store, a Dev Dashboard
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

/** Once Shopify is connected on Your tools, code reads its counts (no model call): facts that runs read. */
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
 * The brand book step's Start (brand book onboarding slices 1 to 3): opens the walk at the next open section, with the
 * interview (here) or the whole prompt to copy (own). Setup stays open, so the interview stays free; Finish later or
 * the walk's last keep goes on to Your first job. With nothing left to do, it goes straight there.
 */
export async function setupBrandStart(way: string): Promise<ActionResult & { href?: string }> {
  const { no } = await asRole("approver"); if (no) return no;
  if (!isBrandWay(way)) return { ok: false, text: "Pick how you'd like to build it." };
  try {
    const book = await loadBook();
    const next = walkNext(book.kept, book.drafts, null);
    if (next) return { ok: true, href: brandWalkHref(next, way), text: "" };
    return await setupBrandDone();
  } catch (e) { return fail(e); }
}

/**
 * The brand book is done for now (decided 2026-12-06): Skip for now on the step, and the walk's Finish later and last
 * keep while setup's Brand book step is open. Setup goes on to Your first job; outside that step it changes nothing.
 */
export async function setupBrandDone(): Promise<ActionResult & { href?: string }> {
  const { me, no } = await asRole("approver"); if (no) return no;
  try {
    const st = await setupState();
    const away = { ok: true, href: st.done ? HANDBOOK_HREF : "/start", text: "" };
    // only the owner moves setup on, and only while the business is still in setup
    if (!brandStepOpen(st) || !atLeast(me.role, "owner") || !(await inSetup())) return away;
    await setStage("job", st);
    revalidatePath("/start");
    return { ok: true, href: "/start", text: "" };
  } catch (e) { return fail(e); }
}

/**
 * Your first job (decided 2026-12-13): setup is finished, and the founder goes to the New job page, a library job in the
 * editor (`lib:<id>`, jobs slice 4a), or, with Not now, to the Overview. Only the owner finishes setup.
 */
export async function setupFirstJob(to: string): Promise<ActionResult & { href?: string }> {
  const { me, no } = await asRole("owner"); if (no) return no;
  try {
    if (!(await inSetup())) return { ok: true, href: "/", text: "" };
    await finishSetup();
    // a library pick opens that job in the editor; the id is checked against the library in code, never trusted
    const lib = to.startsWith("lib:") ? libraryJob(readLibraryId(to.slice(4)) ?? "") : undefined;
    await audit(me, "setup_done", lib ? `first_job:${lib.id}` : to === "new" ? "first_job" : "jobs");
    revalidatePath("/", "layout");
    return { ok: true, href: lib ? `/jobs/new?from=${lib.id}` : to === "new" ? "/jobs/new" : "/", text: "" };
  } catch (e) { return fail(e); }
}
