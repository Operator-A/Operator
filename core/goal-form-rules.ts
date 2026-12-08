// The goal form (goals from connector numbers slice 2, docs/company-mode.md): the numbers a department's goal can
// track, grouped by connector, and what the form fills in and shows while the owner types. Pure and free of Node
// modules, so the form's client component and check:goal-form both use it. Every status here comes from `progress`
// in core/goal-rules.ts, the same code that reads a saved goal: the preview is the goal as it would read today.
import { fmt, goalShape, progress, shapesFor, type GoalStatus, type MeasureDef, type MeasureShape, type Unit } from "./goal-rules";

/** One number the form offers: a measure, today's value when code has one saved, and where it comes from. */
export interface FormMetric {
  key: string; label: string;
  /** The tool it comes from, or "Built in" for a core measure. */
  sub: string;
  unit: Unit;
  /** Its usual direction, and the ones a goal may pick. */
  shape: MeasureShape; shapes: MeasureShape[];
  /** Today's value, saved by code (a tool check or a goal's daily reading); null when none is saved yet. */
  value: number | null;
  /** Read by tools this department's agents are given. The rest show under "Show all connectors". */
  scoped: boolean;
}
export interface FormGroup {
  id: string; name: string;
  /** "a server you added", or "not used by Sales' agents" when nothing in it is. */
  note: string;
  /** A built-in server's id or a custom server's name and address, for its mark. */
  mark: { server: string } | { custom: string; url: string } | null;
  rows: FormMetric[];
}

/** What a goal form opens with: a new goal, a goal being edited, or a head's proposal filled in. */
export interface FormStart { measure: string | null; shape: MeasureShape | null; target: number | null; dueOn: string | null; title: string | null }

export const SHAPE_WORDS: Record<MeasureShape, string> = { floor: "Stay at or above", ceiling: "Stay at or below", total: "Reach by a date", month: "Reach by month end" };

/** The groups the form shows: only numbers this department's agents read, unless `all`. Empty groups are left out. */
export function visibleGroups(groups: readonly FormGroup[], all: boolean, deptName: string): FormGroup[] {
  return groups
    .map((g) => {
      const rows = all ? g.rows : g.rows.filter((r) => r.scoped);
      const note = rows.length && rows.every((r) => !r.scoped) ? `not used by ${possessive(deptName)} agents` : g.note;
      return { ...g, rows, note };
    })
    .filter((g) => g.rows.length);
}

export const possessive = (name: string) => (/s$/i.test(name) ? `${name}’` : `${name}’s`);

/** A number in its unit, as the form shows it. */
export const valueText = (m: Pick<FormMetric, "unit">, v: number) => fmt(v, m.unit);

/** The direction a pick starts with: the goal's own when the measure allows it, else the measure's usual one. */
export const startShape = (m: Pick<FormMetric, "shape" | "shapes">, want: MeasureShape | null): MeasureShape => (want && m.shapes.includes(want) ? want : m.shape);

/**
 * The target a pick starts with, from today's value: the value itself for a line to hold, a fifth more (at least one
 * more) to reach. Empty when there is no value yet, so the owner types one.
 */
export function startTarget(m: Pick<FormMetric, "unit" | "value">, shape: MeasureShape): number | null {
  if (m.value == null) return null;
  const round = (n: number) => (m.unit === "usd" ? Math.round(n) : m.unit === "months" ? Math.round(n * 10) / 10 : Math.round(n));
  if (shape === "floor" || shape === "ceiling") return Math.max(shape === "ceiling" ? 0 : 1, round(m.value));
  return Math.max(round(m.value) + 1, round(m.value * 1.2));
}

/** A name the form fills in from the pick, like “Always have at least 6 lots”. The owner may change it. */
export function titleFor(m: Pick<FormMetric, "label" | "unit">, shape: MeasureShape, target: number | null): string {
  const label = m.label.replace(/\s+this month$/i, "").toLowerCase();
  const t = target == null ? "" : fmt(target, m.unit);
  const month = shape === "month" ? " this month" : "";
  const text = m.unit === "count"
    ? `${{ floor: "Always have at least", ceiling: "Keep at most", total: "Reach", month: "Reach" }[shape]} ${t} ${label}${month}`
    : shape === "floor" || shape === "ceiling" ? `Keep ${label} at or ${shape === "floor" ? "above" : "below"} ${t}` : `Get ${label} to ${t}${month}`;
  return text.replace(/\s+/g, " ").trim().slice(0, 120);
}

/** "at least 6", "at most 15", "300 by Feb 20", "300 by month end": the goal side of a line. */
export function goalWords(unit: Unit, shape: MeasureShape, target: number, dueOn: string | null): string {
  const t = fmt(target, unit);
  if (shape === "floor") return `at least ${t}`;
  if (shape === "ceiling") return `at most ${t}`;
  if (shape === "month") return `${t} by month end`;
  return dueOn ? `${t} by ${new Date(`${dueOn}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}` : t;
}

export interface Preview { status: GoalStatus; word: string; good: boolean; pct: number; line: string }

/**
 * Where the goal would stand today, from today's value, worked out by `progress` like a saved goal. Null when there is
 * no value yet, no usable target, or a goal to reach by a date with no date yet. A total goal paces from today, so on
 * the first day it is on track.
 */
export function previewOf(m: FormMetric, shape: MeasureShape, target: number | null, dueOn: string | null, today: string): Preview | null {
  if (m.value == null || target == null || !Number.isFinite(target) || target < 0 || (target === 0 && shape !== "ceiling") || (shape === "total" && !dueOn)) return null;
  const def: MeasureDef = { key: m.key, label: m.label, how: "", unit: m.unit, shape: m.shape, available: true, hint: "" };
  const p = progress({ measure: m.key, target, start_value: m.value, due_on: dueOn, state: "active", paced_from: `${today}T12:00:00Z`, shape }, { value: m.value }, today, [def], "UTC");
  const words: Partial<Record<GoalStatus, string>> = { on_track: "On track", behind: "Behind", reached: "Reached", missed: "Missed" };
  const good = p.status !== "behind" && p.status !== "missed";
  return { status: p.status, word: words[p.status] ?? "On track", good, pct: Math.round(p.pct ?? 0), line: `Today ${valueText(m, m.value)} · goal ${goalWords(m.unit, goalShape({ shape }, m), target, dueOn)}` };
}

export { shapesFor };
