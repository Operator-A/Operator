// The Ops check (docs/ops.md, decided 2026-12-11): OPERATOR checking on itself for the owner. Pure: no database, no
// email, so `npm run check:ops` can test every rule. core/ops.ts gathers the facts; this decides what is broken (Fix
// now), what is drifting (Worth a look) and what was checked and is fine, and names one fix for each. A fix is an
// existing owner action behind its own confirm, or a link to where it is fixed: nothing here changes anything.
// Error text and job outcomes are untrusted: they are shown cut, and never choose a fix (the fix comes from the
// fixed cause list below; an unknown cause gets See the runs).

export type OpsLevel = "fix" | "look";

/** One fix: a link to where it is fixed, or putting one agent on or off duty (the agent page's own action, with a confirm). */
export type OpsFix =
  | { kind: "link"; label: string; href: string }
  | { kind: "duty"; label: string; agentId: string; on: boolean; confirm: { title: string; rows: { k: string; v: string }[]; note: string; go: string } };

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

export interface OpsAgent { id: string; name: string; enabled: boolean; dailyBudgetUsd: number; /** Retired agents can't go on duty until rehired. */ retired?: boolean }
export interface OpsRun { agentId: string; status: string; error: string | null; startedAt: string; trigger: string }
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
  const finished = f.runs.filter((r) => r.trigger !== "preview" && (r.status === "ok" || r.status === "failed"));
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
  const real = f.runs.filter((r) => r.trigger !== "preview" && (r.status === "ok" || r.status === "failed"));
  if (!has("row") && !has("runs") && !has("failed_runs") && read("runs")) out.push({ k: "Runs", v: `${real.length} in ${OPS_RULES.RUN_DAYS} days, ${real.filter((r) => r.status === "failed").length} failed` });
  if (!f.failedJobs.length && read("jobs")) out.push({ k: "Background jobs", v: `none failed in ${OPS_RULES.JOB_DAYS} days` });
  if (!f.refused.count && read("approvals")) out.push({ k: "Gateway", v: "nothing refused in the last day" });
  if (f.depts && !has("report") && !has("co_report") && f.depts.some((d) => d.staffed)) out.push({ k: "Reports", v: "someone on duty writes each one" });
  if (f.orgOn) out.push({ k: "Org switch", v: "on" });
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
