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
//
// Sites and sign-ins (slice 2): a run's browser may open with one site's saved sign-in (a Browserbase Context the
// vault opened in integrations/mcp.ts, read-only here: it is never saved back), and then it stays on that site: a
// page change to anywhere else is stopped. With "Only these sites", a page change off the list is stopped too. The
// owner's own sign-in browser (`startLiveSignIn`) has no guard: the owner drives it in the live view, and no agent
// or code ever touches its pages; it is never recorded.
//
// Fill and send a form (slice 3): `browser_record` reads a form the agent filled in its run off the page (labels,
// kinds, values, the button) and changes nothing. `browser_submit` is the one write tool, called only by core/gateway
// through callWriteTool after approval: it opens a fresh browser that may go only to the form's site, fills the same
// fields, refuses if any label, kind or the button changed, and lifts the guard for exactly one request to that site
// when it presses the button. Everything else is still stopped.
import type { Browser, BrowserContext, Page, Route } from "playwright-core";
import { MCP_PROTOCOL, checkedTools, scrubSecrets } from "@/core/mcp-rules";
import {
  BLOCKED_ADDRESS, BLOCKED_SEND, BROWSER_CAPS, VIEWPORT, bbFailure, checkMember, sessionBody, cutText, hostAllowed, requestAllowed, type Target,
} from "@/core/browser-rules";
import { LEFT_SITE, SITE_CAPS, navAllowed, onSite } from "@/core/browser-site-rules";
import { FORM_LIMITS, buttonChanged, formChanged, refuseField, type FormField } from "@/core/browser-form-rules";

export const BROWSERBASE_API = "https://api.browserbase.com/v1";
/** How long Browserbase keeps a session if we never close it: the run's browser minutes plus a minute. */
const SESSION_SECONDS = BROWSER_CAPS.minutes * 60 + 60;

const DESCRIPTIONS: Record<string, string> = {
  browser_open: "Starts a hosted browser for one run. It only reads: anything that would send is stopped.",
  browser_act: "Runs one checked browser action (open a page, click, scroll, read, screenshot) for a run.",
  browser_record: "Reads the form a run filled (each field by its label, the value, the button), to stage it for approval. Changes nothing.",
  browser_close: "Ends a run's hosted browser.",
  browser_submit: "Fills an approved form again in a fresh browser and presses its button once. Only the gateway calls it.",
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
  /** Page changes stopped because they left the signed-in site or the listed sites. */
  left: number;
  /** The site this browser is signed in to, or null. */
  site: string | null;
  /** Hosts a page change may go to; null: any public host. */
  allow: string[] | null;
  /** Slice 3, a gateway send only: requests to `liftSite` that may leave although they send (one, at the button press). */
  lift: number;
  liftSite: string | null;
  /** Sends that left through the lift. */
  lifted: number;
  startedAt: number;
}
/** Open browsers by run, in this process only. A run that moves to another job opens a new one. */
const sessions = new Map<string, Session>();

const bbHeaders = (key: string) => ({ "X-BB-API-Key": key, "Content-Type": "application/json" });

async function bbFetch(key: string, path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${BROWSERBASE_API}/${path}`, { ...init, headers: bbHeaders(key), redirect: "error", signal: AbortSignal.timeout(20_000) });
}

/** A failed Browserbase reply as an Error with Browserbase's own reason in it, the key taken out. */
async function bbError(key: string, res: Response, what: string): Promise<Error> {
  const body = await res.text().catch(() => "");
  return new Error(scrubSecrets(bbFailure(what, res.status, body.slice(0, 4_000)), [key]));
}

/** Before a key is kept: Browserbase accepts it and says which project it opens. */
export async function checkBrowserbaseKey(key: string): Promise<{ name: string; workspace: string }> {
  const res = await bbFetch(key, "projects");
  if (res.status === 401 || res.status === 403) throw new Error(`Browserbase ${res.status}: the key wasn't accepted`);
  if (!res.ok) throw await bbError(key, res, "check the key");
  const projects = (await res.json().catch(() => [])) as { name?: unknown }[];
  const first = Array.isArray(projects) ? projects.find((p) => typeof p?.name === "string") : undefined;
  return { name: "Browserbase key", workspace: first ? String(first.name).slice(0, 60) : "" };
}

