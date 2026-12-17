// Look at web pages (docs/browser.md, agents browse the web slice 1): the runner's side of Claude's browser
// toolset. Each member call the model makes comes here, is checked in code (core/browser-rules.ts) and counted
// against the run's caps, and only then goes to our own Browser server through `callMcpTool`, the one read path.
// The page's words go back to the model as untrusted data; screenshots are kept in the business's private desk
// storage for the run page. Nothing here sends anything: the server stops every request that isn't a plain read.
//
// Sites and sign-ins (slice 2): before a page opens, code decides (`planOpen`, core/browser-site-rules.ts) whether
// the business's reach allows it and whether this agent opens it with the site's saved sign-in. Moving between a
// signed-in site and anywhere else closes the browser and opens a fresh one, so a sign-in never follows the agent
// off its site. The sign-in itself is opened by integrations/mcp.ts, never here.
import { callMcpTool } from "@/integrations/mcp";
import { db } from "@/core/db";
import { orgId } from "@/core/tenancy";
import { DESK_BUCKET } from "@/core/desk";
import { BROWSER_TOOL, NO_USAGE, browserCost, checkMember, overCap, stepWords, takesPicture, type Usage } from "@/core/browser-rules";
import { SIGNED_OUT_NOTE, allowedHosts, planOpen, type Reach, type SiteRow } from "@/core/browser-site-rules";
import { markSignInExpired, sitesForRun } from "@/core/browser-sites";
import { formSite, refuseFormSite } from "@/core/browser-form-rules";

/** Said to the model for every later call in a turn once one browser call failed (the toolset's own rule). */
export const NOT_EXECUTED = "Not executed: an earlier action in this turn failed.";

type Block = { type: "text"; text: string } | { type: "image"; source: { type: "base64"; media_type: "image/jpeg"; data: string } } | { type: "browser_state"; tabs: unknown[] };
export interface BrowserAnswer { ok: boolean; content: Block[] }
/** One step for Replay, in the runner's own step shape. */
export interface BrowserStep { tool: string; input: Record<string, unknown>; output: string; ok: boolean; costUsd?: number; ms: number }

interface ServerReply { text?: string; label?: string; image?: string; tabs?: unknown[]; blocked?: "send" | "address" | null; signedOut?: boolean; password?: string | null; ms?: number; error?: string }

const esc = (s: string) => s.replace(/<\/?tool_data/gi, "‹tool_data");
const data = (s: string) => `<tool_data tool="browser" trusted="no">\n${esc(s)}\n</tool_data>`;
const shotPath = (org: string, runId: string, n: number) => `${org}/browser-shots/${runId}/${n}.jpg`;

/**
 * A run's browser. Opens on the first call, counts every call against the caps, and closes at the end of the run
 * (or of its hop). `usage` carries over to a long run's next hop, so the caps hold across hops.
 */
