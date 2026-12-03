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

export interface Tile { key: "waiting" | "week" | "spent"; label: string; value: string; small?: string; warn?: boolean; href?: string }
const s = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** The numbers under its name: what waits on you, this week, and today's spend against its budget (its next run is in How often). */
export function tiles(x: { waiting: number; playbook?: boolean; week: { runs: number; drafts: number }; spent: number; budget: number }): Tile[] {
  // a playbook waiting for its first approval comes first: nothing runs on its own until it is approved
  const wait: Tile = x.playbook
    ? { key: "waiting", label: "Waiting on you", value: "Its playbook", small: x.waiting ? `and ${s(x.waiting, "draft")}` : undefined, warn: true, href: "#playbook" }
    : x.waiting ? { key: "waiting", label: "Waiting on you", value: s(x.waiting, "draft"), warn: true, href: "#waiting" } : { key: "waiting", label: "Waiting on you", value: "Nothing" };
  return [
    wait,
    { key: "week", label: "This week", value: x.week.drafts ? `${s(x.week.drafts, "draft")} made` : s(x.week.runs, "run") },
    { key: "spent", label: "Spent today", value: `$${x.spent.toFixed(2)}`, small: `of $${x.budget % 1 ? x.budget.toFixed(2) : x.budget.toFixed(0)}` },
  ];
}

// ---- At a glance (agent page summary slice 1): how often it runs, what it reads and what it can do, under its
// summary. Worked out only from its schedule, its turned-on tools and their trust levels, never typed or written by a
// model, so it can't drift from what the agent really does.

/** A chip in the strip: a connection's mark (by connection id, or "maker:claude") and its words. */
export interface GlanceChip { mark?: string; label: string }
export interface GlanceFact { value?: string; chips?: GlanceChip[]; sub: string }
export interface Glance { often: GlanceFact; reads: GlanceFact; can: GlanceFact }

const DAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const andList = (xs: readonly string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}` : xs[0] ?? "");
const t12w = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};

/** Its schedule as a sentence: "Every Monday at 7:45 AM", "Every weekday at 8:00 AM", "Monday and Thursday at 9:00 AM". */
export function cadenceWords(days: readonly number[], time: string): string {
  const set = [...new Set(days)].filter((d) => d >= 0 && d <= 6).sort((a, b) => a - b);
  const at = t12w(time);
  if (!set.length) return "No days picked";
  if (set.length === 7) return `Every day at ${at}`;
  if (set.length === 5 && [1, 2, 3, 4, 5].every((d) => set.includes(d))) return `Every weekday at ${at}`;
  if (set.length === 2 && set[0] === 0 && set[1] === 6) return `Every weekend day at ${at}`;
  if (set.length === 1) return `Every ${DAY[set[0]]} at ${at}`;
  // the week read from Monday, so Sunday comes last
  return `${andList([...set.filter((d) => d > 0), ...set.filter((d) => d === 0)].map((d) => DAY[d]))} at ${at}`;
}

const START_WORDS = { button: "When you run its chain", event: "When a live event arrives", approval: "When an approval card is answered", after: "When another chain finishes" } as const;

/** The date part of a "Dec 7, 7:45 AM" next run (the time is already in How often). */
const dateOf = (next: string) => { const i = next.lastIndexOf(", "); return i > 0 ? next.slice(0, i) : next; };
const lower = (w: string) => w.replace(/^[A-Z](?![A-Z])/, (c) => c.toLowerCase());

export interface GlanceInput {
  manual: boolean; days: readonly number[]; time: string;
  /** Its next scheduled run in words ("Dec 7, 7:45 AM"), or null. */
  next: string | null;
  /** The agent it runs after in a chain that is on, when it has no time of its own. */
  after: string | null;
  /** The first step of a chain that is on and starts some other way than a time: how, and the chain's name. */
  starts: { kind: "button" | "event" | "approval" | "after"; chain: string } | null;
  /** Its turned-on reads, in the order How it works lists them, each with its connection and that connection's name. */
  reads: readonly { label: string; conn: string; connName: string }[];
  notionPages: readonly string[];
  /** Other agents' results it reads ("Harper: brief"). */
  readsFrom: readonly string[];
  /** Its granted actions and how each goes out now. */
  can: readonly { label: string; conn: string; level: Level }[];
  /** Where it saves its result, besides its run history. */
  saves: readonly string[];
  /** An agent that runs in Claude: its code work (a repo and its open pull request limit), if any. */
  claude: { repo: string | null; maxOpen: number } | null;
}

/** The three facts at the top of the agent page. */
export function glance(x: GlanceInput): Glance {
  const often: GlanceFact = !x.manual
    ? { value: cadenceWords(x.days, x.time), sub: `Also when you press Run now.${x.next ? ` Next: ${dateOf(x.next)}.` : ""}` }
    : x.after ? { value: `After ${x.after} finishes`, sub: "In a chain. Also when you press Run now." }
    : x.starts ? { value: START_WORDS[x.starts.kind], sub: `It starts the ${x.starts.chain} chain. Also when you press Run now.` }
    : { value: "Only when you press Run now", sub: "It has no schedule." };

  if (x.claude) {
    const prs = x.claude.repo ? `Opens up to ${s(x.claude.maxOpen, "pull request")} in ${x.claude.repo}` : null;
    return {
      often,
      reads: { chips: [{ mark: "maker:claude", label: "Its Claude routine’s connectors" }], sub: "Set in Claude. OPERATOR doesn’t list them." },
      can: prs
        ? { value: prs, sub: "Anything else outward goes through an approval card." }
        : { value: "Proposals for you to approve", sub: "Anything outward goes through an approval card." },
    };
  }

  // reads, one chip per connection: a single tool by its own name, several as "Mercury · 3"
  // a tool's own label reads in lower case in the line under; a page's or an agent's name keeps its capitals
  const groups: { conn: string; name: string; items: { chip: string; word: string }[] }[] = [];
  const add = (conn: string, name: string, chip: string, word: string) => {
    const g = groups.find((y) => y.conn === conn);
    if (g) g.items.push({ chip, word }); else groups.push({ conn, name, items: [{ chip, word }] });
  };
  for (const r of x.reads) add(r.conn, r.connName, r.label, lower(r.label));
  for (const p of x.notionPages) add("notion", "Notion", `Notion · ${p}`, p);
  for (const a of x.readsFrom) add("agents", "Other agents", a, a);
  const chips = groups.map((g) => ({ mark: g.conn, label: g.items.length > 1 ? `${g.name} · ${g.items.length}` : g.items[0].chip }));
  const big = groups.find((g) => g.items.length > 1);
  const words = big ? [...big.items.slice(0, 4).map((i) => i.word), ...(big.items.length > 4 ? [`${big.items.length - 4} more`] : [])] : [];
  const reads: GlanceFact = chips.length
    ? { chips, sub: big ? `${big.name}: ${andList(words)}.` : "Each is a read; it changes nothing there." }
    : { value: "Nothing yet", sub: "It works only from its job." };

  const acting = x.can.filter((c) => c.level !== "draft").length;
  const can: GlanceFact = x.can.length
    ? {
      chips: x.can.map((c) => ({ mark: c.conn, label: c.label })),
      sub: acting === 0 ? "Asks you every time, on an approval card."
        : acting === x.can.length ? "Goes ahead without asking first: it earned your trust."
        : `${acting} of ${x.can.length} go ahead without asking first; the rest ask you every time.`,
    }
    : { value: "Nothing outside OPERATOR", sub: x.saves.length ? `It saves its result to ${andList(x.saves)}.` : "It only reports back to you here." };
  return { often, reads, can };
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

/** Its one-line summary as saved: one line, spaces tidied, at most 200 characters (the spec's own limit). */
export const MAX_SUMMARY = 200;
export const readSummary = (raw: unknown): string => String(raw ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_SUMMARY);
/** Two versions that differ only in their summary: what the summary save may make live without a try. */
export const sameButSummary = (a: object, b: object): boolean => JSON.stringify({ ...a, mandate: "" }) === JSON.stringify({ ...b, mandate: "" });
