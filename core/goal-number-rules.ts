// Numbers from your own tools (docs/custom-servers.md, card 133). Every plain number in the reply of a turned-on custom
// tool is offered as a number: code calls the tool with its pins only (no model), finds the numbers in the reply
// (`findNumbers`) and keeps them on the server's row as `seen`. Settings' cost of goods picks one (goals, which used them
// first, were removed in jobs slice 2, decided 2026-12-13). Nobody marks a number by hand any more; a number marked before
// (decided 2026-12-07) keeps its key, label and shape. A number decides nothing an agent may do. Pure, so
// check:goal-numbers can test it.
import { createHash } from "node:crypto";
import type { CustomServer, CustomTool, ToolOn } from "./custom-mcp-rules";
import type { MeasureDef, MeasureShape, Unit } from "./goal-rules";

/** A number marked by hand before numbers were found in code (kept for its key, label and shape). `brief` is no longer read. */
export interface GoalNumber { field: string; label: string; unit: Unit; shape: Exclude<MeasureShape, "month">; brief?: true }

/** A field in the reply: up to three names joined by dots, like numbers.lowest_days_of_cover. */
export const FIELD = /^[A-Za-z_][A-Za-z0-9_]{0,63}(\.[A-Za-z_][A-Za-z0-9_]{0,63}){0,2}$/;
export const MAX_NUMBER = 1e9;
/** At most this many numbers are kept from one tool's reply. */
export const MAX_SEEN = 12;
/** Every own number's key starts with this, then a short hash. */
export const NUMBER_PREFIX = "n_";

/** One number found in a tool's reply, with its value when code last called the tool. */
export interface SeenNumber { field: string; value: number }
/** What code found in one tool's reply, and when. */
export interface SeenTool { at: string; numbers: SeenNumber[] }

/** The required inputs a tool has that the owner hasn't pinned. Code can only call it when there are none. */
export const unpinned = (t: CustomTool, on: ToolOn): string[] => t.inputs.filter((i) => i.required && !(i.name in on.pins)).map((i) => i.name);

/**
 * Every plain number in a reply, by field. A reply with a `numbers` object (the usual shape) gives only what is under
 * it; otherwise the top level is read. Objects are walked at most three names deep, lists are skipped, and a number
 * must be finite and under MAX_NUMBER. At most MAX_SEEN, in the reply's own order.
 */
export function findNumbers(data: unknown): SeenNumber[] {
  let v: unknown = data;
  if (typeof v === "string") { try { v = JSON.parse(v); } catch { return []; } }
  if (!v || typeof v !== "object" || Array.isArray(v)) return [];
  const top = v as Record<string, unknown>;
  const nums = top.numbers;
  const [root, prefix] = nums && typeof nums === "object" && !Array.isArray(nums) ? [nums as Record<string, unknown>, ["numbers"]] : [top, [] as string[]];
  const out: SeenNumber[] = [];
  const walk = (o: Record<string, unknown>, path: string[]) => {
    for (const k of Object.keys(o)) {
      if (out.length >= MAX_SEEN) return;
      const p = [...path, k], field = p.join("."), x = o[k];
      if (!FIELD.test(field)) continue;
      if (typeof x === "number") { if (Number.isFinite(x) && Math.abs(x) <= MAX_NUMBER) out.push({ field, value: x }); }
      else if (x && typeof x === "object" && !Array.isArray(x) && p.length < 3) walk(x as Record<string, unknown>, p);
    }
  };
  walk(root, prefix);
  return out;
}

/** Reads a saved `seen` column: anything that isn't a tool's list of plain numbers is dropped. */
export function readSeen(raw: unknown): Record<string, SeenTool> {
  const out: Record<string, SeenTool> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [tool, t] of Object.entries(raw as Record<string, unknown>)) {
    const o = t as { at?: unknown; numbers?: unknown } | null;
    if (!o || typeof o.at !== "string" || !Array.isArray(o.numbers)) continue;
    const numbers = (o.numbers as { field?: unknown; value?: unknown }[]).filter((n) => typeof n?.field === "string" && FIELD.test(n.field) && typeof n.value === "number" && Number.isFinite(n.value) && Math.abs(n.value) <= MAX_NUMBER)
      .slice(0, MAX_SEEN).map((n) => ({ field: n.field as string, value: n.value as number }));
    out[tool] = { at: o.at.slice(0, 40), numbers };
  }
  return out;
}

