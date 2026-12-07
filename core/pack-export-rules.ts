// Export a department or an agent as a pack (docs/packs.md, packs slice 6, decided 2026-11-28): a file to share or
// upload somewhere else, worked out in code from what's live. It leaves out everything that belongs to this business
// alone (Notion pages, the report page, reads from other agents, custom server tools, chains that start from
// something only here), turns granted actions into suggestions for an agent pack (a pack never grants one), and gives
// ids that are local to the file. Words that name the business or its people are found in every piece of text, and the
// owner picks what each becomes in the file; the agents keep their own words. Nothing here writes anything, and the
// result is checked by the same code an upload goes through (checkPack), so an export can always be uploaded again.
// No database, so `npm run check:pack-upload` can test it.
import { readSpec } from "@/core/agent-spec";
import { isAddedToolId } from "@/core/hosted-tool-rules";
import { measureOf } from "@/core/goal-rules";
import { MAX_HIRE_CAN } from "@/core/proposal-rules";
import { agentIdFor } from "@/core/pack-install-rules";
import { PACK_ID, type AgentPack, type DepartmentPack, type Pack } from "@/core/pack-rules";
import { LINKS, checkPack, textsIn } from "@/core/pack-upload-rules";
import { TOOLS } from "@/core/tools/catalog";
import { readLayout } from "@/core/widget-rules";
import { toPackNumber } from "@/core/scoreboard-rules";
import { dayWords, isDays, type Chain } from "@/core/flow-rules";

/** One live agent, as an export reads it. */
export interface LiveAgentRow { id: string; name: string; role: string; model: string; icon: string | null; hue: string | null; daily_budget_usd: number; manual_only: boolean;
  /** Its saved scoreboard number (agents.score): a run number goes into the pack, a goal number never (scoreboard slice 3). */
  score?: unknown;
  spec: unknown; playbook: { tool: string; input: Record<string, unknown> }[] }
/** One seat on the chart, as an export reads it. */
export interface LiveSeatRow { id: string; parentId: string | null; title: string; sub: string; holder: string; agentId: string | null; sort: number }
/** A department as it is now. */
export interface LiveDeptExport {
  dept: { id: string; name: string; leadChecksDrafts: boolean; overview: unknown };
  seats: LiveSeatRow[]; agents: LiveAgentRow[]; chains: Chain[]; goals: { title: string; measure: string | null; target: number | null }[];
}
/** One agent and its seat as they are now, for an agent pack. */
export interface LiveAgentExport { agent: LiveAgentRow; seat: { title: string; sub: string }; chains: Chain[] }

export interface ExportHead { name: string; about: string; appVersion: string; author?: string }
/** A pack worked out from what's live, before any words are replaced, and what was left out of it. */
export interface ExportDraft { pack: Pack; left: string[]; kept: string; names: Record<string, string> }

