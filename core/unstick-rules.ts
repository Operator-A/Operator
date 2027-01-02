// A stuck job step's way out (docs/job-maps.md, jobs unblock slice 1, decided 2026-12-17). When a model step says it
// isn't done, code reads what actually happened on its run first (a connection that is paused or has a tool off, a browser that wouldn't
// start, a page asking for a password) and names the one fix, instead of trying the same thing again. Pure: no database,
// so `npm run check:unstick` tests it. The model's words never pick the path; they only come back as a quote.
//
// Every reason here is written by code and stored as the step's `why`, opening with FIX or BUSY so blockOf
// (core/jobmap-rules.ts) can turn it into words and a button, and resumable() can tell when the fix is in.
import { onSite, type SiteRow } from "@/core/browser-site-rules";
import { BROWSER_TOOL } from "@/core/browser-rules";
import { HOST, readFix, type Cause } from "@/core/unstick-why";
export * from "@/core/unstick-why";

/** One tool call on the step's run, as the runner kept it (core/runner.ts Step). */
export interface RunCall { kind: string; tool?: string; input?: unknown; output?: string; ok: boolean }
/** A connection as code knows it: its id, the name its errors use, and whether it is paused now. */
export interface ConnFact { id: string; name: string; paused: boolean; off?: readonly string[] }

const inputOf = (c: RunCall) => (c.input && typeof c.input === "object" ? (c.input as Record<string, unknown>) : {});

/**
 * What stopped the step, read from its run's own tool calls, or null when code can't tell (the model's words then stand).
 * Order: a paused connection, then a password page, then a browser that never opened a page.
 */
export function stuckOf(o: { calls: readonly RunCall[]; conns: readonly ConnFact[]; sites: readonly SiteRow[] }): Cause | null {
  const tools = o.calls.filter((c) => c.kind === "tool");
  // a connection the step called is paused: "<name> is paused: …" is integrations/mcp.ts's own error, and it is paused now.
  // One tool off on its own reads "<name>'s <tool> is off: …" (decided 2027-01-01); signing in again fixes both
  for (const c of tools) {
    if (c.ok || !c.output) continue;
    const conn = o.conns.find((k) => k.paused && c.output!.startsWith(`${k.name} is paused`))
      ?? o.conns.find((k) => !k.paused && (k.off ?? []).some((t) => c.output!.startsWith(`${k.name}'s ${t} is off: `)));
    if (conn) return { kind: "reconnect", id: conn.id, name: conn.name };
  }
  const browser = tools.filter((c) => c.tool === BROWSER_TOOL);
  // a page asked for a password: the browser wrote its host on the call (integrations/browser-server.ts passwordHost)
  const pw = browser.map((c) => inputOf(c).password).find((h): h is string => typeof h === "string" && HOST.test(h));
  if (pw) {
    const site = o.sites.find((s) => onSite(pw, s.host));
    // no working sign-in, or signed in and still a password page: the sign-in has likely run out (the run marks it
    // expired). Every step opens a signed-in site signed in (decided 2026-12-18), so signing in is the one fix.
    return { kind: "signin", host: site?.host ?? pw.replace(/^www\./, "") };
  }
  // the browser never opened a page this run
  const opened = browser.some((c) => c.ok && /^(Now on|Clicked\. Now on) /.test(c.output ?? ""));
  if (!opened) {
    const failed = browser.filter((c) => !c.ok && (c.output ?? "").startsWith("The browser couldn't start"));
    if (failed.length) return failed.some((c) => /\b429\b/.test(c.output ?? "")) ? { kind: "busy" } : { kind: "nostart" };
  }
  return null;
}

/**
 * Whether a blocked step's fix is in, so it may start again by itself: the connection is signed in again, or the site
 * is signed in (again). A browser that wouldn't start is never resumed by itself.
 */
export function resumable(why: string | null | undefined, o: { conns: readonly ConnFact[]; sites: readonly SiteRow[]; doer: string | null }): boolean {
  const f = readFix(why)?.fix;
  if (!f || !o.doer) return false;
  if (f.kind === "reconnect") { const c = o.conns.find((k) => k.id === f.id); return !!c && !c.paused && !c.off?.length; }
  if (f.kind === "signin") { const s = o.sites.find((x) => x.host === f.host); return !!s && s.status === "signed_in"; }
  return false;
}

/** Whether a not-done step gets one more try by itself: only when code has a new note for it, never the same thing again. */
export const CODE_NOTES = ["It didn't say whether the step is done.", "It said done but handed back nothing."] as const;
export const triesAgain = (why: string, tooLong: boolean) => tooLong || (CODE_NOTES as readonly string[]).includes(why);
