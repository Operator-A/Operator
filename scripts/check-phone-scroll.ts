// One scroller on a phone (decided 2026-12-09): `npm run check:phone-scroll`.
// The Company and department pages, the agent chats (Ask) and every other page drawn as `.dp` hold the frame at the
// height of the screen and scroll one pane inside it (`.dp-log` for a chat, `.dp-scroll` for a tab). On iPhone Safari
// `100vh` is the screen with the toolbars hidden, so `.page { min-height: 100vh }` made the document taller than the
// frame: a blank band under the chat box, and two things that scrolled, the page and the pane, fighting under one
// finger. Text also slid between the floating buttons at the top.
// 1. Source: no height in globals.css is measured in `vh` (iPhone's large viewport); the frame is `dvh`, the panes
//    keep a scroll from pulling the page along, and on a phone they fade out under the floating top bar.
// 2. Layout: the real globals.css and the frame's markup in Chromium at phone sizes and a small tablet, with every
//    `vh` turned into "the screen plus a 90px toolbar" the way iPhone Safari measures it: the document never scrolls,
//    the frame ends at the bottom of the screen, the composer sits on it, and the pane is the one thing that scrolls.
//    Then the non-.dp pages: they still grow with their content and scroll as a whole.
//    Skipped, and said so, where Playwright isn't installed.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const css = readFileSync("app/globals.css", "utf8");

