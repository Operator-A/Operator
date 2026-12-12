import "server-only";
// Skills library (docs/skills.md, skills library slice 1): what the Skills page, one skill's page and an agent's Skills tab
// show, worked out on the server from one read round (core/skills.ts) and the floor already read. Counts come from code
// (core/skill-rules.ts); the components only draw.
import type { Roster } from "@/dashboard/data";
import { md } from "@/dashboard/format";
import { CONNECTIONS, connOf } from "@/dashboard/connections";
import { TOOLS } from "@/core/tools/catalog";
import { deptOf } from "@/core/org-rules";
import { usableTools, readAgentSkills, readLibrary, readSkill, readWaiting, type Skill, type SuggestionRow } from "@/core/skills";
import { builtInSkills, communitySkills, type SkillCatalogState } from "@/core/skills-catalog";
import { mergedLine, readRef, skillFileFor, updateFor, type SkillFile } from "@/core/skill-catalog-rules";
import { OPERATOR_VERSION } from "@/core/version";
import { SKILL_CAPS, SOURCE_WORDS, agentLine, changedLines, diffLines, goodShare, missingUses, onForWords, stepLines, usesWords, type DiffLine, type SkillSource } from "@/core/skill-rules";


/** An agent as a chip: its name, first letter and one of six tints (moved here from the removed Projects page). */
export interface Who { id: string; name: string; init: string; tint: number }
const TINTS = 6;
const tintOf = (s: string) => [...s].reduce((t, c) => t + c.charCodeAt(0), 0) % TINTS;
export const whoOf = (f: { byId: Record<string, { name: string } | undefined> }, id: string): Who => {
  const name = f.byId[id]?.name ?? id;
  return { id, name, init: (name.trim()[0] ?? "?").toUpperCase(), tint: tintOf(id) };
};

export type SkillFloor = Pick<Roster, "byId" | "chart" | "now" | "grants"> & { tz: string };

export interface ToolChoice { id: string; label: string }
/** A tool's name as a person reads it: its connection, then what it reads, like "Shopify: Orders". */
export function toolLabel(id: string): string {
  const t = TOOLS[id];
  if (!t) return id;
  const conn = CONNECTIONS.find((c) => c.id === connOf(t))?.name;
  return conn && conn !== t.label ? `${conn}: ${t.label}` : t.label;
}
/** Every tool a skill may name under Uses, by name. */
export const toolChoices = (): ToolChoice[] => [...usableTools()].map((id) => ({ id, label: toolLabel(id) })).sort((a, b) => a.label.localeCompare(b.label));

export interface LibraryCard { id: string; title: string; when: string; src: SkillSource; srcWord: string; v: number; agents: Who[]; onWords: string; uses: string; next: number | null }
export interface SuggestionCard { id: string; kind: "new" | "change"; title: string; meta: string; preview: string; diff: DiffLine[]; keep: string; outside: boolean }
export interface LibraryView { missing: boolean; skills: LibraryCard[]; cap: number; waiting: SuggestionCard[] }

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
/** "Kit’s words · Dec 10", or "Your AI’s words" for draft_skill. */
const wordsOf = (r: SuggestionRow, names: Readonly<Record<string, string>>, tz: string) => `${r.agent_id ? `${names[r.agent_id] ?? r.agent_id}’s words` : "Your AI’s words"} · ${md(r.created_at, tz)}`;

/** The cards for waiting suggestions: a new skill's start, or a change's lines that differ from the live steps (worked out in code). */
export function suggestionCards(rows: readonly SuggestionRow[], skills: readonly Skill[], names: Readonly<Record<string, string>>, tz: string): SuggestionCard[] {
  return rows.flatMap((r): SuggestionCard[] => {
    if (!r.skill_id) {
      const who = r.agent_id ? names[r.agent_id] ?? r.agent_id : null;
      return [{ id: r.id, kind: "new", title: r.title, meta: wordsOf(r, names, tz), preview: cut(`${r.use_when} ${r.steps.replace(/\n+/g, " ")}`, 240), diff: [], keep: who ? `Keep, on for ${who}` : "Keep", outside: r.outside }];
    }
    const s = skills.find((k) => k.id === r.skill_id);
    if (!s) return [];
    const next = Math.max(s.live, r.base_version ?? 0) + 1;
    return [{ id: r.id, kind: "change", title: s.words.title, meta: `${wordsOf(r, names, tz)}${r.why ? ` · ${cut(r.why, 90)}` : ""}`, preview: "", diff: changedLines(diffLines(s.words.steps, r.steps)).slice(0, 8), keep: `Keep as v${next}`, outside: r.outside }];
  });
}

