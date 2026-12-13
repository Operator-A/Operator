import "server-only";
// Born teammates (docs/job-maps.md, jobs slice 3b, decided 2026-12-13). A teammate is a job step's own hidden doer (an agents
// row, shown = false) that the owner named after it came back clean TEAMMATE.streak runs in a row. Making one changes only
// its name and marks it (teammate_at, born_from): it keeps its tools, its one action, its Ask me / Allow, its record and its
// lessons, and it is granted nothing. The owner can then put it on a step in another job (saveJob copies the teammate's how
// over that step), edit how it works once for every job, or turn it back into a plain step. Rules in core/teammate-rules.ts.
import { db } from "@/core/db";
import { audit } from "@/core/audit";
import { activateSpecVersion, saveSpecVersion, type AgentSpec } from "@/core/agent-spec";
import { MODEL_LIST } from "@/integrations/models";
import { TOOLS } from "@/core/tools/catalog";
import { SENT_BACK, type ActionStep, type JobStep, type ModelStep } from "@/core/jobmap-rules";
import {
  TEAMMATE, initials, offers, readBorn, readName, recordOf, recordWords, streakOf, type BornFrom, type Record_, type StepOutcome,
} from "@/core/teammate-rules";

export const TEAMMATES_MISSING = "Teammates need the migration 20270304090000_teammates.sql applied first.";
const missing = (m: string) => (/teammate_at|born_from|offer_skip_at/.test(m) ? TEAMMATES_MISSING : m);
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

type DoerStep = (ModelStep | ActionStep) & { doer: string };
interface MapRow { id: string; title: string; version: number; steps: JobStep[] }

async function readyMaps(): Promise<MapRow[]> {
  const { data, error } = await db().from("job_maps").select("id, title, version, steps").eq("state", "ready").limit(200);
  if (error) throw new Error(error.message);
  return ((data ?? []) as MapRow[]).map((m) => ({ ...m, steps: m.steps ?? [] }));
}
const doerSteps = (m: MapRow) => m.steps.filter((s): s is DoerStep => (s.kind === "model" || s.kind === "action") && !!s.doer);

/** Each doer's finished step runs from real runs, newest first: one round for runs, one for steps, one for cards. */
export async function outcomesFor(doers: readonly string[]): Promise<Map<string, StepOutcome[]>> {
  const out = new Map<string, StepOutcome[]>(doers.map((d) => [d, []]));
  if (!doers.length) return out;
  const runs = await db().from("agent_runs").select("id, agent_id").in("agent_id", [...doers]).order("started_at", { ascending: false }).limit(TEAMMATE.window * Math.min(doers.length, 20) * 2);
  if (runs.error || !runs.data?.length) return out;
  const byRun = new Map(runs.data.map((r) => [String(r.id), String(r.agent_id)]));
  const steps = await db().from("job_map_steps").select("run_id, state, attempts, why, cost_usd, action_ids, agent_run_id, ended_at, started_at").in("agent_run_id", [...byRun.keys()]);
  if (steps.error || !steps.data?.length) return out;
  const runIds = [...new Set(steps.data.map((s) => String(s.run_id)))];
  const actionIds = steps.data.flatMap((s) => (s.action_ids as string[] | null) ?? []);
  const [jr, ap] = await Promise.all([
    db().from("job_map_runs").select("id, practice").in("id", runIds),
    actionIds.length ? db().from("approvals").select("action_id, status").in("action_id", actionIds) : Promise.resolve({ data: [], error: null }),
  ]);
  const practice = new Set((jr.data ?? []).filter((r) => r.practice).map((r) => String(r.id)));
  const edited = new Set(((ap.data ?? []) as { action_id: string; status: string }[]).filter((a) => a.status === "edited").map((a) => String(a.action_id)));
  for (const s of steps.data) {
    if (practice.has(String(s.run_id))) continue; // a practice run never counts
    const doer = byRun.get(String(s.agent_run_id));
    if (!doer) continue;
    out.get(doer)?.push({
      state: String(s.state), attempts: num(s.attempts), sentBack: typeof s.why === "string" && s.why.startsWith(SENT_BACK),
      edited: ((s.action_ids as string[] | null) ?? []).some((id) => edited.has(String(id))), costUsd: num(s.cost_usd), at: String(s.ended_at ?? s.started_at ?? ""),
    });
  }
  for (const list of out.values()) list.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  return out;
}

