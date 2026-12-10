// The Inbox (docs/inbox.md, inbox slice 1): one page for everything that waits on a person. Which cards it shows,
// how alike approvals fold into one "Approve all like this" card, the order, the counts, when each card expires and
// its address. Pure: no database, no network, so `npm run check:inbox` can test it.
import { TOOLS } from "@/core/gateway/policy";

/** Approve: a yes or no that changes something. Answer: a question an agent asked you (slice 2). FYI: worth a look, nothing waits. */
export type InboxKind = "approve" | "answer" | "fyi";
export const INBOX_KINDS: readonly InboxKind[] = ["approve", "answer", "fyi"];
export const KIND_WORD: Record<InboxKind, string> = { approve: "Approve", answer: "Answer", fyi: "FYI" };
/** A chip: everything, one kind, or Learned, the Monday card "What your team learned" (docs/learning.md, slice 3). */
export type InboxShow = "all" | InboxKind | "learned";

export const INBOX_HREF = "/inbox";
/** History and trust levels, folded at the foot of the Inbox. */
export const INBOX_HISTORY_HREF = `${INBOX_HREF}#history`;

/** Where a card comes from. Each opens its own detail; every decision goes through that source's own action. */
export type InboxSource = "approval" | "plan" | "chain" | "proposal" | "offer" | "scheduled" | "waiting" | "question" | "project" | "learned" | "fyi";

export interface InboxCard {
  /** Prefixed with its source (ap_, pl_, ok_, pr_, of_, sc_, wt_, qu_, pp_ and pc_ for projects, ln_ for the Monday lessons card, fy_), so ids of different tables never meet. */
  id: string;
  kind: InboxKind;
  source: InboxSource;
  /** The row behind it: an approval, ask, chain OK, proposal, action, project check-in or project task id. */
  ref: string;
  agentId: string | null;
  who: string;
  deptId: string | null;
  dept: string;
  title: string;
  createdAt: string;
  /** When it stops by itself (ms), or null when it waits. */
  expiresAt: number | null;
  /** The gateway tool of an approval (what folds), or the kind of a proposal. */
  tool?: string;
  /** Where an FYI opens. */
  href?: string;
  /** The line under the title when nothing expires ("Goes out in 7 min", "Today 6:02 am"). */
  line?: string;
  /** An Answer card's default: the option it takes when it expires (inbox slice 2). */
  takes?: string;
  /** What an FYI is about (a failed run, a receipt photo, a job for you...), so its card can show what to do. */
  about?: FyiAbout;
  /** A job for you in a head's plan: Mark done on the card ticks it on the plan. */
  job?: { planId: string; n: number; words: string };
  /** What else marks a change worth a new card, for a count-only FYI: the charges waiting on a receipt photo. */
  sig?: string;
}

/** What an FYI is about. Each draws its own detail and names its own link (never a bare "Open"). */
export type FyiAbout = "run_failed" | "run_stuck" | "budget" | "database" | "photos" | "job" | "chain_draft" | "handbook" | "draft_with_lead" | "plan" | "offer" | "scheduled" | "waiting";

/** The link an FYI's detail offers, in words that say where it goes. */
export const FYI_LINK: Record<FyiAbout, string> = {
  run_failed: "See the run", run_stuck: "See the run", budget: "Change the budget", database: "Check connections",
  photos: "See the bookkeeper", job: "See the plan", chain_draft: "Open the chains", handbook: "Open the Handbook", draft_with_lead: "See the draft",
  plan: "See the plan", offer: "See the agent", scheduled: "See the action", waiting: "See the change",
};

/**
 * Marking an FYI done (decided 2026-12-09) hides it for everyone in the business until what it says changes: the key is
 * the card's id plus a short fingerprint of its title and line, so "2 charges need a receipt photo" comes back as a new
 * card when a third charge needs one. A budget reached is a new card each day. Approve and Answer cards are never marked
 * done: deciding them is how they leave. Nor is a draft still with its lead (the owner may decide it), a suggested Allow
 * (it has Not yet), a team's plan, an action going out on Allow (its Cancel is the undo) or an approved change not
 * applied yet (its Retry): only alerts. A job for you is ticked on its plan instead.
 */