/** The Skills page: every skill with who has it on and its uses over 30 days. */
export async function libraryView(f: SkillFloor): Promise<LibraryView> {
  const [lib, waiting, comm] = await Promise.all([readLibrary(f.now), readWaiting(f.now).catch(() => [] as SuggestionRow[]), communitySkills()]);
  if (!lib) return { missing: true, skills: [], cap: SKILL_CAPS.library, waiting: [] };
  const files = { builtin: builtInSkills(), community: comm.skills.map((c) => c.file) };
  const skills = lib.skills.map((s): LibraryCard => {
    const on = lib.on.filter((r) => r.skill_id === s.id && r.enabled && f.byId[r.agent_id]).map((r) => whoOf(f, r.agent_id));
    const n = lib.uses[s.short] ?? 0;
    return { id: s.id, title: s.words.title, when: s.words.when, src: s.source, srcWord: SOURCE_WORDS[s.source], v: s.live, agents: on, onWords: onForWords(on.map((a) => a.name)), uses: n ? `${usesWords(n)} · 30 days` : usesWords(0), next: updateFor(s, files)?.version ?? null };
  });
  const names = Object.fromEntries(Object.keys(f.byId).map((id) => [id, whoOf(f, id).name]));
  return { missing: false, skills, cap: SKILL_CAPS.library, waiting: suggestionCards(waiting, lib.skills, names, f.tz) };
}

export interface SkillAgent extends Who { line: string; on: boolean }
export interface SkillVersionLine { n: number; what: string; who: string; live: boolean }
export interface SkillView {
  id: string; title: string; when: string; steps: string; shown: { ordered: boolean; lines: string[] }; src: SkillSource; srcWord: string; v: number; nextV: number; changed: string;
  uses: ToolChoice[]; gaps: { agent: string; agentId: string; tools: string[] }[];
  agents: SkillAgent[]; onCount: number; opened: number; good: { words: string; tone: "good" | "bad" | "none" };
  versions: SkillVersionLine[]; choices: ToolChoice[];
  /** Built-in or community: who wrote it ("OPERATOR" for built-in). */
  author: string | null;
  /** A newer built-in or community version, offered with what changed, never applied by itself (slice 3). */
  update: { v: number; author: string; diff: DiffLine[]; other: string[] } | null;
  /** Export: the skill as a skill file, to share by pull request. */
  file: { name: string; body: string };
}

/** Who made a version, as the page says it: the member who is looking is "You". */
const madeBy = (by: string, how: string, me: string) => (how === "howto" ? "From a Desk how-to" : by === me ? "You" : by.split("@")[0] || "Someone");

/** One skill's page. Null when it is gone; "missing" before the migration. */
export async function skillView(f: SkillFloor, id: string, me: string): Promise<SkillView | null | "missing"> {
  const [d, comm] = await Promise.all([readSkill(id, f.now), communitySkills()]);
  if (d === "missing" || !d) return d;
  const w = d.skill.words;
  const up = updateFor(d.skill, { builtin: builtInSkills(), community: comm.skills.map((c) => c.file) });
  const ref = readRef(d.skill.source_ref);
  const file = skillFileFor(w, { id: d.skill.source === "own" ? undefined : ref?.id, version: d.skill.source === "own" ? 1 : ref?.version, author: d.skill.source === "community" ? d.skill.author ?? undefined : undefined, appVersion: OPERATOR_VERSION });
  const ids = Object.keys(f.byId);
  const has = new Map(d.on.map((r) => [r.agent_id, r.enabled]));
  // agents with it on first, then everyone else, by name
  const agents = ids.map((aid): SkillAgent => {
    const who = whoOf(f, aid);
    const dept = f.chart ? deptOf(f.chart, aid)?.name ?? null : null;
    return { ...who, line: agentLine(f.byId[aid]?.role ?? "", dept), on: has.get(aid) === true };
  }).sort((a, b) => Number(b.on) - Number(a.on) || a.name.localeCompare(b.name));
  const gaps = agents.filter((a) => a.on).flatMap((a) => { const miss = missingUses(w.uses, f.grants[a.id] ?? []); return miss.length ? [{ agent: a.name, agentId: a.id, tools: miss.map(toolLabel) }] : []; });
  const g = goodShare(d.runs, d.rated);
  return {
    id, title: w.title, when: w.when, steps: w.steps, shown: stepLines(w.steps), src: d.skill.source, srcWord: SOURCE_WORDS[d.skill.source], v: d.skill.live,
    nextV: Math.max(0, ...d.versions.map((v) => v.version)) + 1, changed: md(d.skill.updated_at, f.tz),
    uses: w.uses.map((u) => ({ id: u, label: toolLabel(u) })), gaps, agents, onCount: agents.filter((a) => a.on).length, opened: d.uses,
    good: { words: g.words, tone: g.tone },
    versions: d.versions.map((v) => ({ n: v.version, what: v.note ?? (v.version === 1 ? "First version" : "Changed"), who: `${madeBy(v.made_by, v.how, me)} · ${md(v.created_at, f.tz)}`, live: v.version === d.skill.live })),
    choices: toolChoices(),
    author: d.skill.source === "builtin" ? "OPERATOR" : d.skill.author,
    update: up ? { v: up.version, author: up.author, diff: changedLines(diffLines(w.steps, up.steps)).slice(0, 10), other: otherChanges(w, up) } : null,
    file: { name: `${file.id}.json`, body: `${JSON.stringify(file, null, 2)}\n` },
  };
}