export function runBrowser(o: {
  runId: string | null; agentId: string; usage?: Usage; step: (s: BrowserStep) => void;
  call?: typeof callMcpTool; org?: () => Promise<string>; sites?: () => Promise<{ reach: Reach; sites: SiteRow[] }>;
}) {
  const call = o.call ?? callMcpTool;
  const run = o.runId ?? `try-${crypto.randomUUID()}`;
  const usage: Usage = { ...(o.usage ?? NO_USAGE) };
  // browser time from earlier hops; this hop's browsers count from zero, closed ones added up in `doneMs`
  const before = usage.ms;
  let doneMs = 0, liveMs = 0;
  let org: string | null = null;
  let where: { reach: Reach; sites: SiteRow[] } | null = null;
  /** The site the open browser is signed in to (null: signed out); undefined while none is open. */
  let current: string | null | undefined = undefined;
  let broken: string | null = null, shots = 0, switches = 0;
  const args = (extra: Record<string, unknown>) => ({ run, org, ...extra });
  const open = () => current !== undefined;

  async function sitesNow() {
    if (!where) where = await (o.sites ?? sitesForRun)().catch(() => ({ reach: "any" as Reach, sites: [] }));
    return where;
  }

  async function start(site: string | null): Promise<string | null> {
    if (open()) return null;
    if (broken) return broken;
    const t0 = Date.now();
    try {
      org = await (o.org ?? orgId)();
      const w = await sitesNow();
      await call("browser", "browser_open", args({ site, agent: o.agentId, allow: allowedHosts(site, w.reach, w.sites) }));
      current = site;
      liveMs = 0;
      const said = site ? `A hosted browser signed in to ${site}, that only reads.` : "A hosted browser that only reads.";
      o.step({ tool: BROWSER_TOOL, input: { member: "open", words: stepWords("open", {}), ...(site ? { site } : {}) }, output: said, ok: true, ms: Date.now() - t0 });
      return null;
    } catch (e) {
      const why = `The browser couldn't start: ${(e instanceof Error ? e.message : String(e)).slice(0, 200)}`;
      // a sign-in that can't be opened doesn't break the run's browser for every other page
      if (!site) broken = why;
      o.step({ tool: BROWSER_TOOL, input: { member: "open", words: stepWords("open", {}) }, output: why, ok: false, ms: Date.now() - t0 });
      return why;
    }
  }

  /** Ends the open browser and adds its time to this hop's. */
  async function shut(): Promise<void> {
    if (!open()) return;
    current = undefined;
    let ms = liveMs;
    try { const r = (await call("browser", "browser_close", args({}))) as { ms?: number }; if (typeof r?.ms === "number") ms = r.ms; } catch { /* Browserbase ends it at its timeout */ }
    doneMs += ms;
    liveMs = 0;
    usage.ms = before + doneMs;
  }

  async function keep(image: string): Promise<string | null> {
    if (!o.runId || !org) return null;
    const path = shotPath(org, o.runId, ++shots);
    const { error } = await db().storage.from(DESK_BUCKET).upload(path, Buffer.from(image, "base64"), { contentType: "image/jpeg", upsert: true });
    return error ? null : path;
  }

  /** One member call from the model. Never throws: a problem is an error result the model reads. */
  async function act(member: string, raw: unknown): Promise<BrowserAnswer> {
    const fail = (text: string, input: Record<string, unknown> = {}): BrowserAnswer => {
      o.step({ tool: BROWSER_TOOL, input: { member, words: stepWords(member, input), ...input }, output: text, ok: false, ms: 0 });
      return { ok: false, content: [{ type: "text", text }] };
    };
    const c = checkMember(member, raw);
    if ("problem" in c) return fail(c.problem);
    const cap = overCap(usage, member);
    if (cap) return fail(cap, c.input);
    // a page to open: where it may go, and with which sign-in, decided in code before the browser sees it
    let site: string | null = typeof current === "string" ? current : null;
    if (member === "navigate" && typeof c.input.url === "string") {
      const w = await sitesNow();
      const plan = planOpen({ host: new URL(c.input.url).hostname, reach: w.reach, sites: w.sites, agentId: o.agentId, current, switches });
      if ("refuse" in plan) return fail(plan.refuse, c.input);
      if (plan.reopen) { switches++; await shut(); }
      site = plan.site;
    }
    let problem = await start(site);
    // the site's sign-in couldn't be opened: look at it signed out instead
    if (problem && site) { site = null; problem = await start(null); }
    if (problem) return fail(problem, c.input);
    usage.steps++;
    if (takesPicture(member)) usage.screenshots++;
    const t0 = Date.now();
    let r: ServerReply;
    try { r = (await call("browser", "browser_act", args({ member, input: c.input }))) as ServerReply; } catch (e) {
      return fail((e instanceof Error ? e.message : String(e)).slice(0, 300), c.input);
    }
    if (typeof r?.ms === "number") { liveMs = r.ms; usage.ms = before + doneMs + r.ms; }
    // a page asking for a password: its host goes on the step, written by code, so a stuck job step can name the fix
    const pw = typeof r?.password === "string" && /^[a-z0-9.-]{1,253}$/.test(r.password) ? { password: r.password } : {};
    if (r?.error) return fail(r.error, { ...c.input, ...pw });
    let text = r.text ?? "";
    if (r.signedOut && typeof current === "string") {
      const gone = current;
      text = `${text}\n${SIGNED_OUT_NOTE(gone)}`;
      await markSignInExpired(gone).catch(() => {});
      if (where) where = { ...where, sites: where.sites.map((x) => (x.host === gone ? { ...x, status: "expired" as const } : x)) };
    }
    const shot = r.image ? await keep(r.image) : null;
    const content: Block[] = r.tabs && ["new_tab", "list_tabs", "switch_tab", "close_tab"].includes(member)
      ? [{ type: "browser_state", tabs: r.tabs }]
      : [{ type: "text", text: data(text) }, ...(r.image ? [{ type: "image" as const, source: { type: "base64" as const, media_type: "image/jpeg" as const, data: r.image } }] : [])];
    o.step({
      tool: BROWSER_TOOL,
      input: { member, words: stepWords(member, c.input, r.label), ...c.input, ...(shot ? { shot } : {}), ...(r.blocked ? { blocked: r.blocked } : {}), ...(current ? { site: current } : {}), ...pw },
      output: (text || (r.tabs ? `${r.tabs.length} tab${r.tabs.length === 1 ? "" : "s"}` : "")).slice(0, 2000),
      ok: !r.blocked,
      ms: Date.now() - t0,
    });
    return { ok: true, content };
  }

  /**
   * Fill and send a form (slice 3): reads the form whose button is `ref` off the open page, with a screenshot kept on
   * the run, so it can be staged for approval. Nothing is sent: the browser still stops the form. Never throws.
   */
  async function record(ref: string): Promise<{ problem: string } | { url: string; button: string; action: string; fields: unknown[]; shot: string | null; signedIn: boolean; target: string | null; siteProblem: string | null }> {
    const no = (problem: string) => { o.step({ tool: BROWSER_TOOL, input: { member: "record", words: "Read the filled form" }, output: problem, ok: false, ms: 0 }); return { problem }; };
    if (!open()) return no("No page is open. Open the form's page and fill it first.");
    const cap = overCap(usage, "screenshot");
    if (cap) return no(cap);
    usage.steps++;
    usage.screenshots++;
    const t0 = Date.now();
    let r: { error?: string; url?: unknown; button?: unknown; action?: unknown; fields?: unknown; image?: unknown };
    try { r = (await call("browser", "browser_record", args({ input: { ref } }))) as typeof r; } catch (e) { return no((e instanceof Error ? e.message : String(e)).slice(0, 300)); }
    if (r?.error) return no(r.error);
    if (typeof r?.url !== "string" || typeof r.button !== "string" || !Array.isArray(r.fields)) return no("The form couldn't be read.");
    const shot = typeof r.image === "string" ? await keep(r.image) : null;
    o.step({ tool: BROWSER_TOOL, input: { member: "record", words: "Read the filled form", ...(shot ? { shot } : {}), ...(current ? { site: current } : {}) }, output: `Read a form with ${r.fields.length} field${r.fields.length === 1 ? "" : "s"} on ${r.url.slice(0, 200)}.`, ok: true, ms: Date.now() - t0 });
    // the site it goes to comes from the owner's list, never from the page
    const w = await sitesNow();
    let host = "";
    try { host = new URL(r.url).hostname; } catch { /* refused below */ }
    const target = formSite(host, w.sites);
    const siteProblem = target ? refuseFormSite(target, w.sites) : `${host || "That page"} isn't on your sites list (Connections › Web › Sites), so a form there can't be sent.`;
    return { url: r.url, button: r.button, action: typeof r.action === "string" ? r.action : "", fields: r.fields, shot, signedIn: typeof current === "string", target, siteProblem };
  }

  /** Ends the browser; its time is the run's browser cost, worked out in code. Returns that cost. */
  async function close(): Promise<number> {
    if (!open() && doneMs === 0) return 0;
    const t0 = Date.now();
    await shut();
    const ms = doneMs;
    doneMs = 0;
    const cost = browserCost(ms);
    o.step({ tool: BROWSER_TOOL, input: { member: "close", words: stepWords("close", {}) }, output: `Browser time ${Math.round(ms / 1000)} s.`, ok: true, costUsd: cost, ms: Date.now() - t0 });
    return cost;
  }

  return { act, record, close, usage, get used() { return open() || usage.steps > 0; } };
}