/** Every request the browser makes, checked: a plain read to a public host goes on; anything else stops here. */
async function guard(s: Session, route: Route) {
  const req = route.request();
  const ok = requestAllowed(req.method(), req.url());
  if (ok.ok && req.isNavigationRequest() && req.frame() === req.frame().page().mainFrame() && s.allow) {
    let host = "";
    try { host = new URL(req.url()).hostname; } catch { /* refused below */ }
    if (!navAllowed(host, s.allow)) { s.left++; return route.abort("blockedbyclient").catch(() => {}); }
  }
  if (ok.ok) return route.continue().catch(() => {});
  // the one send an approved form makes, to its own site, right after its button is pressed (slice 3)
  if (ok.why === "send" && s.lift > 0 && s.liftSite) {
    let host = "";
    try { host = new URL(req.url()).hostname; } catch { /* stopped below */ }
    if (onSite(host, s.liftSite)) { s.lift--; s.lifted++; return route.continue().catch(() => {}); }
  }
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

/** How a run's browser opens: with one site's saved sign-in (never saved back), and where its pages may go. */
export interface OpenWith { context: string | null; site: string | null; allow: string[] | null }

async function open(run: string, org: string, key: string, w: OpenWith): Promise<unknown> {
  const had = sessions.get(run);
  if (had) {
    if (had.org !== org) throw new Error("That run's browser belongs to another business.");
    if (had.site === w.site) return { opened: false, startedAt: had.startedAt };
    throw new Error("That run's browser is open on another site. Close it first.");
  }
  const s = await startSession(org, key, w);
  sessions.set(run, s);
  return { opened: true, startedAt: s.startedAt };
}

/** A fresh guarded browser at Browserbase: every request checked, the first page a tab. Never saved back. */
async function startSession(org: string, key: string, w: OpenWith): Promise<Session> {
  const start = (plain: boolean) => bbFetch(key, "sessions", { method: "POST", body: JSON.stringify(sessionBody({ seconds: SESSION_SECONDS, context: w.context }, plain)) });
  let res = await start(false);
  // a plan or project may refuse an extra (ad blocking, page size): try once with the plain body
  if (res.status === 400) res = await start(true);
  if (!res.ok) throw await bbError(key, res, "start a browser");
  const made = (await res.json()) as { id?: unknown; connectUrl?: unknown };
  if (typeof made.id !== "string" || typeof made.connectUrl !== "string" || !/^wss:\/\//.test(made.connectUrl)) throw new Error("Browserbase didn't return a browser to connect to");
  // Browserbase has a session now: if anything below fails, end it before throwing, or it holds one of the plan's
  // few browsers until its timeout (the Free plan has 3; leaked ones gave "429 max concurrent sessions")
  let browser: Browser | null = null;
  try {
    const { chromium } = await import("playwright-core");
    browser = await chromium.connectOverCDP(made.connectUrl, { timeout: 30_000 });
    const context = browser.contexts()[0] ?? (await browser.newContext({ viewport: VIEWPORT }));
    const s: Session = { org, bbId: made.id, browser, context, tabs: new Map(), active: "", nextTab: 1, sends: 0, quiet: 0, addresses: 0, left: 0, site: w.site, allow: w.allow, lift: 0, liftSite: null, lifted: 0, startedAt: Date.now() };
    await context.route("**/*", (route) => guard(s, route));
    // a page a site opens by itself becomes a tab while there is room, else it is closed
    context.on("page", (p) => { if ([...s.tabs.values()].includes(p)) return; if (s.tabs.size >= BROWSER_CAPS.tabs) p.close().catch(() => {}); else addTab(s, p); });
    const first = context.pages()[0] ?? (await context.newPage());
    await first.setViewportSize(VIEWPORT).catch(() => {});
    s.active = addTab(s, first);
    return s;
  } catch (e) {
    await browser?.close().catch(() => {});
    await endSession(key, made.id);
    throw e;
  }
}

/** Whether a signed-in page asks to sign in again (a password box showing): the saved sign-in has likely expired. */
async function asksToSignIn(s: Session, page: Page): Promise<boolean> {
  if (!s.site) return false;
  let host = "";
  try { host = new URL(page.url()).hostname; } catch { return false; }
  if (!onSite(host, s.site)) return false;
  return (await page.locator('input[type="password"]:visible').count().catch(() => 0)) > 0;
}

/**
 * The host of a page that asks for a password (any password box, shown or not: a store's password page keeps it behind a
 * button), or null. Code reads it off the page's own address, so a stuck job step can say which site needs a sign-in
 * (docs/job-maps.md, jobs unblock slice 1). Nothing is typed: Look never fills a password field.
 */
async function passwordHost(page: Page): Promise<string | null> {
  let host = "";
  try { const u = new URL(page.url()); if (u.protocol !== "https:" && u.protocol !== "http:") return null; host = u.hostname.toLowerCase(); } catch { return null; }
  if (!host) return null;
  return (await page.locator('input[type="password"]').count().catch(() => 0)) > 0 ? host : null;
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
  return { closed: true, ms: await release(s, key) };
}

/** Disconnects and ends a browser at Browserbase; returns how long it was open. */
async function release(s: Session, key: string): Promise<number> {
  const ms = Date.now() - s.startedAt;
  await s.browser.close().catch(() => {});
  await bbFetch(key, `sessions/${encodeURIComponent(s.bbId)}`, { method: "POST", body: JSON.stringify({ status: "REQUEST_RELEASE" }) }).catch(() => null);
  return ms;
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
  const sends = s.sends, quiet = s.quiet, addresses = s.addresses, left = s.left;
  let signedOut = false;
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
      signedOut = await asksToSignIn(s, page!);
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
      if (await inPage<boolean>(page!, SECRET_FIELD, null).catch(() => false)) return { error: "Look never types into a password, card or code field.", password: await passwordHost(page!) };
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
      if (await inPage<boolean>(page!, SECRET_FIELD, t.ref).catch(() => false)) return { error: "Look never fills a password, card or code field.", password: await passwordHost(page!) };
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
    else if (host !== "ok" && host && !navAllowed(host, s.allow)) { await now.goto("about:blank").catch(() => {}); s.left++; }
  }
  const acted = ["left_click", "double_click", "key", "form_input"].includes(c.member);
  const blocked = s.sends > sends || (acted && s.quiet > quiet) ? "send" : s.addresses > addresses || s.left > left ? "address" : null;
  const why = blocked === "send" ? BLOCKED_SEND : s.left > left && s.addresses === addresses ? (s.site ? LEFT_SITE : BLOCKED_ADDRESS) : BLOCKED_ADDRESS;
  if (blocked) text = `${why}${text ? ` ${text}` : ""}`;
  const password = !tabsOnly && now ? await passwordHost(now) : null;
  return { ...(tabsOnly ? {} : { text }), ...(label ? { label } : {}), ...(image ? { image } : {}), tabs: await tabList(s), blocked, ...(signedOut ? { signedOut } : {}), ...(password ? { password } : {}), site: s.site, ms: Date.now() - s.startedAt };
}

const HOST = /^[a-z0-9.-]{4,253}$/;

// ---- Fill and send a form (slice 3)

/**
 * In the page: the form a button belongs to (by its ref from read_page or find, or by the button's words on replay)
 * and its fields, each by its label, with the value in it now. Checkboxes and radios count even when hidden behind a
 * styled label, so a terms box is never missed. Passwords and files are listed (code refuses them); hidden fields
 * and buttons are not fields. Each field gets a ref so replay can fill it. Nothing it reads leaves except this.
 */
const FORM_READ = String.raw`function readForm(opts) {
  const clean = (x) => String(x == null ? "" : x).replace(/\s+/g, " ").trim();
  const doc = document;
  const shown = (el) => { const r = el.getBoundingClientRect(); if (r.width === 0 && r.height === 0) return false; const cs = window.getComputedStyle(el); return cs.visibility !== "hidden" && cs.display !== "none"; };
  const words = (el) => clean(el.getAttribute("aria-label") || el.innerText || el.value || el.getAttribute("title") || el.getAttribute("alt") || "");
  const buttonsIn = (root) => Array.from(root.querySelectorAll('button, input[type="submit"], input[type="image"], [role="button"]')).filter(shown);
  let seq = Number(doc.documentElement.getAttribute("data-op-seq") || "0");
  const refOf = (el) => { let r = el.getAttribute("data-op-ref"); if (!r) { r = "ref_" + (++seq); el.setAttribute("data-op-ref", r); } return r; };
  let btn = null, form = null;
  if (opts.ref) {
    btn = doc.querySelector('[data-op-ref="' + opts.ref + '"]');
    if (!btn) return { problem: "That button isn't on the page any more. Read the page again." };
    form = btn.form || btn.closest("form");
  } else {
    const want = clean(opts.button).toLowerCase();
    for (const f of Array.from(doc.forms)) { const b = buttonsIn(f).find((x) => words(x).toLowerCase() === want); if (b) { btn = b; form = f; break; } }
    if (!btn) return { problem: "No form on the page has the button that was approved." };
  }
  if (!form) return { problem: "That button isn't part of a form." };
  const labelOf = (el) => {
    const aria = el.getAttribute("aria-label");
    if (aria) return clean(aria);
    const by = el.getAttribute("aria-labelledby");
    if (by) { const t = by.split(/\s+/).map((id) => { const x = doc.getElementById(id); return x ? x.innerText : ""; }).join(" "); if (clean(t)) return clean(t); }
    if (el.labels && el.labels.length) { const t = clean(Array.from(el.labels).map((l) => l.innerText).join(" ")); if (t) return t; }
    const wrap = el.closest("label");
    if (wrap && clean(wrap.innerText)) return clean(wrap.innerText);
    return clean(el.getAttribute("placeholder") || el.getAttribute("title") || el.getAttribute("name") || "");
  };
  const fields = [];
  for (const el of Array.from(form.elements)) {
    const tag = el.tagName.toLowerCase();
    if (tag !== "input" && tag !== "select" && tag !== "textarea") continue;
    const type = tag === "input" ? (el.getAttribute("type") || "text").toLowerCase() : tag;
    if (["submit", "button", "image", "reset", "hidden"].includes(type)) continue;
    const box = type === "checkbox" || type === "radio";
    if (!box && !shown(el) && type !== "password" && type !== "file") continue;
    if (el.disabled) continue;
    let value;
    if (box) value = !!el.checked;
    else if (tag === "select") { const o = el.selectedOptions && el.selectedOptions[0]; value = o ? clean(o.label || o.text) : ""; }
    else value = String(el.value == null ? "" : el.value);
    fields.push({ label: labelOf(el).slice(0, 200), type, auto: clean(el.getAttribute("autocomplete") || "").toLowerCase().slice(0, 40), value, ref: refOf(el) });
    if (fields.length > opts.max) break;
  }
  doc.documentElement.setAttribute("data-op-seq", String(seq));
  let action = "";
  try { action = new URL(form.getAttribute("action") || location.href, location.href).hostname; } catch (e) { action = ""; }
  btn.scrollIntoView({ block: "center" });
  return { button: words(btn).slice(0, 200), buttonRef: refOf(btn), fields, action };
}`;

interface ReadForm { problem?: string; button?: string; buttonRef?: string; fields?: (FormField & { ref: string })[]; action?: string }

/** browser_record: the form the agent filled in its run, read off the page. Changes nothing and sends nothing. */
async function record(run: string, org: string, raw: unknown): Promise<unknown> {
  const s = mine(run, org);
  if (!s) throw new Error("This run's browser isn't open. Open the form's page first.");
  const i = (raw && typeof raw === "object" ? raw : {}) as { ref?: unknown; tab_id?: unknown };
  const ref = typeof i.ref === "string" && /^ref_\d{1,5}$/.test(i.ref) ? i.ref : "";
  if (!ref) return { error: "Give the form's button as a ref from read_page or find." };
  const page = s.tabs.get(typeof i.tab_id === "string" ? i.tab_id : s.active);
  if (!page) return { error: "There is no such tab. Use list_tabs." };
  const r: ReadForm = await inPage<ReadForm>(page, FORM_READ, { ref, max: FORM_LIMITS.fields }).catch((e): ReadForm => ({ problem: `The form couldn't be read: ${String(e instanceof Error ? e.message : e).slice(0, 120)}` }));
  if (r.problem) return { error: r.problem };
  await page.waitForTimeout(300);
  const image = await picture(page).catch(() => undefined);
  return {
    url: page.url().slice(0, 2000),
    button: r.button ?? "",
    action: r.action ?? "",
    fields: (r.fields ?? []).map((f) => ({ label: f.label, type: f.type, auto: f.auto, value: f.value })),
    ...(image ? { image } : {}),
    site: s.site,
  };
}

/** What the page says after a send: an alert, a heading or the title. The page's own words, cut short. */
async function answerNow(page: Page): Promise<string> {
  const said = await page.evaluate(() => {
    const pick = document.querySelector('[role="alert"], [role="status"], .success, .alert, h1, h2');
    return (pick as HTMLElement | null)?.innerText || document.title || "";
  }).catch(() => "");
  return String(said).replace(/\s+/g, " ").trim().slice(0, 300);
}

interface SubmitArgs { site: string; context: string | null; url: string; button: string; fields: FormField[] }

/**
 * browser_submit, the one write: called only by core/gateway after approval. A fresh browser that may go only to the
 * form's site fills the approved fields, refuses if any label, kind or the button changed (`changed`, nothing sent),
 * then lets exactly one request out to the site when it presses the button. Once the button is pressed it never
 * throws: it says whether anything was sent.
 */
async function submit(org: string, key: string, a: SubmitArgs): Promise<unknown> {
  const s = await startSession(org, key, { context: a.context, site: a.context ? a.site : null, allow: [a.site] });
  let pressed = false;
  try {
    const page = s.tabs.get(s.active)!;
    await page.goto(a.url, { waitUntil: "domcontentloaded", timeout: 25_000 });
    await settle(page);
    let host = "";
    try { host = new URL(page.url()).hostname; } catch { /* checked below */ }
    if (!onSite(host, a.site)) return { changed: `The form's page went to ${host || "another address"} instead of ${a.site}.` };
    const live = await inPage<ReadForm>(page, FORM_READ, { button: a.button, max: FORM_LIMITS.fields });
    if (live.problem) return { changed: live.problem };
    const fields = live.fields ?? [];
    const why = buttonChanged(a.button, live.button ?? "") ?? formChanged(a.fields, fields);
    if (why) return { changed: why };
    if (live.action && !onSite(live.action, a.site)) return { changed: `The form now sends to ${live.action}, not ${a.site}.` };
    for (const f of fields) { const no = refuseField(f); if (no) return { changed: no }; }
    for (let n = 0; n < fields.length; n++) {
      const want = a.fields[n].value;
      const loc = page.locator(`[data-op-ref="${fields[n].ref}"]`).first();
      const t = fields[n].type;
      if (t === "checkbox") await loc.setChecked(want === true, { timeout: 8_000, force: true });
      else if (t === "radio") { if (want === true) await loc.setChecked(true, { timeout: 8_000, force: true }); }
      else if (t === "select") await loc.selectOption({ label: String(want) }, { timeout: 8_000 }).catch(() => loc.selectOption(String(want), { timeout: 8_000 }));
      else await loc.fill(String(want), { timeout: 8_000 });
    }
    s.lift = 1;
    s.liftSite = a.site;
    pressed = true;
    await page.locator(`[data-op-ref="${live.buttonRef}"]`).first().click({ timeout: 8_000 });
    await settle(page);
    await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {});
    s.lift = 0;
    const image = await picture(page).catch(() => undefined);
    return { sent: s.lifted > 0, answer: await answerNow(page), now: whereNow(page), ...(image ? { image } : {}) };
  } catch (e) {
    if (!pressed) throw e;
    // pressed: say what left, never "failed" when something may have gone
    return { sent: s.lifted > 0, answer: "", now: "" };
  } finally {
    s.lift = 0;
    await release(s, key);
  }
}

