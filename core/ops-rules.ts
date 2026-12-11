// The Ops check (docs/ops.md, decided 2026-12-11): OPERATOR checking on itself for the owner. Pure: no database, no
// email, so `npm run check:ops` can test every rule. core/ops.ts gathers the facts; this decides what is broken (Fix
// now), what is drifting (Worth a look) and what was checked and is fine, and names one fix for each. A fix is an
// existing owner action behind its own confirm, or a link to where it is fixed: nothing here changes anything.
// Error text and job outcomes are untrusted: they are shown cut, and never choose a fix (the fix comes from the
// fixed cause list below; an unknown cause gets See the runs). Slice 2 adds drift (Worth a look): spend pace, cost per
// run, department budgets, daily budget stops, idle agents, silent schedules and goals that stopped updating, and the
// Spend card's numbers. Money is added up in cents, in code.
import { liveFor } from "@/core/long-run-rules";

export type OpsLevel = "fix" | "look";

/** One fix: a link to where it is fixed, or putting one agent on or off duty (the agent page's own action, with a confirm). */
export type OpsFix =
  | { kind: "link"; label: string; href: string }
  | { kind: "duty"; label: string; agentId: string; on: boolean; confirm: { title: string; rows: { k: string; v: string }[]; note: string; go: string }; /** Several agents at once (idle agents): all taken off duty. */ agentIds?: string[] };

export interface Finding {
  /** Stable per problem, for the alert email's timing (fits status_alerts' key check). */
  key: string;
  level: OpsLevel;
  title: string;
  why: string;
  fix: OpsFix;
  fix2?: OpsFix;
  /** The key Not now saves (inbox_done): the problem plus a fingerprint of what it is, so new numbers bring it back. */
  hideKey: string;
  /** What the fingerprint is taken from, when the words hold something that moves on its own (minutes). */
  sig?: string;
}

export interface Fine { k: string; v: string }

export interface OpsAgent {
  id: string; name: string; enabled: boolean; dailyBudgetUsd: number;
  /** Retired agents can't go on duty until rehired. */ retired?: boolean;
  /** A chain that is on starts it (a schedule, a live event, after another agent). */ started?: boolean;
  createdAt?: string;
}
export interface OpsRun { id?: string; agentId: string; status: string; error: string | null; startedAt: string; trigger: string; costUsd?: number; summary?: string | null; hops?: number | null }
/** Spend for the Spend card and the pace check, from the usage ledger, in cents. */
export interface OpsSpend {
  /** The last 30 days in the business's time zone, oldest first (today last). */
  days: { day: string; cents: number }[];
  monthCents: number; lastMonthCents: number;
  /** "December", "November". */
  monthWord: string; lastMonthWord: string;
  /** The first day of last month, "2026-11-01", in the business's time zone. */
  lastMonthStart: string;
  dayOfMonth: number; daysInMonth: number;
  /** This month, by agent. */
  byAgent: Record<string, number>;
}
export interface OpsJob { kind: string; outcome: string | null; failedAt: string }
export interface OpsDept {
  id: string; name: string;
  /** An agent of it is on duty, so its report has something to say (an all-off department saves an empty report, no payer needed). */
  staffed: boolean;
  /** The head seat's agent, if an agent holds it. */
  headAgent: string | null;
}

export interface OpsFacts {
  now: number;
  /** The business's time zone, for dates in the words. */
  tz: string;
  agents: OpsAgent[];
  /** Real runs of the last RUN_DAYS, newest first. */
  runs: OpsRun[];
  /** Jobs that failed in the last JOB_DAYS. */
  failedJobs: OpsJob[];
  overdueJobs: { count: number; oldestDue: string | null };
  paused: { id: string; name: string; why: string | null; custom: boolean }[];
  /** Connections signed in (paused ones included). */
  connections: number;
  refused: { count: number; latest: string | null };
  /** Null when the switch can't be read (no row yet is off, as the scheduler reads it). */
  orgOn: boolean | null;
  orgSince: string | null;
  /** Scheduled chains that are on (they start only while the org switch is on). */
  scheduledChains: number;
  /** Null before the org chart migration. */
  depts: OpsDept[] | null;
  companyAgent: string | null;
  /** Not now taps of the last HIDE_DAYS (inbox_done keys starting `ops:`). */
  hidden: string[];
  unread: string[];
  /** When the run list was cut short by its row cap: the oldest run read. Checks that need older runs wait. */
  runsFrom?: number;
  /** Null when the usage ledger can't be read. */
  spend?: OpsSpend | null;
  /** Departments with a monthly budget, and what their agents spent this month. */
  budgets?: { id: string; name: string; budgetUsd: number; spentCents: number }[];
  /** Scheduled chains that are on, with the firings due in the last SILENT_HOURS (bar the last half hour) and how many started. */
  schedules?: { key: string; name: string; due: number; fired: number; lastDue: number | null }[];
  /** Active goals and the day of their newest reading. */
  goals?: { id: string; title: string; deptId: string; lastDay: string | null; createdAt: string }[];
  /** Approval cards that expired unanswered in the last 7 days, and the hours a card waits before it does. */
  expiredApprovals?: { count: number; hours: number };
  /** Lessons and skill suggestions that expire within EXPIRE_SOON_DAYS. */
  expiring?: { lessons: number; skills: number };
  /** Kept Handbook pages past Still true? (90 days unlooked at), and the most days of them. */
  handbookStale?: { count: number; days: number };
  /** Connections signed in for over UNUSED_DAYS that no run or card used in that time. */
  unused?: { id: string; name: string }[];
  /** How many connections the unused check could judge (0: the Connections line says nothing). */
  connChecked?: number;
}

