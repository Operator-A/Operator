// Report to-dos (docs/dept-reports.md, report to-dos slice 1, decided 2026-12-27): each suggestion a department report writes
// (For you, Change a job, New job) is kept as a to-do in `report_todos`, so it outlives that one report. An approver ticks it
// done or skips it on the report page; the row keeps who marked it, through which app (none: in OPERATOR) and when, and a short
// note. The next report reads the open and recently closed to-dos fenced as data and is told not to write them again; code
// also refuses a suggestion whose words match one already on the list. A to-do is data: marking one never approves, sends,
// saves a job, starts a run or changes a cap, and never picks a recipient, URL, product or category. Pure, so
// `npm run check:report-todos` reads it without a database.
import { holdsContact } from "@/core/run-summary-rules";
import type { MergeEnd, ReportSug, SugKind } from "@/core/dept-report-rules";

/** Limits in code (decided 2026-12-27). */
export const TODO_CAPS = {
  /** open to-dos a department keeps; past this the oldest are skipped by OPERATOR */
  openPerDept: 12,
  /** marks (done, skipped or reopened) a business makes in a day */
  marksPerDay: 200,
  /** a note's length; no link, email address or phone number */
  note: 280,
  /** closed to-dos the newest report shows under the open ones, and how far back */
  closedShown: 10, closedDays: 30,
  /** closed to-dos the next report's writer is told about */
  promptClosed: 20,
  title: 120, why: 300, where: 120,
  /** a button's address: a title written into it grows up to nine times when encoded */
  href: 1500,
} as const;

export type TodoState = "open" | "done" | "skipped";
/** A mark a person (or, from slice 2, their app) makes: done, skipped, or back to open. */
export type TodoMark = TodoState;
/** Who marks when OPERATOR itself skips the oldest open to-do past the cap. */
export const OPERATOR_MARK = "OPERATOR";

export interface TodoRow {
  id: string; dept: string; kind: SugKind; where: string; title: string; why: string; href: string; jobId: string | null;
  reportId: string; state: TodoState; by: string | null; via: string | null; at: string | null; note: string | null; created: string;
}

const KINDS: ReadonlySet<string> = new Set(["you", "change", "new"]);
const STATES: ReadonlySet<string> = new Set(["open", "done", "skipped"]);
export const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const str = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : "");
const opt = (v: unknown, n: number) => (typeof v === "string" && v ? v.slice(0, n) : null);
/** An address inside OPERATOR, else the reports' own Inbox address. */
const local = (h: unknown) => (typeof h === "string" && h.startsWith("/") && !h.startsWith("//") ? h.slice(0, TODO_CAPS.href) : "/inbox");

/** A saved row read back as data; anything out of shape is dropped (null). */
export function readTodoRow(x: unknown): TodoRow | null {
  if (!x || typeof x !== "object") return null;
  const o = x as Record<string, unknown>;
  if (!isUuid(o.id) || !KINDS.has(String(o.kind)) || typeof o.title !== "string" || !o.title.trim()) return null;
  return {
    id: o.id, dept: str(o.department, 60), kind: o.kind as SugKind, where: str(o.where_label, TODO_CAPS.where), title: str(o.title, TODO_CAPS.title), why: str(o.why, TODO_CAPS.why),
    href: local(o.href), jobId: isUuid(o.job_id) ? o.job_id : null, reportId: isUuid(o.report_id) ? o.report_id : "",
    state: STATES.has(String(o.state)) ? (o.state as TodoState) : "open", by: opt(o.marked_by, 200), via: opt(o.marked_via, 80),
    at: typeof o.marked_at === "string" && Number.isFinite(Date.parse(o.marked_at)) ? o.marked_at : null, note: opt(o.note, TODO_CAPS.note),
    created: typeof o.created_at === "string" ? o.created_at : "",
  };
}

/** A mark from a request: done, skipped or open (Reopen); anything else is null. */
export const readMark = (v: unknown): TodoMark | null => (typeof v === "string" && STATES.has(v) ? (v as TodoMark) : null);

/** A note from a request, cut to the cap: empty is none; one holding a link, email address or phone number is refused. */
export function readNote(v: unknown): { note: string | null } | { problem: string } {
  if (v == null || v === "") return { note: null };
  if (typeof v !== "string") return { problem: "A note is plain words." };
  const t = v.replace(/\s+/g, " ").trim();
  if (!t) return { note: null };
  if (holdsContact(t)) return { problem: "A note can't hold a link, an email address or a phone number." };
  return { note: t.length > TODO_CAPS.note ? `${t.slice(0, TODO_CAPS.note - 1).trimEnd()}…` : t };
}