/** browser_submit's arguments, checked: the site, its sign-in (opened by integrations/mcp.ts), the approved form. */
function submitArgs(a: Record<string, unknown>): SubmitArgs | null {
  const site = typeof a.site === "string" && HOST.test(a.site) ? a.site : null;
  const context = site && typeof a.context === "string" && /^[\w-]{1,80}$/.test(a.context) ? a.context : null;
  if (!site || typeof a.url !== "string" || typeof a.button !== "string" || !Array.isArray(a.fields)) return null;
  let u: URL;
  try { u = new URL(a.url); } catch { return null; }
  if ((u.protocol !== "https:" && u.protocol !== "http:") || !onSite(u.hostname, site)) return null;
  const fields = (a.fields as unknown[]).slice(0, FORM_LIMITS.fields).map((f) => f as FormField);
  if (fields.some((f) => !f || typeof f.label !== "string" || typeof f.type !== "string" || (typeof f.value !== "string" && typeof f.value !== "boolean"))) return null;
  return { site, context, url: u.toString(), button: a.button.slice(0, FORM_LIMITS.button), fields };
}


/** browser_open's site, sign-in and allowed hosts, checked: a context only with a site, the site always allowed. */
function openWith(a: { context?: unknown; site?: unknown; allow?: unknown }): OpenWith {
  const site = typeof a.site === "string" && HOST.test(a.site) ? a.site : null;
  const context = site && typeof a.context === "string" && /^[\w-]{1,80}$/.test(a.context) ? a.context : null;
  const list = Array.isArray(a.allow) ? a.allow.filter((h): h is string => typeof h === "string" && HOST.test(h)).slice(0, SITE_CAPS.sites) : null;
  return { context, site, allow: site ? [site] : list };
}

