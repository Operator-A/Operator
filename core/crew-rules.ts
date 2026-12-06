// Your crew so far (docs/setup.md, task-first onboarding slice 3): the words beside the task picker. Pure and free of
// server imports, so the picker (a client component) can use it; core/start-rules.ts builds the list it reads.

/** One row of the list. `needs`: the tools its first run can't go without that aren't connected, by name. */
export interface TaskRow {
  id: string; title: string; back: string; soon: boolean;
  /** The tools it needs that aren't connected, by name, and by tile id (tools-first onboarding slice 3). */
  needs: string[]; missing: string[];
  /** Every tool it needs, by name: "Shopify + Klaviyo" on the row. */
  uses: string[];
  hint: string | null; pre: boolean;
}
/** Why a task under More tasks waits, in words (tools-first onboarding slice 3). */
export const moreWhy = (r: { needs: readonly string[]; ticked: boolean }): string => `Needs ${r.needs.join(" and ")}${r.ticked ? ", which you ticked" : ""}`;

export interface TaskGroup { key: string; name: string; about: string; rows: TaskRow[] }

/** Your crew so far: how many agents in how many departments, and the line about tools the next step connects. */
export function crewSummary(picked: readonly string[], groups: readonly TaskGroup[]): { agents: number; depts: number; rows: { title: string; dept: string }[]; needsLine: string | null } {
  const rows = groups.flatMap((g) => g.rows.filter((r) => picked.includes(r.id)).map((r) => ({ r, dept: g.name })));
  const needs = [...new Set(rows.flatMap((x) => x.r.needs))];
  return {
    agents: rows.length, depts: new Set(rows.map((x) => x.dept)).size, rows: rows.map((x) => ({ title: x.r.title, dept: x.dept })),
    needsLine: needs.length ? `You’ll connect ${needs.join(" and ")} on the next step. Those agents wait until then.` : null,
  };
}

/** "1 agent", "3 agents". */
export const agentsWord = (n: number) => `${n} agent${n === 1 ? "" : "s"}`;
/** "in 1 department", "in 2 departments". */
export const deptsWord = (n: number) => `in ${n} department${n === 1 ? "" : "s"}`;
