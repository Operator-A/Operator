// Needs a tool (docs/needs.md, slice 1): when a run can't do its job because its agent doesn't hold a tool, the agent
// names the tool with `need_tool` instead of writing a paragraph about it. Pure: no database, so `npm run check:needs`
// tests it. The menu the agent may name from is built here, in code, from the catalog: a need is only ever a tool
// OPERATOR has (or `none`), so the owner's strip always offers something real. A need is a request, never a grant:
// only the owner's tap gives a tool (dashboard/actions.ts giveNeededTool), and it lands at Ask me.

export const NEED_TOOL = "need_tool";
/** Name `none` when nothing OPERATOR has can do it. */
export const NONE = "none";
export const NEED_CAPS = { perRun: 3, whyChars: 140 } as const;

/** A catalog tool as the menu needs it. `group` is its connection's group; `conn` the connection it lives under. */
export interface MenuTool { id: string; label: string; kind: string; group: string; codeOnly?: boolean }

/** Groups that are OPERATOR's own plumbing, not a tool an owner gives: never on the menu. */
const NOT_GIVEN = new Set(["desk", "agents"]);
const GIVABLE = new Set(["read", "calculate", "action"]);

/**
 * What the agent may name: every catalog tool an owner can give that this agent doesn't hold yet, by group, plus `none`.
 * Ask the owner is named only while it isn't offered to this run (its Can do row is Off).
 */
export function needMenu(catalog: readonly MenuTool[], held: readonly string[], askOffered: boolean): { ids: Set<string>; text: string } {
  const has = new Set(held);
  const tools = catalog.filter((t) => GIVABLE.has(t.kind) && !NOT_GIVEN.has(t.group) && !t.codeOnly && !has.has(t.id));
  const groups = new Map<string, string[]>();
  for (const t of tools) groups.set(t.group, [...(groups.get(t.group) ?? []), t.id]);
  const ids = new Set(tools.map((t) => t.id));
  ids.add(NONE);
  if (!askOffered) ids.add(ASK_NEED);
  const lines = [...groups].map(([g, list]) => `${g}: ${list.join(", ")}`);
  if (!askOffered) lines.push(`ask the owner a question: ${ASK_NEED}`);
  lines.push(`nothing here can do it: ${NONE}`);
  return { ids, text: lines.join("\n") };
}
/** Ask the owner, as a need (its Can do row, stored under this name in trust_levels). */
export const ASK_NEED = "ask_owner";

export interface Need { tool: string; why: string }

/** One need_tool call, checked: a tool from the menu, once, a short why, at most NEED_CAPS.perRun a run. */
export function checkNeed(input: Record<string, unknown>, menu: ReadonlySet<string>, held: readonly Record<string, unknown>[]): { row: Need } | { problem: string } {
  if (held.length >= NEED_CAPS.perRun) return { problem: `at most ${NEED_CAPS.perRun} needs a run` };
  const tool = String(input.tool ?? "").trim().toLowerCase();
  if (!menu.has(tool)) return { problem: "name a tool exactly as it is listed, or none" };
  if (held.some((h) => h.tool === tool)) return { problem: "you already named this one" };
  const why = cleanWhy(input.why);
  if (!why) return { problem: "say in a line what you would do with it" };
  return { row: { tool, why } };
}

/**
 * A run that wrote a menu tool's exact id in its result but never called need_tool (seen 2026-12-10: "I asked for
 * klaviyo_campaign_draft"): those ids, in the order written, at most NEED_CAPS.perRun. Only ids on the menu count, matched
 * whole; `none` and the Ask the owner id never do. Still only a request, shown to the owner.
 */
export function needsFromText(text: string, menu: ReadonlySet<string>): Need[] {
  const out: Need[] = [];
  for (const m of String(text ?? "").toLowerCase().matchAll(/[a-z][a-z0-9_]{2,59}/g)) {
    const id = m[0];
    if (id === NONE || id === ASK_NEED || !id.includes("_") || !menu.has(id) || out.some((n) => n.tool === id)) continue;
    out.push({ tool: id, why: "Named in its result as a tool it doesn't have." });
    if (out.length >= NEED_CAPS.perRun) break;
  }
  return out;
}

/** The why line: a model's words, one line, cut to NEED_CAPS.whyChars. */
export const cleanWhy = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, NEED_CAPS.whyChars);

/** Needs read back from a stored row (agent_runs.needs, project_tasks.needs): only well-formed ones, at most the cap. */
export function readNeeds(v: unknown): Need[] {
  if (!Array.isArray(v)) return [];
  const out: Need[] = [];
  for (const x of v) {
    const o = x as { tool?: unknown; why?: unknown } | null;
    const tool = typeof o?.tool === "string" ? o.tool.trim().toLowerCase() : "";
    if (!/^[a-z0-9_]{1,60}$/.test(tool) || out.some((n) => n.tool === tool)) continue;
    out.push({ tool, why: cleanWhy(o?.why) });
    if (out.length >= NEED_CAPS.perRun) break;
  }
  return out;
}

/** The rule that goes in a run's prompt, with the menu. */
export const needRule = (menuText: string) =>
  `Missing tools: if you can't finish because you don't have a tool, call ${NEED_TOOL}. Writing that you lack a tool in your result reaches no one; only ${NEED_TOOL} shows the owner a button to give it to you. Call ${NEED_TOOL} once per missing tool (at most ${NEED_CAPS.perRun}), naming it exactly from this list, with one line on what you would do with it, then finish with what you did get done. The owner can give it to you and run you again.\n${menuText}`;

/** What one need offers the owner on the strip. Worked out on the page from what is true now. */
export type NeedState = "give" | "connect" | "locked" | "has" | "none" | "cando";

/**
 * One need's state, from the tool's facts now: `none` (nothing can), `cando` (Ask you questions: its own row on Can do),
 * `has` (given since), `locked` (a rule in code keeps it for other agents), `connect` (its connection isn't set up) or `give`.
 */
export function needState(tool: string, f: { known: boolean; held: boolean; open: boolean; connected: boolean }): NeedState {
  if (tool === NONE || !f.known) return tool === ASK_NEED ? "cando" : "none";
  if (f.held) return "has";
  if (!f.open) return "locked";
  if (!f.connected) return "connect";
  return "give";
}

/** Run again is offered once nothing is left to give or connect (a need with no tool, or locked, keeps Do it myself). */
export const canRunAgain = (states: readonly NeedState[]) => states.length > 0 && states.every((s) => s === "has" || s === "cando");

/** A `back` link the connection page may show: only a project page of this app. */
export const safeBack = (v: unknown): string | null => {
  const s = typeof v === "string" ? v : "";
  return /^\/projects\/[0-9a-f-]{36}$/.test(s) ? s : null;
};
