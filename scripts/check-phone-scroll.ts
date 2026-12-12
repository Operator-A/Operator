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
//    The Handbook interview: on a phone one section bar replaces the title line, chips, heading and rail, the chat is
//    the pane, every field is 16px (iPhone zooms in on a smaller one), and the Keep bar takes the box's place while a
//    draft waits; the own-AI way and a wide screen scroll the whole walk.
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
// the Handbook interview (the walk, decided 2026-12-09): the section bar, a long chat and its answer box
const turns = Array.from({ length: 16 }, (_, i) => `<div class="bbi-turn"><div class="who"><span class="av">AV</span><div class="bub">Question ${i}, a line long enough to wrap on a phone.</div></div></div>`).join("");
const walk = (way: "here" | "own", keeping = false) => `<div class="dp bw ${way}"><div class="bw-pbar"><button class="bw-pb"><span class="bw-pn">1</span><span class="bw-pt"><b>About us</b><span>Question 1 of 4 · 1 of 7</span></span></button><a class="bw-a mute">Finish later</a></div>
  <div class="bw-segs"><i class="now"></i><i class="kept"></i><i></i></div><div class="bw-top"><span class="bw-where">Handbook</span></div><div class="bw-line"><i></i></div>
  <nav class="bw-steps"><span class="bw-step now">1 About us</span><a class="bw-step kept">2 Why you exist</a><a class="bw-step">3 Who you serve</a><a class="bw-step">4 Your story in a line</a></nav>
  <div class="bw-body"><section class="bw-main"><div class="bw-h"><h1>About us</h1><span>Question 1 of 4</span></div>${way === "own" ? `<div class="bw-prompt"><pre>prompt</pre></div>` : `<div class="bbi bw-chat"><div class="bbi-chat${keeping ? " keeping" : ""}"><div class="bbi-feed" id="pane">${turns}</div>
  <form class="bbi-compose" id="composer">${keeping ? '<div class="bbi-keepbar"><button class="bbi-kb-keep">Keep and continue</button><div class="bbi-kb-row"><a class="bbi-kb-btn">Edit</a><button class="bbi-kb-btn">Keep talking</button></div></div>' : ""}<div class="bbi-box"><button class="bb-btn bbi-clip">C</button><label class="bbi-in"><textarea rows="1"></textarea></label><button class="bb-btn dark bbi-send">S</button></div></form></div></div>`}</section>
  <aside class="bw-rail${way === "own" ? " own" : ""}" id="rail"><div class="bw-panel" style="height:420px">The questions</div><div class="bw-panel solid" style="height:300px">When the draft is ready</div></aside></div></div>`;