const s = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const granted = (t: string) => TOOLS[t]?.kind === "action" && TOOLS[t]?.agents === "granted";
/** Tools that need a business's own pages or agents, which a pack never names. */
const ORG_TOOLS = new Set(["notion_read_page", "report_notion_page", "agent_output"]);
/** Who a file says wrote it, unless the owner names someone on export (packs slice 7): never the business. */
export const AUTHOR = "An OPERATOR user";
const LICENSE = "AGPL-3.0-only";
const and = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** A pack id from a name: "Order follow-up" is order-follow-up. */
export function packIdFor(name: string, taken: ReadonlySet<string>): string {
  const base = (name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").replace(/^[^a-z]+/, "") || "my-pack").slice(0, 28).replace(/-+$/, "");
  const id = base.length >= 2 ? base : `${base}-pack`;
  if (!taken.has(id)) return id;
  for (let i = 2; i < 100; i++) if (!taken.has(`${id}-${i}`)) return `${id}-${i}`;
  return `pack-${Date.now().toString(36)}`.slice(0, 31);
}

/** The pack's `number` for an agent: only a run number (a goal's id belongs to this business alone). */
const numberOf = (a: LiveAgentRow) => { const n = toPackNumber(a.score); return n ? { number: n } : {}; };

/** An agent's spec made fit for a file: only tools from code, nothing that names this business's pages or agents. */
function cleanSpec(a: LiveAgentRow, keepId: string) {
  const { spec } = readSpec(a.spec, a.id);
  const custom = spec.tools.filter(isAddedToolId);
  const actions = spec.tools.filter(granted);
  // an action the gateway gives only to named agents stays only when the agent keeps that id
  const tools = spec.tools.filter((t) => !isAddedToolId(t) && !granted(t) && !ORG_TOOLS.has(t) && TOOLS[t]);
  const orgBits = spec.notionPages.length > 0 || !!spec.reportPage || spec.readsFrom.length > 0;
  return {
    spec: { ...spec, tools, notionPages: [], reportPage: null, readsFrom: [] },
    custom: custom.length, actions, orgBits, keepId,
    playbook: a.playbook.filter((x) => tools.includes(x.tool)).map((x) => ({ tool: x.tool, input: x.input && typeof x.input === "object" && !Array.isArray(x.input) ? x.input : {} })),
  };
}
/** Whether an agent must keep its id: one of its tools is an action the gateway gives only to agents named by id. */
const namedBy = (a: LiveAgentRow) => readSpec(a.spec, a.id).spec.tools.some((t) => TOOLS[t]?.kind === "action" && Array.isArray(TOOLS[t]?.agents) && (TOOLS[t].agents as readonly string[]).includes(a.id));

const leftLines = (o: { orgBits: boolean; custom: { name: string; n: number }[]; actions: string[]; actionsTo: "suggest" | "drop"; chains: string[]; ownerSeats: number }) => {
  const out: string[] = [];
  if (o.orgBits) out.push("Your Notion pages, report page and what agents read from each other");
  if (o.custom.length) out.push(`Custom server tools (${o.custom.map((c) => `${c.name} uses ${c.n}`).join(", ")})`);
  if (o.actions.length) out.push(o.actionsTo === "suggest"
    ? `Granted actions become suggestions, which start off wherever it’s added (${and(o.actions)})`
    : `Granted actions; give them again on each agent’s Can do toggles once it’s added (${and(o.actions)})`);
  if (o.chains.length) out.push(`Chains that start from another chain, an event or an approval, or run a step from outside the department (${and(o.chains)})`);
  if (o.ownerSeats) out.push(`${o.ownerSeats === 1 ? "The seat you hold becomes an open seat" : `The ${o.ownerSeats} seats you hold become open seats`}`);
  out.push("Agent and seat ids become names local to the pack");
  return out;
};

/** A department as a department pack, with placeholder agent ids (agent_1, …) until the words are replaced. */
export function deptDraft(live: LiveDeptExport, head: ExportHead): ExportDraft {
  const seated = new Set(live.seats.filter((x) => x.holder === "agent" && x.agentId).map((x) => x.agentId!));
  const agents = live.agents.filter((a) => seated.has(a.id));
  const ph = new Map(agents.map((a, i) => [a.id, namedBy(a) ? a.id : `agent_${i + 1}`]));
  const names: Record<string, string> = Object.fromEntries(agents.map((a) => [ph.get(a.id)!, a.name]));
  const cleaned = agents.map((a) => ({ a, c: cleanSpec(a, ph.get(a.id)!) }));
  const seatKey = new Map(live.seats.map((x, i) => [x.id, `seat_${i + 1}`]));
  const deptId = "dept";
  const seats = live.seats.map((x) => ({
    key: seatKey.get(x.id)!, parent: x.parentId && seatKey.has(x.parentId) ? seatKey.get(x.parentId)! : null, department: deptId,
    title: x.title, sub: x.sub, holder: (x.holder === "agent" && x.agentId && ph.has(x.agentId) ? "agent" : "open") as "agent" | "open", agent: x.holder === "agent" && x.agentId ? ph.get(x.agentId) ?? null : null, sort: x.sort,
  }));
  const okStep = (st: Chain["steps"][number]) => (st.agent ? ph.has(st.agent) : !!st.ask || !!st.ok);
  const fits = (c: Chain) => (c.start.type === "schedule" || c.start.type === "button") && c.steps.length > 0 && c.steps.every(okStep) && c.steps.some((st) => st.agent)
    && (!c.owner || ("agent" in c.owner ? ph.has(c.owner.agent) : c.owner.dept === live.dept.id));
  const mine = live.chains.filter((c) => c.steps.some((st) => st.agent && ph.has(st.agent)));
  const chains = mine.filter(fits).map((c, i) => ({
    ...c, key: `chain_${i + 1}`, on: false,
    steps: c.steps.map((st) => (st.agent ? { ...st, agent: ph.get(st.agent)! } : st)),
    ...(c.owner ? { owner: "agent" in c.owner ? { agent: ph.get(c.owner.agent)! } : { dept: deptId } } : {}),
  }));
  const lay = readLayout(live.dept.overview);
  const overview = lay
    ? lay.map((row) => row.filter((w) => !w.agent || ph.has(w.agent)).map((w) => (w.agent ? { ...w, agent: ph.get(w.agent)! } : w))).filter((row) => row.length)
    : undefined;
  const goals = live.goals.filter((g) => (g.measure === null || !!measureOf(g.measure)) && g.title.trim().length >= 3 && g.title.length <= 120)
    .map((g) => ({ department: deptId, title: g.title, measure: g.measure, target: g.target != null && g.target > 0 ? g.target : null }));
  const pack: DepartmentPack = {
    id: "my-pack", kind: "department", version: 1, name: head.name, about: head.about, author: head.author?.trim() || AUTHOR, license: LICENSE, needs_operator: head.appVersion,
    departments: [{ id: deptId, name: live.dept.name, sort: 1, lead_checks_drafts: live.dept.leadChecksDrafts, ...(overview?.length ? { overview } : {}) }],
    agents: agents.map((a) => ({ id: ph.get(a.id)!, name: a.name, role: a.role, model: readSpec(a.spec, a.id).spec.model, icon: a.icon, hue: a.hue, daily_budget_usd: a.daily_budget_usd, manual_only: a.manual_only, ...numberOf(a) })),
    specs: Object.fromEntries(cleaned.map(({ a, c }) => [ph.get(a.id)!, c.spec])),
    playbooks: Object.fromEntries(cleaned.filter(({ c }) => c.playbook.length).map(({ a, c }) => [ph.get(a.id)!, c.playbook])),
    seats, chains, goals,
  };
  const actions = [...new Set(cleaned.flatMap(({ c }) => c.actions))].map((t) => TOOLS[t]?.label ?? t);
  const open = seats.filter((x) => x.holder === "open").length;
  const keptBits = [`${s(agents.length, "agent")} and their instructions`, ...(open ? [s(open, "open seat")] : []), ...(chains.length ? [`${s(chains.length, "chain")} (off)`] : []), ...(goals.length ? [s(goals.length, "goal")] : []), ...(overview?.length ? ["the Overview layout"] : [])];
  return {
    pack, names, kept: `Kept: ${keptBits.join(", ")}`,
    left: leftLines({
      orgBits: cleaned.some(({ c }) => c.orgBits), custom: cleaned.filter(({ c }) => c.custom).map(({ a, c }) => ({ name: a.name, n: c.custom })),
      actions, actionsTo: "drop", chains: mine.filter((c) => !fits(c)).map((c) => c.name), ownerSeats: live.seats.filter((x) => x.holder === "owner").length,
    }),
  };
}

/** The words of a seat's title an agent pack matches open seats by: up to four of four letters or more. */
const matchWords = (title: string) => {
  const ws = [...new Set(title.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 4))].slice(0, 4);
  return ws.length ? ws : [title.toLowerCase().slice(0, 40)];
};

