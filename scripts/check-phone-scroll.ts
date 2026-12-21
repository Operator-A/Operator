// One scroller on a phone (decided 2026-12-09): `npm run check:phone-scroll`.
// The Handbook, its interview and every other page drawn as `.dp` hold the frame at the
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
//    New job's chat (decided 2026-12-14): its feed is the pane, its box sits at the bottom, fields are 16px, and on a phone
//    Talk and Map are two tabs, Save map at the bottom of the Map tab.
//    A job's page (decided 2026-12-15): steps as one list of short rows that open in place, the run buttons held at the
//    bottom while the page scrolls.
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

const topbar = `<header class="topbar"><button class="menu-btn">M</button><button class="ph-ttl phone-only"><b>Overview</b><span><span class="ph-biz">Business</span></span></button>
  <div class="top-right"><a class="round hp-bell">B</a></div></header>`;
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
// New job's chat (decided 2026-12-14): the chat runs edge to edge under the floating bar, its feed is the pane, the box at the bottom
const jcTurns = Array.from({ length: 12 }, (_, i) => `<div class="jc-bub me">Message ${i}</div><div class="jc-op"><div class="jc-who"><span class="jc-av"></span><div class="jc-bub">Reply ${i}, a line long enough to wrap on a phone.</div></div>
  <div class="jc-card"><span class="jb-lab">Steps on the map</span><div><button class="jc-step"><span class="jc-n w-ai">1</span><span class="jc-st"><b>Find what runs low</b><span>AI does it · reads Stock levels</span></span><span class="jc-tag">New</span><span class="jc-edit">Edit</span></button></div></div>
  <div class="jc-chips"><button class="jc-chip">Every Monday morning</button><button class="jc-chip">When stock runs low</button></div></div>`).join("");
const jobChat = (mapOn = false, sheet = false) => `<div class="dp jb jc build${mapOn ? " map-on" : ""}"><div class="jc-top"><div class="jb-title"><h1>Weekly restock list</h1></div><button class="jb-btn dark">Save map</button></div>
  <div class="jc-tabs" role="tablist"><span class="jc-tabpill"></span><button role="tab" class="${mapOn ? "" : "on"}">Talk</button><button role="tab" class="${mapOn ? "on" : ""}">Map · 3</button></div>
  ${mapOn ? "" : `<button class="jc-stripbtn" id="strip"><i class="jc-sq w-ai"></i><i class="jc-sq w-check"></i><span>3 steps</span><span>›</span></button>`}
  <div class="jc-panes"><section class="jb-glass jc-chat"><div class="jc-head"><span class="jc-av"></span><div class="jc-ht"><b>Weekly restock list</b><span>3 steps so far</span></div><div class="jc-strip"><i class="jc-sq w-ai"></i><i class="jc-sq w-check"></i><i class="jc-sq w-you"></i></div><button class="jb-btn">Open map</button></div>
  <div class="jc-feed" id="pane">${jcTurns}</div><div class="jc-foot" id="composer"><form class="jc-box"><label class="jc-in"><textarea rows="1"></textarea></label><button class="jb-btn dark jc-send">S</button></form><span class="jb-sub">Each reply at most $0.10.</span></div></section>
  ${mapOn ? `<section class="jb-glass jc-map" id="map"><div class="jc-mhead"><b>The map</b><span class="jc-pills"><span class="jc-pill ok">Steps</span><span class="jc-pill">Reads</span><span class="jc-pill">Hands on</span><span class="jc-pill">When it starts</span></span></div><div class="jb jc-ed"><section class="jc-meta"><button class="jc-metaline"><span>When it starts: <b>By hand</b></span><span>Budget <b>$1.00</b></span></button></section><ol class="jc-esl"><li class="jc-es${sheet ? " open" : ""}"><button class="jc-eshead"><span class="jc-n w-ai">1</span><span class="jc-st"><b>Find what runs low</b><span>AI does it</span></span></button>${sheet ? `<button class="jc-scrim"></button><section class="jc-esbody jb-form" id="sheet"><div class="jc-sheethead"><span class="jc-grip"></span><b>Step 1</b><button class="jc-x">×</button></div><input class="jb-in" value="Step">${"<p>line</p>".repeat(40)}<button class="jb-btn dark jc-done">Done</button></section>` : ""}</li></ol></div></section>` : ""}</div>
  ${mapOn ? `<div class="jc-savebar" id="savebar"><button class="jb-btn dark">Save map</button></div>` : ""}</div>`;
