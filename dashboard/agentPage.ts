import "server-only";
// One agent's page (docs/department-pages.md, "Pages instead of drawers" slice 1): its work and how it works, read
// in one round. Runs come from the same reader as the department chat (checklists from run_steps). How it works shows
// the version being worked on (a draft, else the live one), what code offers it, and its latest try. The blank
// new-agent sheet's data is here too until the New agent page (slice 2) replaces it.
import { agentsOnProjects } from "@/core/projects";
import { db } from "@/core/db";
import { dayRuns, daySet } from "@/core/flow-rules";
import { liveLong } from "@/core/long-run";
import { LONG, lengthWords, readRunLength, type LiveCard, type RunLength } from "@/core/long-run-rules";
import { companySeat, headOf, placeSpots, reportsTo, seatOf, type PlaceSpot } from "@/core/org";
import { askBudgetNow, handUse, reachOf, recentAsks } from "@/core/handoffs";
import { askUse, openQuestions, recentQuestions } from "@/core/questions";
import { handReach } from "@/core/handoff-rules";
import { TOOLS } from "@/core/tools/catalog";
import { builderMenu, builderModelKeys, customMenuFor, getBuilder } from "@/dashboard/builder";
import { getOrgSwitch, getRoster, getTz } from "@/dashboard/data";
import { deptRuns } from "@/dashboard/deptFeed";
import type { FeedRun } from "@/dashboard/dept-feed";
import { when } from "@/dashboard/format";
import { nextRuns, schedWords } from "@/dashboard/schedule";
import { BUDGET_CEILING, specLooser, versionStarts, type AgentSpec } from "@/core/agent-spec";
import { readStored, startsWords } from "@/core/draft-starts-rules";
import { codeWorkOf, runsOn } from "@/core/claude-agents";
import { chainHref, newChainHref } from "@/dashboard/chain-rules";
import { githubTurnedOn, routineState, shopifyAppGrant, type RoutineState } from "@/integrations/mcp";
import { allowHref, missingWrites } from "@/core/shopify-oauth-rules";
import { CONNECTIONS } from "@/dashboard/connections";
import { connMarks, makerMarks, type Marks } from "@/dashboard/marks";
import { agentHref, glance, type Glance } from "@/dashboard/agent-page-rules";
import { approvalsView, costView, goalNumberView, numberChoices, numberRed30, readScore, resultsView, runNumberView, trustLine, type ApprovalsView, type Choice, type CostView, type NumberView, type ResultsView, type RunRow, type Score } from "@/core/scoreboard-rules";
import { listGoals } from "@/core/goals";
import { deskView, type DeskView } from "@/core/desk";
import { readingsFor } from "@/core/goal-readings";
import { standingsOf, type TrustRow } from "@/core/trust";
import { fmt, goalShape, measureOf, type MeasureShape } from "@/core/goal-rules";
import { TOOLS as ACTIONS } from "@/core/gateway/policy";
import { isLevel, type Level } from "@/core/trust-rules";
import { finished, readStage, retireHint, stepLines, streak, turnedDownOf, verdictsOf, type Stage } from "@/core/lifecycle-rules";
import { ratedRuns, type Rated } from "@/core/learning-rules";
import { agentSkillsView, type AgentSkillsView } from "@/dashboard/skills";
import { canGroups, chainsOf, headRows, upTo, type CanChoice, type CanGroup, type HandChain, type HeadRow, type UpTo } from "@/dashboard/handoff-rules";

export interface SheetChoice { id: string; label: string; on: boolean; ready: boolean; why?: string;
  /** The connection it belongs to, for its mark (connection icons slice 2). */
  conn?: string }
/** A model on the Runs on picker (card 405): a SheetChoice with its maker. */
export interface SheetModel extends SheetChoice { provider: string }
/** Hand out work (docs/handoffs.md): for any agent with someone directly under its seat. */
export interface HandOutView { use: "off" | "ask" | "allow"; company: boolean; budgetUsd: number; reach: { name: string; dept: string | null }[]; recent: { id: string; question: string; who: string; costUsd: number }[] }

/** Ask you questions (docs/inbox.md, inbox slice 2): the owner's pick, and its questions still open and lately asked. */
export interface AskYouView { use: "off" | "allow"; open: number; recent: { id: string; question: string; state: string; answer: string | null }[] }