/** What else a newer version changes besides the steps. */
function otherChanges(w: { title: string; when: string; uses: string[] }, f: SkillFile): string[] {
  return [
    w.title !== f.title ? `Title: ${f.title}` : "",
    w.when !== f.when ? `When to use it: ${f.when}` : "",
    w.uses.join() !== f.uses.join() ? `Uses: ${f.uses.length ? f.uses.map(toolLabel).join(", ") : "none"}` : "",
  ].filter(Boolean);
}

// ---- Browse more (slice 3): built-in and community skills to add, each on for no one

export interface BrowseCard { id: string; title: string; when: string; v: number; by: string; line: string; have: boolean; steps: string }
export interface BrowseView { missing: boolean; built: BrowseCard[]; comm: BrowseCard[]; commState: SkillCatalogState; room: boolean }

/** Browse more: every built-in skill and every community skill that passed its checks, marked when the library has it. */
export async function browseView(now = Date.now()): Promise<BrowseView> {
  const [lib, comm] = await Promise.all([readLibrary(now), communitySkills()]);
  if (!lib) return { missing: true, built: [], comm: [], commState: comm.state, room: false };
  const held = (source: SkillSource, id: string) => lib.skills.some((s) => s.source === source && readRef(s.source_ref)?.id === id);
  const card = (f: SkillFile, source: SkillSource, line: string): BrowseCard => ({ id: f.id, title: f.title, when: f.when, v: f.version, by: source === "builtin" ? "OPERATOR" : f.author, line, have: held(source, f.id), steps: f.steps });
  return {
    missing: false,
    built: builtInSkills().map((f) => card(f, "builtin", "Ships with OPERATOR")),
    comm: comm.skills.map((c) => card(c.file, "community", mergedLine(c))),
    commState: comm.state,
    room: lib.skills.length < SKILL_CAPS.library,
  };
}

export interface AgentSkillLine { id: string; title: string; when: string; uses: string; on: boolean; gap: string | null }
export interface AgentSkillsView { missing: boolean; mine: AgentSkillLine[]; onCount: number; cap: number; lib: { id: string; title: string; meta: string }[]; waiting: SuggestionCard[] }

/** An agent's Skills tab: its skills (on and off) with its own uses, and the rest of the library to add. */
export async function agentSkillsView(agentId: string, tools: readonly string[], names: Readonly<Record<string, string>>, now = Date.now(), tz = "UTC"): Promise<AgentSkillsView> {
  const [a, waiting] = await Promise.all([readAgentSkills(agentId, now), readWaiting(now).catch(() => [] as SuggestionRow[])]);
  if (!a) return { missing: true, mine: [], onCount: 0, cap: SKILL_CAPS.perAgent, lib: [], waiting: [] };
  const mine = a.mine.map((s): AgentSkillLine => {
    const miss = missingUses(s.words.uses, tools);
    return { id: s.id, title: s.words.title, when: s.words.when, uses: usesWords(s.uses), on: s.enabled, gap: s.enabled && miss.length ? miss.map(toolLabel).join(", ") : null };
  });
  const lib = a.rest.map((s) => ({ id: s.id, title: s.words.title, meta: `${SOURCE_WORDS[s.source]} · ${onForWords(s.onFor.map((id) => names[id]).filter((n): n is string => !!n)).replace(/^On for/, "on for")}` }));
  const all = [...a.mine, ...a.rest];
  return { missing: false, mine, onCount: mine.filter((m) => m.on).length, cap: SKILL_CAPS.perAgent, lib, waiting: suggestionCards(waiting.filter((w) => w.agent_id === agentId), all, names, tz) };
}