/** Why a mark can't be made, or null: the to-do is already where it would go, or the day's marks are used up. */
export function markProblem(o: { from: TodoState; to: TodoMark; today: number }): string | null {
  if (o.from === o.to) return o.to === "open" ? "That to-do is already open." : `That to-do is already ${o.to}.`;
  if (o.today >= TODO_CAPS.marksPerDay) return `That's ${TODO_CAPS.marksPerDay} to-do marks today, the most a day.`;
  return null;
}

/** What the row keeps for a mark: who, through which app (null in OPERATOR), when and the note; Reopen clears them. */
export function markFields(to: TodoMark, by: string, via: string | null, note: string | null, at: string): Record<string, string | null> {
  if (to === "open") return { state: "open", marked_by: null, marked_via: null, marked_at: null, note: null };
  return { state: to, marked_by: by.slice(0, 200), marked_via: via ? via.slice(0, 80) : null, marked_at: at, note };
}

/** The words a to-do is matched by: lower case letters and digits only, so the same to-do in other spacing or marks matches. */
export const todoKey = (title: string) => title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * What a new report's suggestions become: each a new to-do, unless its words match one already on the department's list (open
 * or closed), which it is not written again as (a closed one stays closed, and that suggestion is dropped). Returns the rows to
 * add, in order, and for each suggestion kept the id of the to-do it is (an existing one's id, or `null` for a new row).
 */
export function planTodos(sugs: readonly ReportSug[], had: readonly Pick<TodoRow, "id" | "title" | "state">[]): { add: ReportSug[]; keep: { sug: ReportSug; id: string | null }[] } {
  const byKey = new Map(had.map((t) => [todoKey(t.title), t]));
  const seen = new Set<string>();
  const add: ReportSug[] = [];
  const keep: { sug: ReportSug; id: string | null }[] = [];
  for (const s of sugs) {
    const k = todoKey(s.title);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    const old = byKey.get(k);
    if (old && old.state !== "open") continue;
    if (old) { keep.push({ sug: s, id: old.id }); continue; }
    add.push(s);
    keep.push({ sug: s, id: null });
  }
  return { add, keep };
}

/** A new to-do's row from a report's suggestion (the department, the report and the job it names are code's). */
export function todoInsert(s: ReportSug, dept: string, reportId: string, jobId: string | null): Record<string, string | null> {
  return { department: dept.slice(0, 60), kind: s.kind, where_label: s.where.slice(0, TODO_CAPS.where), title: s.title.slice(0, TODO_CAPS.title), why: s.why.slice(0, TODO_CAPS.why),
    href: local(s.href), job_id: jobId, report_id: reportId };
}

/** The job a suggestion's button opens (`/jobs/new?job=<id>`), read back from the address code built. */
export function sugJob(href: string): string | null {
  const m = href.match(/[?&]job=([0-9a-f-]{36})/i);
  return m && isUuid(m[1]) ? m[1] : null;
}

/** The two jobs a merge to-do folds together (merge jobs, decided 2026-12-27), named again from the department's saved jobs by
 * the ids in the address code built; null when it isn't a merge, or either job is no longer saved there. */
export function todoMerge(href: string, jobs: readonly MergeEnd[]): { from: MergeEnd; into: MergeEnd } | null {
  const id = href.match(/[?&]fold=([0-9a-f-]{36})/i)?.[1], to = sugJob(href);
  const from = jobs.find((x) => x.id === id), into = jobs.find((x) => x.id === to);
  return from && into && from.id !== into.id ? { from, into } : null;
}

/** Open to-dos past the department's cap, oldest first: OPERATOR skips these. */
export function overCap(open: readonly Pick<TodoRow, "id" | "created">[], max: number = TODO_CAPS.openPerDept): string[] {
  if (open.length <= max) return [];
  return [...open].sort((a, b) => Date.parse(b.created) - Date.parse(a.created)).slice(max).map((t) => t.id);
}

/** The to-do list as plain lines for the next report's writer: open ones, then recently done or skipped. Empty when none. */
export function todoPromptLines(rows: readonly TodoRow[], now: number): string[] {
  const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
  const open = rows.filter((t) => t.state === "open").slice(0, TODO_CAPS.openPerDept).map((t) => `open · ${t.kind} · ${clip(t.title, TODO_CAPS.title)}`);
  const since = now - TODO_CAPS.closedDays * 864e5;
  const closed = rows.filter((t) => t.state !== "open" && t.at && Date.parse(t.at) >= since).slice(0, TODO_CAPS.promptClosed).map((t) => `${t.state} · ${t.kind} · ${clip(t.title, TODO_CAPS.title)}`);
  return [...open, ...closed];
}

/** "Dec 27, 1:42 PM" in the business's zone. */
const timeIn = (iso: string, tz: string) => new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(Date.parse(iso));
const dayIn = (iso: string, tz: string) => new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "short", day: "numeric" }).format(Date.parse(iso));