export interface AgentPageData {
  /** "On: <project>" (docs/projects.md, slice 3): the active project it runs a task for, or owns; null when none. */
  onProject: { id: string; title: string } | null;
  /** Hand out work, for an agent with someone directly under its seat on the chart; null for every other agent. */
  handOut: HandOutView | null;
  /** Ask you questions; null before the questions migration. */
  askYou: AskYouView | null;
  /** Its Skills tab (docs/skills.md, skills library slice 1); null when it can't be read. */
  skills: AgentSkillsView | null;
  id: string; name: string; role: string; deptId: string | null; deptName: string | null;
  enabled: boolean; next: string | null; model: string | null;
  runs: FeedRun[];
  /** Null for an agent with no saved version (it can't be edited here). */
  spec: AgentSpec | null;
  /** The version being worked on, and whether it is a draft waiting on a try and Go live. */
  version: number; draft: boolean; live: number | null;
  tried: { clean: boolean; why: string | null; at: string; runId: string } | null;
  /** What going live with the draft changes beyond its words: actions and limits it adds, and when it starts (a draft from Claude). */
  atGoLive: string[];
  days: number[]; time: string; manual: boolean;
  reads: SheetChoice[]; can: CanChoice[]; models: SheetModel[];
  /** Can do by tool (card 400): connected tools as cards, the rest folded into one line. */
  canBy: { shown: CanGroup[]; later: CanGroup[] };
  /** Hand-offs (card 400): the multi-agent chains it is a step of, each head's report if it reads Department reports, and where a head's report goes. */
  chains: HandChain[];
  /** "+ New chain starting with" this agent (chains slice 1). */
  newChain: string;
  heads: (HeadRow & { href: string | null })[] | null; upTo: UpTo | null;
  /** Agents it may run after (on the sheet's "After another agent finishes"), with their schedule. */
  follow: { id: string; name: string; when: string | null }[];
  budget: number; ceiling: number; monthAtPace: number;
  boss: string | null;
  /**
   * Where it can move (card 385): each department and its places, the same as Crew's picker. In its own department
   * only open seats (a new seat there is Edit chart's job). Null for the company seat's agent or with no chart.
   */
  places: { id: string; name: string; spots: PlaceSpot[] }[] | null;
  /** The head of its department, whom the owner can also ask in the chat. */
  head: string | null;
  /** Its desk (docs/desk.md): where it left off, its notebook and past work. */
  desk: DeskView;
  versions: { version: number; note: string; when: string; active: boolean }[];
  /** More detail (slice 6): other agents whose latest result it may read, the report tools it may have, and the run limits in code. */
  others: { id: string; name: string; outputName: string }[];
  reports: SheetChoice[];
  /** Run length (docs/desk.md, "Long runs"): Quick or Long, the cost cap, and about what a month of long runs costs. */
  runLength: RunLengthView;
  /** Its long run going now, for the live card on Its work; null when none is. */
  longLive: LiveCard | null;
  /** An agent that runs in Claude (docs/live-events.md, slice 2): its routine (the sheet draws the line to paste from its name). */
  claude: { routine: RoutineState; code: CodeWorkView } | null;
  /** Marks for the tools and makers it shows, keyed by connection id or "maker:<id>" (connection icons slice 2). */
  marks: Marks;
  /**
   * A playbook waiting for an approver (a pack's agent, or one whose updates are on hold): its steps in words, for the
   * banner at the top. Null when none waits, or for an agent that runs in Claude (it has no playbook).
   */
  playbook: { id: number; version: number; steps: string[]; first: boolean } | null;
  /** Its drafts waiting on an approver, newest first, for Its work (each links to Review). */
  waiting: { id: string; title: string; runId: string | null; tool: string }[];
  /** How many drafts wait, all of them (the list above is the newest 20). */
  waitingCount: number;
  /** Its Scoreboard (scoreboard slice 1): its number, cost, approvals and results, all worked out in code. */
  score: ScoreboardData;
  /** When it runs, in words ("Weekdays 8:00 AM", "Manual only"). */
  schedule: string;
  /** Its department's place in the menu, for its colour; null in none. */
  deptIndex: number | null;
  /** When the live version went live. */
  liveSince: string | null;
  /** Each Can do action's level now, as the owner set it (Draft is Ask me). */
  trust: Record<string, Level>;
  /** When the page was read, for Today and Yesterday on its runs. */
  now: number;
  /** How often it runs, what it reads and what it can do, at the top of the page (agent page summary slice 1). */
  glance: Glance;
  /** Its stage and training count (docs/lifecycle.md); null before the stage migration (no strip, nothing locked). */
  life: LifeView | null;
  /** Each run's Good or Not this (docs/learning.md, slice 1), by run id: the Rate row on Its work and Past work. */
  rated: Record<string, Rated>;
  /** Retired (hire, train and retire slice 2): since when, in the business's time zone; null for any other stage. */
  retired: { since: string } | null;
  /** OPERATOR's retire suggestion in words (slice 3), or null; it only suggests, and Keep snoozes it 30 days. */
  hint: string | null;
}

/** The Run length part: what is saved, what Quick means for this agent, and the long run limits in code. */
export interface RunLengthView {
  /** False before the long runs migration: the part says it isn't set up yet. */
  ready: boolean;
  length: RunLength; capUsd: number;
  words: string;
  quick: { maxSteps: number; maxCostUsd: number };
  long: { maxSteps: number; maxMinutes: number; cap: { min: number; max: number; default: number } };
  /** Its work runs a month (the last 30 days, else its schedule; 0 when it runs only by hand) and its average long run's cost, for the estimate. */
  pace: number; avgLongUsd: number | null;
}

/** Hire, train and retire slice 1: what the stage strip, the training card and each run's rating show. */
export interface LifeView {
  stage: Stage;
  /** When it last moved, as words ("Dec 3"). */
  since: string;
  good: number;
  /** Training is done: the owner may let it run on its own. */
  finished: boolean;
  lines: { new: string; training: string; own: string };
}