/** One agent as an agent pack: its granted actions become suggestions, its own schedule its start. */
export function agentDraft(live: LiveAgentExport, head: ExportHead): ExportDraft {
  const a = live.agent;
  const c = cleanSpec(a, a.id);
  const solo = live.chains.find((x) => x.start.type === "schedule" && x.steps.length === 1 && x.steps[0].agent === a.id);
  const starts = solo && solo.start.type === "schedule" ? { days: String(solo.start.days), time: solo.start.time } : null;
  const suggests = c.actions.slice(0, MAX_HIRE_CAN);
  const pack: AgentPack = {
    id: "my-pack", kind: "agent", version: 1, name: head.name, about: head.about, author: head.author?.trim() || AUTHOR, license: LICENSE, needs_operator: head.appVersion,
    seat: { title: live.seat.title, sub: live.seat.sub, matches: matchWords(live.seat.title) },
    agent: { name: a.name, role: a.role, model: c.spec.model, icon: a.icon, hue: a.hue, daily_budget_usd: a.daily_budget_usd, ...numberOf(a) },
    spec: { ...c.spec, tools: c.spec.tools.filter((t) => TOOLS[t]?.kind !== "action") }, playbook: c.playbook.filter((x) => TOOLS[x.tool]?.kind !== "action"), starts, suggests,
  };
  const named = c.spec.tools.filter((t) => TOOLS[t]?.kind === "action");
  const left = leftLines({ orgBits: c.orgBits, custom: c.custom ? [{ name: a.name, n: c.custom }] : [], actions: c.actions.map((t) => TOOLS[t]?.label ?? t), actionsTo: "suggest", chains: [], ownerSeats: 0 });
  if (named.length) left.unshift(`Actions the gateway gives only to named agents (${and(named.map((t) => TOOLS[t]?.label ?? t))})`);
  if (c.actions.length > MAX_HIRE_CAN) left.unshift(`Suggestions past the first ${MAX_HIRE_CAN}`);
  return { pack, names: { [a.id]: a.name }, kept: `Kept: ${a.name} and their instructions${starts ? ", the schedule (off)" : ""}`, left };
}

