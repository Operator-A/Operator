// The phone header (decided 2026-12-14, the floating pill; docs/control-room.md): `npm run check:phone-header`.
// 1. Rules: the pill's first line names the page from its path; the second says how many runs work only when some do. A
//    page you drilled into gets a back arrow up one level, to that page as you left it; a page the menu lists keeps the menu.
// 2. Source: the frame draws the pill (the page's name, the business, the working count) between the menu and the bell; the
//    OPERATOR mark and the page skeleton's own title pill are gone, and no Ask button is in the header.
// 3. Layout: the real globals.css in Chromium at phone sizes: one row of menu, pill and bell, each 44px tall, none
//    overlapping, the pill taking the room between; your initial and the working dot are hidden; on a full-height page the
//    row is held at the top. On a wide screen the pill is hidden. Skipped, and said so, where Playwright isn't installed.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { backHref, phoneParent, phoneTitle, workingLine } from "../dashboard/phone-header-rules";

const read = (p: string) => readFileSync(p, "utf8");
const css = read("app/globals.css");
const frame = read("app/(room)/layout.tsx");
const pill = read("dashboard/components/phoneTitle.tsx");

// 1. rules
assert.equal(phoneTitle("/"), "Overview");
assert.equal(phoneTitle("/?view=list"), "Overview", "the list is the Overview too");
assert.equal(phoneTitle("/jobs"), "Overview");
assert.equal(phoneTitle("/jobs/new"), "New job");
assert.equal(phoneTitle("/jobs/abc"), "Job");
assert.equal(phoneTitle("/jobs/abc/edit"), "Job");
assert.equal(phoneTitle("/inbox"), "Inbox");
assert.equal(phoneTitle("/handbook/chapter/voice"), "Handbook");
assert.equal(phoneTitle("/runs/42"), "Activity", "a run opens from Activity");
assert.equal(phoneTitle("/connections/ai/claude"), "Connections");
assert.equal(phoneTitle("/settings/"), "Settings", "a trailing slash doesn't matter");
assert.equal(phoneTitle("/teamwork"), "OPERATOR", "a prefix matches only whole path parts");
assert.equal(workingLine(0), null, "nothing running: the second line is just the business");
assert.equal(workingLine(2), "2 working");

// the back arrow: menu pages keep the menu, nested pages go up one level
for (const top of ["/", "/?view=list", "/jobs", "/inbox", "/team", "/handbook", "/skills", "/activity", "/connections", "/settings", "/live", "/settings/"])
  assert.equal(phoneParent(top), null, `${top} is in the menu: it keeps the menu button`);
const UP: [string, string][] = [
  ["/jobs/new", "/"], ["/jobs/abc", "/"], ["/jobs/abc?step=2", "/"], ["/jobs/abc/edit", "/jobs/abc"], ["/jobs/library", "/jobs/new"],
  ["/jobs/library/meta-ad", "/jobs/library"], ["/runs/42", "/activity"], ["/team/a1", "/team"], ["/connections/c1", "/connections"],
  ["/connections/ai/claude", "/connections"], ["/connections/add", "/connections"], ["/handbook/voice", "/handbook"],
  ["/handbook/chapter/voice", "/handbook"], ["/handbook/interview/voice", "/handbook/voice"], ["/handbook/walk", "/handbook"],
  ["/handbook/walk/voice", "/handbook/walk"], ["/settings/people", "/settings"], ["/skills/s1", "/skills"], ["/skills/browse", "/skills"],
];
for (const [from, to] of UP) assert.equal(phoneParent(from), to, `${from} goes back to ${to}`);
assert.equal(backHref("/", new Map([["/", "/?view=list"]])), "/?view=list", "back to the Overview's List if that's how you left it");
assert.equal(backHref("/team", new Map([["/", "/?view=list"]])), "/team", "a page you haven't seen: its plain link");