const READ_KINDS = new Set(["read", "calculate"]);
/** A Can do tool's level: its gateway action type (what it becomes, the one it grants, or of the same name) and that type's row. */
function levelOf(canId: string, rows: readonly { tool: string; level: string }[]): Level {
  const type = typeOf(canId);
  const lv = type ? rows.find((r) => r.tool === type)?.level : undefined;
  return isLevel(lv) ? lv : "draft";
}

/** The four tiles and the Scoreboard tab. `number` is null until the owner picks one. */
export interface ScoreboardData {
  picked: Score | null; number: NumberView | null; choices: Choice[];
  cost: CostView; approvals: ApprovalsView; results: ResultsView;
  /** Each write it holds, with how it goes out now and where it stands on the trust ladder. */
  trust: { label: string; level: Level; line: string }[];
}

/** A Can do tool's gateway action type: what it becomes, the one it grants, or of the same name. */
function typeOf(canId: string): string | undefined {
  return TOOLS[canId]?.becomes ?? Object.entries(ACTIONS).find(([k, d]) => (d as { grant?: string }).grant === canId || k === canId)?.[0];
}

/** Code work (engineering isolation slice 2): the agent's repo and limit, and the repos turned on for GitHub to pick from. */
export interface CodeWorkView { repo: string | null; maxOpen: number; repos: string[] }