// ---- Words that name the business or its people

const PUBLIC_MAIL = new Set(["gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "yahoo.com", "icloud.com", "me.com", "mac.com", "aol.com", "proton.me", "protonmail.com", "fastmail.com", "hey.com"]);
const GENERIC = new Set(["info", "hello", "admin", "contact", "team", "support", "sales", "owner", "office", "mail", "orders", "help", "billing", "accounts", "noreply"]);

/** The words to look for: the business's name, its website, its owner's name and its people's email names and domains. */
export function brandWords(o: { business: string; owner: string; site: string; emails: readonly string[] }): string[] {
  const out: string[] = [];
  const add = (w: string) => { const t = w.trim().replace(/\s+/g, " "); if (t.length >= 3 && t.length <= 80 && !out.some((x) => x.toLowerCase() === t.toLowerCase())) out.push(t); };
  add(o.business);
  add(o.owner);
  for (const part of o.owner.split(/\s+/)) add(part);
  const host = (() => { try { return new URL(/^https?:\/\//.test(o.site) ? o.site : `https://${o.site}`).hostname.replace(/^www\./, ""); } catch { return ""; } })();
  if (host.includes(".")) { add(host); add(host.split(".")[0]); }
  for (const e of o.emails) {
    const [local, domain] = e.toLowerCase().split("@");
    if (domain && !PUBLIC_MAIL.has(domain)) { add(domain); add(domain.split(".")[0]); }
    for (const p of (local ?? "").split(/[._+-]+/)) if (/^[a-z]{3,}$/.test(p) && !GENERIC.has(p)) add(p);
  }
  // longer first, so "Acme Goods Co" is replaced before a word inside it
  return out.sort((a, b) => b.length - a.length);
}

/** The links and web addresses in a draft's text: a pack holds none, so each is a word to replace too. */
export function linkWords(p: Pack): string[] {
  const out = new Set<string>();
  for (const t of textsIn(p)) for (const m of t.text.matchAll(LINKS)) out.add(m[0].replace(/[.,;:!?]+$/, ""));
  return [...out].filter((w) => w.length >= 3).sort((a, b) => b.length - a.length);
}

const escape = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wordRe = (w: string) => new RegExp(`(?<![A-Za-z0-9])${escape(w)}(?![A-Za-z0-9])`, "gi");

/** Where a piece of text is, in words: "Reese’s job", "Reese’s playbook, step 2", "the pack name". */
export function placeName(at: string, names: Record<string, string>, agentName?: string): string {
  const p = at.split(".");
  const who = (id: string) => names[id] ?? agentName ?? "the agent";
  if (at === "name") return "the pack name";
  if (at === "about") return "what it does";
  if (p[0] === "departments") return p[2] === "overview" ? "the Overview layout" : "the department name";
  if (p[0] === "agents") return `${who(String(Object.keys(names)[Number(p[1])] ?? ""))}’s ${p[2] === "role" ? "role" : "name"}`;
  const field = (f: string | undefined) => (f === "directive" ? "job" : f === "goodResult" ? "good result" : f === "mandate" ? "mandate" : f === "name" ? "name" : f === "outputName" ? "output name" : "settings");
  if (p[0] === "specs") return `${who(p[1])}’s ${field(p[2])}`;
  if (p[0] === "spec") return `${who("")}’s ${field(p[1])}`;
  if (p[0] === "playbooks") return `${who(p[1])}’s playbook, step ${Number(p[2]) + 1}`;
  if (p[0] === "playbook") return `${who("")}’s playbook, step ${Number(p[1]) + 1}`;
  if (p[0] === "agent") return `${who("")}’s ${p[1] === "role" ? "role" : "name"}`;
  if (p[0] === "seats" || p[0] === "seat") return "a seat’s title or line";
  if (p[0] === "chains") return "a chain";
  if (p[0] === "goals") return "a goal";
  return "the file";
}

/** Each word found in the file, with the places it is in. Words found nowhere aren't listed. */
export function findWords(p: Pack, words: readonly string[], names: Record<string, string>): { word: string; places: string[] }[] {
  const texts = textsIn(p).filter((t) => !/^(id|kind|license|needs_operator|author)$/.test(t.at));
  const agentName = p.kind === "agent" ? p.agent.name : undefined;
  const out: { word: string; places: string[] }[] = [];
  for (const w of words) {
    const re = wordRe(w);
    const places = [...new Set(texts.filter((t) => { re.lastIndex = 0; return re.test(t.text); }).map((t) => placeName(t.at, names, agentName)))];
    if (places.length) out.push({ word: w, places });
  }
  return out;
}
/** "3 places: Reese’s job, Hunter’s job and good result" for the sheet. */
export const placesWords = (places: readonly string[]) => `${s(places.length, "place")}: ${and([...places])}`;

/** Every string in a value with each word replaced, whole words only, any case. Keys are never changed. */
export function replaceWords<T>(x: T, rep: ReadonlyArray<[string, string]>): T {
  if (typeof x === "string") return rep.reduce((t, [w, to]) => t.replace(wordRe(w), to), x as string) as T;
  if (Array.isArray(x)) return x.map((v) => replaceWords(v, rep)) as T;
  if (x && typeof x === "object") return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, replaceWords(v, rep)])) as T;
  return x;
}

/** The placeholder ids made local to the file from the (replaced) agent names, and the department's from the pack's. */
function localIds(p: Pack): Pack {
  if (p.kind === "agent") return p;
  const taken = new Set<string>(), map = new Map<string, string>();
  for (const a of p.agents) {
    const id = /^agent_\d+$/.test(a.id) ? agentIdFor(a.name, taken) : a.id;
    map.set(a.id, id); taken.add(id);
  }
  const to = (id: string) => map.get(id) ?? id;
  const deptId = p.id.replace(/-/g, "_").slice(0, 40);
  const remap = (w: unknown) => (w && typeof w === "object" && typeof (w as { agent?: unknown }).agent === "string" ? { ...(w as object), agent: to((w as { agent: string }).agent) } : w);
  return {
    ...p,
    departments: p.departments.map((d) => ({ ...d, id: deptId, ...(Array.isArray(d.overview) ? { overview: (d.overview as unknown[][]).map((row) => row.map(remap)) } : {}) })),
    agents: p.agents.map((a) => ({ ...a, id: to(a.id) })),
    specs: Object.fromEntries(Object.entries(p.specs).map(([k, v]) => [to(k), v])),
    playbooks: Object.fromEntries(Object.entries(p.playbooks).map(([k, v]) => [to(k), v])),
    seats: p.seats.map((x) => ({ ...x, department: deptId, agent: x.agent ? to(x.agent) : null })),
    chains: (p.chains as Chain[]).map((c) => ({
      ...c, steps: c.steps.map((st) => (st.agent ? { ...st, agent: to(st.agent) } : st)),
      ...(c.owner ? { owner: "agent" in c.owner ? { agent: to(c.owner.agent) } : { dept: deptId } } : {}),
    })),
    goals: p.goals.map((g) => ({ ...g, department: deptId })),
  };
}

/**
 * The file: the draft with each found word replaced by what the owner picked, ids made local, a pack id from its
 * name that no built-in pack uses (and the next version of one of the business's own with that id), checked like an
 * upload. Refused while any word has no replacement, a replacement names the business itself, or a check fails.
 */
export function finishExport(d: ExportDraft, o: { words: readonly string[]; replace: Record<string, string>; builtIn: readonly string[]; own: ReadonlyMap<string, { kind: string; version: number }>; appVersion: string }): { pack: Pack } | { problems: string[] } {
  const found = findWords(d.pack, o.words, d.names);
  const problems: string[] = [];
  const rep: [string, string][] = [];
  for (const f of found) {
    const to = String(o.replace[f.word] ?? "").replace(/\s+/g, " ").trim();
    if (!to) problems.push(`Pick what “${f.word}” becomes`);
    else if (to.length > 60) problems.push(`What “${f.word}” becomes is at most 60 characters`);
    else if (o.words.some((w) => wordRe(w).test(to))) problems.push(`What “${f.word}” becomes still names your business`);
    else rep.push([f.word, to]);
  }
  if (problems.length) return { problems };
  const replaced = replaceWords(d.pack, rep);
  const left = findWords(replaced, o.words, d.names);
  if (left.length) return { problems: left.map((f) => `“${f.word}” is still in ${and(f.places)}`) };
  const taken = new Set([...o.builtIn, ...[...o.own].filter(([, v]) => v.kind !== replaced.kind).map(([k]) => k)]);
  const id = packIdFor(replaced.name, taken);
  if (!PACK_ID.test(id)) return { problems: ["Give the pack a name with letters in it"] };
  const had = o.own.get(id);
  const pack = localIds({ ...replaced, id, version: had ? had.version + 1 : 1 } as Pack);
  const c = checkPack(pack, o.appVersion, o.builtIn);
  return "problems" in c ? { problems: c.problems } : { pack: c.pack };
}

/** What the Export page shows the file will hold ("Pages instead of drawers" slice 4), read from the draft in code. */
export interface PackPreview {
  kind: "department" | "agent";
  /** The org chart, top down: each seat's title, who holds it in the file, and how deep it sits. */
  seats: { title: string; who: string; depth: number }[];
  agents: { name: string; role: string }[];
  /** Chains by name, each installed off; for an agent pack, when it runs. */
  chains: string[];
  goals: string[];
  overview: boolean;
  /** An agent pack's actions, offered as Can do toggles that start off. */
  suggests: string[];
}

export function packPreview(p: Pack): PackPreview {
  if (p.kind === "agent") {
    const when = p.starts && isDays(p.starts.days) ? `Runs ${dayWords(p.starts.days)} at ${p.starts.time}, once you turn it on` : "Runs when you press Run now";
    return {
      kind: "agent", seats: [{ title: p.seat.title, who: p.agent.name, depth: 0 }], agents: [{ name: p.agent.name, role: p.agent.role }],
      chains: [when], goals: [], overview: false, suggests: p.suggests.map((t) => TOOLS[t]?.label ?? t),
    };
  }
  const name = new Map(p.agents.map((a) => [a.id, a.name]));
  const kids = (parent: string | null) => p.seats.filter((x) => x.parent === parent).sort((a, b) => a.sort - b.sort);
  const seats: PackPreview["seats"] = [];
  const walk = (parent: string | null, depth: number) => {
    for (const x of kids(parent)) {
      if (seats.length > 60) return;
      seats.push({ title: x.title, who: x.holder === "agent" && x.agent ? name.get(x.agent) ?? "An agent" : "Open", depth });
      walk(x.key, depth + 1);
    }
  };
  walk(null, 0);
  // a seat whose parent isn't in the file still shows, at the top
  for (const x of p.seats) if (x.parent && !p.seats.some((y) => y.key === x.parent) && seats.length <= 60) seats.push({ title: x.title, who: x.holder === "agent" && x.agent ? name.get(x.agent) ?? "An agent" : "Open", depth: 0 });
  const chains = (p.chains as { name?: unknown }[]).map((c) => (typeof c?.name === "string" ? c.name : "A chain"));
  return {
    kind: "department", seats, agents: p.agents.map((a) => ({ name: a.name, role: a.role })), chains,
    goals: p.goals.map((g) => g.title), overview: p.departments.some((d) => d.overview != null), suggests: [],
  };
}
