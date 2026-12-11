import "server-only";
// Our own Browser server (docs/browser.md, agents browse the web slice 1). The only file that drives the
// hosted browser: it starts a Browserbase session with the business's own key (opened by integrations/mcp.ts
// from the vault, never seen here past this call) and talks to it over the DevTools protocol with
// playwright-core. Reached only through integrations/mcp.ts.
//
// Look sends nothing: every request the page makes passes `requestAllowed` (core/browser-rules.ts) first, so
// anything but a plain read (GET or HEAD) to a public http(s) host is cancelled before it leaves. No form is
// sent, no sign-in typed, nothing bought or posted. Downloads are cancelled, dialogs dismissed, password and
// card fields refused. Each call was already checked by `checkMember` in the runner and is checked again here.
//
// A browser lives for one run, in this process: `browser_open` starts it, `browser_act` runs one member of
// Claude's browser toolset on it, `browser_close` ends it (and Browserbase ends it by itself at its timeout).
import type { Browser, BrowserContext, Page, Route } from "playwright-core";
import { MCP_PROTOCOL, checkedTools } from "@/core/mcp-rules";
import {
  BLOCKED_ADDRESS, BLOCKED_SEND, BROWSER_CAPS, VIEWPORT, checkMember, cutText, hostAllowed, requestAllowed, type Target,
} from "@/core/browser-rules";

export const BROWSERBASE_API = "https://api.browserbase.com/v1";
/** How long Browserbase keeps a session if we never close it: the run's browser minutes plus a minute. */
const SESSION_SECONDS = BROWSER_CAPS.minutes * 60 + 60;

const DESCRIPTIONS: Record<string, string> = {
  browser_open: "Starts a hosted browser for one run. It only reads: anything that would send is stopped.",
  browser_act: "Runs one checked browser action (open a page, click, scroll, read, screenshot) for a run.",
  browser_close: "Ends a run's hosted browser.",
};

interface Session {
  org: string;
  bbId: string;
  browser: Browser;
  context: BrowserContext;
  tabs: Map<string, Page>;
  active: string;
  nextTab: number;
  /** Sends stopped that came from a page change (a form posted): always the agent's own action. */
  sends: number;
  /** Sends stopped in the background (a script's beacon or fetch): told only after a click, key or field. */
  quiet: number;
  addresses: number;
  startedAt: number;
}
/** Open browsers by run, in this process only. A run that moves to another job opens a new one. */
const sessions = new Map<string, Session>();

const bbHeaders = (key: string) => ({ "X-BB-API-Key": key, "Content-Type": "application/json" });

async function bbFetch(key: string, path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${BROWSERBASE_API}/${path}`, { ...init, headers: bbHeaders(key), redirect: "error", signal: AbortSignal.timeout(20_000) });
}

/** Before a key is kept: Browserbase accepts it and says which project it opens. */
export async function checkBrowserbaseKey(key: string): Promise<{ name: string; workspace: string }> {
  const res = await bbFetch(key, "projects");
  if (res.status === 401 || res.status === 403) throw new Error(`Browserbase ${res.status}: the key wasn't accepted`);
  if (!res.ok) throw new Error(`Browserbase ${res.status}`);
  const projects = (await res.json().catch(() => [])) as { name?: unknown }[];
  const first = Array.isArray(projects) ? projects.find((p) => typeof p?.name === "string") : undefined;
  return { name: "Browserbase key", workspace: first ? String(first.name).slice(0, 60) : "" };
}

/** Every request the browser makes, checked: a plain read to a public host goes on; anything else stops here. */
async function guard(s: Session, route: Route) {
  const req = route.request();
  const ok = requestAllowed(req.method(), req.url());
  if (ok.ok) return route.continue().catch(() => {});
  if (ok.why === "send") { if (req.isNavigationRequest()) s.sends++; else s.quiet++; }
  else if (req.isNavigationRequest()) s.addresses++;
  return route.abort("blockedbyclient").catch(() => {});
}

