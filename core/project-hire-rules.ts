// Projects from a number, slice 3 (docs/projects.md, decided 2026-12-11): the head may suggest one hire in its opening
// plan. Pure rules, no database and no network. Code builds the menu (built-in agent packs whose tools read a tool the
// business has connected, minus seats it already has); the head only picks one by its id and gives it a first name and a
// why. A suggestion hires no one: the owner's Add to plan files the normal hire card, and only an approver's tap on that
// card hires (off duty, like any hire). Steps for the hire wait on the board until that agent is on duty.
import { NEED_SERVER } from "@/core/builtin-number-rules";
import { MAX_HIRE_CAN, MAX_HIRE_TOOLS, NAME } from "@/core/proposal-rules";
import { PLAN_TOOL, cleanWhy } from "@/core/project-rules";

/** The suggest-a-hire tool's name. Offered only in an opening check-in, and only when the menu has an entry. */
export const HIRE_TOOL = "project_suggest_hire";
/** The stand-in agent id a step for the suggested hire carries in an opening plan, until Start puts the hire card's id on it. */
export const HIRE_WHO = "hire";
/** Caps in code. */
export const HIRE = { menu: 6, perPlan: 1, aboutChars: 160 } as const;

/** One line of the menu the head picks from: all of it worked out in code from a built-in pack. */
export interface HireOption {
  pack: string; packName: string; title: string; about: string;
  /** The connected tools' names it reads, like "Shopify, Klaviyo". */
  reads: string[];
  /** What the hire card proposes: only tools that read a connected tool, at most MAX_HIRE_TOOLS. */
  tools: string[]; can: string[]; brain: "quick" | "thinking"; job: string; eachRun: string; goodResult: string;
}

/** What hireMenu needs from a built-in agent pack (core/pack-rules.ts AgentPack). */
export interface MenuPack {
  id: string; name: string; about: string; seat: { title: string }; agent: { id?: string; model?: string }; suggests: readonly string[];
  spec: unknown;
}
/** A tool as the menu reads it (core/tools/types.ts ToolDef): `agents: "granted"` is an action an approver may give any agent. */
export interface MenuTool { kind: string; needs: readonly string[]; agents?: unknown }

const cut = (s: unknown, n: number) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);

/**
 * The menu: built-in agent packs (not one that names a fixed agent the gateway knows, like the bookkeeper) with at least one
 * read tool on a connected tool, and whose seat title the business doesn't already have. Ordered by how many connected
 * tools each reads, then by name; at most HIRE.menu.
 */
export function hireMenu(packs: readonly MenuPack[], tools: Readonly<Record<string, MenuTool>>, connected: ReadonlySet<string>, serverName: (id: string) => string, takenTitles: readonly string[]): HireOption[] {
  const taken = new Set(takenTitles.map((t) => t.trim().toLowerCase()));
  const out: HireOption[] = [];
  for (const p of packs) {
    if (p.agent.id) continue;
    if (taken.has(p.seat.title.trim().toLowerCase())) continue;
    const spec = (p.spec && typeof p.spec === "object" ? p.spec : {}) as { tools?: unknown; mandate?: unknown; directive?: unknown; goodResult?: unknown; model?: unknown };
    const ids = Array.isArray(spec.tools) ? spec.tools.map(String) : [];
    const servers: string[] = [];
    const usable = ids.filter((id) => {
      const t = tools[id];
      if (!t || (t.kind !== "read" && t.kind !== "calculate")) return false;
      const on = t.needs.map((n) => NEED_SERVER[n]);
      if (on.some((s) => !s || !connected.has(s))) return false;
      for (const s of on) if (!servers.includes(s)) servers.push(s);
      return true;
    });
    if (!servers.length) continue;
    const job = cut(spec.mandate, 200), eachRun = cut(spec.directive, 1500), goodResult = cut(spec.goodResult, 400);
    if (job.length < 10 || eachRun.length < 20 || goodResult.length < 10) continue;
    const model = String(spec.model ?? p.agent.model ?? "");
    out.push({
      pack: p.id, packName: cut(p.name, 60), title: cut(p.seat.title, 60), about: cut(p.about, HIRE.aboutChars), reads: servers.map(serverName),
      tools: usable.slice(0, MAX_HIRE_TOOLS), can: p.suggests.filter((a) => tools[a]?.kind === "action" && tools[a]?.agents === "granted").slice(0, MAX_HIRE_CAN),
      brain: /sonnet|opus/.test(model) ? "thinking" : "quick", job, eachRun, goodResult,
    });
  }
  return out.sort((a, b) => b.reads.length - a.reads.length || a.title.localeCompare(b.title)).slice(0, HIRE.menu);
}