interface AgentFacts { id: string; name: string; model: string; teammate_at: string | null; born_from: unknown; offer_skip_at: string | null }
async function agentFacts(ids: readonly string[]): Promise<Map<string, AgentFacts>> {
  if (!ids.length) return new Map();
  const { data, error } = await db().from("agents").select("id, name, model, teammate_at, born_from, offer_skip_at").in("id", [...ids]);
  if (error) throw new Error(missing(error.message));
  return new Map(((data ?? []) as AgentFacts[]).map((a) => [a.id, a]));
}

export interface TeamOffer { doer: string; step: string; job: string; jobId: string; model: string; reads: string[]; action: string | null; streak: number; suggest: string }
export interface TeamCard { id: string; name: string; initials: string; what: string; model: string; action: string | null; jobs: number; record: Record_; words: string }
export interface Proving { doer: string; step: string; job: string; streak: number }
export interface TeamView { offers: TeamOffer[]; teammates: TeamCard[]; proving: Proving[] }

const modelLabel = (id: string) => MODEL_LIST.find((m) => m.id === id)?.label ?? id;
const toolLabel = (id: string) => TOOLS[id as keyof typeof TOOLS]?.label ?? id;

/** The Team page in one pass: offers, teammates and steps on their way, all worked out in code. */
export async function teamView(): Promise<TeamView | { missing: string }> {
  try {
    const maps = await readyMaps();
    const where = new Map<string, { step: DoerStep; job: MapRow }[]>();
    for (const m of maps) for (const s of doerSteps(m)) where.set(s.doer, [...(where.get(s.doer) ?? []), { step: s, job: m }]);
    const ids = [...where.keys()];
    const [facts, outcomes] = await Promise.all([agentFacts(ids), outcomesFor(ids)]);
    const view: TeamView = { offers: [], teammates: [], proving: [] };
    for (const id of ids) {
      const a = facts.get(id);
      if (!a) continue;
      const uses = where.get(id)!;
      const first = uses[0];
      const rows = outcomes.get(id) ?? [];
      if (a.teammate_at) {
        const record = recordOf(rows);
        view.teammates.push({ id, name: a.name, initials: initials(a.name), what: first.step.instructions.split(/[.\n]/)[0].slice(0, 90), model: modelLabel(first.step.model),
          action: first.step.kind === "action" ? toolLabel(first.step.action) : null, jobs: new Set(uses.map((u) => u.job.id)).size, record, words: recordWords(record) });
        continue;
      }
      const streak = streakOf(rows, a.offer_skip_at);
      if (offers({ teammate: false, streak })) {
        view.offers.push({ doer: id, step: first.step.title, job: first.job.title, jobId: first.job.id, model: modelLabel(first.step.model), reads: first.step.tools.map(toolLabel),
          action: first.step.kind === "action" ? toolLabel(first.step.action) : null, streak, suggest: suggestName(first.step) });
      } else view.proving.push({ doer: id, step: first.step.title, job: first.job.title, streak });
    }
    view.teammates.sort((a, b) => a.name.localeCompare(b.name));
    view.proving.sort((a, b) => b.streak - a.streak);
    return view;
  } catch (e) {
    return { missing: missing(e instanceof Error ? e.message : String(e)) };
  }
}

/** A starting name the owner can change: the step's title, short. */
const suggestName = (s: DoerStep) => s.title.slice(0, TEAMMATE.nameMax);

/** How many offers wait (the menu's Team count). Never throws. */
export async function offerCount(): Promise<number> {
  const v = await teamView().catch(() => null);
  return v && !("missing" in v) ? v.offers.length : 0;
}