// ---- The owner's sign-in browser (slice 2): Browserbase keeps the session in a Context; the vault keeps its id.

/**
 * Starts a live browser the owner signs in with, on a Context made now (or the one kept for the site), saved back
 * when it ends. Never recorded or logged; no code drives its pages. Returns the session, its Context and the live
 * view address shown to the owner in a frame.
 */
export async function startLiveSignIn(key: string, o: { context: string | null; url: string }): Promise<{ session: string; context: string; live: string; made: boolean; opened: boolean }> {
  let context = o.context, made = false;
  if (!context) {
    const res = await bbFetch(key, "contexts", { method: "POST", body: "{}" });
    if (!res.ok) throw await bbError(key, res, "make a saved sign-in");
    const c = (await res.json()) as { id?: unknown };
    if (typeof c.id !== "string" || !/^[\w-]{1,80}$/.test(c.id)) throw new Error("Browserbase didn't return a saved sign-in");
    context = c.id; made = true;
  }
  const body = (keepAlive: boolean) => JSON.stringify({ timeout: SITE_CAPS.signInMinutes * 60, keepAlive, browserSettings: { recordSession: false, logSession: false, viewport: VIEWPORT, context: { id: context, persist: true } } });
  let keepAlive = true;
  let res = await bbFetch(key, "sessions", { method: "POST", body: body(true) });
  // keepAlive isn't on every plan; without it the session lasts until its timeout or release, but ends if we disconnect
  if (res.status === 400 || res.status === 402 || res.status === 403) { keepAlive = false; res = await bbFetch(key, "sessions", { method: "POST", body: body(false) }); }
  if (!res.ok) { const e = await bbError(key, res, "start a sign-in browser"); if (made) await forgetContext(key, context).catch(() => {}); throw e; }
  const sess = (await res.json()) as { id?: unknown; connectUrl?: unknown };
  if (typeof sess.id !== "string" || !/^[\w-]{1,80}$/.test(sess.id)) throw new Error("Browserbase didn't return a browser");
  // open the site's page once, then let go: the owner drives it from here (only when letting go leaves it running).
  // Without keepAlive (Browserbase's Free plan) letting go would end the session, so the page stays blank and the
  // live view keeps Browserbase's navbar for the owner to type the address in.
  let opened = false;
  if (keepAlive && typeof sess.connectUrl === "string" && /^wss:\/\//.test(sess.connectUrl)) {
    try {
      const { chromium } = await import("playwright-core");
      const b = await chromium.connectOverCDP(sess.connectUrl, { timeout: 20_000 });
      const page = b.contexts()[0]?.pages()[0] ?? (await (b.contexts()[0] ?? (await b.newContext())).newPage());
      opened = await page.goto(o.url, { waitUntil: "domcontentloaded", timeout: 20_000 }).then(() => true, () => false);
      // a browser reached over CDP only disconnects on close; with keepAlive it stays for the owner
      await b.close().catch(() => {});
    } catch { /* not opened: the live view keeps its navbar for the owner to type the address */ }
  }
  const dbg = await bbFetch(key, `sessions/${encodeURIComponent(sess.id)}/debug`);
  if (!dbg.ok) { const e = await bbError(key, dbg, "open the live view"); await endSession(key, sess.id); if (made) await forgetContext(key, context).catch(() => {}); throw e; }
  const d = (await dbg.json()) as { debuggerFullscreenUrl?: unknown };
  const live = typeof d.debuggerFullscreenUrl === "string" ? d.debuggerFullscreenUrl : "";
  if (!/^https:\/\/(?:[a-z0-9-]+\.)*browserbase\.com\//.test(live)) { await endSession(key, sess.id); if (made) await forgetContext(key, context).catch(() => {}); throw new Error("Browserbase didn't return a live view"); }
  return { session: sess.id, context, live: opened ? `${live}${live.includes("?") ? "&" : "?"}navbar=false` : live, made, opened };
}

/** Ends a browser at Browserbase; with persist on, its Context is saved as it ends. */
export async function endSession(key: string, session: string): Promise<void> {
  await bbFetch(key, `sessions/${encodeURIComponent(session)}`, { method: "POST", body: JSON.stringify({ status: "REQUEST_RELEASE" }) }).catch(() => null);
}

/** Deletes a saved sign-in at Browserbase, for good. A Context already gone counts as forgotten. */
export async function forgetContext(key: string, context: string): Promise<void> {
  const res = await bbFetch(key, `contexts/${encodeURIComponent(context)}`, { method: "DELETE" });
  if (!res.ok && res.status !== 404) throw await bbError(key, res, "forget the saved sign-in");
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
        return reply(id, { tools: offered.map((name) => ({ name, description: DESCRIPTIONS[name], annotations: { readOnlyHint: name !== "browser_submit", destructiveHint: false, openWorldHint: true } })) });
      case "tools/call": {
        const name = typeof req.params?.name === "string" ? req.params.name : "";
        if (!offered.includes(name)) return toolError(id, `${name || "That"} isn't a tool this server serves.`);
        const a = (req.params?.arguments && typeof req.params.arguments === "object" ? req.params.arguments : {}) as { run?: unknown; org?: unknown; member?: unknown; input?: unknown; context?: unknown; site?: unknown; allow?: unknown };
        const run = typeof a.run === "string" && /^[\w-]{1,80}$/.test(a.run) ? a.run : "";
        const org = typeof a.org === "string" && /^[\w-]{1,80}$/.test(a.org) ? a.org : "";
        if (!run || !org) return toolError(id, "Input refused: run or business is missing.");
        try {
          let result: unknown;
          if (name === "browser_open") result = await open(run, org, key, openWith(a));
          else if (name === "browser_close") result = await close(run, org, key);
          else if (name === "browser_record") result = await record(run, org, a.input);
          else if (name === "browser_submit") {
            const sa = submitArgs(a as Record<string, unknown>);
            if (!sa) return toolError(id, "Input refused: the approved form isn't readable.");
            result = await submit(org, key, sa);
          }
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
