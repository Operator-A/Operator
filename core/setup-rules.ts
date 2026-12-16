// First-run setup (docs/setup.md, task-first onboarding decided 2026-11-30, reordered around the tools a founder uses
// decided 2026-12-06; ends on Make your first job, decided 2026-12-13): Your tools, Your AI, Brand book, Your first job, then the
// job editor. The step and the ticked tools live in the setup row of policies. Pure, so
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
 * OPERATOR, so the brand book builds on them; decided 2026-12-13: setup ends on Your first job, which opens the job editor,
 * now that agents are gone; decided 2026-12-16: it starts with the business's own AI key, since OPERATOR has no AI of its own). The step is kept in the setup row, so a refresh or a sign-in's way back lands on it.
 */
export const STAGES = ["key", "tools", "ai", "brand", "job"] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_WORDS: Record<Stage, string> = { key: "Your AI key", tools: "Your tools", ai: "Your AI app", brand: "Your handbook", job: "Your first job" };
export const isStage = (s: unknown): s is Stage => typeof s === "string" && (STAGES as readonly string[]).includes(s);
/** The stored step, or Your AI key when it is missing or from the old interview; the old Pick your tasks and First run read as Your first job. */
export const readStage = (raw: unknown): Stage => (isStage(raw) ? raw : raw === "tasks" || raw === "first" ? "job" : "key");
/** How far along the progress line is, in percent. */
export const stageProgress = (s: Stage): number => ({ key: 10, tools: 30, ai: 50, brand: 70, job: 90 })[s];
/** "3 of 4": where a step sits, for the brand book walk's top line while setup is open. */
export const stageOf = (s: Stage): string => `${STAGES.indexOf(s) + 1} of ${STAGES.length}`;
/** Setup's Brand book step is open: the walk's Finish later and last keep go on to Your first job. */
export const brandStepOpen = (s: Pick<SetupState, "done" | "stage">): boolean => !s.done && s.stage === "brand";

/** The tools the founder ticked on Your tools, known tiles only, each once, in tile order. */
export function readUses(raw: unknown): ToolTileId[] {
  if (!Array.isArray(raw)) return [];
  const want = new Set(raw.map((x) => String(x ?? "")));
  return TOOL_TILES.map((t) => t.id).filter((id) => want.has(id));
}

/**
 * The setup row in policies (key "setup"). `uses`: the tools ticked on Your tools. `skipped` and `plans`: tools left for
 * later, which the shared brain reads. Older rows' picks, store counts and first run are ignored (decided 2026-12-13).
 */
export interface SetupState { done: boolean; stage: Stage; skipped: CategoryId[]; plans: Plans; uses: ToolTileId[] }
export const NO_SETUP: SetupState = { done: false, stage: "key", skipped: [], plans: {}, uses: [] };

export function readSetupState(raw: unknown): SetupState {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return { done: r.done === true, stage: readStage(r.stage), skipped: readSkipped(r.skipped), plans: readPlans(r.plans), uses: readUses(r.uses) };
}

/**
 * Whether a business goes to setup instead of Jobs: it hasn't finished setup, has no departments, and its only agents
 * (if any) are the Chief of Staff setup installed and job steps' hidden doers (`s_*`). A business with a crew never does.
 */
export function needsSetup(p: { done: boolean; departments: number; agentIds: readonly string[] }): boolean {
  if (p.done || p.departments > 0) return false;
  return p.agentIds.every((id) => id === SETUP_AGENT || id.startsWith("s_"));
}

/** The template setup installs first, and the agent it brings: Avery in the company seat, for the morning summary. */
export const SETUP_TEMPLATE = "chief-of-staff";
export const SETUP_AGENT = "chief_of_staff";

/**
 * Why a run with the trigger "setup" may not start (core/runs.ts), or null: only the store snapshot's run under the Chief
 * of Staff before the business has departments. Every other run uses its own trigger.
 */
export function setupRunBlock(p: { agentId: string; departments: number }): string | null {
  if (p.agentId === SETUP_AGENT && p.departments === 0) return null;
  return "Setup runs are only the store snapshot.";
}