export const DONE_DAYS = 30;
export function canMarkDone(c: InboxCard): boolean {
  return c.kind === "fyi" && c.source === "fyi" && !c.job;
}
export function doneKey(c: InboxCard, day: string): string {
  const text = `${c.title}\n${c.line ?? ""}${c.sig ? `\n${c.sig}` : ""}${c.about === "budget" ? `\n${day}` : ""}`;
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return `${c.id.slice(0, 150)}|${h.toString(36)}`;
}
/** A key from the browser, before it is saved: the shape doneKey makes, nothing else. */
export const isDoneKey = (k: unknown): k is string => typeof k === "string" && /^[A-Za-z0-9_.~:-]{1,150}\|[0-9a-z]{1,8}$/.test(k);
/** The header's right side: only a card that stops by itself shows when; an FYI's line belongs in its body. */
export const headWhen = (c: InboxCard, now: number, group = false) => (c.expiresAt == null ? "" : whenLine(c, now, group));

/** One row of the list: a card, or alike approvals folded into one (`members`, two or more). */
export interface InboxRow { id: string; card: InboxCard; members: InboxCard[] | null }

/**
 * Kinds of action that never fold into "Approve all like this" (decided 2026-12-09): the ones OPERATOR never suggests
 * Allow for, read from the gateway's own list, so first emails, stock, shipping, discount codes and refunds each need
 * their own look, and a new kind like them can't slip into a group.
 */
export const NEVER_FOLD: ReadonlySet<string> = new Set(Object.entries(TOOLS).filter(([, d]) => !d.suggestsAllow).map(([k]) => k));
export const canFold = (tool: string | undefined) => !!tool && tool in TOOLS && !NEVER_FOLD.has(tool);
/** The most cards one tap approves; past that, the rest keep their own rows until the first group is decided. */
export const MAX_FOLD = 20;

// only cards waiting on the owner fold: a draft still with its lead is an FYI and keeps its own row
const groupKey = (c: InboxCard) => (c.kind === "approve" && c.source === "approval" && c.agentId && canFold(c.tool) ? `g_${c.agentId}~${c.tool}` : null);
const ORDER: Record<InboxKind, number> = { approve: 0, answer: 1, fyi: 2 };
const soon = (c: InboxCard) => c.expiresAt ?? Number.POSITIVE_INFINITY;
const byUrgency = (a: InboxCard, b: InboxCard) => ORDER[a.kind] - ORDER[b.kind] || soon(a) - soon(b) || Date.parse(b.createdAt) - Date.parse(a.createdAt);

/**
 * The list: approvals by the same agent with the same kind of action fold into one row (never the NEVER_FOLD kinds),
 * unless the open card is one of them ("Open one by one"); then Approve, Answer, FYI, each soonest to expire first.
 */
export function arrange(cards: readonly InboxCard[], openId: string | null = null, label: (tool: string) => string = (t) => t): InboxRow[] {
  const groups = new Map<string, InboxCard[]>();
  for (const c of cards) { const k = groupKey(c); if (k) groups.set(k, [...(groups.get(k) ?? []), c]); }
  const unfold = openId ? [...groups.entries()].find(([, m]) => m.some((c) => c.id === openId))?.[0] : undefined;
  const rows: InboxRow[] = [];
  const done = new Set<string>();
  for (const c of [...cards].sort(byUrgency)) {
    const k = groupKey(c);
    const m = k ? [...groups.get(k)!].sort(byUrgency) : null;
    const members = m ? m.slice(0, MAX_FOLD) : [];
    if (k && m && m.length > 1 && k !== unfold && members.some((x) => x.id === c.id)) {
      if (done.has(k)) continue;
      done.add(k);
      rows.push({ id: k, card: { ...members[0], id: k, title: `${members.length} ${plural(label(members[0].tool ?? ""))}` }, members });
    } else rows.push({ id: c.id, card: c, members: null });
  }
  return rows.sort((a, b) => byUrgency(a.card, b.card));
}