/** Thresholds, in one place (decided 2026-12-11). */
export const OPS_RULES = {
  /** Runs read for the in-a-row and repeating checks. */
  RUN_DAYS: 14,
  /** Failures grouped by cause over this many days. */
  JOB_DAYS: 3,
  /** The same cause this many times is one Fix-now row. */
  REPEAT_MIN: 2,
  /** An agent's last this-many finished runs all failed. */
  IN_A_ROW: 3,
  /** A job due this long ago and still not started counts as late (dispatch runs every 15 minutes, up to 15 late). */
  OVERDUE_MIN: 45,
  /** Not now hides a row this long, or until what it says changes. */
  HIDE_DAYS: 7,
  /** An alert is emailed again at most this often while its problem lasts. */
  REALERT_HOURS: 24,
  /** Runs read for the cost-per-run check: the last week against the 3 weeks before. */
  COST_DAYS: 28,
  /** Spend pace: on pace for this many times last month, and at least this much more. */
  PACE_RATIO: 1.5, PACE_MIN_USD: 5,
  /** Cost per run: this many times its 3 weeks before, at least this much a run. */
  RUN_COST_RATIO: 2, RUN_COST_MIN_USD: 0.05,
  /** A department budget this far used, with at least this many days left in the month. */
  BUDGET_SHARE: 0.8, BUDGET_DAYS_LEFT: 7,
  /** An agent stopped by its daily budget on this many of the last 7 days. */
  BUDGET_STOP_DAYS: 3,
  /** Approvals that expired unanswered in a week before it's worth a look ("your Inbox is the bottleneck"). */
  EXPIRED_MIN: 3,
  /** Lessons and skill suggestions this close to expiring. */
  EXPIRE_SOON_DAYS: 2,
  /** A connection no run or card used in this many days. */
  UNUSED_DAYS: 30,
  /** On duty, nothing starts it, no run in this many days (and on the crew at least as long). */
  IDLE_DAYS: 14,
  /** A scheduled chain due in the last this many hours that never started. */
  SILENT_HOURS: 48,
  /** A goal with no reading for this many days, while the org is on. */
  GOAL_DAYS: 3,
} as const;

/** What a background job is, in words; an unknown kind reads as a background job. */
export const JOB_LABEL: Record<string, string> = {
  report: "A daily report", chain_step: "A chain step", handoff: "A hand-off", run_continue: "A long run’s next part",
  answer: "A follow-up to your answer", shopify_privacy: "A Shopify privacy request",
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const keyPart = (s: string) => s.toLowerCase().replace(/[^a-z0-9_]/g, "_").slice(0, 40);
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const hash = (s: string) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };

/** The first sentence of an error, with dates, numbers, ids and quotes taken out, so the same failure groups as one cause. */
export function causeOf(text: string | null): string {
  const first = (text ?? "").replace(/\s+/g, " ").trim().split(/(?<=[.!?])\s/)[0] ?? "";
  return first.toLowerCase()
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "#")
    .replace(/["“”`][^"“”`]{0,80}["“”`]/g, "#")
    .replace(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? +\d/g, "#")
    .replace(/\d+([.,:]\d+)*/g, "#")
    .replace(/#+/g, "#")
    .slice(0, 80);
}

/** Outside text with its links and addresses taken out: it is shown on the page and emailed, and never offers a place to go. */
const unlinked = (text: string) => text.replace(/\b(?:https?:\/\/|www\.)\S+/gi, "[link]").replace(/[^\s@]+@[^\s@]+\.[a-z]{2,}/gi, "[address]").replace(/\b[a-z0-9-]+(\.[a-z0-9-]+)*\.(com|net|org|io|app|dev|co|ai|xyz)\b\S*/gi, "[link]");
/** The error shown on a row: links taken out, cut, and marked as the run's own words. */
const quoted = (text: string | null) => `“${cut(unlinked((text ?? "").replace(/\s+/g, " ").trim()) || "No reason given.", 140)}”`;

const SIGN_IN = /sign in again|signed out|refused the (key|sign-in)|\b401\b|unauthori[sz]ed|invalid_grant|token (has )?(expired|been revoked|revoked)/i;
const CLAUDE_NO_RESULT = /^no result from the claude session/i;

const dayIn = (tz: string) => (iso: string) => { try { return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: tz }); } catch { return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }); } };

/** The fix for a run's failure, from a fixed list of causes; anything else opens its runs. */
function runFix(cause: string, agent: OpsAgent): OpsFix {
  if (CLAUDE_NO_RESULT.test(cause)) return { kind: "link", label: "Check the routine", href: `/agents/${encodeURIComponent(agent.id)}` };
  if (SIGN_IN.test(cause)) return { kind: "link", label: "Sign in again", href: "/connections" };
  return { kind: "link", label: "See the runs", href: `/activity?status=failed&q=${encodeURIComponent(agent.id)}` };
}