const PAGES: Record<string, string> = {
  "New job's chat (the feed scrolls)": jobChat(),
  "the Handbook interview (the chat scrolls)": walk("here"),
  "the Handbook (the page scrolls itself)": `<div class="dp hb" id="pane">${cards}</div>`,
  "the Today overview": `<div class="dp" style="--hue:#F2C94C"><div class="dp-stage">${tabs}<div class="dp-pane"><div class="dp-scroll" id="pane">${cards}</div></div></div></div>`,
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
        // New job's chat starts below the floating bar, so nothing slides under it to fade
        if (w <= 760 && !name.startsWith("the Handbook") && !name.startsWith("New job")) assert.match(m.mask, /gradient/, `${where}: the pane fades out under the floating top bar`);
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

    // the Overview's phone controls (decided 2026-12-13, + in the tools row 2026-12-14): its chip row scrolls inside the page and never widens it
    const chips = ["AI does it 12", "AI drafts, you check 3", "You do it 4", "Needs you 2", "Blocked 1"].map((t) => `<span><i class="ov-sw w-ai"></i>${t}</span>`).join("");
    const ovHtml = `<div class="dp jb ov-page map" id="pane"><div class="jb-head"><div class="jb-title"><h1>Overview</h1><p>sub</p></div></div>
      <div class="ov"><div class="ov-bar"><div class="ov-tools"><nav class="jb-glass ov-view ov-view-bar"><a class="on"><svg class="ov-vic" width="16" height="16"></svg><span class="ov-vtx">Map</span></a><a><svg class="ov-vic" width="16" height="16"></svg><span class="ov-vtx">List</span></a></nav><a class="ov-plus">+</a></div><div class="ov-legend">${chips}</div></div>
      <div class="ov-split"><div class="ov-grid"><section class="jb-glass ov-dept"><div class="ov-job"><div class="ov-steps">${'<div class="ov-cell"><button class="ov-sq"></button></div>'.repeat(8)}</div></div></section></div></div></div></div>`;
    for (const w of [320, 375, 390]) {
      const t = await browser.newPage({ viewport: { width: w, height: 760 } });
      await t.setContent(frame(ovHtml));
      const o = await t.evaluate(`(() => { const l = document.querySelector(".ov-legend"); return { doc: document.scrollingElement.scrollWidth, win: innerWidth, right: Math.max(...[...document.querySelectorAll(".dp *")].filter((e) => !l.contains(e)).map((e) => e.getBoundingClientRect().right)), legend: l.scrollWidth > l.clientWidth }; })()`) as { doc: number; win: number; right: number; legend: boolean };
      await t.close();
      assert.ok(o.doc <= o.win, `Overview at ${w}px: the page doesn't scroll sideways (${o.doc} > ${o.win})`);
      assert.ok(o.right <= o.win + 0.5, `Overview at ${w}px: nothing but the chip row reaches past the screen (${o.right.toFixed(0)})`);
      assert.ok(o.legend, `Overview at ${w}px: the chip row scrolls on its own`);
    }

    // New job's chat on a phone (decided 2026-12-14): nothing runs past the right edge, every field is 16px (iPhone zooms in on a
    // smaller one), the chat starts below the floating bar, and Open map puts the map in the chat's place with a way back
    for (const w of [320, 375, 390]) {
      const look = async (html: string) => { const t = await browser.newPage({ viewport: { width: w, height: 700 } }); await t.setContent(frame(html)); const r = await t.evaluate(`(() => {
        const shown = (sel) => { const e = document.querySelector(sel); return !!e && getComputedStyle(e).display !== "none"; };
        const fields = [...document.querySelectorAll(".jc textarea, .jc input")].filter((e) => e.offsetParent).map((e) => parseFloat(getComputedStyle(e).fontSize));
        return { doc: document.scrollingElement.scrollWidth, win: innerWidth, fields, chat: shown(".jc-chat"), map: shown("#map"), tabs: shown(".jc-tabs"), save: shown("#savebar"), saveBottom: document.getElementById("savebar")?.getBoundingClientRect().bottom ?? 0, winH: innerHeight, top: shown(".jc-top"),
          head: document.querySelector(".jc-tabs").getBoundingClientRect().top, strip: shown("#strip"), chatHead: shown(".jc-head"),
          sheet: shown("#sheet"), sheetBottom: document.getElementById("sheet")?.getBoundingClientRect().bottom ?? 0, sheetTop: document.getElementById("sheet")?.getBoundingClientRect().top ?? 0 };
      })()`) as { doc: number; win: number; fields: number[]; chat: boolean; map: boolean; tabs: boolean; save: boolean; saveBottom: number; winH: number; top: boolean; head: number; strip: boolean; chatHead: boolean; sheet: boolean; sheetBottom: number; sheetTop: number }; await t.close(); return r; };
      const c = await look(jobChat());
      assert.ok(c.doc <= c.win, `New job's chat at ${w}px: nothing runs past the right edge (${c.doc} in ${c.win})`);
      assert.ok(c.fields.length > 0 && c.fields.every((f) => f >= 16), `New job's chat at ${w}px: every field is 16px or more (${c.fields.join(", ")})`);
      assert.ok(c.chat && c.tabs && !c.top && c.head >= 56, `New job's chat at ${w}px: Talk and Map tabs, the chat below them and the floating bar (tabs at ${c.head})`);
      assert.ok(c.strip && !c.chatHead, `New job's chat at ${w}px: the Talk tab shows the strip of steps (the mockup), not the desktop chat head`);
      const m = await look(jobChat(true));
      assert.ok(m.map && !m.chat && m.tabs && m.doc <= m.win, `New job's chat at ${w}px: the Map tab puts the map in the chat's place, nothing past the right edge`);
      assert.ok(m.save && Math.abs(m.saveBottom - m.winH) <= 1, `New job's chat at ${w}px: Save map sits at the bottom of the Map tab (${m.saveBottom} of ${m.winH})`);
      const sh = await look(jobChat(true, true));
      assert.ok(sh.sheet && Math.abs(sh.sheetBottom - sh.winH) <= 1 && sh.sheetTop > 0 && !sh.save && sh.doc <= sh.win, `New job's chat at ${w}px: a step opens as a sheet from the bottom, over Save map (${sh.sheetTop}-${sh.sheetBottom} of ${sh.winH})`);
    }

    // A job's page on a phone (job pages on phone slice 1, decided 2026-12-15): the steps are one list of rows, closed rows
    // hide their details, an open row shows them in its own box, nothing runs past the right edge, and Practice run and
    // Run it stay at the bottom of the screen while the page scrolls under them
    const fold = (n: number, open: boolean) => `<div class="jb-step${open ? " open" : ""}"><div class="jb-rail"><span class="jb-n">${n}</span></div><div class="jb-glass jb-card wait">
      <button class="jb-fhead"><span class="jb-n wait">${n}</span><span class="jb-fmain"><b>Suggest an account for each</b><span class="jb-fsub"><span>Sonnet</span><span>·</span><span class="jb-flvl">Runs on its own</span></span></span><span class="jb-fmarks"><span class="cmk m"></span><span class="cmk m"></span></span><span class="jb-chev">v</span></button>
      <div class="jb-fbody"><div class="jb-row wrap jb-drow"><b class="jb-st">Step</b></div><div class="jb-io"><span>in</span><span>out</span></div>
      <div class="jb-fgrid"><span class="jb-fk">Reads</span><span class="jb-fv jb-rchips"><span class="jb-rchip"><i>1</i>Step 1</span><span class="jb-rchip">QuickBooks expense accounts, a long name</span></span><span class="jb-fk">Hands on</span><span class="jb-fv">A list</span></div>
      <span class="jb-done">Done when: x</span></div></div></div>`;
    const jobHtml = `<div class="dp jb" id="jobpane"><nav class="jb-crumb">Jobs / Sort</nav><div class="jb-head"><div class="jb-title"><h1>Sort uncategorized expenses</h1><p class="jb-sub jb-jwhy"><span>${"Why it runs. ".repeat(20)}</span><button class="jb-more">More</button></p></div><a class="jb-btn dark tall jb-talk">Talk to OPERATOR</a><a class="jb-btn tall">Edit map</a></div>
      <div class="jb-split"><section class="jb-steps"><div class="jb-shead"><span>Steps</span></div><div class="jb-slist">${[1, 2, 3, 4, 5, 6].map((n) => fold(n, n === 2)).join("")}</div></section><aside class="jb-side">${'<div class="jb-glass jb-box" style="height:200px">box</div>'.repeat(3)}</aside></div>
      <div class="jb-runfoot phone-only" id="runbar"><button class="jb-btn">Practice run</button><button class="jb-btn dark">Run it</button></div></div>`;
    for (const w of [320, 375, 390]) {
      const t = await browser.newPage({ viewport: { width: w, height: 700 } });
      await t.setContent(frame(jobHtml));
      const j = await t.evaluate(`(() => {
        const rows = [...document.querySelectorAll(".jb-fhead")].map((e) => e.getBoundingClientRect().height);
        const shown = (e) => !!e && getComputedStyle(e).display !== "none";
        const bodies = [...document.querySelectorAll(".jb-fbody")].map(shown);
        const pane = document.getElementById("jobpane"); pane.scrollTo({ top: 400, behavior: "instant" });
        const bar = document.getElementById("runbar").getBoundingClientRect();
        return { doc: document.scrollingElement.scrollWidth, win: innerWidth, winH: innerHeight, rows, bodies, grid: shown(document.querySelector(".open .jb-fgrid")), rail: shown(document.querySelector(".jb-rail")), io: shown(document.querySelector(".open .jb-io")), barBottom: bar.bottom, barH: bar.height, scrolled: pane.scrollTop };
      })()`) as { doc: number; win: number; winH: number; rows: number[]; bodies: boolean[]; grid: boolean; rail: boolean; io: boolean; barBottom: number; barH: number; scrolled: number };
      await t.close();
      assert.ok(j.doc <= j.win, `A job's page at ${w}px: nothing runs past the right edge (${j.doc} in ${j.win})`);
      assert.ok(j.rows.every((h) => h >= 44 && h <= (w < 375 ? 90 : 70)), `A job's page at ${w}px: each step is one short row you can tap (${j.rows.map((h) => h.toFixed(0)).join(", ")})`);
      assert.deepEqual(j.bodies, [false, true, false, false, false, false], `A job's page at ${w}px: only the open row shows its details`);
      assert.ok(j.grid && !j.rail && !j.io, `A job's page at ${w}px: an open row shows Reads, Hands on and Done when in one box, with no rail or desktop lines`);
      assert.ok(j.scrolled > 0 && Math.abs(j.barBottom - j.winH) <= 16 && j.barH >= 48, `A job's page at ${w}px: Practice run and Run it stay at the bottom while the page scrolls (${j.barBottom.toFixed(0)} of ${j.winH})`);
    }

    // The map editor on a phone (job pages on phone slice 2, decided 2026-12-15): the steps are one list of rows that keep
    // their height in the page's scroller, and Practice run and Save map stay at the bottom while it scrolls
    const edHtml = `<div class="dp jb" id="edpane"><div class="jb-head"><div class="jb-title"><h1>Edit Sort uncategorized expenses</h1></div></div>
      <section class="jc-meta"><div class="jc-mgrid jb-form open"><label>Name<input value="Sort"></label><label>Budget a run<input value="2"></label></div></section>
      <ol class="jc-esl jb-psteps">${[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `<li class="jc-es"><button class="jc-eshead"><span class="jc-n w-ai">${n}</span><span class="jc-st"><b>Step ${n}</b><span>AI does it · reads Charges, Expense categories and more</span></span><span class="jb-fmarks"><span class="cmk m"></span></span><span class="jc-chev">v</span></button></li>`).join("")}</ol>
      <button class="jc-add">+ Add a step</button><p class="jb-sub">Saving gives each step its own doer.</p>
      <div class="jb-runfoot phone-only" id="savebar"><button class="jb-btn tall">Practice run</button><button class="jb-btn dark tall">Save map</button></div></div>`;
    for (const w of [320, 375, 390]) {
      const t = await browser.newPage({ viewport: { width: w, height: 700 } });
      await t.setContent(frame(edHtml));
      const e = await t.evaluate(`(() => {
        const rows = [...document.querySelectorAll(".jb-psteps .jc-eshead")].map((x) => x.getBoundingClientRect().height);
        const list = document.querySelector(".jb-psteps"), shownH = list.getBoundingClientRect().height, fullH = list.scrollHeight;
        const pane = document.getElementById("edpane"); pane.scrollTo({ top: 99999, behavior: "instant" });
        const bar = document.getElementById("savebar").getBoundingClientRect();
        return { doc: document.scrollingElement.scrollWidth, win: innerWidth, winH: innerHeight, rows, shownH, fullH, barBottom: bar.bottom, scrolled: pane.scrollTop };
      })()`) as { doc: number; win: number; winH: number; rows: number[]; shownH: number; fullH: number; barBottom: number; scrolled: number };
      await t.close();
      assert.ok(e.doc <= e.win, `The map editor at ${w}px: nothing runs past the right edge (${e.doc} in ${e.win})`);
      assert.ok(e.rows.length === 8 && e.rows.every((h) => h >= 48) && e.shownH >= e.fullH - 1, `The map editor at ${w}px: every step row shows in full (${e.shownH.toFixed(0)} of ${e.fullH}px)`);
      assert.ok(e.scrolled > 0 && Math.abs(e.barBottom - e.winH) <= 16, `The map editor at ${w}px: Practice run and Save map stay at the bottom (${e.barBottom.toFixed(0)} of ${e.winH})`);
    }

    // a blocked step quoting a provider's long unbroken address (an OpenAI billing link, 2026-12-21) wraps inside its box
    // instead of widening the run page past the phone's edge
    const blkHtml = `<div class="jb-inner block jb-blk"><span class="jb-chip you">Needs you</span><span class="jb-lab">What happened</span>
      <p>Your OpenAI account has no credits left. In its words: <q>OpenAI answered 429: {"error": {"message": "Add credits at https://platform.openai.com/settings/organization/billing/overview/and/more/of/the/path.", "type": "insufficient_quota",</q></p>
      <span class="jb-lab">What you can do</span><p>Add credits, then run the step again.</p><div class="jb-row wrap"><button class="jb-btn tall dark">Run again</button></div></div>`;
    for (const w of [320, 390]) {
      const t = await browser.newPage({ viewport: { width: w, height: 700 } });
      await t.setContent(frame(blkHtml));
      const b = await t.evaluate(`(() => ({ doc: document.scrollingElement.scrollWidth, win: innerWidth, p: Math.max(...[...document.querySelectorAll(".jb-blk p")].map((x) => x.getBoundingClientRect().right)) }))()`) as { doc: number; win: number; p: number };
      await t.close();
      assert.ok(b.doc <= b.win && b.p <= b.win, `A blocked step at ${w}px: a long quoted address wraps inside the box (${b.doc} in ${b.win})`);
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
