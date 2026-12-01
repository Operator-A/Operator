// Uploaded packs (docs/packs.md, packs slice 6, decided 2026-11-28): a pack file someone gave the owner, or one they
// exported, checked by the same code that checks the built-in packs (packProblems, crewProblems, agentPackProblems,
// which reads specs with readSpec and layouts with layoutProblems), plus what only an upload needs: no links in any
// text, one department to a department pack, and no id a built-in pack already uses, so a built-in can't be shadowed.
// What it says is worked out here in code; a model never reads or writes a pack. No database or network, so
// `npm run check:pack-upload` can feed it hostile files.
import { readSpec } from "@/core/agent-spec";
import { agentPackProblems, crewProblems } from "@/core/install-rules";
import { PACK_MAX_BYTES, mergePacks, packProblems, type AgentPack, type DepartmentPack, type Pack } from "@/core/pack-rules";
import { TOOLS } from "@/core/tools/catalog";
import { readLayout } from "@/core/widget-rules";

const s = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const TLD = "com|net|org|io|co|app|dev|shop|store|xyz|ai|us|uk|ca|biz|info|me";
const LINK = new RegExp(`\\bhttps?:\\/\\/|\\bwww\\.|\\b[a-z0-9-]+\\.(?:${TLD})\\b`, "i");
/** Every link or web address in a piece of text, for an export to list as words to replace. */
export const LINKS = new RegExp(`\\bhttps?:\\/\\/[^\\s"'<>()]+|\\bwww\\.[^\\s"'<>()]+|\\b[a-z0-9-]+(?:\\.[a-z0-9-]+)*\\.(?:${TLD})\\b[^\\s"'<>()]*`, "gi");

/** The text in a file, as JSON: refused over the size cap or when it isn't JSON. */
export function parsePackText(text: string): { raw: unknown } | { problem: string } {
  if (typeof text !== "string" || !text.trim()) return { problem: "Choose a pack file, or paste one." };
  if (new TextEncoder().encode(text).length > PACK_MAX_BYTES) return { problem: `A pack is at most ${PACK_MAX_BYTES / 1000} KB.` };
  try { return { raw: JSON.parse(text) }; } catch { return { problem: "That isn’t a pack file: it isn’t JSON." }; }
}

/** Every piece of text in a value, with where it is ("agents.0.role"), for the link check and the word scan. */
export function textsIn(x: unknown, at = ""): { at: string; text: string }[] {
  if (typeof x === "string") return [{ at, text: x }];
  if (Array.isArray(x)) return x.flatMap((v, i) => textsIn(v, at ? `${at}.${i}` : String(i)));
  if (x && typeof x === "object") return Object.entries(x).flatMap(([k, v]) => textsIn(v, at ? `${at}.${k}` : k));
  return [];
}

/** A spec problem in the words an uploader needs: a tool this OPERATOR doesn't have may be from a newer one. */
const friendly = (p: string) => (/is not on the tool list/.test(p) ? `${p}. It may need a newer OPERATOR` : p);

/** What an uploaded pack holds, in the sheet's ✓ lines. */
function summary(p: Pack): string[] {
  const head = `${p.kind === "department" ? "Department" : "Agent"} pack, version ${p.version}, by ${p.author}`;
  const known = "Every tool and widget it names is in this OPERATOR";
  if (p.kind === "agent") {
    const sug = p.suggests.map((t) => TOOLS[t]?.label ?? t);
    return [
      head,
      `1 agent for a ${p.seat.title} seat, ${p.starts ? "on a schedule that starts off" : "run by hand"}`,
      known,
      sug.length ? `Asks for no actions; suggests ${sug.length} (${sug.join(", ")}), which start${sug.length === 1 ? "s" : ""} off` : "Asks for no actions",
    ];
  }
  const holds = [s(p.agents.length, "agent")];
  const open = p.seats.filter((x) => x.holder === "open").length;
  if (open) holds.push(s(open, "open seat"));
  if (p.chains.length) holds.push(`${s(p.chains.length, "chain")} (start${p.chains.length === 1 ? "s" : ""} off)`);
  if (p.goals.length) holds.push(s(p.goals.length, "goal"));
  if (readLayout(p.departments[0]?.overview)) holds.push("an Overview layout");
  return [head, holds.join(", "), known, "Asks for no actions, and every agent starts off duty"];
}