/** A kind of action's words in the plural, for a group's title ("3 Klaviyo campaign drafts"). */
export function plural(label: string): string {
  if (/s$/.test(label)) return label;
  if (/[^aeiou]y$/.test(label)) return `${label.slice(0, -1)}ies`;
  return `${label}s`;
}

/** How many of each kind (a group counts each card in it), and the red count: everything to Approve or Answer (decided 2026-12-09). */
export function counts(rows: readonly InboxRow[]): Record<InboxKind, number> & { all: number; red: number } {
  const n = { approve: 0, answer: 0, fyi: 0 };
  for (const r of rows) n[r.card.kind] += r.members?.length ?? 1;
  return { ...n, all: n.approve + n.answer + n.fyi, red: n.approve + n.answer };
}

/** The red count from card counts alone, for the menu and the bell (no grouping needed). */
export const redOf = (c: { approvals: number; chainOks: number; proposals: number; plans: number; questions?: number }) =>
  c.approvals + c.chainOks + c.proposals + c.plans + (c.questions ?? 0);

/** The red count from the floor's counts (the menu's Inbox, the bell, Today's pill), read with the floor in one round. */
export const redOfFloor = (f: { approvalTools: readonly string[]; chainOks: number; proposalKinds: readonly string[]; plansWaiting: number; questionsOpen?: number }) =>
  redOf({ approvals: f.approvalTools.length, chainOks: f.chainOks, proposals: f.proposalKinds.length, plans: f.plansWaiting, questions: f.questionsOpen ?? 0 });

/** The rows a chip and the department picker leave. */
export function filterRows(rows: readonly InboxRow[], show: InboxShow, dept: string | null): InboxRow[] {
  // the Learned chip shows the Monday card full width instead of the list
  if (show === "learned") return [];
  return rows.filter((r) => (show === "all" || r.card.kind === show) && (!dept || (r.members ?? [r.card]).some((c) => (c.deptId ?? "none") === dept)));
}

/**
 * The open row: the one asked for (a card inside a group finds the group), else the first. A card asked for that is
 * gone (decided or expired since) opens nothing, so the next card never takes its place under the same button.
 */
export function pickRow(rows: readonly InboxRow[], openId: string | null): InboxRow | null {
  if (openId) return rows.find((x) => x.id === openId) ?? rows.find((x) => x.members?.some((c) => c.id === openId)) ?? null;
  return rows[0] ?? null;
}

export const inboxShow = (raw: unknown): InboxShow => (raw === "approve" || raw === "answer" || raw === "fyi" || raw === "learned" ? raw : "all");
const SAFE = /^[A-Za-z0-9_.~:-]{1,120}$/;
export const cleanParam = (raw: unknown): string | null => (typeof raw === "string" && SAFE.test(raw) ? raw : null);

/** The Inbox's address with a card open, a chip picked or a department picked. */
export function inboxHref(p: { open?: string | null; show?: InboxShow; dept?: string | null } = {}): string {
  const q = [p.show && p.show !== "all" ? `show=${p.show}` : null, p.dept ? `dept=${encodeURIComponent(p.dept)}` : null, p.open ? `open=${encodeURIComponent(p.open)}` : null].filter(Boolean);
  return q.length ? `${INBOX_HREF}?${q.join("&")}` : INBOX_HREF;
}

/** When an approval card expires: the gateway expires a pending card after `approval_expiry_hours` (start 72). */
export const approvalExpiry = (createdAt: string, hours: number) => Date.parse(createdAt) + Math.max(1, hours) * 36e5;
/** An Ask me plan waits a day at most (core/handoffs.ts endLostAsks; a project's plan, core/projects.ts expirePlans). */
export const PLAN_WAIT_MS = 86_400_000;
export const planExpiry = (createdAt: string) => Date.parse(createdAt) + PLAN_WAIT_MS;