/** The owner's tap: names a doer whose step came back clean TEAMMATE.streak runs in a row. Checked again now, in code. */
export async function makeTeammate(doer: string, rawName: unknown, me: { email: string }): Promise<{ ok: boolean; text: string }> {
  const name = readName(rawName);
  if (typeof name !== "string") return { ok: false, text: name.problem };
  const maps = await readyMaps();
  const use = maps.flatMap((m) => doerSteps(m).filter((s) => s.doer === doer).map((s) => ({ s, m })))[0];
  if (!use) return { ok: false, text: "That step isn't in a job any more." };
  const [facts, outcomes] = await Promise.all([agentFacts([doer]), outcomesFor([doer])]);
  const a = facts.get(doer);
  if (!a) return { ok: false, text: "That step isn't in a job any more." };
  if (a.teammate_at) return { ok: false, text: `It is already a teammate: ${a.name}.` };
  const streak = streakOf(outcomes.get(doer) ?? [], a.offer_skip_at);
  if (!offers({ teammate: false, streak })) return { ok: false, text: `It needs ${TEAMMATE.streak} clean runs in a row first (${streak} so far).` };
  const all = await db().from("agents").select("id, name").not("teammate_at", "is", null);
  if (all.error) return { ok: false, text: missing(all.error.message) };
  if ((all.data ?? []).length >= TEAMMATE.max) return { ok: false, text: `A business can have ${TEAMMATE.max} teammates.` };
  if ((all.data ?? []).some((x) => String(x.name).toLowerCase() === name.toLowerCase())) return { ok: false, text: `There's already a teammate called ${name}.` };
  const born: BornFrom = { job: use.m.id, key: use.s.key, title: use.s.title, jobTitle: use.m.title };
  const { error } = await db().from("agents").update({ name, teammate_at: new Date().toISOString(), born_from: born }).eq("id", doer).is("teammate_at", null);
  if (error) return { ok: false, text: missing(error.message) };
  // the step now says who does it: mark it in every job that has this doer
  await markSteps(doer, (s) => ({ ...s, teammate: doer }));
  await audit(me, "make_teammate", doer, { name, from: born });
  return { ok: true, text: `${name} is a teammate.` };
}

/** Not now: the count starts again from here. */
export async function skipOffer(doer: string, me: { email: string }): Promise<{ ok: boolean; text: string }> {
  const { error } = await db().from("agents").update({ offer_skip_at: new Date().toISOString() }).eq("id", doer).is("teammate_at", null);
  if (error) return { ok: false, text: missing(error.message) };
  await audit(me, "skip_teammate_offer", doer, {});
  return { ok: true, text: "Not now. OPERATOR asks again after 10 more clean runs." };
}

/** Rewrites one doer's steps in every ready job (a teammate's how, or its mark), each map a new version. */
async function markSteps(doer: string, fix: (s: DoerStep) => DoerStep): Promise<number> {
  const maps = await readyMaps();
  let n = 0;
  for (const m of maps) {
    if (!doerSteps(m).some((s) => s.doer === doer)) continue;
    const steps = m.steps.map((s) => ((s.kind === "model" || s.kind === "action") && s.doer === doer ? fix(s as DoerStep) : s));
    const { error } = await db().from("job_maps").update({ steps, version: m.version + 1, updated_at: new Date().toISOString() }).eq("id", m.id).eq("version", m.version);
    if (!error) n++;
  }
  return n;
}

export interface TeammateChoice { id: string; name: string; kind: "model" | "action"; model: string; instructions: string; tools: string[]; action: string | null; words: string }