export async function agentPage(id: string): Promise<AgentPageData | null> {
  if (!/^[a-z0-9_]{1,60}$/.test(id)) return null;
  const [roster, tz, org] = await Promise.all([getRoster(), getTz(), getOrgSwitch().catch(() => null)]);
  const a = roster.byId[id];
  if (!a) return null;
  const since = new Date(Date.now() - 60 * 864e5).toISOString();
  // 32 days covers this calendar month and the last 30 days, which the Scoreboard counts
  const month = new Date(Date.now() - 32 * 864e5).toISOString();
  const deptAt = roster.chart ? seatOf(roster.chart, id)?.departmentId ?? null : null;
  const bP = getBuilder(id);
  // hand-offs (docs/handoffs.md): an agent with someone directly under its seat gets the Hand out work row, read beside everything else
  const company = roster.chart ? companySeat(roster.chart) : null;
  const handP: Promise<HandOutView | null> = handReach(roster.chart ?? null, id).length
    ? Promise.all([handUse(id), reachOf(id, roster.chart), recentAsks(id, 3), askBudgetNow()]).then(([use, reach, recent, budget]) => ({
      use, company: company?.holder === "agent" && company.agentId === id, budgetUsd: budget.value, reach: reach.map((r) => ({ name: r.name, dept: r.dept })),
      recent: recent.map((a) => ({ id: a.id, question: a.question, who: a.rows.map((r) => r.name).join(", ") || "Answered itself", costUsd: a.spentUsd })),
    })).catch(() => null)
    : Promise.resolve(null);
  // Answer cards (inbox slice 2): the Can do row "Ask you questions", read beside everything else
  const askP: Promise<AskYouView | null> = Promise.all([askUse(id), recentQuestions(id, 3), openQuestions(id)]).then(([use, recent, open]) => (use ? {
    use, open: open.length,
    recent: recent.map((q) => ({ id: q.id, question: q.question, state: q.state, answer: q.choice != null ? q.options[q.choice] ?? null : null })),
  } : null)).catch(() => null);
  // its Skills tab (skills library slice 1): its skills and the rest of the library, read beside everything else
  const skillsP = agentSkillsView(id, roster.grants[id] ?? [], Object.fromEntries(Object.values(roster.byId).map((m) => [m.id, m.name])), roster.now, tz).catch(() => null);
  const onP = agentsOnProjects().catch(() => ({} as Record<string, { id: string; title: string }>));
  const levelsP = db().from("trust_levels").select("agent_id, tool, level, changed_at, changed_by, reason, offer_level, offer_at, declined_at").eq("agent_id", id);
  // where each write it holds stands on the trust ladder, read by core/trust.ts itself once its live tools are known
  const standP = Promise.all([bP, levelsP]).then(([bb, lv]) => {
    const types = [...new Set((bb?.active?.spec.tools ?? []).map(typeOf).filter((x): x is string => !!x))];
    return types.length ? standingsOf(types.map((tool) => ({ agentId: id, tool })), (lv.data ?? []) as TrustRow[]) : [];
  }).catch(() => []);
  // each shown run's Good or Not this (docs/learning.md): run-level ratings of the last 120 days, which cover Its work (60 days)
  // and Past work (its last 10 runs) for any agent that runs at least every other week; read beside everything else
  const ratedP = db().from("reactions").select("run_id, item_id, verdict, text, updated_at").eq("agent_id", id).is("item_id", null).not("run_id", "is", null)
    .gte("updated_at", new Date(Date.now() - 120 * 864e5).toISOString()).order("updated_at", { ascending: false }).limit(500)
    .then((x) => ratedRuns(x.data ?? []), () => ({} as Record<string, Rated>));
  const [b, custom, keys, runs, spend, desk, where, shopify, pending, decided, levels, scoreRow, reacted, applied, goalsRead, standings, stageRow, lengthRow, longLive] = await Promise.all([
    bP, customMenuFor(), builderModelKeys(), deptRuns([id], roster.byId, since, 20),
    db().from("agent_runs").select("id, cost_usd, started_at, trigger, status, metrics").eq("agent_id", id).gte("started_at", month).order("started_at", { ascending: false }).limit(RUN_CAP),
    deskView(id, a.name).catch((): DeskView => ({ leftOff: null, lines: [], agentCount: 0, cap: 30, past: [], files: null, usedBytes: 0, lessons: null })),
    runsOn(id), shopifyAppGrant().catch(() => null),
    db().from("approvals").select("id, title, created_at, agent_actions(tool, run_id)", { count: "exact" }).eq("agent_id", id).eq("status", "pending").order("created_at", { ascending: false }).limit(20),
    // its drafts decided in the last 30 days, for Approvals
    db().from("approvals").select("status, decided_at, agent_actions(run_id)").eq("agent_id", id).in("status", ["approved", "edited", "rejected"]).gte("decided_at", new Date(Date.now() - 30 * 864e5).toISOString()).order("decided_at", { ascending: false }).limit(1000),
    levelsP,
    // its number (null before the scoreboard migration: the page shows Not picked yet)
    db().from("agents").select("score").eq("id", id).maybeSingle(),
    db().from("reactions").select("verdict, created_at, run_id, item_id").eq("agent_id", id).gte("created_at", month).limit(1000),
    db().from("agent_actions").select("tool, executed_at").eq("agent_id", id).eq("status", "applied").gte("executed_at", month).limit(2000),
    // its department's goals and their last 30 days of daily readings, for the number picker and a goal number
    // (active and paused: a paused goal that is its number still shows, as Paused; only active ones are offered)
    deptAt ? listGoals([deptAt]).then(async (gs) => {
      const list = gs ?? [];
      return { goals: list, readings: await readingsFor(list.map((g) => g.id), new Date(Date.now() - 31 * 864e5).toISOString().slice(0, 10)) };
    }).catch(() => ({ goals: [], readings: {} })) : Promise.resolve({ goals: [], readings: {} }),
    standP,
    // its stage (an error before the stage migration: no strip, nothing locked)
    // a Keep's snooze comes with hire, train and retire slice 3's migration
    db().from("agents").select("stage, stage_at, retire_snooze_until, enabled").eq("id", id).maybeSingle()
      .then((x) => (x.error ? db().from("agents").select("stage, stage_at, enabled").eq("id", id).maybeSingle() : x)) as unknown as Promise<{ error: unknown; data: { stage?: string; stage_at?: string; retire_snooze_until?: string | null; enabled?: boolean } | null }>,
    // its run length and a long run going now (an error before the long runs migration: Quick, not set up yet)
    db().from("agents").select("run_length").eq("id", id).maybeSingle() as unknown as Promise<{ error: unknown; data: { run_length?: unknown } | null }>,
    liveLong(id).catch(() => null),
  ]);
  const life = lifeView(
    stageRow.error ? null : readStage(stageRow.data?.stage), String(stageRow.data?.stage_at ?? ""),
    (spend.data ?? []).map((r) => ({ id: String(r.id), at: String(r.started_at), trigger: String(r.trigger), status: String(r.status) })),
    (reacted.data ?? []).filter((r) => !r.item_id), (decided.data ?? []).filter((r) => r.status === "rejected") as unknown as Parameters<typeof turnedDownOf>[0], tz,
  );
  // OPERATOR's retire suggestion (slice 3), from rows already read: its runs, decided drafts and number
  const pickedNow = scoreRow.error ? null : readScore(scoreRow.data?.score);
  const pickedGoal = pickedNow?.source === "goal" ? goalsRead.goals.find((g) => g.id === pickedNow.goalId) ?? null : null;
  const runRowsNow = (spend.data ?? []).map((r) => ({ at: String(r.started_at), trigger: String(r.trigger), status: String(r.status), costUsd: Number(r.cost_usd ?? 0), metrics: r.metrics }));
  const hint = stageRow.error ? null : retireHint({
    stage: readStage(stageRow.data?.stage), onDuty: !!stageRow.data?.enabled, stageAt: String(stageRow.data?.stage_at ?? ""),
    snoozeUntil: stageRow.data?.retire_snooze_until ?? null, now: roster.now, runs: runRowsNow,
    decided: (decided.data ?? []).map((d) => ({ status: String(d.status) })),
    numberRed: numberRed30(pickedNow, runRowsNow, pickedGoal ? { target: pickedGoal.target, paused: pickedGoal.state === "paused" } : null, pickedGoal ? (goalsRead.readings as Record<string, { day: string; status: string }[]>)[pickedGoal.id] ?? [] : [], roster.now),
  });
  const retired = !stageRow.error && stageRow.data?.stage === "retired"
    ? { since: new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: tz }).format(new Date(String(stageRow.data.stage_at))) }
    : null;
  const claude = where.on === "claude"
    ? await Promise.all([
      routineState(id).catch(() => ({ connected: false, routine: null, paused: "Can’t be read right now.", connectedAt: null })),
      codeWorkOf(id), githubTurnedOn().catch(() => [] as string[]),
    ]).then(([routine, code, repos]) => ({ routine, code: { ...code, repos } }))
    : null;
  const menu = builderMenu(roster.crew, undefined, custom, keys);
  const working = b?.draft ?? b?.active ?? null;
  const spec = working?.spec ?? null;
  const has = new Set(spec?.tools ?? []);
  const chart = roster.chart;
  const seat = chart ? seatOf(chart, id) : null;
  const deptOf = Object.fromEntries(roster.palette.ids.map((x) => [x, chart ? seatOf(chart, x)?.departmentId ?? null : null]));
  const dept = seat?.departmentId && chart ? chart.departments.find((d) => d.id === seat.departmentId) ?? null : null;
  const boss = chart && seat ? reportsTo(chart, seat) : null;
  const hs = chart && dept ? headOf(chart, dept.id) : null;
  const head = hs?.holder === "agent" && hs.agentId && hs.agentId !== id ? roster.byId[hs.agentId]?.name ?? null : null;
  const bossName = boss ? (boss.holder === "agent" && boss.agentId ? roster.byId[boss.agentId]?.name ?? boss.title : boss.holder === "owner" ? "You" : `${boss.title} (open)`) : null;
  const s = a.schedule;
  const next = nextRuns(s, roster.now, 1, tz)[0];
  const tools = menu.tools;
  const reads = tools.filter((t) => READ_KINDS.has(t.kind) && (t.connected || has.has(t.id)))
    .map((t) => ({ id: t.id, label: t.label, on: has.has(t.id), ready: t.connected, why: t.connected ? undefined : "Not connected", conn: String(t.conn) }));
  // can do: the actions an approver may grant here (code names the agents of every other action)
  const can = tools.filter((t) => t.kind === "action" && (t.agents === "granted" || has.has(t.id)))
    .map((t) => {
      // a store connected through OPERATOR's Shopify app grants write scopes one action at a time (slice 3)
      const lacks = shopify && t.connected && !has.has(t.id) ? missingWrites(t.id, shopify.writes) : [];
      if (lacks.length) return { id: t.id, label: TOOLS[t.id]?.label ?? t.label, on: false, ready: false, why: "Allow it in Shopify first", conn: String(t.conn), allow: allowHref(t.id, agentHref(id, "can")) };
      return { id: t.id, label: TOOLS[t.id]?.label ?? t.label, on: has.has(t.id), ready: t.connected && t.agents === "granted", why: !t.connected ? "Not connected" : t.agents !== "granted" ? "Set in code" : undefined, conn: String(t.conn) };
    });
  const connName = (c: string) => CONNECTIONS.find((x) => x.id === c)?.name ?? custom.conns.find((x) => x.id === c)?.name ?? c;
  const reports = tools.filter((t) => t.kind === "report" && t.grantable && (t.connected || has.has(t.id)))
    .map((t) => ({ id: t.id, label: t.label, on: has.has(t.id), ready: t.connected, why: t.connected ? undefined : "Not connected", conn: String(t.conn) }));
  // hand-offs: names and schedules of the live crew, from the chains read with the roster
  const names = Object.fromEntries(roster.crew.map((x) => [x.id, x.name]));
  const schedules = Object.fromEntries(roster.crew.map((x) => [x.id, x.schedule ?? { kind: "manual" as const }]));
  const mine = s ?? { kind: "manual" as const };
  const heads = chart && has.has("department_reports") ? headRows(chart, mine, schedules, names).map((h) => ({ ...h, href: h.head ? agentHref(h.head.id, "when", h.fill ?? null) : null })) : null;
  const up = chart ? upTo(chart, id, mine, schedules, names, (x) => (roster.grants[x] ?? []).includes("department_reports")) : null;
  // the budget part's "in the last 30 days": the read goes back 32 days for this calendar month
  const from30 = roster.now - 30 * 864e5;
  const spent30 = (spend.data ?? []).filter((r) => Date.parse(String(r.started_at)) >= from30).reduce((n, r) => n + Number(r.cost_usd ?? 0), 0);
  const drafted = b?.draft ? readStored(await versionStarts(id, b.draft.version).catch(() => null)) : null;
  const atGoLive = b?.draft ? [
    ...specLooser(b.active?.spec ?? null, b.draft.spec).map((l) => l.replace(/^./, (m) => m.toUpperCase())),
    ...(drafted ? startsWords(drafted, Object.fromEntries(Object.values(roster.byId).map((x) => [x.id, x.name]))) : []),
  ] : [];
  const trust = Object.fromEntries(can.filter((c) => has.has(c.id)).map((c) => [c.id, levelOf(c.id, (levels.data ?? []) as { tool: string; level: string }[])]));
  const chains = chainsOf(id, roster.chains, names, (c) => chainHref(c, deptOf));
  const manual = !s || s.kind === "manual" || !s.time;
  const liveSpec = b?.active?.spec ?? spec;
  const liveHas = new Set(liveSpec?.tools ?? []);
  // how it starts besides its own time: the agent before it in a chain that is on (never a model step), else a chain it opens
  const after = chains.filter((c) => c.on).map((c) => { const i = c.nodes.findIndex((n) => n.me); return c.nodes.slice(0, Math.max(0, i)).reverse().find((n) => n.id)?.name ?? null; }).find(Boolean) ?? null;
  // run length (docs/desk.md): a month of long runs at its pace, from its work runs in the last 30 days, else its schedule
  const rl = readRunLength(lengthRow.error ? null : lengthRow.data?.run_length);
  const quick = liveSpec?.limits ?? { maxSteps: 12, maxCostUsd: 0.5 };
  const workRuns = (spend.data ?? []).filter((r) => Date.parse(String(r.started_at)) >= from30 && ["cron", "manual", "chain"].includes(String(r.trigger)) && r.status === "ok");
  const longRuns = workRuns.filter((r) => (r.metrics as Record<string, number> | null)?.long === 1);
  const pace = workRuns.length || (s && s.kind !== "manual" && s.time ? dayRuns(s.kind) : 0);
  const avgLong = longRuns.length ? longRuns.reduce((n, r) => n + Number(r.cost_usd ?? 0), 0) / longRuns.length : null;
  const longIds = new Set(longRuns.map((r) => String(r.id)));
  const startsOf = roster.chains.find((c) => c.on && c.steps[0]?.agent === id && c.start.type !== "schedule") ?? null;
  return {
    onProject: (await onP)[id] ?? null,
    handOut: await handP,
    askYou: await askP,
    skills: await skillsP,
    id, name: a.name, role: a.role, deptId: dept?.id ?? null, deptName: dept?.name ?? null,
    rated: await ratedP,
    enabled: b?.enabled ?? !!roster.agents[id]?.enabled, next: next ? when(next, tz) : null,
    model: menu.models.find((m) => m.id === spec?.model)?.label ?? null,
    runs: runs.reverse().map((r) => (longIds.has(r.id) ? { ...r, long: true } : r)),
    spec, version: working?.version ?? 0, draft: !!b?.draft, live: b?.active?.version ?? null,
    tried: b?.tried ? { clean: b.tried.clean, why: b.tried.why, at: b.tried.at, runId: b.tried.runId } : null,
    atGoLive,
    days: s && s.kind !== "manual" ? daySet(s.kind) : [1, 2, 3, 4, 5], time: s && s.kind !== "manual" && s.time ? s.time : "09:00", manual,
    reads, can, canBy: canGroups(can, connName),
    chains, newChain: newChainHref(id, dept?.id ?? null), heads, upTo: up,
    follow: roster.crew.filter((x) => x.id !== id && roster.agents[x.id]?.stage !== "retired").map((x) => ({ id: x.id, name: x.name, when: x.schedule && x.schedule.kind !== "manual" && x.schedule.time ? schedWords(x.schedule) : null })),
    models: menu.models.map((m) => ({ id: m.id, label: m.label, provider: m.provider, on: m.id === spec?.model, ready: m.ready, why: m.ready ? undefined : `Add a ${m.providerName} key on Connections` })),
    budget: b?.budget ?? 0, ceiling: BUDGET_CEILING, monthAtPace: Math.round(spent30 * 100) / 100,
    places: chart && !(seat && seat.departmentId == null)
      ? chart.departments.map((x) => ({ id: x.id, name: x.name, spots: placeSpots(chart, x.id).filter((p) => x.id !== dept?.id || p.seatId) }))
      : null,
    boss: bossName ? (dept && boss?.departmentId === dept.id ? `${bossName} (${dept.name})` : bossName) : null,
    head,
    desk,
    versions: (b?.versions ?? []).slice(0, 8).map((v) => ({ version: v.version, note: v.note ?? "", when: when(v.createdAt, tz), active: v.active })),
    others: (b?.others ?? []).filter((o) => o.id !== id).map((o) => ({ id: o.id, name: o.name, outputName: o.outputName })),
    reports,
    runLength: {
      ready: !lengthRow.error, length: rl.length, capUsd: rl.capUsd, words: lengthWords(quick, rl), quick,
      long: { maxSteps: LONG.maxSteps, maxMinutes: LONG.maxMinutes, cap: { ...LONG.cap } },
      pace, avgLongUsd: avgLong,
    },
    longLive,
    claude,
    marks: { ...connMarks([...[...reads, ...can, ...reports].map((t) => t.conn), ...(claude ? ["github"] : [])], custom.conns), ...makerMarks() },
    playbook: !claude && b?.playbooks?.pending ? { id: b.playbooks.pending.id, version: b.playbooks.pending.version, steps: b.playbooks.pending.steps, first: !b.playbooks.active } : null,
    waiting: ((pending.data ?? []) as unknown as { id: string; title: string; agent_actions: { tool: string; run_id: string | null } | null }[])
      .map((r) => ({ id: r.id, title: String(r.title ?? ""), runId: r.agent_actions?.run_id ?? null, tool: r.agent_actions?.tool ?? "" })),
    waitingCount: pending.count ?? (pending.data ?? []).length,
    score: scoreboard({
      runs: (spend.data ?? []).map((r) => ({ at: String(r.started_at), trigger: String(r.trigger), status: String(r.status), costUsd: Number(r.cost_usd ?? 0), metrics: r.metrics })),
      picked: scoreRow.error ? null : readScore(scoreRow.data?.score),
      goals: goalsRead.goals, readings: goalsRead.readings,
      decided: (decided.data ?? []).map((d) => ({ status: String(d.status), at: String(d.decided_at ?? "") })).filter((d) => d.at),
      held: can.filter((c) => liveHas.has(c.id)).map((c) => ({ id: c.id, label: c.label })),
      standings: standings as Standing[],
      capped: (spend.data ?? []).length >= RUN_CAP,
      reactions: (reacted.data ?? []).map((r) => ({ verdict: String(r.verdict), at: String(r.created_at) })),
      applied: (applied.data ?? []).map((r) => ({ tool: String(r.tool), at: String(r.executed_at ?? "") })),
      labelOf: (type) => { const c = can.find((x) => typeOf(x.id) === type); return c?.label ?? TOOLS[type]?.label ?? type; },
      budget: b?.budget ?? 0, claude: !!claude, tz, now: roster.now,
      quiet: { orgOn: org ? org.on : null, onDuty: stageRow.error ? null : !!stageRow.data?.enabled, name: a.name },
    }),
    schedule: schedWords(s ?? undefined),
    deptIndex: dept && chart ? chart.departments.findIndex((x) => x.id === dept.id) : null,
    liveSince: (() => { const v = b?.versions.find((x) => x.active); return v ? when(v.createdAt, tz) : null; })(),
    now: roster.now,
    trust,
    life,
    retired,
    hint,
    glance: glance({
      manual, days: s && s.kind !== "manual" ? daySet(s.kind) : [], time: s && s.kind !== "manual" && s.time ? s.time : "09:00",
      next: next ? when(next, tz) : null, after, starts: startsOf ? { kind: startsOf.start.type as "button" | "event" | "approval" | "after", chain: startsOf.name } : null,
      // what it reaches now: the live version's tools, not an open draft's (that shows in the draft banner)
      // the page and agent pickers' own tools aren't named again beside the pages and agents they open
      reads: tools.filter((t) => READ_KINDS.has(t.kind) && liveHas.has(t.id) && !(t.id === "notion_read_page" && liveSpec?.notionPages.length) && !(t.id === "agent_output" && liveSpec?.readsFrom.length)).map((t) => ({ label: t.label, conn: String(t.conn), connName: connName(String(t.conn)) })),
      notionPages: (liveSpec?.notionPages ?? []).map((p) => p.label), readsFrom: (liveSpec?.readsFrom ?? []).map((r) => r.label),
      can: tools.filter((t) => t.kind === "action" && liveHas.has(t.id)).map((t) => ({ label: TOOLS[t.id]?.label ?? t.label, conn: String(t.conn), level: levelOf(t.id, (levels.data ?? []) as { tool: string; level: string }[]) })),
      saves: tools.filter((t) => t.kind === "report" && liveHas.has(t.id)).map((t) => (t.id === "report_notion_page" && liveSpec?.reportPage ? `${liveSpec.reportPage.label} (Notion)` : t.label)),
      // a repo no longer turned on for GitHub gets no work, so it isn't claimed
      claude: claude ? { repo: claude.code.repo && claude.code.repos.some((r) => r.toLowerCase() === claude.code.repo!.toLowerCase()) ? claude.code.repo : null, maxOpen: claude.code.maxOpen } : null,
    }),
  };
}

