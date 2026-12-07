// First-run setup (docs/setup.md, task-first onboarding decided 2026-11-30, reordered around the tools a founder uses
// decided 2026-12-06): Your tools, Your AI, Brand book, Pick your tasks, First run, then the Company page. The step, the picks and the store's numbers live in the setup row of policies. Pure, so
// check:setup can test it.

import { TOOL_TILES, readPlans, readSkipped, type CategoryId, type Plans, type ToolTileId } from "@/core/tools-step-rules";

/** What a business fact is about: the snapshot's facts and the founder's website (core/business.ts reads them). */
export const FACT_TOPICS = ["business", "sells", "customers", "channels", "goals", "hand_off", "other"] as const;
export type FactTopic = (typeof FACT_TOPICS)[number];
export const TOPIC_WORDS: Record<FactTopic, string> = {
  business: "Business", sells: "Sells", customers: "Who buys", channels: "Sells on", goals: "Your goals", hand_off: "Hand off", other: "Also",
};

export const FACT_MAX = 160;
export const MAX_FACTS = 40;
/** known: the founder said it, or code counted it. suggested: an older fact read from a web page, never confirmed. */
export type FactState = "known" | "suggested";
export interface Fact { id: string; topic: FactTopic; text: string; state: FactState; source: "chat" | "site" | "owner" }

export const isTopic = (t: unknown): t is FactTopic => typeof t === "string" && (FACT_TOPICS as readonly string[]).includes(t);

