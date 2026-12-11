// Look at web pages (docs/browser.md, agents browse the web slice 1): the runner's side of Claude's browser
// toolset. Each member call the model makes comes here, is checked in code (core/browser-rules.ts) and counted
// against the run's caps, and only then goes to our own Browser server through `callMcpTool`, the one read path.
// The page's words go back to the model as untrusted data; screenshots are kept in the business's private desk
// storage for the run page. Nothing here sends anything: the server stops every request that isn't a plain read.
import { callMcpTool } from "@/integrations/mcp";
import { db } from "@/core/db";
import { orgId } from "@/core/tenancy";
import { DESK_BUCKET } from "@/core/desk";
import { BROWSER_TOOL, NO_USAGE, browserCost, checkMember, overCap, stepWords, takesPicture, type Usage } from "@/core/browser-rules";

/** Said to the model for every later call in a turn once one browser call failed (the toolset's own rule). */
export const NOT_EXECUTED = "Not executed: an earlier action in this turn failed.";

type Block = { type: "text"; text: string } | { type: "image"; source: { type: "base64"; media_type: "image/jpeg"; data: string } } | { type: "browser_state"; tabs: unknown[] };
export interface BrowserAnswer { ok: boolean; content: Block[] }
/** One step for Replay, in the runner's own step shape. */
export interface BrowserStep { tool: string; input: Record<string, unknown>; output: string; ok: boolean; costUsd?: number; ms: number }

interface ServerReply { text?: string; label?: string; image?: string; tabs?: unknown[]; blocked?: "send" | "address" | null; ms?: number; error?: string }

const esc = (s: string) => s.replace(/<\/?tool_data/gi, "‹tool_data");
const data = (s: string) => `<tool_data tool="browser" trusted="no">\n${esc(s)}\n</tool_data>`;
const shotPath = (org: string, runId: string, n: number) => `${org}/browser-shots/${runId}/${n}.jpg`;

/**
 * A run's browser. Opens on the first call, counts every call against the caps, and closes at the end of the run
 * (or of its hop). `usage` carries over to a long run's next hop, so the caps hold across hops.
 */
export function runBrowser(o: { runId: string | null; usage?: Usage; step: (s: BrowserStep) => void; call?: typeof callMcpTool; org?: () => Promise<string> }) {
  const call = o.call ?? callMcpTool;
  const run = o.runId ?? `try-${crypto.randomUUID()}`;
  const usage: Usage = { ...(o.usage ?? NO_USAGE) };
  // browser time from earlier hops; this hop's own browser counts from zero
  const before = usage.ms;
  let org: string | null = null;
  let open = false, broken: string | null = null, shots = 0;
  const args = (extra: Record<string, unknown>) => ({ run, org, ...extra });

  async function start(): Promise<string | null> {
    if (open) return null;
    if (broken) return broken;
    const t0 = Date.now();
    try {
      org = await (o.org ?? orgId)();
      await call("browser", "browser_open", args({}));
      open = true;
      o.step({ tool: BROWSER_TOOL, input: { member: "open", words: stepWords("open", {}) }, output: "A hosted browser that only reads.", ok: true, ms: Date.now() - t0 });
      return null;
    } catch (e) {
      broken = `The browser couldn't start: ${(e instanceof Error ? e.message : String(e)).slice(0, 200)}`;
      o.step({ tool: BROWSER_TOOL, input: { member: "open", words: stepWords("open", {}) }, output: broken, ok: false, ms: Date.now() - t0 });
      return broken;
    }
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
    const problem = await start();
    if (problem) return fail(problem, c.input);
    usage.steps++;
    if (takesPicture(member)) usage.screenshots++;
    const t0 = Date.now();
    let r: ServerReply;
    try { r = (await call("browser", "browser_act", args({ member, input: c.input }))) as ServerReply; } catch (e) {
      return fail((e instanceof Error ? e.message : String(e)).slice(0, 300), c.input);
    }
    if (typeof r?.ms === "number") usage.ms = before + r.ms;
    if (r?.error) return fail(r.error, c.input);
    const shot = r.image ? await keep(r.image) : null;
    const content: Block[] = r.tabs && ["new_tab", "list_tabs", "switch_tab", "close_tab"].includes(member)
      ? [{ type: "browser_state", tabs: r.tabs }]
      : [{ type: "text", text: data(r.text ?? "") }, ...(r.image ? [{ type: "image" as const, source: { type: "base64" as const, media_type: "image/jpeg" as const, data: r.image } }] : [])];
    o.step({
      tool: BROWSER_TOOL,
      input: { member, words: stepWords(member, c.input, r.label), ...c.input, ...(shot ? { shot } : {}), ...(r.blocked ? { blocked: r.blocked } : {}) },
      output: (r.text ?? (r.tabs ? `${r.tabs.length} tab${r.tabs.length === 1 ? "" : "s"}` : "")).slice(0, 2000),
      ok: !r.blocked,
      ms: Date.now() - t0,
    });
    return { ok: true, content };
  }

  /** Ends the browser; its time is the run's browser cost, worked out in code. Returns that cost. */
  async function close(): Promise<number> {
    if (!open) return 0;
    open = false;
    const t0 = Date.now();
    let ms = usage.ms - before;
    try { const r = (await call("browser", "browser_close", args({}))) as { ms?: number }; if (typeof r?.ms === "number") { ms = r.ms; usage.ms = before + r.ms; } } catch { /* Browserbase ends it at its timeout */ }
    const cost = browserCost(ms);
    o.step({ tool: BROWSER_TOOL, input: { member: "close", words: stepWords("close", {}) }, output: `Browser time ${Math.round(ms / 1000)} s.`, ok: true, costUsd: cost, ms: Date.now() - t0 });
    return cost;
  }

  return { act, close, usage, get used() { return open || usage.steps > 0; } };
}