/** Its stage and training count, worked out in code from rows the page already read (its runs of the last 32 days). */
function lifeView(stage: Stage | null, at: string, runs: Parameters<typeof streak>[0], rated: Parameters<typeof verdictsOf>[0], down: Parameters<typeof turnedDownOf>[0], tz: string): LifeView | null {
  if (!stage || stage === "retired") return null;
  const since = at && !Number.isNaN(Date.parse(at)) ? at : new Date(0).toISOString();
  const s = stage === "training" ? streak(runs, verdictsOf(rated), turnedDownOf(down), since) : { good: 0, ask: null, runs: [] };
  const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: tz }).format(new Date(since));
  return {
    stage, since: day, good: s.good,
    finished: finished(stage, s.good), lines: stepLines(stage, s.good, day),
  };
}

/** The New agent page (card 420, pages instead of drawers slice 2): what a new agent may be given, read the same way as an agent's page. */
export interface NewAgentData {
  /** The department the button was pressed in, preset on the form; null on Company. */
  deptId: string | null;
  models: (SheetChoice & { provider: string })[];
  reads: SheetChoice[];
  canBy: { shown: CanGroup[]; later: CanGroup[] };
  follow: { id: string; name: string; when: string | null }[];
  /** Every department and its places; empty with no chart. */
  places: { id: string; name: string; head: string | null; spots: PlaceSpot[] }[];
  budget: number; ceiling: number;
  /** Marks for the tools and makers it shows (connection icons slice 2). */
  marks: Marks;
}