export interface Suggestion { pack: string; name: string; why: string }

/** Checks the head's pick: one from the menu, a first name nobody on the team has, and a why. */
export function checkSuggestion(input: { pack?: unknown; name?: unknown; why?: unknown }, menu: readonly HireOption[], team: readonly { name: string }[]): { ok: Suggestion } | { problem: string } {
  const pack = cut(input.pack, 60);
  if (!menu.some((m) => m.pack === pack)) return { problem: menu.length ? `pack must be one of: ${menu.map((m) => m.pack).join(", ")}` : "there is no one to suggest" };
  const name = cut(input.name, 30);
  if (!NAME.test(name)) return { problem: "name must be a short first name, starting with a capital" };
  if (team.some((t) => t.name.trim().toLowerCase() === name.toLowerCase())) return { problem: `${name} is already on the team: pick another first name` };
  const why = cleanWhy(input.why) ?? "";
  if (why.length < 10) return { problem: "say why in one short line" };
  return { ok: { pack, name, why } };
}

/** The hire card's input (core/proposal-rules.ts planProposal, kind hire), built in code from the menu line. */
export const hireInput = (o: HireOption, s: Suggestion) => ({
  kind: "hire", name: s.name, seat: o.title, job: o.job, each_run: o.eachRun, good_result: o.goodResult, tools: o.tools, brain: o.brain, can: o.can,
  why: `Suggested by the project’s head for its plan: ${s.why}`.slice(0, 600),
});

/** A suggestion as it is kept on the opening plan, with the hire card's id once the owner added it. */
export interface KeptHire extends Suggestion { proposalId: string | null }
export function readHire(raw: unknown): KeptHire | null {
  const o = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
  if (!o || typeof o.pack !== "string" || typeof o.name !== "string" || !NAME.test(o.name)) return null;
  return { pack: o.pack, name: o.name, why: cleanWhy(o.why) ?? "", proposalId: typeof o.proposalId === "string" ? o.proposalId : null };
}

/** Why a step for a hire waits, from its hire card now. Null once the hire is made (the step then belongs to the new agent). */
export function hireWait(card: { state: string; name: string } | null): string | null {
  if (!card) return "Its hire card isn’t there any more. Drop this step, or add it again for someone on the team.";
  if (card.state === "pending") return `Waits for ${card.name}: approve the hire card, try ${card.name}, then put it on duty.`;
  if (card.state === "accepted" || card.state === "built") return null;
  return `${card.name}’s hire was turned down. Drop this step, or add it again for someone on the team.`;
}

/** The menu as the head reads it, as data. */
export const menuSection = (menu: readonly HireOption[]) =>
  `Agents you may suggest hiring (data, built by code from OPERATOR's packs and the business's connected tools):\n<tool_data tool="project_hire_menu" trusted="yes">\n${JSON.stringify(menu.map((m) => ({ pack: m.pack, seat: m.title, about: m.about, reads: m.reads.join(", ") })))
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}\n</tool_data>`;

/** What the opening prompt says about the hire tool, when it is offered. */
export const hireAsk = () =>
  `Only if nobody on your team can do a step the number needs, suggest one hire with ${HIRE_TOOL}: a pack from the menu below, a first name for it, and why. Then give it that step with ${PLAN_TOOL} by that first name. A suggestion hires no one: the owner decides on a hire card, and its steps wait until it is on duty. At most ${HIRE.perPlan}.`;

/** The dashed card's line: the head's why, then what adding it means for the plan's steps (numbered from 1). */
export function hireNote(why: string, steps: readonly number[]): string {
  const list = steps.length > 1 ? `${steps.slice(0, -1).join(", ")} and ${steps[steps.length - 1]}` : String(steps[0] ?? "");
  const lead = why ? `${why.replace(/[.\s]+$/, "")}. ` : "";
  return `${lead}Hiring opens its own hire card${!steps.length ? "." : `; step${steps.length > 1 ? "s" : ""} ${list} wait${steps.length > 1 ? "" : "s"} until it’s on duty.`}`;
}