// 2. source
assert.match(frame, /<PhoneTitle biz=\{biz\.name\} working=\{live\.length\} \/>/, "the frame draws the pill with the business and the working count");
assert.ok(frame.indexOf("<MenuButton") < frame.indexOf("<PhoneTitle") && frame.indexOf("<PhoneTitle") < frame.indexOf("hp-bell"), "menu, pill, bell, in that order");
assert.ok(!/brand phone-only|brand-word">OPERATOR/.test(frame), "the OPERATOR mark left the phone header");
assert.ok(!/dp-ttl/.test(css + read("dashboard/components/skeletons.tsx")), "the skeleton's own title pill is gone (the frame's shows while a page loads)");
assert.ok(!/AskButton|hp-ask/.test(frame + css), "no Ask button in the header");
assert.match(pill, /className="ph-ttl phone-only"/, "the pill is for phones only");
const client = read("dashboard/components/client.tsx");
const btn = client.slice(client.indexOf("export function MenuButton"), client.indexOf("export function SideMenu"));
assert.match(btn, /const parent = phoneParent\(path\)/, "the left button asks the rules whether this page is nested");
assert.match(btn, /<Link href=\{backHref\(parent, seen\)\} transitionTypes=\{\[BACK_SLIDE\]\} className="round menu-btn ph-back" aria-label="Back"/, "a nested page's left button is a Back link, phones only");
assert.match(btn, /<Icon name="arrow-left" \/>/, "drawn as a back arrow");
// the back slide: only the back arrow's navigation carries the type; every page is wrapped once in the template; the header holds
const tpl = read("app/(room)/template.tsx");
assert.match(btn, /transitionTypes=\{\[BACK_SLIDE\]\}/, "the back arrow tags its navigation as going back");
assert.match(tpl, /<ViewTransition enter=\{\{ \[BACK_SLIDE\]: BACK_SLIDE, default: "none" \}\} exit=\{\{ \[BACK_SLIDE\]: BACK_SLIDE, default: "none" \}\} default="none">/, "pages slide only on a back navigation");
assert.match(frame, /<header className="topbar" style=\{\{ viewTransitionName: "room-header" \}\}>/, "the header has its own name, so it holds still");
assert.ok(/::view-transition-old\(\.nav-back\)/.test(css) && /::view-transition-new\(\.nav-back\)/.test(css) && /::view-transition-group\(room-header\) \{ animation: none/.test(css), "the slide and the still header are in globals.css");
assert.match(css, /prefers-reduced-motion: reduce\) \{ ::view-transition-old\(\.nav-back\)/, "reduced motion: no slide");
assert.match(pill, /aria-label=\{`\$\{title\}, back to top`\}/, "a tap brings the page back to its top, and says so");
assert.ok(!/router\.refresh|setInterval/.test(pill), "the pill re-renders nothing on its own");

// 3. layout
type Box = { l: number; t: number; r: number; b: number; w: number; h: number } | null;
type Page = { setContent(html: string): Promise<void>; evaluate(js: string): Promise<unknown>; close(): Promise<void> };
type Chromium = { launch(): Promise<{ newPage(o: { viewport: { width: number; height: number } }): Promise<Page>; close(): Promise<void> }> };
let chromium: Chromium | undefined;
try { chromium = createRequire(`${process.cwd()}/package.json`)("playwright").chromium; } catch { /* not installed here */ }

const topbar = `<header class="topbar"><button class="round menu-btn" id="menu">M</button>
  <div class="wide-only"><button class="brand biz-btn">Business</button></div>
  <button class="ph-ttl phone-only" id="pill"><b>Overview</b><span><span class="ph-biz">A business with a really rather long name that keeps on going</span><span>·</span><i class="ph-dot"></i>2 working</span></button>
  <div class="top-right"><div class="hp"><button class="hp-live" id="live"><i class="hp-pulse"></i><span class="hp-n">2</span><span class="hp-word">2 working</span></button></div>
  <a class="round hp-bell" id="bell">B<span class="hp-pip">3</span></a><div class="hp"><button class="hp-me" id="me">Z</button></div></div></header>`;
const cards = Array.from({ length: 8 }, (_, i) => `<div style="height:120px">Card ${i}</div>`).join("");
const PAGES: Record<string, string> = {
  plain: `<div id="pane">${cards}</div>`,
  full: `<div class="dp" id="pane"><div class="dp-scroll">${cards}</div></div>`,
};
const html = (inner: string) => `<!doctype html><html><head><style>${css}</style><style>*{transition:none!important;animation:none!important}</style></head><body>
  <div class="page"><div class="ws">${topbar}<div class="body"><aside class="side"></aside><main class="main">${inner}</main></div></div></div></body></html>`;
const READ = `(() => {
  const box = (id) => { const e = document.getElementById(id); if (!e) return null; const s = getComputedStyle(e); if (s.display === "none" || s.visibility === "hidden") return null;
    const r = e.getBoundingClientRect(); if (!r.width) return null; return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
  const head = document.querySelector(".topbar");
  const biz = document.querySelector(".ph-biz");
  return { pos: getComputedStyle(head).position, menu: box("menu"), pill: box("pill"), live: box("live"), bell: box("bell"), me: box("me"),
    cut: biz.scrollWidth > biz.clientWidth, doc: document.scrollingElement.scrollWidth, winW: innerWidth };
})()`;
type M = { pos: string; menu: Box; pill: Box; live: Box; bell: Box; me: Box; cut: boolean; doc: number; winW: number };

async function measure() {
  if (!chromium) { console.log("check:phone-header: Playwright not installed, layout part skipped"); return; }
  const browser = await chromium.launch();
  try {
    const look = async (w: number, h: number, name: string) => { const p = await browser.newPage({ viewport: { width: w, height: h } }); await p.setContent(html(PAGES[name])); const m = await p.evaluate(READ) as M; await p.close(); return m; };
    for (const [w, h] of [[320, 640], [375, 667], [390, 844], [430, 932], [800, 1000]] as const) {
      for (const name of ["plain", "full"]) {
        const m = await look(w, h, name);
        const at = `${name} page at ${w}x${h}`;
        const row = [m.menu, m.pill, m.bell];
        assert.ok(row.every(Boolean), `${at}: menu, pill and bell all show`);
        for (let i = 1; i < row.length; i++) assert.ok(row[i]!.l >= row[i - 1]!.r - 0.5, `${at}: header item ${i} doesn't overlap the one before it`);
        assert.ok(row.every((b) => Math.abs(b!.h - 44) < 0.5 && Math.abs(b!.t - m.menu!.t) < 0.5), `${at}: one row, each 44px tall`);
        assert.ok(m.pill!.w >= w - 2 * 44 - 2 * 8 - 2 * 10 - 1, `${at}: the pill takes the room between the buttons (${m.pill!.w.toFixed(0)}px)`);
        assert.ok(m.bell!.r <= w - 9.5 && m.menu!.l >= 9.5, `${at}: the row keeps 10px from the screen's edges`);
        assert.equal(m.live, null, `${at}: the working dot rides in the pill, not the row`);
        assert.equal(m.me, null, `${at}: your initial is in the menu, not the row`);
        if (w <= 430) assert.ok(m.cut, `${at}: a long business name is cut with an ellipsis, it doesn't widen the pill`);
        assert.ok(m.doc <= m.winW, `${at}: the page doesn't scroll sideways`);
        if (name === "full" && w <= 760) assert.equal(m.pos, "fixed", `${at}: the row is held over a page that scrolls itself`);
        if (name === "plain") assert.equal(m.pos, "sticky", `${at}: the row stays at the top as the page scrolls`);
      }
    }
    const wide = await look(1280, 800, "plain");
    assert.equal(wide.pill, null, "a wide screen has no pill");
    assert.ok(wide.live && wide.me, "a wide screen keeps the working pill and your initial");
  } finally { await browser.close(); }
}

measure().then(() => console.log("check:phone-header ok")).catch((e) => { console.error(e); process.exit(1); });
