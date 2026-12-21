// Key use (docs/tenancy.md, "Key use", vault hardening slice 2, decided 2026-12-21): how often each saved key was opened and
// by what, as hourly totals per connection, kept 30 days. Pure, so `npm run check:vault-uses` tests it. A row holds a
// connection id, an hour, a count, who opened it last and when: never a key, token or anything a sign-in holds.
import { MCP_SERVERS } from "@/core/mcp-rules";
import { MODEL_PROVIDERS } from "@/core/model-key-rules";
import { SOURCES } from "@/core/event-rules";
import { wallToMs, zoneParts } from "@/core/calendar-rules";

/** What opened a key: a run (a job step or an agent), an approved card the gateway applied, a live event's signature check, the scheduler, or a Control Room page. */
export type UseKind = "run" | "approval" | "event" | "scheduler" | "page";
export const USE_KINDS: readonly UseKind[] = ["run", "approval", "event", "scheduler", "page"];
export interface UseBy { kind: UseKind; run?: string }

/** Kept this long, then the scheduler deletes the rows. */
export const KEEP_DAYS = 30;
/** Settings › System lists this many days. */
export const SHOW_DAYS = 7;
/** Uses waiting in memory are written at least this often, and at the end of the request that opened them. */
export const FLUSH_MS = 60_000;
/** At most this many waiting entries per function: past it the oldest is written first (best effort, never stops a run). */
export const MAX_WAITING = 200;

const HOUR = 3_600_000, DAY = 86_400_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** A connection id as it is counted: a mcp_connections id, a custom server's id, or site:<host> for a Browser site sign-in. */
const CONN = /^(site:[a-z0-9.-]{1,110}|[A-Za-z0-9_-]{1,64})$/;

/** The hour an instant falls in, as an ISO string: the row it is counted on. */
export const hourOf = (ms: number) => new Date(Math.floor(ms / HOUR) * HOUR).toISOString();

/** One connection's uses in one hour, waiting to be written. */
export interface Waiting { org: string; conn: string; hour: string; n: number; by: UseKind; run: string | null; at: number }

/** Adds one use to the waiting map (keyed org, connection and hour); refuses anything that isn't a plain id. */
export function addUse(m: Map<string, Waiting>, org: string, conn: string, by: UseBy, now: number): boolean {
  if (!UUID.test(org) || !CONN.test(conn) || !USE_KINDS.includes(by.kind)) return false;
  const hour = hourOf(now), k = `${org}|${conn}|${hour}`;
  const run = by.kind === "run" && by.run && UUID.test(by.run) ? by.run : null;
  const w = m.get(k);
  if (w) { w.n += 1; w.by = by.kind; w.run = run; w.at = now; return true; }
  m.set(k, { org, conn, hour, n: 1, by: by.kind, run, at: now });
  return true;
}

/** A row as stored (vault_uses). */
export interface UseRow { conn: string; hour: string; uses: number; last_by: string; last_run: string | null; last_at: string }

/** One connection's line: uses since `since`, and the last opener. */
export interface UseLine { conn: string; uses: number; by: UseKind; run: string | null; at: string }

/** Totals per connection since `since`, most used first. Rows from before it are left out. */
export function summarize(rows: readonly UseRow[], since: number): UseLine[] {
  const m = new Map<string, UseLine>();
  for (const r of rows) {
    if (Date.parse(r.hour) < Math.floor(since / HOUR) * HOUR || !(r.uses > 0)) continue;
    const by = (USE_KINDS as readonly string[]).includes(r.last_by) ? (r.last_by as UseKind) : "page";
    const l = m.get(r.conn);
    if (!l) { m.set(r.conn, { conn: r.conn, uses: r.uses, by, run: r.last_run, at: r.last_at }); continue; }
    l.uses += r.uses;
    if (Date.parse(r.last_at) > Date.parse(l.at)) { l.by = by; l.run = r.last_run; l.at = r.last_at; }
  }
  return [...m.values()].sort((a, b) => b.uses - a.uses || Date.parse(b.at) - Date.parse(a.at));
}

/** The plain name of a saved key, from its connection id. Custom servers' names come from their rows. */
export function connName(id: string, custom: Readonly<Record<string, string>> = {}): string {
  if (id.startsWith("site:")) return `Sign-in for ${id.slice(5)}`;
  if (id === "anthropic_key") return "Claude key";
  const p = MODEL_PROVIDERS.find((x) => x.vaultId === id);
  if (p) return `${p.name} key`;
  const s = SOURCES.find((x) => x.vaultId === id);
  if (s) return `${s.name} live events secret`;
  if (/^cr_[0-9a-f]{16}$/.test(id)) return "Claude task";
  if (id in MCP_SERVERS) return MCP_SERVERS[id as keyof typeof MCP_SERVERS].name;
  return custom[id] ?? "Custom server";
}

/** Who opened it last, in words: a run is named by its agent or job step (from the run row), the rest by kind. */
export function byWords(by: UseKind, runName: string | null): string {
  if (by === "run") return runName ?? "A job step";
  return by === "approval" ? "Approved card" : by === "event" ? "Live event" : by === "scheduler" ? "Scheduler" : "Control Room page";
}

/** How long ago, short: "Just now", "3 min ago", "2 h ago", "Yesterday", "4 days ago". */
export function agoWords(at: string, now: number): string {
  const d = now - Date.parse(at);
  if (!Number.isFinite(d) || d < 60_000) return "Just now";
  if (d < HOUR) return `${Math.floor(d / 60_000)} min ago`;
  if (d < DAY) return `${Math.floor(d / HOUR)} h ago`;
  if (d < 2 * DAY) return "Yesterday";
  return `${Math.floor(d / DAY)} days ago`;
}

/** The start of today in the business's zone: the Sign-ins tab counts from here. */
export function todayStart(tz: string, now: number): number {
  const p = zoneParts(tz, now);
  return wallToMs(tz, p.y, p.mo, p.d, 0);
}

/** The Sign-ins tab's one line: "Opened 14 times today, last by Write product pages". Null when not opened today. */
export function todayLine(l: UseLine | undefined, runName: string | null): string | null {
  if (!l || l.uses < 1) return null;
  return `Opened ${l.uses === 1 ? "once" : `${l.uses} times`} today, last by ${byWords(l.by, runName)}`;
}

/** The oldest hour kept: rows before it are deleted. */
export const pruneBefore = (now: number) => hourOf(now - KEEP_DAYS * DAY);
