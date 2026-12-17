// What a job step changed (jobs unblock, changes list, decided 2026-12-17): each tool step on a real run lists its cards with
// where each one stands, read from the card itself, and the proposals the safety check refused before a card was made. The
// run's header sums them up. Pure and import-free: the words and the order are code's, the titles and reasons are data.

/** agent_actions.status (20261225090000_trust_levels.sql) as the step's list says it. */
export type ChangeTone = "live" | "waiting" | "no" | "bad";
export const CHANGE_STATUS: Readonly<Record<string, { words: string; tone: ChangeTone }>> = {
  proposed: { words: "Waiting on you", tone: "waiting" },
  approved: { words: "Approved, going out", tone: "waiting" },
  executing: { words: "Going out", tone: "waiting" },
  scheduled: { words: "Going out soon", tone: "waiting" },
  applied: { words: "Live", tone: "live" },
  partial: { words: "Partly live", tone: "live" },
  rejected: { words: "Rejected", tone: "no" },
  sent_back: { words: "Sent back", tone: "no" },
  expired: { words: "Expired", tone: "no" },
  cancelled: { words: "Cancelled", tone: "no" },
  failed: { words: "Didn't go through", tone: "bad" },
  refused: { words: "Refused at apply", tone: "bad" },
};
export const NOT_MADE = "Not made";
export const CHANGE_CAPS = { rows: 60, title: 120, why: 200, field: 400 } as const;

export interface ChangeFieldRow { label: string; before: string | null; after: string }
export interface StepChange {
  title: string;
  /** The fields it changes ("Description, SEO title"), or why it wasn't made. */
  what: string;
  words: string;
  tone: ChangeTone | "notmade";
  /** When it went live or was decided (ISO), if it was. */
  at: string | null;
  fields: ChangeFieldRow[];
  /** The card's id, for a link to it while it waits. */
  id?: string;
}
export interface CardFacts { id: string; status: string; title: string; fields: readonly ChangeFieldRow[]; decidedAt: string | null; executedAt: string | null; reason?: string | null }
export interface NotMade { title: string; why: string }

const cut = (s: string, n: number) => { const t = s.replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t; };
const ORDER: readonly (ChangeTone | "notmade")[] = ["waiting", "bad", "notmade", "live", "no"];

/** A step's rows: its cards as they stand, then what wasn't made; waiting and trouble first. */
export function changesOf(cards: readonly CardFacts[], notMade: readonly NotMade[]): StepChange[] {
  const rows: StepChange[] = cards.map((c) => {
    const st = CHANGE_STATUS[c.status] ?? { words: "Other", tone: "no" as const };
    const fields = c.fields.slice(0, 6).map((f) => ({ label: cut(f.label, 40), before: f.before == null ? null : cut(f.before, CHANGE_CAPS.field), after: cut(f.after, CHANGE_CAPS.field) }));
    const what = st.tone === "bad" && c.reason ? cut(c.reason, CHANGE_CAPS.why) : fields.map((f) => f.label).join(", ");
    return { title: cut(c.title, CHANGE_CAPS.title), what, words: st.words, tone: st.tone, at: st.tone === "live" ? c.executedAt ?? c.decidedAt : st.tone === "waiting" ? null : c.decidedAt, fields, ...(st.tone === "waiting" ? { id: c.id } : {}) };
  });
  const seen = new Set<string>();
  for (const n of notMade) {
    const title = cut(n.title, CHANGE_CAPS.title);
    if (!title || seen.has(title)) continue;
    seen.add(title);
    rows.push({ title, what: `Refused: ${cut(n.why, CHANGE_CAPS.why)}`, words: NOT_MADE, tone: "notmade", at: null, fields: [] });
  }
  return rows.sort((a, b) => ORDER.indexOf(a.tone) - ORDER.indexOf(b.tone)).slice(0, CHANGE_CAPS.rows);
}

export interface ChangeCounts { live: number; waiting: number; no: number; bad: number; notmade: number }
export function changeCounts(rows: readonly StepChange[]): ChangeCounts {
  const c: ChangeCounts = { live: 0, waiting: 0, no: 0, bad: 0, notmade: 0 };
  for (const r of rows) c[r.tone]++;
  return c;
}
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The run header's one line, and its chips; null when no step proposed anything. */
export function changesLine(c: ChangeCounts): { line: string; chips: { label: string; tone: ChangeTone | "notmade" }[] } | null {
  const all = c.live + c.waiting + c.no + c.bad + c.notmade;
  if (!all) return null;
  const line = c.live ? `This run made ${plural(c.live, "change")} that ${c.live === 1 ? "is" : "are"} live` : c.waiting ? `Nothing is live yet: ${plural(c.waiting, "card")} ${c.waiting === 1 ? "waits" : "wait"} on you` : "This run changed nothing";
  const chips: { label: string; tone: ChangeTone | "notmade" }[] = [];
  if (c.live) chips.push({ label: `${c.live} live`, tone: "live" });
  if (c.waiting) chips.push({ label: `${c.waiting} waiting on you`, tone: "waiting" });
  if (c.no) chips.push({ label: `${c.no} not used`, tone: "no" });
  if (c.bad) chips.push({ label: `${c.bad} didn't go through`, tone: "bad" });
  if (c.notmade) chips.push({ label: `${c.notmade} not made`, tone: "notmade" });
  return { line, chips };
}

/** A refused proposal the runner recorded ("Not staged: why"), as a Not made line: only the safety check's own refusals, not the per-run limits. */
export const NOT_STAGED = "Not staged: ";
const LIMIT_WORDS = [/the most one run may/i, /already staged a card for this/i];
export function notMadeOf(calls: readonly { tool?: string; input?: unknown; output?: string; ok: boolean }[], isAction: (tool: string) => boolean, label: (tool: string) => string): NotMade[] {
  const out: NotMade[] = [];
  for (const c of calls) {
    if (c.ok || !c.tool || !isAction(c.tool) || !c.output?.startsWith(NOT_STAGED)) continue;
    const why = c.output.slice(NOT_STAGED.length);
    if (LIMIT_WORDS.some((re) => re.test(why))) continue;
    const input = (c.input && typeof c.input === "object" ? c.input : {}) as Record<string, unknown>;
    const name = ["product", "record", "lead", "order", "customer", "transaction", "title", "name"].map((k) => input[k]).find((v): v is string => typeof v === "string" && v.trim().length > 0 && !v.trim().startsWith("{"));
    out.push({ title: cut(name ?? label(c.tool), CHANGE_CAPS.title), why: cut(why, CHANGE_CAPS.why) });
  }
  return out.slice(0, 20);
}