// 1. source
const vhHeights = css.split("\n").map((l, i) => [i + 1, l] as const).filter(([, l]) => /(min-|max-)?height:[^;]*\b\d+(\.\d+)?l?vh\b/.test(l));
assert.deepEqual(vhHeights.map(([n]) => n), [], `heights in vh grow past an iPhone's screen; use dvh (lines ${vhHeights.map(([n]) => n).join(", ")})`);
assert.match(css, /\.page \{ min-height: 100dvh;/, "the page is as tall as the screen you see, not the screen without toolbars");
assert.match(css, /\.ws:has\(\.dp\) \{ height: calc\(100dvh - 32px\)/, "a .dp frame is the screen you see, less its margin");
assert.match(css, /\.page:has\(\.dp\) \{[^}]*min-height: 0/, "a .dp page doesn't pad itself out past its frame");
assert.match(css, /overscroll-behavior-y: contain/, "the panes keep a scroll from pulling the page along");
assert.match(css, /mask-image: linear-gradient\(to bottom, transparent var\(--tabs-top\)/, "on a phone the panes fade out under the floating top bar");

// 2. layout
type Page = { setContent(html: string): Promise<void>; evaluate(js: string): Promise<unknown>; close(): Promise<void> };
type Chromium = { launch(): Promise<{ newPage(o: { viewport: { width: number; height: number } }): Promise<Page>; close(): Promise<void> }> };
let chromium: Chromium | undefined;
try { chromium = createRequire(`${process.cwd()}/package.json`)("playwright").chromium; } catch { /* not installed here */ }

// iPhone Safari: vh (and lvh) is the screen with the toolbar hidden, about 90px more than you see with it showing
const IOS_TOOLBAR = 90;
const asIphone = (s: string) => s.replace(/\b(\d+(?:\.\d+)?)l?vh\b/g, (_, n) => `calc(${n} * (100dvh + ${IOS_TOOLBAR}px) / 100)`);

const topbar = `<header class="topbar"><button class="menu-btn">M</button><a class="brand phone-only"><span class="brand-mark">B</span><span>Business</span></a>
  <div class="top-right"><a class="round hp-bell">B</a></div></header>`;
const msgs = Array.from({ length: 30 }, (_, i) => `<div class="dp-msg"><div class="dp-bub"><div class="dp-glass dp-headtext dp-text">Message ${i} with a few words in it.</div></div></div>`).join("");
const chat = `<div class="dp-room"><div class="dp-log" id="pane">${msgs}</div>
  <div class="dp-composer" id="composer"><form class="dp-inbox dp-glass"><textarea rows="1"></textarea><button>Go</button></form></div></div>`;
const cards = Array.from({ length: 14 }, (_, i) => `<div class="dp-panel" style="height:160px;flex:none">Card ${i}</div>`).join("");
const tabs = `<div class="dp-tabs" style="--n:3"><a class="on">Overview</a><a>Departments</a><a>Goals</a></div>`;
const PAGES: Record<string, string> = {
  "a department chat": `<div class="dp" style="--hue:#F2C94C"><div class="dp-ttl"><b>Sales</b></div><div class="dp-stage">${tabs}<div class="dp-pane">${chat}</div></div></div>`,
  "an agent chat (Ask)": `<div class="dp askp" style="--hue:#F2C94C"><div class="askp-grid"><section class="askp-chat"><header class="askp-h"><div class="askp-id"><a class="askp-back">&lt;</a><div class="askp-nm"><h1>Agent</h1></div></div>
    <div class="askp-tabs"><button aria-selected="true">Chat</button><button>What it sees</button></div></header>${chat}</section><aside class="askp-sees">Sees</aside></div></div>`,
  "the Handbook (the page scrolls itself)": `<div class="dp hb" id="pane">${cards}</div>`,
  "the Today overview": `<div class="dp" style="--hue:#F2C94C"><div class="dp-ttl"><b>Business</b></div><div class="dp-stage">${tabs}<div class="dp-pane"><div class="dp-scroll" id="pane">${cards}</div></div></div></div>`,
};
const frame = (inner: string) => `<!doctype html><html><head><style>${asIphone(css)}</style><style>*{transition:none!important;animation:none!important}</style></head><body>
  <div class="page"><div class="ws">${topbar}<div class="body"><aside class="side"></aside><main class="main">${inner}</main></div></div></div></body></html>`;
const READ = `(() => {
  const se = document.scrollingElement, pane = document.getElementById("pane"), ws = document.querySelector(".ws");
  const c = document.getElementById("composer");
  const before = pane ? pane.scrollTop : 0; if (pane) pane.scrollTo({ top: 99999, behavior: "instant" });
  return { docH: se.scrollHeight, winH: innerHeight, wsBottom: ws.getBoundingClientRect().bottom,
    paneBottom: pane ? pane.getBoundingClientRect().bottom : 0, paneScrolls: pane ? pane.scrollTop > before : false,
    composerBottom: c ? c.getBoundingClientRect().bottom : null,
    over: pane ? getComputedStyle(pane).overscrollBehaviorY : "", mask: pane ? (getComputedStyle(pane).maskImage || getComputedStyle(pane).webkitMaskImage) : "" };
})()`;
type M = { docH: number; winH: number; wsBottom: number; paneBottom: number; paneScrolls: boolean; composerBottom: number | null; over: string; mask: string };

async function measure() {
  if (!chromium) { console.log("check:phone-scroll: Playwright not installed, layout part skipped"); return; }
  const browser = await chromium.launch();
  try {
    for (const [w, h] of [[375, 667], [390, 664], [430, 740], [800, 1000]] as const) {
      for (const [name, inner] of Object.entries(PAGES)) {
        const tab = await browser.newPage({ viewport: { width: w, height: h } });
        await tab.setContent(frame(inner));
        const m = await tab.evaluate(READ) as M;
        await tab.close();
        const where = `${name} at ${w}x${h}`;
        assert.ok(m.docH <= m.winH + 1, `${where}: the page itself doesn't scroll (${m.docH}px in a ${m.winH}px screen)`);
        assert.ok(Math.abs(m.wsBottom - m.winH) <= 1, `${where}: the frame ends at the bottom of the screen (${m.wsBottom} vs ${m.winH})`);
        assert.ok(m.paneScrolls, `${where}: the pane is the one thing that scrolls`);
        assert.equal(m.over, "contain", `${where}: the pane's scroll doesn't pull the page along`);
        // a phone runs the chat to the edge; a small tablet keeps the frame's 28px margin under it
        const slack = w <= 760 ? 24 : 40;
        if (m.composerBottom !== null) assert.ok(m.composerBottom <= m.winH + 0.5 && m.composerBottom >= m.winH - slack, `${where}: the message box sits at the bottom of the screen (${m.composerBottom} of ${m.winH})`);
        else assert.ok(m.paneBottom >= m.winH - slack, `${where}: the pane reaches the bottom of the screen (${m.paneBottom} of ${m.winH})`);
        if (w <= 760 && !name.startsWith("the Handbook")) assert.match(m.mask, /gradient/, `${where}: the pane fades out under the floating top bar`);
      }
    }
    // pages that aren't .dp keep scrolling as a whole, with nothing extra at the bottom
    const tab = await browser.newPage({ viewport: { width: 390, height: 664 } });
    await tab.setContent(frame(`<h1>Settings</h1>${Array.from({ length: 20 }, () => '<div class="card" style="height:120px">row</div>').join("")}`));
    const m = await tab.evaluate(`(() => ({ docH: document.scrollingElement.scrollHeight, winH: innerHeight, last: document.querySelector("main > :last-child").getBoundingClientRect().bottom + scrollY }))()`) as { docH: number; winH: number; last: number };
    await tab.close();
    assert.ok(m.docH > m.winH, "a long ordinary page still scrolls as a whole");
    assert.ok(m.docH - m.last < 60, `and ends just after its content (${(m.docH - m.last).toFixed(0)}px below)`);
  } finally { await browser.close(); }
}

measure().then(() => console.log("check:phone-scroll ok"), (e) => { console.error(e); process.exit(1); });