/** Null when the department named isn't on the chart. */
export async function newAgentPage(deptId: string | null): Promise<NewAgentData | null> {
  const [roster, custom, keys, shopify] = await Promise.all([getRoster(), customMenuFor(), builderModelKeys(), shopifyAppGrant().catch(() => null)]);
  const chart = roster.chart;
  if (deptId && !chart?.departments.some((x) => x.id === deptId)) return null;
  const menu = builderMenu(roster.crew, undefined, custom, keys);
  const connName = (c: string) => CONNECTIONS.find((x) => x.id === c)?.name ?? custom.conns.find((x) => x.id === c)?.name ?? c;
  // an agent that doesn't exist yet may be given only actions open to any agent an approver grants
  const can = menu.tools.filter((t) => t.kind === "action" && t.agents === "granted")
    .map((t) => shopify && t.connected && missingWrites(t.id, shopify.writes).length
      ? { id: t.id, label: TOOLS[t.id]?.label ?? t.label, on: false, ready: false, why: "Allow it in Shopify first", conn: String(t.conn), allow: allowHref(t.id, "/connections?c=shopify") }
      : { id: t.id, label: TOOLS[t.id]?.label ?? t.label, on: false, ready: t.connected, why: t.connected ? undefined : "Not connected", conn: String(t.conn) });
  const headName = (id: string) => { const h = chart ? headOf(chart, id) : null; return h?.holder === "agent" && h.agentId ? roster.byId[h.agentId]?.name ?? null : h?.holder === "owner" ? "You" : null; };
  return {
    deptId,
    models: menu.models.map((m) => ({ id: m.id, label: m.label, provider: m.provider, on: false, ready: m.ready, why: m.ready ? undefined : `Add a ${m.providerName} key on Connections` })),
    reads: menu.tools.filter((t) => READ_KINDS.has(t.kind) && t.connected && t.grantable && !t.seat && !TOOLS[t.id]?.codeOnly && t.id !== "agent_output" && t.id !== "notion_read_page")
      .map((t) => ({ id: t.id, label: t.label, on: false, ready: true, conn: String(t.conn) })),
    canBy: canGroups(can, connName),
    follow: roster.crew.filter((x) => roster.agents[x.id]?.stage !== "retired").map((x) => ({ id: x.id, name: x.name, when: x.schedule && x.schedule.kind !== "manual" && x.schedule.time ? schedWords(x.schedule) : null })),
    places: chart ? chart.departments.map((x) => ({ id: x.id, name: x.name, head: headName(x.id), spots: placeSpots(chart, x.id) })) : [],
    budget: 1, ceiling: BUDGET_CEILING,
    marks: { ...connMarks([...menu.tools.filter((t) => READ_KINDS.has(t.kind)).map((t) => String(t.conn)), ...can.map((c) => c.conn)], custom.conns), ...makerMarks() },
  };
}