const offDuty = (a: OpsAgent, why: string): OpsFix => ({
  kind: "duty", label: "Take off duty", agentId: a.id, on: false,
  confirm: { title: `Take ${a.name} off duty?`, rows: [{ k: "Why", v: why }, { k: "Its runs", v: "Skipped at $0 until you put it back" }], note: "Nothing else changes. Its tools, desk and Can do stay as they are.", go: "Take off duty" },
});
const onDuty = (a: OpsAgent, seat: string, starts: string): OpsFix => ({
  kind: "duty", label: `Put ${a.name} on duty`, agentId: a.id, on: true,
  confirm: { title: `Put ${a.name} on duty?`, rows: [{ k: "Seat", v: seat }, { k: "Daily budget", v: `$${a.dailyBudgetUsd.toFixed(2)}` }, { k: "Starts", v: starts }], note: `${a.name} keeps the tools and Can do levels it has now. Take it off duty any time on its page.`, go: "Put on duty" },
});

/** Everything the Ops check finds, Fix now first, then Worth a look, with Not now taps left out. */
export function opsFindings(f: OpsFacts): Finding[] {
  const out: Omit<Finding, "hideKey">[] = [];
  const day = dayIn(f.tz);
  const byId = new Map(f.agents.map((a) => [a.id, a]));
  const on = (id: string | null) => !!id && !!byId.get(id)?.enabled;

  // reports nobody on duty can write (a department's head, else the company seat, pays for it)
  if (f.depts && f.orgOn !== false) {
    const company = f.companyAgent ? byId.get(f.companyAgent) ?? null : null;
    if (!on(f.companyAgent)) {
      for (const d of f.depts.filter((x) => x.staffed && !on(x.headAgent))) {
        const head = d.headAgent ? byId.get(d.headAgent) ?? null : null;
        out.push({
          key: `report:${keyPart(d.id)}`, level: "fix", title: `${d.name}’s daily report isn’t written`,
          why: head ? `No agent on duty holds the head seat: ${head.name} is off duty, and so is the company seat.` : `No agent holds ${d.name}’s head seat, and the company seat has no agent on duty.`,
          fix: head && !head.retired ? onDuty(head, `Head of ${d.name}`, "Its schedule and the daily report") : { kind: "link", label: "Seat a head", href: `/dept/${encodeURIComponent(d.id)}?tab=agents` },
        });
      }
      if (f.depts.some((x) => x.staffed)) {
        out.push({
          key: "co_report", level: "fix", title: "The company report isn’t written",
          why: company ? `${company.name} holds the company seat and is off duty.` : "No agent holds the company seat.",
          fix: company && !company.retired ? onDuty(company, "The company seat", "Its schedule and the company report") : { kind: "link", label: "Seat an agent", href: "/" },
        });
      }
    }
  }

  // the org switch is off, so nothing scheduled starts
  if (f.orgOn === false && f.scheduledChains > 0) {
    out.push({ key: "org_off", level: "fix", title: "Nothing scheduled is running", why: `The org switch is off${f.orgSince ? ` since ${day(f.orgSince)}` : ""}, so ${plural(f.scheduledChains, "scheduled chain")} don’t start.`, fix: { kind: "link", label: "Open the switch", href: "/settings/schedule" } });
  }

  for (const p of f.paused) {
    out.push({ key: `paused:${keyPart(p.id)}`, level: "fix", title: `${p.name} stopped working`, why: `${p.why ? `${cut(unlinked(p.why), 160)}. ` : ""}Agents that use it skip those tools until ${p.custom ? "you accept the change" : "you sign in again"}.`, fix: { kind: "link", label: p.custom ? "Open it" : "Sign in again", href: `/connections/${encodeURIComponent(p.id)}` } });
  }

  if (f.overdueJobs.count) {
    const mins = f.overdueJobs.oldestDue ? Math.max(0, Math.round((f.now - Date.parse(f.overdueJobs.oldestDue)) / 6e4)) : null;
    out.push({ key: "overdue_jobs", level: "fix", title: `${plural(f.overdueJobs.count, "job")} waiting past ${f.overdueJobs.count === 1 ? "its" : "their"} time`, why: `${mins != null ? `The oldest was due ${mins} minutes ago. ` : ""}The scheduler may not be running: check the dispatch schedule where OPERATOR is hosted.`, fix: { kind: "link", label: "See the runs", href: "/activity#runs" }, sig: `${f.overdueJobs.count}` });
  }

  // background jobs that failed, one row per kind and cause
  const jobs = new Map<string, OpsJob[]>();
  for (const j of f.failedJobs) { const k = `${j.kind}|${causeOf(j.outcome)}`; jobs.set(k, [...(jobs.get(k) ?? []), j]); }
  for (const [k, js] of jobs) {
    const kind = js[0].kind, since = js.map((j) => j.failedAt).sort()[0];
    out.push({
      key: `job:${keyPart(kind).slice(0, 26)}_${hash(k).slice(0, 6)}`, level: js.length >= OPS_RULES.REPEAT_MIN ? "fix" : "look",
      title: js.length >= OPS_RULES.REPEAT_MIN ? `${JOB_LABEL[kind] ?? "A background job"} failed ${js.length} times` : `${JOB_LABEL[kind] ?? "A background job"} failed`,
      why: `${js.length >= OPS_RULES.REPEAT_MIN ? `Same cause each time since ${day(since)}` : `On ${day(since)}`}: ${quoted(js[0].outcome)}`,
      fix: { kind: "link", label: "See the runs", href: "/activity#runs" },
    });
  }

  // agents whose last runs all failed, then the same failure repeating
  const runSince = f.now - OPS_RULES.RUN_DAYS * 864e5;
  const finished = f.runs.filter((r) => r.trigger !== "preview" && (r.status === "ok" || r.status === "failed") && Date.parse(r.startedAt) >= runSince);
  const covered = new Set<string>();
  for (const a of f.agents.filter((x) => x.enabled)) {
    const last = finished.filter((r) => r.agentId === a.id).slice(0, OPS_RULES.IN_A_ROW);
    if (last.length < OPS_RULES.IN_A_ROW || last.some((r) => r.status !== "failed")) continue;
    covered.add(a.id);
    const causes = new Set(last.map((r) => causeOf(r.error)));
    const cause = last[0].error ?? "";
    out.push({
      key: `row:${keyPart(a.id)}`, level: "fix", title: `${a.name}’s last ${OPS_RULES.IN_A_ROW} runs failed`,
      why: causes.size === 1 ? `Same cause each time: ${quoted(cause)}` : `Latest: ${quoted(cause)}`,
      fix: runFix(cause, a), fix2: offDuty(a, `Its last ${OPS_RULES.IN_A_ROW} runs failed`),
    });
  }
  const since = f.now - OPS_RULES.JOB_DAYS * 864e5;
  const groups = new Map<string, OpsRun[]>();
  for (const r of finished) {
    // an agent off duty runs nothing on its own, so its old failures aren't something to fix now
    if (r.status !== "failed" || covered.has(r.agentId) || !on(r.agentId) || Date.parse(r.startedAt) < since) continue;
    const k = `${r.agentId}|${causeOf(r.error)}`; groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  let single = 0; const singleBy = new Set<string>();
  for (const [k, rs] of groups) {
    const a = byId.get(rs[0].agentId) ?? { id: rs[0].agentId, name: rs[0].agentId, enabled: false, dailyBudgetUsd: 0 };
    if (rs.length < OPS_RULES.REPEAT_MIN) { single += rs.length; singleBy.add(a.name); continue; }
    out.push({ key: `runs:${keyPart(a.id).slice(0, 30)}_${hash(k).slice(0, 6)}`, level: "fix", title: `${a.name} failed ${rs.length} times the same way`, why: `Since ${day(rs[rs.length - 1].startedAt)}: ${quoted(rs[0].error)}`, fix: runFix(rs[0].error ?? "", a) });
  }
  if (single) out.push({ key: "failed_runs", level: "look", title: `${plural(single, "run")} failed in the last ${OPS_RULES.JOB_DAYS} days`, why: `By ${[...singleBy].slice(0, 6).join(", ")}. Each failed once, for its own reason.`, fix: { kind: "link", label: "See the runs", href: "/activity?status=failed" } });

  // runs that never finished: one row per agent, opening its latest stuck run
  const stuck = new Map<string, OpsRun[]>();
  for (const r of f.runs) {
    const age = f.now - Date.parse(r.startedAt);
    if (r.status === "running" && r.trigger !== "preview" && age > liveFor(r.hops) && age < 7 * 864e5) stuck.set(r.agentId, [...(stuck.get(r.agentId) ?? []), r]);
  }
  for (const [id, rs] of stuck) {
    const a = byId.get(id);
    out.push({ key: `stuck:${keyPart(id)}`, level: "fix", title: rs.length > 1 ? `${rs.length} of ${a?.name ?? id}’s runs never finished` : `${a?.name ?? id}’s run never finished`, why: `It passed its time limit without writing a result${rs.length > 1 ? "" : ` (started ${day(rs[0].startedAt)})`}. Nothing it was doing will go on by itself.`, fix: rs[0].id ? { kind: "link", label: "See the run", href: `/runs/${encodeURIComponent(rs[0].id)}` } : { kind: "link", label: "See the runs", href: `/activity?q=${encodeURIComponent(id)}` }, sig: `${rs.length}|${rs[0].id ?? ""}` });
  }

  out.push(...driftFindings(f, byId, day));
  out.push(...upkeepFindings(f));

  if (f.refused.count) out.push({ key: "refused", level: "look", title: `${plural(f.refused.count, "action")} refused by the gateway in the last day`, why: f.refused.latest ? `Latest: ${quoted(f.refused.latest)}` : "Over a cap, or to someone agents may not contact or pay.", fix: { kind: "link", label: "See what was refused", href: "/inbox#history" } });
  for (const u of f.unread) out.push({ key: `unread:${keyPart(u)}`, level: "look", title: `Couldn’t check ${u}`, why: "Its migration may not be applied yet.", fix: { kind: "link", label: "See the runs", href: "/activity" } });

  const hidden = new Set(f.hidden);
  // a Fix-now row first, then Worth a look; within each, the order above
  return out
    .map((x) => ({ ...x, hideKey: hideKeyOf(x) }))
    .filter((x) => !hidden.has(x.hideKey))
    .sort((a, b) => (a.level === b.level ? 0 : a.level === "fix" ? -1 : 1));
}

/** Not now's key: `ops:<key>|<fingerprint of title and why>` (the shape the Inbox's Done keys take). */
export const hideKeyOf = (x: { key: string; title: string; why: string; sig?: string }) => `ops:${x.key}|${hash(x.sig ?? `${x.title}\n${x.why}`)}`;
export const isHideKey = (k: unknown): k is string => typeof k === "string" && /^ops:[a-z][a-z0-9_]{1,30}(:[a-z0-9_]{1,40})?\|[0-9a-z]{1,8}$/.test(k);

/** What was checked and is fine, each with its number: so "all clear" is something you can see. */
export function opsFine(f: OpsFacts, found: readonly Finding[]): Fine[] {
  const has = (prefix: string) => found.some((x) => x.key === prefix || x.key.startsWith(`${prefix}:`) || x.key.startsWith(`${prefix}_`));
  const out: Fine[] = [];
  const read = (t: string) => !f.unread.includes(t);
  if (!f.overdueJobs.count && read("jobs")) out.push({ k: "Scheduler", v: "on time" });
  if (!f.paused.length && f.connections && read("connections")) out.push({ k: "Sign-ins", v: `${f.connections} of ${f.connections} working` });
  const real = f.runs.filter((r) => r.trigger !== "preview" && (r.status === "ok" || r.status === "failed") && Date.parse(r.startedAt) >= f.now - OPS_RULES.RUN_DAYS * 864e5);
  if (!has("row") && !has("runs") && !has("failed_runs") && read("runs")) out.push({ k: "Runs", v: `${real.length} in ${OPS_RULES.RUN_DAYS} days, ${real.filter((r) => r.status === "failed").length} failed` });
  if (!f.failedJobs.length && read("jobs")) out.push({ k: "Background jobs", v: `none failed in ${OPS_RULES.JOB_DAYS} days` });
  if (!f.refused.count && read("approvals")) out.push({ k: "Gateway", v: "nothing refused in the last day" });
  if (f.depts && !has("report") && !has("co_report") && f.depts.some((d) => d.staffed)) out.push({ k: "Reports", v: "someone on duty writes each one" });
  if (f.orgOn) out.push({ k: "Org switch", v: "on" });
  if (f.spend && !has("pace") && !has("run_cost")) out.push({ k: "Spend", v: `${usd(f.spend.monthCents / 100)} so far in ${f.spend.monthWord}, on a steady pace` });
  if (f.budgets && !has("dept_budget")) out.push({ k: "Budgets", v: f.budgets.length ? "no department near its budget" : "no department budgets set" });
  if (!has("budget_stops") && read("runs")) out.push({ k: "Daily budgets", v: "no agent stopped often this week" });
  if (f.schedules && f.orgOn && !has("silent")) out.push({ k: "Schedules", v: `${plural(f.schedules.length, "scheduled chain")}, each started on time` });
  if (f.expiredApprovals && !has("approvals_expired")) out.push({ k: "Approvals", v: f.expiredApprovals.count ? `${plural(f.expiredApprovals.count, "card")} expired this week` : "none expired this week" });
  if (f.expiring && !has("lessons_expiring") && !has("skills_expiring")) out.push({ k: "Suggestions", v: "no lesson or skill about to expire" });
  if (f.handbookStale && !has("handbook_stale")) out.push({ k: "Handbook", v: "every kept page looked at in 90 days" });
  if (f.unused && f.connChecked && !has("unused")) out.push({ k: "Connections", v: `each used in the last ${OPS_RULES.UNUSED_DAYS} days` });
  if (f.goals && f.orgOn && !has("goal")) out.push({ k: "Goals", v: f.goals.length ? `${plural(f.goals.length, "goal")}, each read in the last ${OPS_RULES.GOAL_DAYS} days` : "none active" });
  return out;
}

/** The header's counts. */
export const opsCounts = (found: readonly Finding[]) => ({ fix: found.filter((x) => x.level === "fix").length, look: found.filter((x) => x.level === "look").length });

/** The Fix-now rows to email now: not emailed within REALERT_HOURS. Worth-a-look rows never email. */
export function alertsDue(found: readonly Finding[], lastSent: Record<string, string>, now = Date.now()): Finding[] {
  return found.filter((p) => p.level === "fix" && !(lastSent[p.key] && now - Date.parse(lastSent[p.key]) < OPS_RULES.REALERT_HOURS * 3.6e6));
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** One email for the Fix-now rows due, each with its fix. Links open the Ops check on this app's Activity page. */
export function alertEmail(due: readonly Finding[], origin: string): { subject: string; html: string; text: string } {
  const subject = due.length === 1 ? `Ops check: ${due[0].title}` : `Ops check: ${due.length} things to fix`;
  const fixOf = (p: Finding) => `Fix: ${p.fix.label.replace(/^./, (c) => c.toLowerCase())}.`;
  const link = `${origin}/activity#ops`;
  return {
    subject: subject.slice(0, 150),
    text: `${due.map((p) => `${p.title}. ${p.why} ${fixOf(p)}`).join("\n\n")}\n\nOpen the Ops check: ${link}`,
    html: `${due.map((p) => `<p><b>${esc(p.title)}.</b> ${esc(p.why)} ${esc(fixOf(p))}</p>`).join("")}<p><a href="${esc(link)}">Open the Ops check</a></p>`,
  };
}

const usd = (n: number) => `$${(Math.round(n * 100) / 100).toFixed(2)}`;
const usd0 = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const times = (n: number) => `${(Math.round(n * 10) / 10).toString()} times`;
const dayKey = (tz: string, ms: number) => { try { return new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(ms)); } catch { return new Date(ms).toISOString().slice(0, 10); } };

/** What is drifting (Worth a look): nothing is stopped, but money or time is going somewhere it shouldn't. */
function driftFindings(f: OpsFacts, byId: Map<string, OpsAgent>, day: (iso: string) => string): Omit<Finding, "hideKey">[] {
  const out: Omit<Finding, "hideKey">[] = [];
  const nameOf = (id: string) => byId.get(id)?.name ?? id;
  const runsOf = (id: string) => `/activity?q=${encodeURIComponent(id)}`;

  // spending faster than last month
  const sp = f.spend;
  // (not before the 3rd, when one day's spend is the whole month, nor when last month wasn't lived in full)
  const fullLast = !!sp && f.agents.some((a) => !!a.createdAt && dayKey(f.tz, Date.parse(a.createdAt)) <= sp.lastMonthStart);
  if (sp && sp.dayOfMonth >= 3 && sp.lastMonthCents > 0 && fullLast) {
    const pace = (sp.monthCents / sp.dayOfMonth) * sp.daysInMonth / 100, last = sp.lastMonthCents / 100;
    if (pace >= last * OPS_RULES.PACE_RATIO && pace - last >= OPS_RULES.PACE_MIN_USD) {
      const top = Object.entries(sp.byAgent).sort((a, b) => b[1] - a[1])[0];
      out.push({
        key: "pace", level: "look", title: "Spending faster than last month",
        why: `${usd(sp.monthCents / 100)} so far in ${sp.monthWord}, on pace for ${usd0(pace)}. ${sp.lastMonthWord} was ${usd0(last)}.${top ? ` ${nameOf(top[0])} is ${usd(top[1] / 100)} of it.` : ""}`,
        fix: top ? { kind: "link", label: `See ${nameOf(top[0])}’s runs`, href: runsOf(top[0]) } : { kind: "link", label: "See the runs", href: "/activity#runs" },
        sig: `${sp.monthWord}|${Math.floor(pace / last / 0.5)}`,
      });
    }
  }

  // an agent's runs cost far more this week than the 3 weeks before
  const weekAgo = f.now - 7 * 864e5, monthAgo = f.now - OPS_RULES.COST_DAYS * 864e5;
  for (const a of f.agents.filter((x) => x.enabled)) {
    const paid = f.runs.filter((r) => r.agentId === a.id && r.trigger !== "preview" && (r.status === "ok" || r.status === "failed") && (r.costUsd ?? 0) > 0 && Date.parse(r.startedAt) >= monthAgo);
    const now = paid.filter((r) => Date.parse(r.startedAt) >= weekAgo), before = paid.filter((r) => Date.parse(r.startedAt) < weekAgo);
    if (now.length < 2 || before.length < 3 || (f.runsFrom && f.runsFrom > monthAgo)) continue;
    const avg = (rs: OpsRun[]) => rs.reduce((t, r) => t + Math.round((r.costUsd ?? 0) * 1e4), 0) / rs.length / 1e4;
    const a1 = avg(now), a0 = avg(before);
    if (a1 < OPS_RULES.RUN_COST_MIN_USD || a1 < a0 * OPS_RULES.RUN_COST_RATIO) continue;
    out.push({
      key: `run_cost:${keyPart(a.id)}`, level: "look", title: `${a.name}’s runs cost ${times(a1 / a0)} more`,
      why: `${usd(a1)} a run this week, up from ${usd(a0)} over the 3 weeks before. A bigger model or a longer job does this.`,
      fix: { kind: "link", label: "Open its page", href: `/agents/${encodeURIComponent(a.id)}` }, sig: `${Math.round((a1 / a0) * 2)}`,
    });
  }

  // a department near its monthly budget, with time left in the month
  if (sp && f.budgets) {
    const left = sp.daysInMonth - sp.dayOfMonth;
    for (const b of f.budgets) {
      if (!(b.budgetUsd > 0)) continue;
      const share = b.spentCents / 100 / b.budgetUsd;
      if (share < OPS_RULES.BUDGET_SHARE || (share < 1 && left < OPS_RULES.BUDGET_DAYS_LEFT)) continue;
      const used = share >= 1;
      out.push({
        key: `dept_budget:${keyPart(b.id)}`, level: used ? "fix" : "look",
        title: used ? `${b.name} used up its monthly budget` : `${b.name} has used ${Math.floor(share * 100)}% of its budget`,
        why: `${usd(b.spentCents / 100)} of ${usd(b.budgetUsd)}, with ${plural(left, "day")} left in ${sp.monthWord}.${used ? " Its agents’ runs are skipped at $0 until next month." : ""}`,
        fix: { kind: "link", label: "Change the budget", href: `/dept/${encodeURIComponent(b.id)}/settings` }, sig: `${sp.monthWord}|${Math.min(10, Math.floor(share * 10))}`,
      });
    }
  }

  // stopped by its daily budget on several days this week
  for (const a of f.agents.filter((x) => x.enabled)) {
    const days = new Set(f.runs.filter((r) => r.agentId === a.id && r.status === "skipped" && /^Daily budget of /.test(r.summary ?? "") && Date.parse(r.startedAt) >= weekAgo).map((r) => r.startedAt.slice(0, 10)));
    // a daily budget resets at midnight UTC (core/runs.ts), so its days are UTC days
    if (days.size < OPS_RULES.BUDGET_STOP_DAYS) continue;
    out.push({
      key: `budget_stops:${keyPart(a.id)}`, level: "look", title: `${a.name} hit its daily budget on ${days.size} of the last 7 days`,
      why: `Its daily budget is ${usd(a.dailyBudgetUsd)}. Runs after it are skipped at $0, so some of its work waits for the next day.`,
      fix: { kind: "link", label: "Change the budget", href: `/agents/${encodeURIComponent(a.id)}?change=runs` }, sig: `${days.size}`,
    });
  }

  // on duty with nothing to do: no chain starts it and it hasn't run in IDLE_DAYS
  const idleSince = f.now - OPS_RULES.IDLE_DAYS * 864e5;
  const ran = new Set(f.runs.filter((r) => r.trigger !== "preview" && r.status !== "skipped" && Date.parse(r.startedAt) >= idleSince).map((r) => r.agentId));
  const idle = f.agents.filter((a) => a.enabled && !a.started && !ran.has(a.id) && (!a.createdAt || Date.parse(a.createdAt) < idleSince));
  // without the saved chains nothing can be said about what starts an agent
  if (idle.length && !f.unread.includes("chains") && !(f.runsFrom && f.runsFrom > idleSince)) {
    const lastRun = (id: string) => f.runs.find((r) => r.agentId === id && r.trigger !== "preview" && r.status !== "skipped");
    const names = idle.map((a) => a.name);
    out.push({
      key: "idle", level: "look", title: idle.length === 1 ? `${idle[0].name} is on duty with nothing to do` : `${idle.length} agents on duty with nothing to do`,
      why: `Nothing starts ${idle.length === 1 ? "it" : "them"} and ${idle.length === 1 ? "it hasn’t" : "none has"} run in ${OPS_RULES.IDLE_DAYS} days: ${names.slice(0, 8).join(", ")}${names.length > 8 ? ` and ${names.length - 8} more` : ""}.`,
      fix: {
        kind: "duty", label: idle.length === 1 ? "Take off duty" : "Take them off duty", agentId: idle[0].id, on: false, agentIds: idle.map((a) => a.id),
        confirm: {
          title: idle.length === 1 ? `Take ${idle[0].name} off duty?` : `Take ${idle.length} agents off duty?`,
          rows: idle.slice(0, 12).map((a) => { const r = lastRun(a.id); return { k: a.name, v: r ? `Last ran ${day(r.startedAt)}` : `No run in ${OPS_RULES.IDLE_DAYS} days` }; }),
          note: "No schedule, chain or live event starts these agents. They keep everything; put any back on duty from its page.",
          go: idle.length === 1 ? "Take off duty" : `Take ${idle.length} off duty`,
        },
      },
      sig: idle.map((a) => a.id).sort().join(","),
    });
  }

  // a scheduled chain that was due and never started (only while the org is on: the switch row covers off)
  if (f.orgOn) {
    for (const c of f.schedules ?? []) {
      if (c.due < 1 || c.fired > 0) continue;
      out.push({
        key: `silent:${keyPart(c.key)}`, level: "look", title: `${c.name} didn’t start on schedule`,
        why: `It was due ${c.due === 1 ? "once" : `${c.due} times`} in the last ${OPS_RULES.SILENT_HOURS} hours${c.lastDue ? `, last on ${day(new Date(c.lastDue).toISOString())}` : ""}, and no run started.`,
        fix: { kind: "link", label: "Open the chains", href: "/settings/schedule#chains" }, sig: `${c.lastDue ?? ""}`,
      });
    }
    // a goal that stopped updating
    const cutoff = dayKey(f.tz, f.now - OPS_RULES.GOAL_DAYS * 864e5);
    for (const g of f.goals ?? []) {
      if (Date.parse(g.createdAt) > f.now - OPS_RULES.GOAL_DAYS * 864e5) continue;
      if (g.lastDay && g.lastDay > cutoff) continue;
      out.push({
        key: `goal:${keyPart(g.id).slice(0, 36)}`, level: "look", title: `${cut(g.title, 60)} stopped updating`,
        why: g.lastDay ? `No reading since ${day(`${g.lastDay}T12:00:00Z`)}, so its chart and the morning brief show old numbers.` : `No reading in 30 days or more, so its chart shows old numbers.`,
        fix: { kind: "link", label: "Open the goal", href: `/dept/${encodeURIComponent(g.deptId)}?tab=goals` }, sig: g.lastDay ?? "none",
      });
    }
  }
  return out;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** The Spend card's numbers from ledger rows (cents, worked out in code): the last 30 days, this month and last, by agent. */
/** Upkeep (Worth a look): things that quietly go stale unless a person looks. */
function upkeepFindings(f: OpsFacts): Omit<Finding, "hideKey">[] {
  const out: Omit<Finding, "hideKey">[] = [];
  const ex = f.expiredApprovals;
  if (ex && ex.count >= OPS_RULES.EXPIRED_MIN) out.push({
    key: "approvals_expired", level: "look", title: `${plural(ex.count, "approval")} expired unanswered this week`,
    why: `Nobody decided ${ex.count === 1 ? "it" : "them"} within ${ex.hours} hours, so that work was dropped. Your Inbox is the bottleneck: approving from your phone helps.`,
    fix: { kind: "link", label: "Open the Inbox", href: "/inbox" }, sig: `${ex.count}`,
  });
  const soon = f.expiring;
  if (soon?.lessons) out.push({
    key: "lessons_expiring", level: "look", title: `${plural(soon.lessons, "lesson")} expire${soon.lessons === 1 ? "s" : ""} in ${OPS_RULES.EXPIRE_SOON_DAYS} days`,
    why: `What your agents suggested they learned goes away unless someone keeps it.`,
    fix: { kind: "link", label: "See the lessons", href: "/inbox?show=learned" }, sig: `${soon.lessons}`,
  });
  if (soon?.skills) out.push({
    key: "skills_expiring", level: "look", title: `${plural(soon.skills, "skill suggestion")} expire${soon.skills === 1 ? "s" : ""} in ${OPS_RULES.EXPIRE_SOON_DAYS} days`,
    why: `Steps your agents suggested go away unless you keep them.`,
    fix: { kind: "link", label: "See the skills", href: "/skills" }, sig: `${soon.skills}`,
  });
  const hb = f.handbookStale;
  if (hb?.count) out.push({
    key: "handbook_stale", level: "look", title: `${plural(hb.count, "Handbook page")} to recheck`,
    why: `${hb.count === 1 ? "It hasn’t" : "They haven’t"} been looked at in 90 days or more (the oldest ${hb.days}). Agents still read ${hb.count === 1 ? "it" : "them"} as true.`,
    fix: { kind: "link", label: "Open the Handbook", href: "/handbook#waiting" }, sig: `${hb.count}`,
  });
  const un = f.unused ?? [];
  if (un.length) {
    const names = un.map((c) => c.name);
    out.push({
      key: "unused", level: "look", title: un.length === 1 ? `${un[0].name} isn’t used` : `${un.length} connections aren’t used`,
      why: `No agent used ${un.length === 1 ? "it" : "them"} in ${OPS_RULES.UNUSED_DAYS} days: ${names.slice(0, 6).join(", ")}${names.length > 6 ? ` and ${names.length - 6} more` : ""}. Give ${un.length === 1 ? "it" : "them"} to an agent, or disconnect what you don’t need.`,
      fix: { kind: "link", label: "Open Connections", href: "/connections" }, sig: un.map((c) => c.id).sort().join(","),
    });
  }
  return out;
}

/** Read every day by code outside any run (daily numbers, the brief, goal readings), or by agents in Claude through their routine. */
export const USED_ELSEWHERE: ReadonlySet<string> = new Set(["shopify", "mercury", "github"]);

/**
 * The connections the unused check asks about: signed in over UNUSED_DAYS ago, not paused, not read by code every day, no
 * card used one of its write tools, no goal or saved event chain names it, and with tools a run's steps would show
 * (`toolsOf` null: it can't tell, so it says nothing). The query for each is then one look at run_steps.
 */
export function unusedCandidates(conns: readonly { id: string; paused_at: string | null; connected_at: string | null }[], now: number,
  x: { toolsOf: (id: string) => readonly string[] | null; actedOn: ReadonlySet<string>; named: string }): string[] {
  return conns.filter((c) => !c.paused_at && !!c.connected_at && Date.parse(c.connected_at) < now - OPS_RULES.UNUSED_DAYS * 864e5
    && !USED_ELSEWHERE.has(c.id) && !x.actedOn.has(c.id) && !x.named.includes(c.id) && x.toolsOf(c.id) != null).map((c) => c.id).slice(0, 20);
}

export function spendOf(rows: readonly { agentId: string; cents: number; at: string }[], now: number, tz: string): OpsSpend {
  const today = dayKey(tz, now);
  const [y, m, d] = today.split("-").map(Number);
  const month = today.slice(0, 7), lastMonth = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
  const days = Array.from({ length: 30 }, (_, i) => dayKey(tz, now - (29 - i) * 864e5));
  const perDay = new Map<string, number>(), byAgent: Record<string, number> = {};
  let monthCents = 0, lastMonthCents = 0;
  for (const r of rows) {
    const k = dayKey(tz, Date.parse(r.at)), c = Math.round(r.cents);
    perDay.set(k, (perDay.get(k) ?? 0) + c);
    if (k.startsWith(month)) { monthCents += c; byAgent[r.agentId] = (byAgent[r.agentId] ?? 0) + c; }
    else if (k.startsWith(lastMonth)) lastMonthCents += c;
  }
  return {
    days: days.map((k) => ({ day: k, cents: perDay.get(k) ?? 0 })), monthCents, lastMonthCents,
    lastMonthStart: `${lastMonth}-01`, monthWord: MONTHS[m - 1], lastMonthWord: MONTHS[(m + 10) % 12], dayOfMonth: d, daysInMonth: new Date(Date.UTC(y, m, 0)).getUTCDate(), byAgent,
  };
}