const PAGES: Record<string, string> = {
  "the Handbook interview (the chat scrolls)": walk("here"),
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
        if (name.startsWith("the Handbook interview") && w > 760) continue; // a wide screen scrolls the whole walk: below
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
    // the Handbook interview: on a phone the title line, chips, heading and rail give way to the section bar, every field
    // is 16px (smaller, and iPhone zooms the page in on a tap), and the Keep bar takes the box's place while a draft
    // waits; the own-AI way and a wide screen scroll the whole walk, which the frame would otherwise cut off
    const WALK = `(() => {
      const shown = (sel) => { const e = document.querySelector(sel); return !!e && getComputedStyle(e).display !== "none"; };
      const fields = [...document.querySelectorAll(".bw input, .bw textarea")].filter((e) => getComputedStyle(e).display !== "none").map((e) => parseFloat(getComputedStyle(e).fontSize));
      const bw = document.querySelector(".dp.bw"), before = bw.scrollTop; bw.scrollTo({ top: 99999, behavior: "instant" });
      return { bar: shown(".bw-pbar"), old: [".bw-top", ".bw-steps", ".bw-h", ".bw-line"].filter(shown), rail: shown("#rail"), fields, box: shown(".bbi-box"), keep: shown(".bbi-keepbar"),
        walkScrolls: bw.scrollTop > before, docW: document.scrollingElement.scrollWidth, winW: innerWidth };
    })()`;
    type W = { bar: boolean; old: string[]; rail: boolean; fields: number[]; box: boolean; keep: boolean; walkScrolls: boolean; docW: number; winW: number };
    const walkAt = async (w: number, h: number, html: string) => { const t = await browser.newPage({ viewport: { width: w, height: h } }); await t.setContent(frame(html)); const m = await t.evaluate(WALK) as W; await t.close(); return m; };
    for (const [w, h] of [[375, 667], [390, 664], [430, 740]] as const) {
      const m = await walkAt(w, h, walk("here"));
      assert.ok(m.bar && m.old.length === 0 && !m.rail, `the interview at ${w}x${h}: the section bar replaces the title line, chips, heading and rail (still shown: ${m.old.join(", ")}${m.rail ? " rail" : ""})`);
      assert.ok(m.fields.length > 0 && m.fields.every((f) => f >= 16), `the interview at ${w}x${h}: every field is 16px or more, so iPhone doesn't zoom in (${m.fields.join(", ")})`);
      assert.ok(m.docW <= m.winW, `the interview at ${w}x${h}: nothing runs past the right edge (${m.docW} in ${m.winW})`);
      assert.ok(m.box && !m.keep, `the interview at ${w}x${h}: the answer box shows, the Keep bar doesn't`);
      const k = await walkAt(w, h, walk("here", true));
      assert.ok(k.keep && !k.box, `the interview at ${w}x${h}: while a draft waits the Keep bar takes the answer box's place`);
      const o = await walkAt(w, h, walk("own"));
      assert.ok(o.bar && o.rail && o.walkScrolls, `the own-AI walk at ${w}x${h}: shows the bar and the paste rail, and scrolls as a whole`);
    }
    const wide = await walkAt(1280, 800, walk("here", true));
    assert.ok(!wide.bar && wide.old.length === 4 && wide.rail && !wide.keep && wide.walkScrolls, "a wide screen keeps the walk as it was (no bar, no Keep bar) and scrolls it as a whole");

    // a project's board (decided 2026-12-11): the page (.pj) is the scroller, so the board grows with its cards. Held to
    // the frame's height instead, the phone's column chips (a row that scrolls sideways, so a flexbox may squash it to
    // nothing) shrank to a sliver and the first card sat over them.
    const pjCards = (n: number) => Array.from({ length: n }, (_, i) => `<div class="pj-card s-todo"><b class="pj-ct">Task ${i} with a title long enough to wrap</b><span class="pj-cdw">Done when: a short note is posted</span><button class="pj-btn" style="height:44px">Start</button></div>`).join("");
    const pjCol = (k: string, n: number) => `<section class="pj-col" data-col="${k}"><div class="pj-col-h"><b>${k}</b></div>${pjCards(n)}</section>`;
    const board = `<div class="dp pj pj-one" id="pj"><section class="pj-top" style="height:300px">Project</section><div class="pj-bar-row" style="height:44px">Board</div><div class="pj-strip">Go: the owner starts the next tasks inside the budget. Next check-in when a task reaches Check, or tomorrow morning.</div>
      <div class="pj-board" data-show="todo"><div class="pj-colpick" role="tablist"><button class="on">To do 9</button><button>Doing 3</button><button>Blocked 12</button><button>Check 10</button><button>Done 24</button></div>${pjCol("todo", 9)}${pjCol("doing", 0)}${pjCol("blocked", 0)}${pjCol("check", 0)}${pjCol("done", 2)}</div></div>`;
    const BOARD = `(() => {
      const pick = document.querySelector(".pj-colpick"), b = pick.querySelector("button"), card = document.querySelector(".pj-col[data-col=todo] .pj-card");
      const cols = [...document.querySelectorAll(".pj-col")].filter((e) => getComputedStyle(e).display !== "none").length;
      const pj = document.getElementById("pj"), last = [...document.querySelectorAll(".pj-col[data-col=todo] .pj-card")].pop();
      pj.scrollTo({ top: 99999, behavior: "instant" });
      return { shown: getComputedStyle(pick).display !== "none", pickH: pick.getBoundingClientRect().height, btnH: b.getBoundingClientRect().height,
        gap: card.getBoundingClientRect().top - pick.getBoundingClientRect().bottom, cols, lastBottom: last.getBoundingClientRect().bottom, pjBottom: pj.getBoundingClientRect().bottom,
        chips: pick.querySelectorAll("button").length, fits: pick.scrollWidth <= pick.clientWidth + 1, lastChip: pick.querySelector("button:last-child").getBoundingClientRect().right, pickRight: Math.min(pick.getBoundingClientRect().right, innerWidth) };
    })()`;
    type B = { shown: boolean; pickH: number; btnH: number; gap: number; cols: number; lastBottom: number; pjBottom: number; chips: number; fits: boolean; lastChip: number; pickRight: number };
    for (const [w, h] of [[375, 667], [390, 664], [430, 740], [1280, 800]] as const) {
      const t = await browser.newPage({ viewport: { width: w, height: h } }); await t.setContent(frame(board)); const m = await t.evaluate(BOARD) as B; await t.close();
      const where = `a project's board at ${w}x${h}`;
      assert.ok(m.lastBottom <= m.pjBottom + 1, `${where}: the page scrolls down to the last card (${m.lastBottom} vs ${m.pjBottom})`);
      if (w > 860) { assert.ok(!m.shown && m.cols === 5, `${where}: a wide screen shows all five columns, no chips`); continue; }
      // five columns since Blocked (decided 2026-12-11): all five chips fit across the narrowest phone, with two-digit counts
      assert.ok(m.chips === 5 && m.fits && m.lastChip <= m.pickRight + 1, `${where}: all five column chips fit across without scrolling sideways (last chip ends at ${m.lastChip.toFixed(0)}, row at ${m.pickRight.toFixed(0)})`);
      assert.ok(m.shown && m.cols === 1, `${where}: a phone shows the column chips and one column`);
      assert.ok(m.pickH >= m.btnH && m.btnH >= 36, `${where}: the column chips show at full height (${m.pickH}px row, ${m.btnH}px chips)`);
      assert.ok(m.gap >= 0, `${where}: the first card starts below the column chips, not over them (${m.gap.toFixed(0)}px)`);
    }

    // a board card holds its content (decided 2026-12-11): on a desktop with five narrow columns, a long chip, a long name,
    // a long word and a long result all stay inside the card, and a long result folds to a few lines with Show all
    const long = "Klaviyo shows 0 campaigns sent in the last 90 days (0 clicks, 0 orders), and the only flow in the last 90 days is one SMS message with 7 recipients. ".repeat(4);
    const fullCard = `<div class="pj-card s-done" id="fc"><b class="pj-ct">Verify the builder page loads and https://example.com/a-very-long-unbroken-address-for-the-test</b>
      <span class="pj-res fold"><input type="checkbox" id="m1" class="pj-more-in"><span class="pj-rt">${long}</span><span class="pj-rl"><label for="m1" class="pj-more"></label><a href="#">Run ›</a></span></span>
      <span class="pj-cw"><span class="av s">C</span><span class="pj-cn">Conversion analyst</span><span class="pj-chip c-plain">Checked by Sloane the head of marketing</span></span></div>`;
    const five = ["todo", "doing", "blocked", "check", "done"].map((k) => `<section class="pj-col" data-col="${k}"><div class="pj-col-h"><b>${k}</b></div>${k === "done" ? fullCard : ""}</section>`).join("");
    const wideBoard = `<div class="dp pj pj-one"><div class="pj-board">${five}</div></div>`;
    for (const w of [1024, 1280, 1440]) {
      const t = await browser.newPage({ viewport: { width: w, height: 900 } }); await t.setContent(frame(wideBoard));
      const m = await t.evaluate(`(() => { const c = document.getElementById("fc"), r = c.getBoundingClientRect();
        const out = [...c.querySelectorAll("*")].filter((e) => getComputedStyle(e).display !== "none" && e.getBoundingClientRect().width > 0 && (e.getBoundingClientRect().right > r.right + 0.5 || e.getBoundingClientRect().left < r.left - 0.5)).map((e) => e.className || e.tagName);
        const rt = c.querySelector(".pj-rt"); return { out, folded: rt.scrollHeight > rt.clientHeight + 4, h: rt.clientHeight }; })()`) as { out: string[]; folded: boolean; h: number };
      await t.close();
      assert.deepEqual(m.out, [], `a board card at ${w}px holds its content (spilling: ${m.out.join(", ")})`);
      assert.ok(m.folded && m.h < 140, `a long result folds to a few lines at ${w}px (${m.h}px tall)`);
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
