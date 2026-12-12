import "server-only";
// Runs an agent on the shared engine outside the builder: on a schedule, in a chain, or by hand
// through /api/agents/<id> (agents/registry.ts). Every agent runs this way since builder flow
// slice 6 retired the agents' own code.
//
// - Only an approved playbook runs this way. Explore runs stay by hand, from the builder screen.
// - A real run delivers: its reports go out and its proposals become approval cards.
// - A dry run makes the playbook's tool calls in code and stops there: no model, nothing written.
import { loadSpec } from "@/core/agent-spec";
import { activePlaybook, afterRun, listPlaybooks } from "@/core/playbook";
import { runExplore } from "@/core/runner";
import { DESK_TOOL_IDS } from "@/core/desk-rules";
import { TOOLS } from "@/core/tools/catalog";
import { workedFor } from "@/core/brain-tools";
import { callTool } from "@/core/tools/call";
import { checkInput, paramsOf, type ToolCtx, type ToolDef } from "@/core/tools/types";
import { askUse, openQuestions } from "@/core/questions";
import { askOwnerTool, withdrawTool } from "@/core/question-tool";
import { askRules } from "@/core/question-rules";
import type { MemoryLoad } from "@/core/memory";
import type { RunResult } from "@/core/runs";
import type { Handoff } from "@/core/chain";
import { fireLinked, runsOn } from "@/core/claude-agents";
import { chainPayload, type ChainCtx } from "@/core/job-rules";
import { beginLong, runLengthOf, saveHop, stopAsked, type Hop } from "@/core/long-run";
import { limitsOf, mayRunLong, runLimits, type Limits } from "@/core/long-run-rules";
import { db } from "@/core/db";
import { LESSON_RULE } from "@/core/learning-rules";
import { skillsForRun } from "@/core/skills";
import { skillListBlock } from "@/core/skill-rules";
import { skillReadTool } from "@/core/skill-tool";
import type { LongOpts } from "@/core/runner";

/** The active spec and approved playbook, or why the agent can't run on the runner. */
async function ready(agentId: string) {
  const spec = await loadSpec(agentId);
  if (!spec) return { problem: "it has no saved spec" } as const;
  if (spec.problems.length) return { problem: `its spec asks for something code doesn't offer: ${spec.problems.join("; ")}` } as const;
  const pb = activePlaybook(await listPlaybooks(agentId));
  if (!pb) return { problem: "it has no approved playbook yet (explore runs are by hand, from the builder screen)" } as const;
  return { spec: spec.spec, version: spec.version, playbook: pb } as const;
}

/** A free dry run: the playbook's tool calls, made in code. No model, nothing written. */
/**
 * Runs each playbook step's read for real and writes nothing. `failed` counts the steps that
 * didn't work: going live needs it to be 0 (the status stays "ok" because the dry run itself ran).
 */
export async function dryRunPlaybook(agentId: string): Promise<RunResult & { lines: string[]; failed: number; steps: number }> {
  const r = await ready(agentId);
  if ("problem" in r) return { status: "skipped", summary: `Not ready for the runner: ${r.problem}.`, lines: [], failed: 0, steps: 0 };
  const ctx: ToolCtx = { agentId, notionPages: r.spec.notionPages, outputSources: r.spec.readsFrom, reportPage: r.spec.reportPage };
  const lines: string[] = [];
  const numbers: Record<string, number> = {};
  for (const s of r.playbook.steps) {
    const t = TOOLS[s.tool];
    if (!t?.run || !r.spec.tools.includes(s.tool)) { lines.push(`FAILED ${s.tool}: not a tool this spec grants`); continue; }
    const checked = checkInput(paramsOf(t, ctx), s.input);
    if ("problem" in checked) { lines.push(`FAILED ${t.label}: ${checked.problem}`); continue; }
    try {
      const out = await callTool(t.id, checked.input, ctx);
      Object.assign(numbers, out.numbers ?? {});
      const nums = Object.entries(out.numbers ?? {}).slice(0, 6).map(([k, v]) => `${k.replace(/_/g, " ")} ${v}`).join(", ");
      lines.push(`OK ${t.label}${nums ? `: ${nums}` : ""}`);
    } catch (e) { lines.push(`FAILED ${t.label}: ${(e instanceof Error ? e.message : String(e)).slice(0, 160)}`); }
  }
  const reports = r.spec.tools.map((id) => TOOLS[id]).filter((t) => t?.kind === "report").map((t) => t!.label);
  const bad = lines.filter((l) => l.startsWith("FAILED")).length;
  return {
    status: "ok",
    summary: `[dry run, nothing sent] Spec v${r.version}, playbook v${r.playbook.version}: ${r.playbook.steps.length - bad} of ${r.playbook.steps.length} steps worked. A real run then has ${r.spec.model} write the result${reports.length ? ` and delivers: ${reports.join("; ")}` : ""}.`,
    metrics: numbers, lines, failed: bad, steps: r.playbook.steps.length,
  };
}