/** "in 2 days", "in 5 h", "in 20 min", "any minute". */
export function inWords(at: number, now: number): string {
  const ms = at - now;
  if (ms <= 6e4) return "any minute";
  if (ms < 36e5) return `in ${Math.round(ms / 6e4)} min`;
  if (ms < 2 * 864e5) return `in ${Math.round(ms / 36e5)} h`;
  return `in ${Math.floor(ms / 864e5)} days`;
}

/** The line under a card's title: when it expires, else its own line. */
export const whenLine = (c: InboxCard, now: number, group = false) =>
  c.expiresAt == null ? c.line ?? ""
    : c.source === "question" && c.takes != null ? `Takes “${c.takes}” ${inWords(c.expiresAt, now)}`
    : `${group ? "Oldest expires" : c.source === "plan" || c.source === "chain" ? "Stops by itself" : "Expires"} ${inWords(c.expiresAt, now)}`;

/** The line next to the page's title: how many wait, and when the soonest goes. */
export function headline(rows: readonly InboxRow[], now: number): string {
  const c = counts(rows);
  if (!c.red) return c.fyi ? `Nothing waits for you · ${c.fyi} to look at` : "Nothing waits for you";
  const first = rows.filter((r) => r.card.kind !== "fyi" && r.card.expiresAt != null).map((r) => r.card.expiresAt!).sort((a, b) => a - b)[0];
  return `${c.red} wait${c.red === 1 ? "s" : ""} for you${first != null ? ` · the soonest expires ${inWords(first, now)}` : ""}`;
}

/** Today's Inbox strip: the first few rows, and how many there are in all. */
export const STRIP_MAX = 3;
export const strip = (rows: readonly InboxRow[]) => ({ rows: rows.slice(0, STRIP_MAX), total: counts(rows).all });

/**
 * The quick button a row gets on Today: Approve for one approval card of a kind that folds, Go for a plan, else Open.
 * The kinds that need their own look (first emails, stock, shipping, discount codes, refunds) only open, as a group does.
 */
export function quickOf(r: InboxRow): "approve" | "go" | "open" {
  if (r.members || r.card.kind !== "approve") return "open";
  if (r.card.source === "approval") return canFold(r.card.tool) ? "approve" : "open";
  if (r.card.source === "plan") return "go";
  return "open";
}

/** A pending approval as `approveLike` reads it again before it approves anything. */
export interface LikeRow { id: string; agent_id: string; tool: string; status: string; review_status?: string | null }

/**
 * Approve all like this: refused unless every id is still a pending card, all from one agent with one kind of action
 * that folds, and there are two to MAX_FOLD of them. Returns the ids to approve, or why not.
 */
export function likeIds(ids: readonly string[], rows: readonly LikeRow[]): { ids: string[] } | { problem: string } {
  const want = [...new Set(ids)];
  if (want.length < 2) return { problem: "Approve all needs two or more alike cards." };
  if (want.length > MAX_FOLD) return { problem: `At most ${MAX_FOLD} at once.` };
  const found = want.map((id) => rows.find((r) => r.id === id));
  if (found.some((r) => !r || r.status !== "pending")) return { problem: "Some of these were decided or expired since. Open the Inbox again." };
  if (found.some((r) => r!.review_status === "waiting")) return { problem: "One of these is still with its lead. Open it on its own." };
  const ok = found as LikeRow[];
  if (new Set(ok.map((r) => `${r.agent_id}~${r.tool}`)).size > 1) return { problem: "These aren’t alike: one agent and one kind of action only." };
  if (!canFold(ok[0].tool)) return { problem: "This kind of action always needs its own look." };
  return { ids: ok.map((r) => r.id) };
}

/** An avatar's tint (one of 5) and initial, from a name: the same on every Inbox card. */
export const AV_TINTS = 5;
export const avTint = (s: string) => [...s].reduce((t, c) => t + c.charCodeAt(0), 0) % AV_TINTS;
export const avInitial = (s: string) => (s.trim()[0] ?? "?").toUpperCase();