/** Agent runs the page reads at most (the database serves at most 1,000 rows a request); a busier agent's cost says so. */
const RUN_CAP = 1000;
type Standing = Awaited<ReturnType<typeof standingsOf>>[number];

/** The Scoreboard, from rows the page already read in its one round. */
function scoreboard(x: {
  runs: RunRow[]; picked: Score | null; capped: boolean;
  goals: { id: string; title: string; target: number | null; measure: string | null; state: string; shape?: MeasureShape | null }[]; readings: Record<string, { day: string; value: number; status: string }[]>;
  decided: { status: string; at: string }[]; held: { id: string; label: string }[]; standings: Standing[];
  reactions: { verdict: string; at: string }[]; applied: { tool: string; at: string }[]; labelOf: (type: string) => string;
  budget: number; claude: boolean; tz: string; now: number;
  /** Why its number may have gone quiet: the org switch, whether it's on duty, its name. */
  quiet: { orgOn: boolean | null; onDuty: boolean | null; name: string };
}): ScoreboardData {
  const unitOf = (g: { measure: string | null }) => measureOf(g.measure)?.unit ?? "count";
  const latestOf = (g: { id: string; measure: string | null }) => { const r = x.readings[g.id]?.at(-1); return r ? `${fmt(r.value, unitOf(g))} so far` : null; };
  let number: NumberView | null = null;
  if (x.picked?.source === "run") number = runNumberView(x.picked, x.runs, x.tz, x.now, x.quiet);
  else if (x.picked?.source === "goal") {
    const pick = x.picked;
    const g = x.goals.find((y) => y.id === pick.goalId) ?? null;
    const m = g ? measureOf(g.measure) : null;
    number = goalNumberView(pick, g ? { title: g.title, target: g.target, unit: unitOf(g), paused: g.state === "paused", better: m && goalShape({ shape: g.shape ?? null }, m) === "ceiling" ? "down" : "up" } : null, x.readings[pick.goalId] ?? [], x.tz, x.now, x.quiet.orgOn);
  }
  // each write it holds, as core/trust.ts stands it (the same record its Allow suggestion comes from)
  const trust = x.held.flatMap((h) => {
    const st = x.standings.find((s) => s.tool === typeOf(h.id));
    return st ? [{ label: h.label, level: st.level, line: trustLine(st.level, st.standing) }] : [];
  });
  const keep = x.picked?.source === "run" ? x.picked.key : null;
  return {
    picked: x.picked, number,
    choices: numberChoices(x.runs, x.goals.filter((g) => g.state === "active").map((g) => ({ id: g.id, title: g.title, latest: latestOf(g) })), x.tz, x.now, keep),
    cost: costView(x.runs, { budget: x.budget, claude: x.claude, tz: x.tz, now: x.now, capped: x.capped }),
    approvals: approvalsView(x.decided, x.now, x.held.length > 0),
    results: resultsView({ runs: x.runs, applied: x.applied.filter((a) => a.at).map((a) => ({ label: x.labelOf(a.tool), at: a.at })), ratings: x.reactions, tz: x.tz, now: x.now }),
    trust,
  };
}
