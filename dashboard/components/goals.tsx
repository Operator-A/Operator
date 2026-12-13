// Goals (docs/company-mode.md, slice 2): a goal tile for Crew and the home page, and its status look.
// Plain markup, so both server pages and the client org chart can use it. Every number on it comes
// from code (core/measures.ts and core/goal-rules.ts).
import type { GoalStatus } from "@/core/goal-rules";
import type { Look } from "../status";

export const GOAL_LOOK: Record<GoalStatus, Look> = {
  on_track: { label: "On track", dot: "var(--mint)", bg: "var(--mint-soft)", fg: "var(--mint-ink)" },
  reached: { label: "Reached", dot: "var(--mint)", bg: "var(--mint-soft)", fg: "var(--mint-ink)" },
  done: { label: "Done", dot: "var(--mint)", bg: "var(--mint-soft)", fg: "var(--mint-ink)" },
  behind: { label: "Behind", dot: "var(--yel)", bg: "var(--yel-soft)", fg: "var(--yel-ink)" },
  missed: { label: "Missed", dot: "var(--red)", bg: "var(--red-soft)", fg: "var(--red-ink)" },
  unreadable: { label: "Couldn't read", dot: "var(--red)", bg: "var(--red-soft)", fg: "var(--red-ink)" },
  no_measure: { label: "No measure yet", dot: "var(--mut2)", bg: "var(--soft)", fg: "var(--ink2)" },
  paused: { label: "Paused", dot: "var(--mut)", bg: "var(--soft)", fg: "var(--ink2)" },
};