/** A fact's words: one line, no trailing full stop, at most FACT_MAX characters. Null when empty. */
export function cleanFact(raw: unknown): string | null {
  const t = String(raw ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().replace(/[.\s]+$/, "");
  return t ? t.slice(0, FACT_MAX) : null;
}

/** The facts as agents read them: known facts only, grouped by topic, one line. */
export function factsLine(facts: readonly Pick<Fact, "topic" | "text" | "state">[]): string | null {
  const known = facts.filter((f) => f.state === "known");
  if (!known.length) return null;
  const parts = FACT_TOPICS.flatMap((t) => {
    const ts = known.filter((f) => f.topic === t).map((f) => f.text);
    return ts.length ? [`${TOPIC_WORDS[t]}: ${ts.join("; ")}`] : [];
  });
  return `What the business has told us (background, never a claim about a product): ${parts.join(". ")}.`;
}

// ---- Your tools: the name and website at the top

export const NAME_MAX = 80;
/** The website fact starts with this, so a new address replaces the old one. */
export const SITE_PREFIX = "Website: ";

/** The business name from Your tools: one line, at most NAME_MAX characters. */
export function cleanName(raw: unknown): string | { problem: string } {
  const t = String(raw ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (!t) return { problem: "Give your business a name." };
  if (t.length > NAME_MAX) return { problem: `A business name is at most ${NAME_MAX} characters.` };
  return t;
}

/** The website from Your tools as a bare host and path (no scheme, no query), or null when left blank. Never fetched. */
export function cleanSite(raw: unknown): string | null | { problem: string } {
  const t = String(raw ?? "").trim();
  if (!t) return null;
  if (t.length > 200) return { problem: "That website address is too long." };
  const bare = t.replace(/^https?:\/\//i, "").replace(/[?#].*$/, "").replace(/\/+$/, "").toLowerCase();
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(\/[a-z0-9._~%/-]*)?$/.test(bare)) return { problem: "That doesn’t look like a website address, like your-store.com." };
  return bare;
}

// ---- The steps

/**
 * One step on screen at a time, in this order (decided 2026-12-06: the tools first, then the founder's own AI connected to
 * OPERATOR, so the brand book and the task list can build on them); the step is kept in the setup row, so a refresh or a sign-in's way back lands on it.
 */
export const STAGES = ["tools", "ai", "brand", "tasks", "first"] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_WORDS: Record<Stage, string> = { tools: "Your tools", ai: "Your AI", brand: "Your handbook", tasks: "Pick your tasks", first: "First run" };
export const isStage = (s: unknown): s is Stage => typeof s === "string" && (STAGES as readonly string[]).includes(s);
/** The stored step, or Your tools when it is missing, the old Welcome, or from the old interview (business, company). */
export const readStage = (raw: unknown): Stage => (isStage(raw) ? raw : "tools");
/** How far along the progress line is, in percent. */
export const stageProgress = (s: Stage): number => ({ tools: 10, ai: 30, brand: 50, tasks: 70, first: 90 })[s];
/** "3 of 5": where a step sits, for the brand book walk's top line while setup is open. */
export const stageOf = (s: Stage): string => `${STAGES.indexOf(s) + 1} of ${STAGES.length}`;
/** The step /start shows: First run once the picks are installed (wrapUp), and never before. */
export const shownStage = (s: Pick<SetupState, "stage" | "wrapUp">): Stage => (s.wrapUp ? "first" : s.stage === "first" ? "tasks" : s.stage);
/** Setup's Brand book step is open: the walk's Finish later and last keep go on to Pick your tasks. */
export const brandStepOpen = (s: Pick<SetupState, "done" | "stage">): boolean => !s.done && s.stage === "brand";

/** The tools the founder ticked on Your tools, known tiles only, each once, in tile order. */
export function readUses(raw: unknown): ToolTileId[] {
  if (!Array.isArray(raw)) return [];
  const want = new Set(raw.map((x) => String(x ?? "")));
  return TOOL_TILES.map((t) => t.id).filter((id) => want.has(id));
}

/** The store's numbers from the Shopify snapshot, counted in code: the hints beside tasks (they no longer pre-check, decided 2026-12-06). */
export interface StoreNumbers { orders: number; toShip: number | null; repeatPct: number }
const count = (n: unknown): number | null => (typeof n === "number" && Number.isFinite(n) && n >= 0 ? Math.round(n) : null);
export function readStore(raw: unknown): StoreNumbers | null {
  const r = (raw && typeof raw === "object" ? raw : null) as { orders?: unknown; toShip?: unknown; repeatPct?: unknown } | null;
  const orders = count(r?.orders), repeatPct = count(r?.repeatPct);
  if (orders === null || repeatPct === null || repeatPct > 100) return null;
  return { orders, toShip: count(r?.toShip), repeatPct };
}

/** A picked task and the agent it installed. */
export interface Picked { task: string; agent: string }
const AGENT_ID = /^[a-z][a-z0-9_]{1,59}$/;
const TASK_ID = /^[a-z0-9][a-z0-9-]{0,40}$/;
export function readPicked(raw: unknown): Picked[] {
  if (!Array.isArray(raw)) return [];
  const out: Picked[] = [];
  for (const p of raw) {
    const r = (p && typeof p === "object" ? p : {}) as { task?: unknown; agent?: unknown };
    if (typeof r.task === "string" && TASK_ID.test(r.task) && typeof r.agent === "string" && AGENT_ID.test(r.agent) && !out.some((x) => x.task === r.task)) out.push({ task: r.task, agent: r.agent });
  }
  return out;
}

/**
 * The setup row in policies (key "setup"). `picked`: the tasks installed and their agents. `offer`: setup installed
 * agents, so the Company page offers a first run; `firstJob`: which agent ran first and when. `wrapUp`: the picks are installed
 * and /start still shows First run until Go to your Company page. `uses`: the tools ticked on Your tools. `skipped` and `plans`: tools left for later, which the Company page's
 * follow-ups read.
 */
export interface SetupState {
  done: boolean; stage: Stage; skipped: CategoryId[]; plans: Plans; picked: Picked[]; store: StoreNumbers | null; uses: ToolTileId[];
  offer: boolean; firstJob: { agentId: string; at: string } | null; wrapUp: boolean;
}
export const NO_SETUP: SetupState = { done: false, stage: "tools", skipped: [], plans: {}, picked: [], store: null, uses: [], offer: false, firstJob: null, wrapUp: false };

export function readSetupState(raw: unknown): SetupState {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const fj = (r.firstJob && typeof r.firstJob === "object" ? r.firstJob : {}) as { agentId?: unknown; at?: unknown };
  const firstJob = typeof fj.agentId === "string" && AGENT_ID.test(fj.agentId) && typeof fj.at === "string" && !Number.isNaN(Date.parse(fj.at)) ? { agentId: fj.agentId, at: fj.at } : null;
  const done = r.done === true, offer = r.offer === true;
  return { done, stage: readStage(r.stage), skipped: readSkipped(r.skipped), plans: readPlans(r.plans), picked: readPicked(r.picked), store: readStore(r.store), uses: readUses(r.uses), offer, firstJob,
    // the old flow's Brand book step came after First run (stage "brand" with wrapUp): that business is past First run
    wrapUp: r.wrapUp === true && done && offer && r.stage !== "brand" };
}

/**
 * Whether a business goes to setup instead of the Company page: it hasn't finished setup, has no departments, and its only
 * agent (if any) is the Chief of Staff setup installed. A business with a crew never does.
 */
export function needsSetup(p: { done: boolean; departments: number; agentIds: readonly string[] }): boolean {
  if (p.done || p.departments > 0) return false;
  return p.agentIds.every((id) => id === SETUP_AGENT);
}

/** The template setup installs first, and the agent it brings: Avery in the company seat, for the morning summary. */
export const SETUP_TEMPLATE = "chief-of-staff";
export const SETUP_AGENT = "chief_of_staff";

/** How long after the first run starts it still counts as setup, for the free allowance, if the founder leaves First run early. */
export const FIRST_RUN_FREE_MS = 3600e3;

/** Whether runs still count as setup for the free allowance (ee/credits.ts): until Go to your Company page, or an hour after the first run started. */
export function freeSetupOpen(s: Pick<SetupState, "done" | "wrapUp" | "firstJob">, now: number): boolean {
  if (!s.done || s.wrapUp) return true;
  return !!s.firstJob && now - Date.parse(s.firstJob.at) < FIRST_RUN_FREE_MS;
}

/**
 * Why a run with the trigger "setup" may not start (core/runs.ts), or null. Two kinds: the snapshot's run under
 * the Chief of Staff before the business has departments, and the first run, only for the agent the founder
 * picked, once it is on duty and while First run is open. Every other run uses its own trigger.
 */
export function setupRunBlock(p: { agentId: string; enabled: boolean; departments: number; state: Pick<SetupState, "wrapUp" | "firstJob"> }): string | null {
  if (p.agentId === SETUP_AGENT && p.departments === 0) return null;
  if (p.state.wrapUp && p.state.firstJob?.agentId === p.agentId && p.enabled) return null;
  return "Setup runs are only the store snapshot and the first run the founder picked.";
}

/** Avery's last message of setup, written by code: the Company page's chat opens on it. */
export const SETUP_HANDOFF = "Setup is done and your first agents are in place. Each morning I send a summary of the day. Ask me what needs you, or tell me another chore to hand off.";