/** The teammates the step editor offers under Who does it, each with its how as the teammate holds it now. */
export async function teammateChoices(): Promise<TeammateChoice[]> {
  const v = await teamView().catch(() => null);
  if (!v || "missing" in v || !v.teammates.length) return [];
  const specs = await activeSpecs(v.teammates.map((t) => t.id));
  return v.teammates.flatMap((t) => {
    const sp = specs.get(t.id);
    if (!sp) return [];
    const action = sp.tools.find((x) => TOOLS[x as keyof typeof TOOLS]?.kind === "action") ?? null;
    return [{ id: t.id, name: t.name, kind: action ? "action" as const : "model" as const, model: sp.model, instructions: sp.directive, tools: sp.tools.filter((x) => x !== action), action, words: t.words }];
  });
}

async function activeSpecs(ids: readonly string[]): Promise<Map<string, AgentSpec>> {
  if (!ids.length) return new Map();
  const { data } = await db().from("agent_defs").select("agent_id, spec").in("agent_id", [...ids]).eq("active", true);
  return new Map(((data ?? []) as { agent_id: string; spec: AgentSpec }[]).map((r) => [r.agent_id, r.spec]));
}

/**
 * For saveJob: the teammate a step names, checked to be a teammate in this business and of the step's kind, with its how.
 * The step takes the teammate's model, instructions, reads and action; only the job's own words (brief) are the step's.
 */
export async function resolveTeammates(steps: JobStep[]): Promise<{ steps: JobStep[]; problems: string[] }> {
  const ids = [...new Set(steps.flatMap((s) => ((s.kind === "model" || s.kind === "action") && s.teammate ? [s.teammate] : [])))];
  if (!ids.length) return { steps, problems: [] };
  const [facts, specs] = await Promise.all([agentFacts(ids), activeSpecs(ids)]);
  const problems: string[] = [];
  const out = steps.map((s, i) => {
    if ((s.kind !== "model" && s.kind !== "action") || !s.teammate) return s;
    const a = facts.get(s.teammate), sp = specs.get(s.teammate);
    if (!a?.teammate_at || !sp) { problems.push(`Step ${i + 1}: that teammate isn't here any more. Pick another.`); return s; }
    const action = sp.tools.find((x) => TOOLS[x as keyof typeof TOOLS]?.kind === "action") ?? null;
    if ((s.kind === "action") !== !!action) { problems.push(`Step ${i + 1}: ${a.name} ${action ? "sends or saves, so it goes on a tool step" : "only writes, so it goes on a model step"}.`); return s; }
    const reads = sp.tools.filter((x) => x !== action);
    return s.kind === "action"
      ? { ...s, model: sp.model, instructions: sp.directive, tools: reads, action: action!, doer: s.teammate }
      : { ...s, model: sp.model, instructions: sp.directive, tools: reads, doer: s.teammate };
  });
  return { steps: out, problems };
}

export interface TeammatePage {
  id: string; name: string; initials: string; born: BornFrom | null; bornAt: string; model: string; modelId: string; instructions: string; reads: string[]; action: string | null;
  checks: boolean; record: Record_; uses: { jobId: string; job: string; n: number; step: string }[]; lessons: { id: string; text: string; state: string }[];
}

/** One teammate's page in one round after its rows: how it works, record, lessons, the jobs it works in. */
export async function teammatePage(id: string): Promise<TeammatePage | null> {
  if (!/^s_[a-z0-9_]{1,58}$/.test(id)) return null;
  const facts = (await agentFacts([id])).get(id);
  if (!facts?.teammate_at) return null;
  const [maps, outcomes, specs, lessons] = await Promise.all([
    readyMaps(), outcomesFor([id]), activeSpecs([id]),
    db().from("agent_memory").select("id, text, state").eq("agent_id", id).eq("grp", "lesson").in("state", ["proposed", "kept"]).order("created_at", { ascending: false }).limit(20),
  ]);
  const sp = specs.get(id);
  const uses = maps.flatMap((m) => m.steps.flatMap((s, i) => ((s.kind === "model" || s.kind === "action") && s.doer === id ? [{ jobId: m.id, job: m.title, n: i + 1, step: s.title, s }] : [])));
  const action = sp?.tools.find((x) => TOOLS[x as keyof typeof TOOLS]?.kind === "action") ?? null;
  return {
    id, name: facts.name, initials: initials(facts.name), born: readBorn(facts.born_from), bornAt: facts.teammate_at, model: modelLabel(sp?.model ?? facts.model), modelId: sp?.model ?? facts.model,
    instructions: sp?.directive ?? "", reads: (sp?.tools ?? []).filter((x) => x !== action).map(toolLabel), action: action ? toolLabel(action) : null,
    checks: uses.some((u) => u.s.kind === "model" && u.s.check), record: recordOf(outcomes.get(id) ?? []),
    uses: uses.map(({ jobId, job, n, step }) => ({ jobId, job, n, step })),
    lessons: ((lessons.data ?? []) as { id: string; text: string; state: string }[]).map((l) => ({ id: String(l.id), text: String(l.text), state: String(l.state) })),
  };
}