/** One run on the runner, following the approved playbook, delivering what it produces. Call inside withRun. */
/**
 * A long run's wiring (docs/desk.md, "Long runs"): only a real run of the agent doing its job (on a schedule, by hand or in
 * a chain) whose run length is Long, or the next hop of one. Null for every other run, which keeps the spec's limits.
 */
async function longOf(agentId: string, spec: { maxSteps: number; maxCostUsd: number }, opts: { runId?: string; resume?: Hop | null; chain?: ChainCtx | null; origin?: string }): Promise<LongOpts | null> {
  const runId = opts.runId;
  if (!runId) return null;
  let limits: Limits, runStart: number, hops = 0;
  if (opts.resume) {
    const l = limitsOf(opts.resume.state.lim);
    if (!l) return null;
    limits = { ...l, long: true }; runStart = Date.parse(opts.resume.startedAt); hops = opts.resume.hops;
  } else {
    const rl = await runLengthOf(agentId);
    if (rl.length !== "long") return null;
    const { data } = await db().from("agent_runs").select("trigger, started_at").eq("id", runId).maybeSingle();
    if (!data || !mayRunLong(String(data.trigger))) return null;
    limits = runLimits(spec, rl); runStart = Date.parse(String(data.started_at));
  }
  return {
    limits, runStart, hops, resume: opts.resume?.state ?? null,
    begin: () => beginLong(runId, { maxSteps: limits.maxSteps, maxCostUsd: limits.maxCostUsd, maxMs: limits.maxMs }),
    stopAsked: () => stopAsked(runId),
    hop: (state, t) => saveHop({ runId, agentId, hops, state, ...t, chain: opts.chain ? chainPayload(opts.chain) : null, origin: opts.origin }),
  };
}

/** The question tools for one run (docs/inbox.md, inbox slice 2), or null when Ask you questions is Off or not set up. */
export async function askTools(agentId: string): Promise<{ tools: Record<string, ToolDef>; rules: string } | null> {
  const [use, open] = await Promise.all([askUse(agentId).catch(() => null), openQuestions(agentId)]);
  if (use !== "allow") return null;
  // withdraws are delivered first, so a run that withdraws one and asks a new one has room for it; both always come
  // together, so the tool list stays the same across a long run's hops
  const withdraw = withdrawTool(open), ask = askOwnerTool(open);
  return { tools: { [withdraw.id]: withdraw, [ask.id]: ask }, rules: askRules(open) };
}