/**
 * Everything wrong with an uploaded pack, or the pack and what it holds. `builtIn` is the built-in packs' ids. The
 * same checks run again on every read of a saved pack (core/org-packs.ts), so a check added later covers old uploads.
 */
const isFixed = (p: AgentPack) => p.agent && typeof p.agent === "object" && "id" in p.agent;

export function checkPack(raw: unknown, appVersion: string, builtIn: readonly string[]): { pack: Pack; holds: string[] } | { problems: string[] } {
  const shape = packProblems(raw, appVersion);
  if (shape.length) return { problems: shape };
  const p = raw as Pack;
  const out: string[] = [];
  if (builtIn.includes(p.id)) out.push(`Its id “${p.id}” is a built-in pack’s. Give yours another id`);
  if (p.kind === "agent" && isFixed(p as AgentPack)) out.push("Only a built-in pack names a fixed agent id. Take out the agent’s id");
  if (p.kind === "department") {
    if (p.departments.length !== 1) out.push("A department pack holds exactly one department");
    else out.push(...crewProblems(mergePacks([p as DepartmentPack])).map(friendly));
  } else out.push(...agentPackProblems(p as AgentPack).map(friendly));
  const links = textsIn(raw).filter((t) => LINK.test(t.text));
  if (links.length) out.push(`A pack holds no links or web addresses (found in ${links.slice(0, 3).map((t) => t.at).join(", ")}${links.length > 3 ? ` and ${links.length - 3} more` : ""})`);
  return out.length ? { problems: out } : { pack: p, holds: summary(p) };
}

/** One agent's instructions in full, for an uploaded pack's page: the author's words, labelled so. */
export interface Told { who: string; job: string; good: string; playbook: string[] }

const stepWords = (step: { tool: string; input: Record<string, unknown> }) => {
  const label = TOOLS[step.tool]?.label ?? step.tool;
  const input = Object.entries(step.input ?? {}).map(([k, v]) => `${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`).join(", ");
  return input ? `${label} (${input})` : label;
};

/** What each agent in a pack is told each run, what a good result is, and its playbook, as the file says. */
export function toldIn(p: Pack): Told[] {
  if (p.kind === "agent") {
    const { spec } = readSpec(p.spec, "pack");
    return [{ who: `${p.agent.name}, ${p.agent.role}`, job: spec.directive, good: spec.goodResult, playbook: p.playbook.map(stepWords) }];
  }
  return p.agents.map((a) => {
    const { spec } = readSpec(p.specs[a.id], a.id);
    return { who: `${a.name}, ${a.role}`, job: spec.directive, good: spec.goodResult, playbook: (p.playbooks[a.id] ?? []).map(stepWords) };
  });
}

/** Whether saving `next` over a saved pack with the same id is allowed: the same kind, and a higher version. */
export function replaceProblem(saved: { kind: string; version: number } | null, next: Pack): string | null {
  if (!saved) return null;
  if (saved.kind !== next.kind) return `You already have a ${saved.kind} pack with the id “${next.id}”. Give this one another id`;
  if (next.version <= saved.version) return `You already have “${next.id}” at version ${saved.version}. Raise the version to replace it`;
  return null;
}

/** "9 KB" for a pack's file. */
export const fileSize = (p: unknown) => `${Math.max(1, Math.round(JSON.stringify(p, null, 2).length / 1000))} KB`;
/** A pack's file name. */
export const fileName = (p: { id: string }) => `${p.id}.json`;