/**
 * Who marked a to-do and how, e.g. "Done · You · Dec 27, 1:42 PM", "Done · sam@shop.com via Claude · Dec 27, 1:42 PM", or
 * "Skipped · OPERATOR · …" when code skipped it past the cap. The app's name is the one its member connected it under.
 */
export function markedWords(t: Pick<TodoRow, "state" | "by" | "via" | "at">, me: string, tz: string): string {
  if (t.state === "open") return "";
  const who = !t.by ? "Someone" : t.by === OPERATOR_MARK ? "OPERATOR" : t.by.toLowerCase() === me.toLowerCase() ? "You" : t.by;
  return [t.state === "done" ? "Done" : "Skipped", t.via ? `${who} via ${t.via}` : who, t.at ? timeIn(t.at, tz) : ""].filter(Boolean).join(" · ");
}

/** A to-do as the report page shows it. */
export interface TodoItem {
  id: string; kind: SugKind; where: string; title: string; why: string; href: string; state: TodoState;
  /** "From Dec 24 report" when an earlier report suggested it */
  from: string | null;
  marked: string;
  /** the app's note, labelled as its words; null when none or when a person marked it in OPERATOR */
  note: string | null; via: string | null;
  /** both jobs, when it folds one into another */
  merge: { from: MergeEnd; into: MergeEnd } | null;
}

/**
 * The to-dos a report shows. The newest report: every open to-do of the department (its own first, then older ones, oldest
 * last), then up to TODO_CAPS.closedShown done or skipped in the last TODO_CAPS.closedDays days. An earlier report: only the
 * to-dos it suggested, open or closed. `ids` are the to-do ids the report's suggestions carry.
 */
export function todoView(rows: readonly TodoRow[], o: { reportId: string; ids: readonly string[]; newest: boolean; me: string; tz: string; now: number; jobs?: readonly MergeEnd[] }): { open: TodoItem[]; closed: TodoItem[] } {
  const mine = new Set(o.ids);
  const item = (t: TodoRow): TodoItem => ({ id: t.id, kind: t.kind, where: t.where, title: t.title, why: t.why, href: t.href, state: t.state,
    from: t.reportId && t.reportId !== o.reportId && t.created ? `From ${dayIn(t.created, o.tz)} report` : null,
    marked: markedWords(t, o.me, o.tz), note: t.via ? t.note : null, via: t.via, merge: todoMerge(t.href, o.jobs ?? []) });
  const since = o.now - TODO_CAPS.closedDays * 864e5;
  const pool = o.newest ? rows : rows.filter((t) => mine.has(t.id));
  const open = pool.filter((t) => t.state === "open")
    .sort((a, b) => Number(mine.has(b.id)) - Number(mine.has(a.id)) || Date.parse(b.created) - Date.parse(a.created)).map(item);
  const closed = pool.filter((t) => t.state !== "open" && (!o.newest || mine.has(t.id) || (t.at && Date.parse(t.at) >= since)))
    .sort((a, b) => Date.parse(b.at ?? "") - Date.parse(a.at ?? "")).slice(0, TODO_CAPS.closedShown).map(item);
  return { open, closed };
}

/** A to-do as a connected app reads it (report to-dos slice 2): its id, words, where it stands and link. */
export function todoForApp(t: TodoRow, me: string, tz: string, origin: string): Record<string, unknown> {
  return { id: t.id, department: t.dept, kind: t.kind, title: t.title, why: t.why || null, state: t.state,
    ...(t.kind !== "you" && t.where ? { where: t.where } : {}), ...(t.created ? { suggested: dayIn(t.created, tz) } : {}),
    ...(t.state !== "open" ? { marked: markedWords(t, me, tz), ...(t.note ? { note: t.note } : {}) } : {}),
    open: t.kind === "you" ? null : `${origin}${t.href}` };
}

/** The to-dos an app is given: open ones, and with `closed` those done or skipped in the last TODO_CAPS.closedDays days. */
export function todosForApp(rows: readonly TodoRow[], closed: boolean, now: number): TodoRow[] {
  const since = now - TODO_CAPS.closedDays * 864e5;
  return [...rows.filter((t) => t.state === "open"), ...(closed ? rows.filter((t) => t.state !== "open" && !!t.at && Date.parse(t.at) >= since) : [])];
}

/** The Suggestions line: "3 open · 2 done". */
export const countWords = (open: number, closed: number) => `${open} open · ${closed} done`;
