// A run's feed on a phone (decided 2026-12-21, mockup "Run feed ask box on phone", board "Your pick"): `npm run check:run-feed-phone`.
// 1. Source: Run moves into the header's right side on the feed (TopRunMenu, only through JobTabs' topRun on the feed tab),
//    holding the page's own run buttons; the ask box puts Note to a step first in its chip row and its count in the box.
// 2. Layout: the real globals.css in Chromium at phone sizes: Run takes the bell's place in the header row without
//    overlapping the pill; the page's foot of run buttons is gone on the feed; the box sits at the very bottom, full width,
//    with one row of chips that scrolls sideways and no fine print, and stays under 140px. On a wide screen nothing changes:
//    no Run in the header, the bell stays, the box keeps its modes and fine print. Skipped, and said so, without Playwright.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const read = (p: string) => readFileSync(p, "utf8");
const css = read("app/globals.css");
const client = read("dashboard/components/jobsClient.tsx");
const tabs = read("dashboard/components/jobDesk.tsx");
const page = read("dashboard/components/jobs.tsx");

// 1. source
const menu = client.slice(client.indexOf("export function TopRunMenu"), client.indexOf("/** Clear on the Runs box"));
assert.match(menu, /createPortal\(/, "Run is drawn into the header");
assert.match(menu, /\.topbar \.top-right/, "into the header's right side");
assert.match(menu, /aria-expanded=\{open\}/, "the button says whether its menu is open");
assert.match(menu, /e\.key === "Escape"/, "Escape closes the menu");
assert.ok(!/startJobRun|stopJobRun|pauseJobRun/.test(menu), "the menu holds the page's own run buttons; it starts nothing itself");
assert.match(tabs, /\{small && topRun\}/, "only on the feed tab");
assert.match(page, /topRun=\{canAct && run \? <TopRunMenu going=\{going\} paused=\{paused\}>\{runButtons\}<\/TopRunMenu> : null\}/, "only for someone who may run it, with the same buttons as the foot");
const box = client.slice(client.indexOf("export function FeedComposer"), client.indexOf("export function RetryStep"));
assert.match(box, /✎ Note to a step/, "Note to a step leads the chip row while steps can take one");
assert.match(box, /Ask about this run · \$\{ask\.short\}/, "how many questions are left rides in the box");
assert.match(box, /rf-fine" id="rf-ask-fine">Answers come only from this run\. Asking never approves, restarts or sends anything\./, "the fine print stays, tied to the box");

// 2. layout
type Box = { l: number; t: number; r: number; b: number; w: number; h: number } | null;
type Pg = { setContent(html: string): Promise<void>; evaluate(js: string): Promise<unknown>; close(): Promise<void> };
type Chromium = { launch(): Promise<{ newPage(o: { viewport: { width: number; height: number } }): Promise<Pg>; close(): Promise<void> }> };
let chromium: Chromium | undefined;
try { chromium = createRequire(`${process.cwd()}/package.json`)("playwright").chromium; } catch { /* not installed here */ }

const sugs = ["Why did step 3 get stuck?", "What did step 2 actually look at?", "What changed in this run?"].map((q) => `<button type="button" class="rf-sug">${q}</button>`).join("");
export const FEED_HTML = (theme: string, going = false) => `<!doctype html><html data-theme="${theme}"><head><meta name="viewport" content="width=device-width"><style>${css}</style><style>*{transition:none!important;animation:none!important}</style></head><body>
<div class="page"><div class="ws"><header class="topbar"><button class="round menu-btn" id="menu">M</button>
<button class="ph-ttl phone-only" id="pill"><b>Create product images</b><span>Stopped · $0.03 of $1.00</span></button>
<div class="top-right"><a class="round hp-bell" id="bell">B</a>
<div class="rf-toprun">${going ? `<button type="button" class="rf-toprunbtn going" id="run" aria-label="Running: pause or stop this run">II</button>` : `<button type="button" class="rf-toprunbtn" id="run">▶ Run ▾</button>`}</div></div></header>
<div class="body"><aside class="side"></aside><main class="main"><div class="dp jb">
<div class="jb-split" data-tab="feed"><section class="rf"><div class="rf-cols"><div class="rf-list">
${Array.from({ length: 6 }, (_, i) => `<div class="rf-item" style="height:140px">Item ${i}</div>`).join("")}
<div class="rf-note" id="box"><div class="rf-modes" id="modes"><button class="rf-mode on">Ask about this run</button><span class="rf-mode off">Note to a step · run ended</span><span class="rf-small rf-left">20 of 20 questions left · about 2¢ each</span></div>
<form class="rf-notebare"><div class="rf-sugs" id="sugs"><button type="button" class="rf-sug rf-sugmode phone-only">✎ Note to a step</button>${sugs}</div>
<div class="rf-noterow"><input class="rf-notein" id="in" placeholder="Ask about this run · 20 left"><button class="jb-btn dark rf-send">↑</button></div>
<span class="rf-small rf-fine" id="fine">Answers come only from this run. Asking never approves, restarts or sends anything.</span></form></div>
</div></div></section></div>
<div class="jb-runfoot phone-only" id="foot"><button class="jb-btn tall">Practice run</button><button class="jb-btn tall dark">Run it</button></div>
</div></main></div></div></div></body></html>`;
const READ = `(() => {
  const box = (id) => { const e = document.getElementById(id); if (!e) return null; const s = getComputedStyle(e); if (s.display === "none" || s.visibility === "hidden") return null;
    const r = e.getBoundingClientRect(); if (!r.width) return null; return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
  const sc = document.querySelector(".dp.jb"); sc.scrollTop = 0;
  const s = document.getElementById("sugs");
  return { menu: box("menu"), pill: box("pill"), bell: box("bell"), run: box("run"), foot: box("foot"), box: box("box"), modes: box("modes"), fine: box("fine"), inp: box("in"),
    sugsScroll: s.scrollWidth > s.clientWidth, sugsH: s.getBoundingClientRect().height, winW: innerWidth, winH: innerHeight, doc: document.scrollingElement.scrollWidth };
})()`;
type M = { menu: Box; pill: Box; bell: Box; run: Box; foot: Box; box: Box; modes: Box; fine: Box; inp: Box; sugsScroll: boolean; sugsH: number; winW: number; winH: number; doc: number };

async function measure() {
  if (!chromium) { console.log("check:run-feed-phone: Playwright not installed, layout part skipped"); return; }
  const browser = await chromium.launch();
  try {
    const look = async (w: number, h: number, going = false) => { const p = await browser.newPage({ viewport: { width: w, height: h } }); await p.setContent(FEED_HTML("dark", going)); const m = await p.evaluate(READ) as M; await p.close(); return m; };
    for (const [w, h] of [[320, 640], [375, 667], [390, 844], [430, 932]] as const) {
      const m = await look(w, h);
      const at = `${w}x${h}`;
      assert.equal(m.bell, null, `${at}: the bell gives way to Run on the feed`);
      assert.ok(m.run && m.pill && m.menu, `${at}: menu, pill and Run show`);
      assert.ok(m.run!.l >= m.pill!.r - 0.5, `${at}: Run doesn't cover the pill`);
      assert.ok(Math.abs(m.run!.h - 44) < 0.5 && Math.abs(m.run!.t - m.menu!.t) < 0.5, `${at}: Run sits in the header row, 44px tall`);
      assert.ok(m.run!.r <= w - 9.5, `${at}: Run keeps 10px from the edge`);
      assert.ok(m.pill!.w >= 120, `${at}: the pill keeps room for the job's name (${m.pill!.w.toFixed(0)}px)`);
      assert.equal(m.foot, null, `${at}: no second row of run buttons at the foot of the feed`);
      assert.ok(m.box, `${at}: the box shows`);
      assert.ok(Math.abs(m.box!.b - m.winH) < 1.5, `${at}: the box sits at the very bottom (${m.box!.b} of ${m.winH})`);
      assert.ok(m.box!.l <= 0.5 && m.box!.r >= w - 0.5, `${at}: the box takes the full width`);
      assert.ok(m.box!.h <= 140, `${at}: the box stays short (${m.box!.h.toFixed(0)}px)`);
      assert.ok(m.inp!.w >= w - 16 * 2 - 44 - 8 - 1, `${at}: the input takes the width beside the send button (${m.inp!.w.toFixed(0)}px)`);
      assert.equal(m.modes, null, `${at}: the mode switch is a chip, not its own row`);
      assert.equal(m.fine, null, `${at}: the fine print moves out of sight`);
      assert.ok(m.sugsH < 44 && m.sugsScroll, `${at}: one row of chips that scrolls sideways`);
      assert.ok(m.doc <= m.winW, `${at}: the page doesn't scroll sideways`);
      // while it goes the button is the bell's size, so the pill's two lines keep their full room (decided 2026-12-21)
      const g = await look(w, h, true);
      assert.ok(Math.abs(g.run!.w - 44) < 0.5 && Math.abs(g.run!.h - 44) < 0.5, `${at}: while it goes, Run is a 44px round button`);
      assert.ok(g.pill!.w >= w - 2 * 44 - 2 * 8 - 2 * 10 - 1, `${at}: while it goes, the pill takes the room between the buttons (${g.pill!.w.toFixed(0)}px)`);
    }
    const wide = await look(1280, 800);
    assert.equal(wide.run, null, "a wide screen has no Run in the header");
    assert.ok(wide.bell && wide.modes && wide.fine, "a wide screen keeps the bell, the mode switch and the fine print");
  } finally { await browser.close(); }
}

if (process.argv[1]?.endsWith("check-run-feed-phone.ts")) measure().then(() => console.log("check:run-feed-phone ok")).catch((e) => { console.error(e); process.exit(1); });