/**
 * The owner's edit of how a teammate works: its name, instructions and model, once for every job it works in. Its reads and
 * its one action don't change here (only a save of a map grants), so nothing new is given.
 */
export async function editTeammate(id: string, raw: { name?: unknown; instructions?: unknown; model?: unknown }, me: { email: string }): Promise<{ ok: boolean; text: string }> {
  const facts = (await agentFacts([id])).get(id);
  if (!facts?.teammate_at) return { ok: false, text: "That teammate isn't here." };
  const name = readName(raw.name);
  if (typeof name !== "string") return { ok: false, text: name.problem };
  const instructions = typeof raw.instructions === "string" ? raw.instructions.replace(/\r/g, "").trim().slice(0, TEAMMATE.instructionsMax) : "";
  if (!instructions) return { ok: false, text: "Tell it what to do." };
  const model = typeof raw.model === "string" && MODEL_LIST.some((m) => m.id === raw.model) ? raw.model : null;
  if (!model) return { ok: false, text: "Pick a model from the list." };
  const sp = (await activeSpecs([id])).get(id);
  if (!sp) return { ok: false, text: "That teammate isn't here." };
  const dup = await db().from("agents").select("id, name").not("teammate_at", "is", null).neq("id", id);
  if ((dup.data ?? []).some((x) => String(x.name).toLowerCase() === name.toLowerCase())) return { ok: false, text: `There's already a teammate called ${name}.` };
  const spec: AgentSpec = { ...sp, name, directive: instructions, model };
  const v = await saveSpecVersion(id, spec, "Edited on its teammate page", me.email);
  await activateSpecVersion(id, v);
  await db().from("agents").update({ name, model }).eq("id", id);
  const jobs = await markSteps(id, (s) => ({ ...s, model, instructions }));
  await audit(me, "edit_teammate", id, { name, model, jobs });
  return { ok: true, text: jobs > 1 ? `Saved. It works this way in all ${jobs} jobs.` : "Saved." };
}

/** Back to a plain step: it stops being a teammate; every job keeps its step as it is now. */
export async function unTeammate(id: string, me: { email: string }): Promise<{ ok: boolean; text: string }> {
  const facts = (await agentFacts([id])).get(id);
  if (!facts?.teammate_at) return { ok: false, text: "That teammate isn't here." };
  const { error } = await db().from("agents").update({ teammate_at: null, offer_skip_at: new Date().toISOString() }).eq("id", id);
  if (error) return { ok: false, text: missing(error.message) };
  await markSteps(id, (s) => { const rest = { ...s } as DoerStep & { teammate?: string; brief?: string }; delete rest.teammate; delete rest.brief; return rest as DoerStep; });
  await audit(me, "un_teammate", id, { name: facts.name });
  return { ok: true, text: `${facts.name} is a plain step again.` };
}

/** Teammate names by doer id, for the job page's chips. Never throws. */
export async function teammateNames(ids: readonly string[]): Promise<Record<string, string>> {
  const f = await agentFacts(ids).catch(() => new Map<string, AgentFacts>());
  return Object.fromEntries([...f.values()].filter((a) => a.teammate_at).map((a) => [a.id, a.name]));
}