export async function runBuilt(agentId: string, opts: { runId?: string; dryRun?: boolean; memory?: MemoryLoad | null; handoff?: Handoff | null; chain?: ChainCtx | null; resume?: Hop | null; origin?: string; answer?: { from: string; note: string } | null; askable?: boolean }): Promise<RunResult> {
  // a linked agent runs in the owner's Claude routine (docs/live-events.md, slice 2): fire it instead of the runner
  if ((await runsOn(agentId)).on === "claude") {
    if (opts.dryRun) return { status: "skipped", summary: "It runs in Claude, so there is nothing to dry run here." };
    return fireLinked(agentId, opts.runId, opts.handoff, undefined, opts.chain, opts.memory?.evidence ?? []);
  }
  if (opts.dryRun) { const d = await dryRunPlaybook(agentId); return { status: d.status, summary: `${d.summary} ${d.lines.join(" · ")}`, metrics: d.metrics }; }
  const r = await ready(agentId);
  if ("problem" in r) return { status: "skipped", summary: `Not run on the runner: ${r.problem}.` };
  // the follow-up run after a question (docs/inbox.md, inbox slice 2) starts from the answer, written by code
  const h = opts.answer ? { from: opts.answer.from, summary: opts.answer.note, metrics: {}, kind: "answer" as const }
    : opts.handoff ? { from: opts.handoff.from, summary: opts.handoff.summary ?? "", metrics: opts.handoff.metrics ?? {} } : null;
  // shared brain, slice 4b: what has worked for the action types it holds (cloud edition), never stops the run
  const holds = r.spec.tools.map((id) => TOOLS[id]).filter((t) => t?.kind === "action" && t.becomes).map((t) => t!.becomes!);
  // the desk's own tools (docs/desk.md, slice 2) come with the desk, for this run only, never saved on the spec.
  // Ask the owner (docs/inbox.md, inbox slice 2) comes with the desk too, for this run only, while its Can do row is Allow;
  // not in a follow-up that came from an expired default (askable false), so an agent can't keep starting itself.
  // A long run (docs/desk.md): its own limits, and its place saved between hops; a later hop keeps the desk the first one had.
  // Skills (docs/skills.md, skills library slice 1): the ones the owner switched on come with the desk, listed by title and
  // when to use them, with skill_read to open the steps; for this run only, never on the spec. A failed read loads none.
  const [worked, asking, long, skills] = await Promise.all([
    holds.length ? workedFor(holds).catch(() => null) : Promise.resolve(null),
    opts.memory && opts.askable !== false ? askTools(agentId) : Promise.resolve(null),
    longOf(agentId, r.spec.limits, opts),
    opts.memory ? skillsForRun(agentId).catch(() => []) : Promise.resolve([]),
  ]);
  const skillTool = skills.length ? skillReadTool(skills) : null;
  const extra: Record<string, ToolDef> = { ...(asking?.tools ?? {}), ...(skillTool ? { [skillTool.id]: skillTool } : {}) };
  const spec = opts.memory ? { ...r.spec, tools: [...new Set([...r.spec.tools, ...DESK_TOOL_IDS, ...Object.keys(extra)])] } : r.spec;
  const desk = !!opts.memory;
  // a run handed evidence may suggest one lesson from it (docs/learning.md, slice 2)
  const memoryBlock = [opts.memory?.block ?? "", skillListBlock(skills), asking?.rules ?? "", opts.memory?.evidence.length ? LESSON_RULE : ""].filter(Boolean).join("\n\n");
  const res = await runExplore(spec, { agentId, runId: opts.runId, memoryBlock, playbook: { version: r.playbook.version, steps: r.playbook.steps }, deliver: true, handoff: h, worked, desk, long, ...(Object.keys(extra).length ? { tools: { ...TOOLS, ...extra } } : {}) });
  // saved its place: the next hop picks up through withRun, and only the last one updates the playbook and the desk
  if (res.hopped) return { status: "ok", summary: res.summary, tokensIn: res.tokensIn, tokensOut: res.tokensOut, costUsd: res.costUsd, outside: res.outside, hopped: true };
  let note = "";
  try { note = ` ${await afterRun(agentId, opts.runId ?? null, res)}`; } catch (e) { note = ` (Playbook not updated: ${e instanceof Error ? e.message : String(e)})`; }
  return {
    // the spec version is a number on the run (shown as Playbook vN), no longer a tag in front of the summary (docs/run-briefs.md)
    status: res.status, summary: `${res.summary}${note}`.trim(),
    tokensIn: res.tokensIn, tokensOut: res.tokensOut, costUsd: res.costUsd, metrics: { ...res.metrics, spec_version: r.version },
    ...(res.brief ? { brief: res.brief } : {}),
    // the model read the memory block, so next-run notes count down
    readMemory: !!opts.memory && res.finished,
    // the desk (docs/desk.md): its notebook and where it left off, from a finished run only; withRun cleans and saves them
    ...(res.finished && res.notes ? { remember: res.notes } : {}),
    ...(res.finished && res.leftOff !== undefined ? { leftOff: res.leftOff } : {}),
    ...(res.finished && res.lesson !== undefined ? { lesson: res.lesson } : {}),
    ...(res.finished && res.skill !== undefined ? { skill: res.skill } : {}),
    outside: res.outside,
  };
}