function watch(s: Session, page: Page) {
  page.on("dialog", (d) => { d.dismiss().catch(() => {}); });
  page.on("download", (d) => { d.cancel().catch(() => {}); });
}

function addTab(s: Session, page: Page): string {
  const id = `tab-${s.nextTab++}`;
  s.tabs.set(id, page);
  watch(s, page);
  page.on("close", () => { s.tabs.delete(id); if (s.active === id) s.active = [...s.tabs.keys()][0] ?? ""; });
  return id;
}

async function open(run: string, org: string, key: string): Promise<unknown> {
  const had = sessions.get(run);
  if (had) { if (had.org !== org) throw new Error("That run's browser belongs to another business."); return { opened: false, startedAt: had.startedAt }; }
  const res = await bbFetch(key, "sessions", {
    method: "POST",
    body: JSON.stringify({ timeout: SESSION_SECONDS, browserSettings: { viewport: VIEWPORT, blockAds: true } }),
  });
  if (!res.ok) throw new Error(`Browserbase ${res.status} on start a browser`);
  const made = (await res.json()) as { id?: unknown; connectUrl?: unknown };
  if (typeof made.id !== "string" || typeof made.connectUrl !== "string" || !/^wss:\/\//.test(made.connectUrl)) throw new Error("Browserbase didn't return a browser to connect to");
  const { chromium } = await import("playwright-core");
  const browser = await chromium.connectOverCDP(made.connectUrl, { timeout: 30_000 });
  const context = browser.contexts()[0] ?? (await browser.newContext({ viewport: VIEWPORT }));
  const s: Session = { org, bbId: made.id, browser, context, tabs: new Map(), active: "", nextTab: 1, sends: 0, quiet: 0, addresses: 0, startedAt: Date.now() };
  await context.route("**/*", (route) => guard(s, route));
  // a page a site opens by itself becomes a tab while there is room, else it is closed
  context.on("page", (p) => { if ([...s.tabs.values()].includes(p)) return; if (s.tabs.size >= BROWSER_CAPS.tabs) p.close().catch(() => {}); else addTab(s, p); });
  const first = context.pages()[0] ?? (await context.newPage());
  await first.setViewportSize(VIEWPORT).catch(() => {});
  s.active = addTab(s, first);
  sessions.set(run, s);
  return { opened: true, startedAt: s.startedAt };
}

/** A run's browser, only for the business that opened it. */
function mine(run: string, org: string): Session | undefined {
  const s = sessions.get(run);
  return s && s.org === org ? s : undefined;
}

async function close(run: string, org: string, key: string): Promise<unknown> {
  const s = mine(run, org);
  if (!s) return { closed: false, ms: 0 };
  sessions.delete(run);
  const ms = Date.now() - s.startedAt;
  await s.browser.close().catch(() => {});
  await bbFetch(key, `sessions/${encodeURIComponent(s.bbId)}`, { method: "POST", body: JSON.stringify({ status: "REQUEST_RELEASE" }) }).catch(() => null);
  return { closed: true, ms };
}

/** Tabs as the toolset's browser_state block lists them. Titles and addresses are the pages' own words. */
async function tabList(s: Session) {
  const out: { tab_id: string; title: string; url: string; active?: true }[] = [];
  for (const [id, p] of s.tabs) out.push({ tab_id: id, title: (await p.title().catch(() => "")).slice(0, 200), url: p.url().slice(0, 500), ...(id === s.active ? { active: true as const } : {}) });
  return out;
}

/**
 * Runs inside the page, so it is plain JavaScript in a string (a bundler's helpers never reach the page). Tags the
 * page's visible elements with `data-op-ref` and lists them, one per line, indented by depth: role, name and ref.
 * Nothing it reads leaves except this text.
 */
const OUTLINE = String.raw`function outline(opts) {
  const INTERACTIVE = new Set(["a", "button", "input", "select", "textarea", "summary", "option"]);
  const ROLE_OF = { a: "link", button: "button", select: "combobox", textarea: "textbox", h1: "heading", h2: "heading", h3: "heading", h4: "heading", h5: "heading", h6: "heading", img: "img", nav: "navigation", main: "main", form: "form", table: "table", tr: "row", td: "cell", th: "columnheader", li: "listitem", ul: "list", ol: "list", label: "label", p: "text", summary: "button", dialog: "dialog", option: "option" };
  const doc = document;
  const w = window;
  let seq = Number(doc.documentElement.getAttribute("data-op-seq") || "0");
  const lines = [];
  const q = opts.query ? opts.query.toLowerCase().split(/\s+/).filter(Boolean) : null;
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return false;
    const cs = w.getComputedStyle(el);
    if (cs.visibility === "hidden" || cs.display === "none" || cs.opacity === "0") return false;
    if (opts.filter === "all") return true;
    return r.bottom > 0 && r.right > 0 && r.top < w.innerHeight && r.left < w.innerWidth;
  };
  const roleOf = (el) => {
    const tag = el.tagName.toLowerCase();
    const explicit = el.getAttribute("role");
    if (explicit) return explicit;
    if (tag === "input") {
      const t = (el.getAttribute("type") || "text").toLowerCase();
      return t === "checkbox" ? "checkbox" : t === "radio" ? "radio" : t === "submit" || t === "button" ? "button" : t === "search" ? "searchbox" : "textbox";
    }
    return ROLE_OF[tag] ?? "";
  };
  const nameOf = (el) => {
    const aria = el.getAttribute("aria-label") || el.getAttribute("alt") || el.getAttribute("title") || el.getAttribute("placeholder");
    const own = aria || el.innerText || el.value || "";
    return own.replace(/\s+/g, " ").trim().slice(0, 100);
  };
  const isInteractive = (el) => INTERACTIVE.has(el.tagName.toLowerCase()) || el.hasAttribute("onclick") || ["button", "link", "checkbox", "tab", "menuitem", "option", "switch", "textbox", "combobox"].includes(el.getAttribute("role") || "");
  const walk = (el, depth) => {
    if (lines.length >= opts.max || depth > opts.depth) return;
    for (const child of Array.from(el.children)) {
      if (lines.length >= opts.max) return;
      const tag = child.tagName.toLowerCase();
      if (["script", "style", "noscript", "template", "svg", "head"].includes(tag)) continue;
      if (!visible(child)) { if (opts.filter === "all") walk(child, depth); continue; }
      const role = roleOf(child);
      const inter = isInteractive(child);
      const show = role && (opts.filter !== "interactive" || inter);
      let next = depth;
      if (show) {
        let ref = child.getAttribute("data-op-ref");
        if (!ref) { ref = "ref_" + (++seq); child.setAttribute("data-op-ref", ref); }
        const name = nameOf(child);
        const hit = !q || q.every((word) => (role + " " + name).toLowerCase().includes(word));
        if (hit && (name || inter)) lines.push("  ".repeat(q ? 0 : Math.min(depth, 12)) + role + (name ? " \"" + name + "\"" : "") + " [" + ref + "]");
        next = depth + 1;
        if (inter && tag !== "select") continue;
      }
      walk(child, next);
    }
  };
  const root = opts.ref ? doc.querySelector("[data-op-ref=\"" + opts.ref + "\"]") : doc.body;
  doc.documentElement.setAttribute("data-op-seq", String(seq));
  if (!root) return "That element isn't on the page any more. Read the page again.";
  walk(root, 0);
  doc.documentElement.setAttribute("data-op-seq", String(seq));
  return lines.length ? lines.join("\n") : q ? "Nothing on the page matches that." : "The page shows nothing to list.";
}`;

/** In the page: whether the field an action would type into is one Look never fills (passwords, card numbers, one-time codes). */
const SECRET_FIELD = String.raw`function secretField(ref) {
  const el = ref ? document.querySelector("[data-op-ref=\"" + ref + "\"]") : document.activeElement;
  if (!el) return false;
  const type = (el.getAttribute("type") || "").toLowerCase();
  const auto = (el.getAttribute("autocomplete") || "").toLowerCase();
  return type === "password" || /^cc-|one-time-code|current-password|new-password/.test(auto);
}`;

/** Calls one of the in-page helpers with JSON arguments. */
const inPage = <T>(page: Page, src: string, arg: unknown) => page.evaluate(`(${src})(${JSON.stringify(arg)})`) as Promise<T>;

/** What an element says (its text or label), for the run page's words. The page's own words, cut short. */
const nameOfRef = async (loc: ReturnType<Page["locator"]>) => {
  const raw = await loc.evaluate((el) => el.getAttribute("aria-label") || (el as HTMLElement).innerText || el.getAttribute("title") || "", null, { timeout: 3_000 }).catch(() => "");
  return String(raw).replace(/\s+/g, " ").trim().slice(0, 60);
};

const at = (page: Page, t: Target) => ("ref" in t ? page.locator(`[data-op-ref="${t.ref}"]`).first() : null);
const KEY_NAME: Record<string, string> = { Space: " ", "ctrl+a": "ControlOrMeta+A", "cmd+a": "ControlOrMeta+A", "shift+Tab": "Shift+Tab" };

/** After a click or key: a moment for what it starts (a page change, a form posting) to begin, then for the page to load. */
/** Where a tab is now, in words: its address, or that nothing loaded (a stopped request leaves an error page). */
const whereNow = (page: Page) => (/^https?:/.test(page.url()) ? page.url().slice(0, 300) : "a page that didn't load");

async function settle(page: Page) {
  await page.waitForTimeout(700);
  await page.waitForLoadState("domcontentloaded", { timeout: 5_000 }).catch(() => {});
}

async function picture(page: Page, clip?: { x: number; y: number; width: number; height: number }): Promise<string> {
  const buf = await page.screenshot({ type: "jpeg", quality: 60, ...(clip ? { clip } : {}), timeout: 15_000 });
  return buf.toString("base64");
}

/** One member, already checked; what the toolset's tool_result should carry. */
async function act(run: string, org: string, member: string, raw: unknown): Promise<unknown> {
  const s = mine(run, org);
  if (!s) throw new Error("This run's browser isn't open.");
  const c = checkMember(member, raw);
  if ("problem" in c) return { error: c.problem };
  const i = c.input;
  const tabId = typeof i.tab_id === "string" ? i.tab_id : s.active;
  const page = s.tabs.get(tabId);
  const tabsOnly = ["new_tab", "list_tabs", "switch_tab", "close_tab"].includes(c.member);
  if (!page && !(c.member === "new_tab" || c.member === "list_tabs")) return { error: `There is no tab ${tabId}. Use list_tabs.` };
  const sends = s.sends, quiet = s.quiet, addresses = s.addresses;
  let text = "";
  let label = "";
  let image: string | undefined;
  switch (c.member) {
    case "navigate": {
      if (i.history === "back") await page!.goBack({ timeout: 20_000 }).catch(() => null);
      else if (i.history === "forward") await page!.goForward({ timeout: 20_000 }).catch(() => null);
      else if (i.history === "reload") await page!.reload({ timeout: 20_000 }).catch(() => null);
      else await page!.goto(String(i.url), { waitUntil: "domcontentloaded", timeout: 25_000 }).catch(() => null);
      text = `Now on ${whereNow(page!)}: ${(await page!.title().catch(() => "")).slice(0, 200)}`;
      break;
    }
    case "screenshot": image = await picture(page!); text = `Screenshot of ${page!.url().slice(0, 300)} (${VIEWPORT.width}×${VIEWPORT.height}).`; break;
    case "zoom": {
      const [x0, y0, x1, y1] = i.region as number[];
      image = await picture(page!, { x: x0, y: y0, width: x1 - x0, height: y1 - y0 });
      text = "Zoomed region.";
      break;
    }
    case "left_click": case "double_click": case "hover": {
      const t = i.target as Target;
      const loc = at(page!, t);
      label = loc ? await nameOfRef(loc) : "";
      const mods = i.modifiers === "shift" ? (["Shift"] as const) : undefined;
      const opts = { timeout: 8_000, ...(mods ? { modifiers: [...mods] } : {}) };
      if (c.member === "hover") { if (loc) await loc.hover(opts); else if ("x" in t) await page!.mouse.move(t.x, t.y); }
      else if (loc) { if (c.member === "double_click") await loc.dblclick(opts); else await loc.click(opts); }
      else if ("x" in t) await page!.mouse.click(t.x, t.y, { clickCount: c.member === "double_click" ? 2 : 1 });
      await settle(page!);
      text = c.member === "hover" ? "Pointed at it." : `Clicked. Now on ${whereNow(page!)}.`;
      break;
    }
    case "scroll": {
      const t = i.target as { x: number; y: number };
      const n = Number(i.scroll_amount) * 100;
      const d = String(i.scroll_direction);
      await page!.mouse.move(t.x, t.y);
      await page!.mouse.wheel(d === "left" ? -n : d === "right" ? n : 0, d === "up" ? -n : d === "down" ? n : 0);
      text = `Scrolled ${d}.`;
      break;
    }
    case "scroll_to": await at(page!, i.target as Target)!.scrollIntoViewIfNeeded({ timeout: 8_000 }); text = "Scrolled to it."; break;
    case "type": {
      if (await inPage<boolean>(page!, SECRET_FIELD, null).catch(() => false)) return { error: "Look never types into a password, card or code field." };
      await page!.keyboard.type(String(i.text), { delay: 10 });
      text = "Typed.";
      break;
    }
    case "key": {
      for (let r = 0; r < Number(i.repeat); r++) for (const k of i.keys as string[]) await page!.keyboard.press(KEY_NAME[k] ?? k);
      await settle(page!);
      text = "Pressed.";
      break;
    }
    case "wait": await page!.waitForTimeout(Number(i.duration) * 1000); text = "Waited."; break;
    case "read_page": case "find": {
      const opts = { filter: (i.filter as string) ?? (c.member === "find" ? "all" : null), depth: Number(i.depth ?? 30), ref: (i.ref as string) ?? null, query: (i.query as string) ?? null, max: c.member === "find" ? 20 : 400 };
      text = cutText(await inPage<string>(page!, OUTLINE, opts));
      break;
    }
    case "get_page_text": text = cutText(await page!.evaluate(() => document.body?.innerText ?? "").catch(() => "")); break;
    case "form_input": {
      const t = i.target as { ref: string };
      if (await inPage<boolean>(page!, SECRET_FIELD, t.ref).catch(() => false)) return { error: "Look never fills a password, card or code field." };
      const loc = page!.locator(`[data-op-ref="${t.ref}"]`).first();
      const tag = await loc.evaluate((el) => `${el.tagName.toLowerCase()}:${(el.getAttribute("type") || "").toLowerCase()}`, null, { timeout: 8_000 });
      if (tag.startsWith("select")) await loc.selectOption(String(i.value), { timeout: 8_000 }).catch(() => loc.selectOption({ label: String(i.value) }, { timeout: 8_000 }));
      else if (tag.endsWith(":checkbox") || tag.endsWith(":radio")) await loc.setChecked(Boolean(i.value), { timeout: 8_000 });
      else await loc.fill(String(i.value), { timeout: 8_000 });
      text = "Filled.";
      break;
    }
    case "new_tab": {
      if (s.tabs.size >= BROWSER_CAPS.tabs) return { error: `At most ${BROWSER_CAPS.tabs} tabs at once. Close one first.` };
      const p = await s.context.newPage();
      if (![...s.tabs.values()].includes(p)) s.active = addTab(s, p);
      else s.active = [...s.tabs].find(([, v]) => v === p)![0];
      break;
    }
    case "switch_tab": s.active = tabId; await page!.bringToFront().catch(() => {}); break;
    case "close_tab": await page!.close().catch(() => {}); break;
    case "list_tabs": break;
  }
  // after any redirect: a page that ended up off the public web is closed back to blank
  const now = s.tabs.get(s.active);
  if (now) {
    let host = "";
    try { const u = new URL(now.url()); host = u.protocol === "about:" ? "ok" : u.hostname; } catch { host = ""; }
    if (host !== "ok" && !hostAllowed(host)) { await now.goto("about:blank").catch(() => {}); s.addresses++; }
  }
  const acted = ["left_click", "double_click", "key", "form_input"].includes(c.member);
  const blocked = s.sends > sends || (acted && s.quiet > quiet) ? "send" : s.addresses > addresses ? "address" : null;
  if (blocked) text = `${blocked === "send" ? BLOCKED_SEND : BLOCKED_ADDRESS}${text ? ` ${text}` : ""}`;
  return { ...(tabsOnly ? {} : { text }), ...(label ? { label } : {}), ...(image ? { image } : {}), tabs: await tabList(s), blocked, ms: Date.now() - s.startedAt };
}

/** A JSON-RPC handler for one call, with the key the vault opened. */
export function browserServer(key: string) {
  const offered = checkedTools("browser").filter((t) => t in DESCRIPTIONS);
  const reply = (id: unknown, result: unknown) => ({ jsonrpc: "2.0", id, result });
  const toolError = (id: unknown, text: string) => reply(id, { isError: true, content: [{ type: "text", text }] });
  return async function handle(raw: unknown): Promise<unknown> {
    const req = (raw && typeof raw === "object" ? raw : {}) as { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: { name?: unknown; arguments?: unknown } };
    const id = req.id ?? null;
    if (req.jsonrpc !== "2.0" || typeof req.method !== "string") return { jsonrpc: "2.0", id, error: { code: -32600, message: "not a JSON-RPC 2.0 request" } };
    switch (req.method) {
      case "initialize":
        return reply(id, { protocolVersion: MCP_PROTOCOL, capabilities: { tools: {} }, serverInfo: { name: "operator-browser", version: "1" } });
      case "tools/list":
        return reply(id, { tools: offered.map((name) => ({ name, description: DESCRIPTIONS[name], annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true } })) });
      case "tools/call": {
        const name = typeof req.params?.name === "string" ? req.params.name : "";
        if (!offered.includes(name)) return toolError(id, `${name || "That"} isn't a tool this server serves.`);
        const a = (req.params?.arguments && typeof req.params.arguments === "object" ? req.params.arguments : {}) as { run?: unknown; org?: unknown; member?: unknown; input?: unknown };
        const run = typeof a.run === "string" && /^[\w-]{1,80}$/.test(a.run) ? a.run : "";
        const org = typeof a.org === "string" && /^[\w-]{1,80}$/.test(a.org) ? a.org : "";
        if (!run || !org) return toolError(id, "Input refused: run or business is missing.");
        try {
          let result: unknown;
          if (name === "browser_open") result = await open(run, org, key);
          else if (name === "browser_close") result = await close(run, org, key);
          else result = await act(run, org, typeof a.member === "string" ? a.member : "", a.input);
          return reply(id, { structuredContent: { result }, content: [{ type: "text", text: "ok" }] });
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          return toolError(id, msg.split("\n")[0].slice(0, 300));
        }
      }
      default:
        return { jsonrpc: "2.0", id, error: { code: -32601, message: `no method ${req.method}` } };
    }
  };
}
