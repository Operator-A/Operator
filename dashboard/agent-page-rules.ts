// An agent's own page (docs/department-pages.md, "Pages instead of drawers" slice 1): its address, which part of
// "How it works" is open, the four numbers under its name, and the short words the page shows. Pure: no database,
// no network, so `npm run check:agent-page` can test it. Every number here is worked out in code.
import type { Level } from "@/core/trust-rules";

/** The parts of "How it works", each with its own Change that opens in place. One is open at a time. */
export const AGENT_PARTS = ["job", "when", "reads", "can", "saves", "runs", "learned", "where"] as const;
export type AgentPart = (typeof AGENT_PARTS)[number];
/** The part named in the address (?change=), or null for none open. */
export const readPart = (raw: unknown): AgentPart | null => { const v = String(raw); return (AGENT_PARTS as readonly string[]).includes(v) ? (v as AgentPart) : null; };

/**
 * An agent's lasting address: its page, wherever it sits, so a link follows it when it moves. A part opens that
 * part's Change in place; a filled-in schedule (a head's "Give it a time") opens When it runs with it set.
 */
export function agentHref(agentId: string, part: AgentPart | null = null, fill: { time: string; days: number[] } | null = null): string {
  const base = `/agents/${encodeURIComponent(agentId)}`;
  const q = [part ?? (fill ? "when" : null)].filter(Boolean).map((p) => `change=${p}`);
  if (fill) q.push(`at=${fill.time}`, `days=${fill.days.join("")}`);
  return q.length ? `${base}?${q.join("&")}` : base;
}
/** Where a new agent's page opens once it is made ("{id}" for its id), from a department or Company. */
export const MADE_AGENT_HREF = "/agents/{id}";

/** The New agent page (slice 2): a department's + New agent presets that department; Company's presets none. */
export const newAgentHref = (deptId: string | null = null): string => (deptId ? `/agents/new?dept=${encodeURIComponent(deptId)}` : "/agents/new");
/** The department named in the New agent page's address, or null for none (or one that isn't an id). */
export const readDept = (raw: unknown): string | null => { const v = String(raw ?? ""); return /^[a-z0-9_]{1,60}$/.test(v) ? v : null; };

const ymd = (ms: number, tz: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(ms);

/** What its runs cost today, in the business's time zone, rounded to the cent. */
export function spentToday(rows: readonly { at: string; costUsd: number }[], tz: string, now: number): number {
  const today = ymd(now, tz);
  const cents = rows.filter((r) => ymd(Date.parse(r.at), tz) === today).reduce((n, r) => n + Math.round((Number(r.costUsd) || 0) * 100), 0);
  return cents / 100;
}

/** Its runs and the drafts it made in the last 7 days (runs that a person can see: no chats, tries or approvals). */
export function weekCounts(runs: readonly { at: string; trigger: string }[], drafts: readonly { at: string }[], now: number): { runs: number; drafts: number } {
  const from = now - 7 * 864e5;
  const inWeek = (at: string) => { const t = Date.parse(at); return t >= from && t <= now; };
  return { runs: runs.filter((r) => inWeek(r.at) && !["chat", "preview", "approval"].includes(r.trigger)).length, drafts: drafts.filter((d) => inWeek(d.at)).length };
}

export interface Tile { key: "waiting" | "next" | "week" | "spent"; label: string; value: string; small?: string; warn?: boolean; href?: string }
const s = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** The four numbers under its name: what waits on you, its next run, this week, and today's spend against its budget. */
export function tiles(x: { waiting: number; playbook?: boolean; next: string | null; manual: boolean; week: { runs: number; drafts: number }; spent: number; budget: number }): Tile[] {
  // a playbook waiting for its first approval comes first: nothing runs on its own until it is approved
  const wait: Tile = x.playbook
    ? { key: "waiting", label: "Waiting on you", value: "Its playbook", small: x.waiting ? `and ${s(x.waiting, "draft")}` : undefined, warn: true, href: "#playbook" }
    : x.waiting ? { key: "waiting", label: "Waiting on you", value: s(x.waiting, "draft"), warn: true, href: "#waiting" } : { key: "waiting", label: "Waiting on you", value: "Nothing" };
  return [
    wait,
    { key: "next", label: "Next run", value: x.next ?? (x.manual ? "When you ask" : "None planned") },
    { key: "week", label: "This week", value: x.week.drafts ? `${s(x.week.drafts, "draft")} made` : s(x.week.runs, "run") },
    { key: "spent", label: "Spent today", value: `$${x.spent.toFixed(2)}`, small: `of $${x.budget % 1 ? x.budget.toFixed(2) : x.budget.toFixed(0)}` },
  ];
}

/** How a granted action goes out now: its trust level in words (an approval card every time until it is promoted). */
export const TRUST_WORDS: Record<Level, string> = { draft: "Asks every time", act_undo: "Acts, with undo", act: "Acts on its own" };

/** The phone's "How it works" line: when it runs, then how many reads and actions it has. */
export function howSummary(x: { when: string; reads: number; can: number }): string {
  return [x.when, `reads ${x.reads}`, `can do ${x.can}`].join(" · ");
}

/** The draft banner's words: which version is waiting, and what keeps running until Go live. */
export function draftWords(x: { name: string; version: number; live: number | null }): string {
  return `Draft version ${x.version} isn’t live yet. ${x.live != null ? `${x.name} keeps running version ${x.live} until you go live.` : `${x.name} has no live version yet.`}`;
}

/** The footer under How it works: the live version and since when. */
export function versionLine(live: number | null, liveSince: string | null): string {
  return live == null ? "No live version yet" : `Version ${live}${liveSince ? `, live since ${liveSince}` : ""}`;
}

/** The words above a playbook that waits for its approval: what approving does, and what comes after. */
export function playbookWords(x: { name: string; steps: number; first: boolean; enabled: boolean }): string {
  const lead = x.first ? `${x.name}’s first playbook waits for your approval.` : `A new playbook for ${x.name} waits for your approval.`;
  const what = `Each run follows ${x.steps === 1 ? "this step" : `these ${x.steps} steps`}, then ${x.name} works from what they found.`;
  const after = x.enabled ? "" : ` Once it’s approved, press Run now to try ${x.name} once, then put it on duty.`;
  return `${lead} ${what}${after}`;
}