const WORDS: Record<string, string> = { usd: "($)", lb: "(lb)", kg: "(kg)", oz: "(oz)", pct: "(%)", qty: "", num: "", count: "" };
/** A name for a field, made in code: numbers.green_on_hand_lb is "Green on hand (lb)". Never longer than 60 characters. */
export function labelOfField(field: string): string {
  const last = field.split(".").pop() ?? field;
  const parts = last.split("_").filter(Boolean);
  const words = parts.map((w) => (w.toLowerCase() in WORDS ? WORDS[w.toLowerCase()] : w.toLowerCase())).filter(Boolean);
  const s = words.join(" ").replace(/\s+\(/g, " (").trim() || last;
  return (s.charAt(0).toUpperCase() + s.slice(1)).slice(0, 60);
}
/** What a field counts, from its name: _usd is dollars, days and months by name, anything else a count. */
export function unitOfField(field: string): Unit {
  const parts = (field.split(".").pop() ?? "").toLowerCase().split("_");
  if (parts.includes("usd")) return "usd";
  if (parts.includes("days")) return "days";
  if (parts.includes("months")) return "months";
  return "count";
}

/** The measure key for a server's tool and field: stable when the owner renames the tool or the number. */
export function numberKey(serverId: string, tool: string, field: string): string {
  return NUMBER_PREFIX + createHash("sha256").update(`${serverId}\n${tool}\n${field}`).digest("hex").slice(0, 12);
}

/** The number at a field of a tool's reply, or why there isn't one. Only a plain finite number counts. */
export function numberFrom(data: unknown, field: string): { value: number } | { error: string } {
  if (!FIELD.test(field)) return { error: "the field isn't a plain field name" };
  let v: unknown = data;
  if (typeof v === "string") { try { v = JSON.parse(v); } catch { return { error: "the reply isn't JSON" }; } }
  for (const part of field.split(".")) {
    if (!v || typeof v !== "object" || Array.isArray(v) || !Object.prototype.hasOwnProperty.call(v, part)) return { error: `the reply has no ${field}` };
    v = (v as Record<string, unknown>)[part];
  }
  if (typeof v !== "number" || !Number.isFinite(v)) return { error: `${field} isn't a number` };
  if (Math.abs(v) > MAX_NUMBER) return { error: `${field} is too big to be right` };
  return { value: v };
}

/** One own number, with where it comes from and, when code has called the tool, its last value. */
export interface NumberSource {
  key: string; serverId: string; server: string; tool: string; toolLabel: string; number: GoalNumber; value?: number; at?: string;
}

/** The parts of a server the sources need: its turned-on tools and what code found in their replies. */
type ServerLite = Pick<CustomServer, "id" | "name" | "toolsOn"> & { seen?: Record<string, SeenTool> };

/**
 * Every own number on the business's servers: each number found in a turned-on tool's reply, plus any number marked
 * by hand before (its label and shape win). One per server, tool and field.
 */
export function numberSources(servers: readonly ServerLite[]): NumberSource[] {
  const out = new Map<string, NumberSource>();
  for (const c of servers) for (const [tool, on] of Object.entries(c.toolsOn)) {
    const seen = c.seen?.[tool];
    const base = { serverId: c.id, server: c.name, tool, toolLabel: on.label };
    if (on.number) {
      const v = seen?.numbers.find((n) => n.field === on.number!.field);
      const key = numberKey(c.id, tool, on.number.field);
      out.set(key, { key, ...base, number: { field: on.number.field, label: on.number.label, unit: on.number.unit, shape: on.number.shape }, ...(v ? { value: v.value, at: seen!.at } : {}) });
    }
    for (const n of seen?.numbers ?? []) {
      const key = numberKey(c.id, tool, n.field);
      if (out.has(key)) continue;
      out.set(key, { key, ...base, number: { field: n.field, label: labelOfField(n.field), unit: unitOfField(n.field), shape: "floor" }, value: n.value, at: seen!.at });
    }
  }
  return [...out.values()];
}

/** Own numbers as measures, for Settings' cost of goods picker. */
export function numberDefs(sources: readonly NumberSource[]): MeasureDef[] {
  return sources.map((s) => ({
    key: s.key, label: s.number.label, unit: s.number.unit, shape: s.number.shape, available: true, hint: "own", tool: s.toolLabel, server: s.server,
    how: `${s.number.field} in the reply of ${s.toolLabel} on ${s.server}, a server you added. Code calls it with its pinned inputs and reads that field; the server works out the number.`,
  }));
}
