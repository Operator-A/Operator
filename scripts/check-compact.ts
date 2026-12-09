// More room on a wide screen (decided 2026-12-09, the approved mockup; docs/control-room.md, "More room"):
// the Company and department header shrinks once the pane scrolls, and the sidebar folds into a rail.
// 1. Rules (dashboard/compact-rules.ts): the cookie's three values, the auto rail on narrow laptops, the toggle,
//    and the scroll thresholds with their gap and the spare-room guard that stops it bouncing.
// 2. Wiring: the layout reads the cookie and passes it to the sidebar, CompactWatch sits in the frame, the watcher
//    listens passively and keeps no React state, nothing calls router.refresh() and the toggle makes no request.
// 3. Layout: the real globals.css with the frame's markup, measured in Chromium at 1440x900 and 1000x800: tight,
//    the pane grows and the Ask bar sits beside the header pills without covering them; the rail is 68px with every
//    link still named; an untouched sidebar folds only on a narrow laptop; phones keep the drawer and no Ask bar.
//    Skipped, and said so, where Playwright isn't installed.
// Run: npm run check:compact
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { AUTO_RAIL_MAX_WIDTH, LOOSE_AT, MIN_ROOM, SIDE_COOKIE, TIGHT_AT, isRail, nextTight, parseSide, toggledSide } from "../dashboard/compact-rules";

// 1. rules
assert.equal(parseSide("rail"), "rail");
assert.equal(parseSide("open"), "open");
for (const v of [undefined, null, "", "RAIL", "x"]) assert.equal(parseSide(v), "auto", `unknown cookie ${String(v)} means untouched`);
assert.equal(isRail("rail", 1920), true, "folded by the person stays folded on a big screen");
assert.equal(isRail("open", 900), false, "opened by the person stays open on a narrow laptop");
assert.equal(isRail("auto", AUTO_RAIL_MAX_WIDTH), true, "untouched folds on a narrow laptop");
assert.equal(isRail("auto", AUTO_RAIL_MAX_WIDTH + 1), false, "untouched stays open on a wide screen");
assert.equal(toggledSide("auto", 1000), "open", "the button opens what the person sees folded");
assert.equal(toggledSide("auto", 1400), "rail", "the button folds what the person sees open");
assert.equal(toggledSide("rail", 1400), "open");
assert.equal(toggledSide("open", 900), "rail");
assert.ok(LOOSE_AT < TIGHT_AT, "a gap between shrinking and growing back");
assert.equal(nextTight(false, TIGHT_AT, 1000), false, "not yet at the threshold");
assert.equal(nextTight(false, TIGHT_AT + 1, 1000), true, "past it, the header shrinks");
assert.equal(nextTight(false, 300, MIN_ROOM), false, "a pane with little spare scroll never shrinks it");
assert.equal(nextTight(true, LOOSE_AT, 1000), true, "stays tight down to the lower threshold");
assert.equal(nextTight(true, LOOSE_AT - 1, 1000), false, "near the top it grows back");
assert.equal(nextTight(true, 20, 0), true, "tight stays tight while scrolled, even if the pane got taller");

// 2. wiring
const layout = readFileSync("app/(room)/layout.tsx", "utf8");
const client = readFileSync("dashboard/components/client.tsx", "utf8");
const watch = readFileSync("dashboard/components/compact.tsx", "utf8");
const css = readFileSync("app/globals.css", "utf8");
assert.match(layout, /parseSide\(jar\.get\(SIDE_COOKIE\)\?\.value\)/, "the layout reads the sidebar cookie in its one round");
assert.match(layout, /<SideMenu mode=\{sideMode\}>/, "and hands it to the sidebar, so the first paint is right");
assert.match(layout, /<main className="main"><AskBar chief=\{chief\} \/><CompactWatch \/>/, "the watcher sits in the frame beside the Ask bar");
assert.match(watch, /passive: true/, "the scroll listener is passive");
assert.doesNotMatch(watch, /useState|router|fetch\(/, "a scroll sets an attribute: no React state, no request");
assert.match(watch, /toggleAttribute\("data-tight"/, "the watcher marks the frame data-tight");
const side = client.slice(client.indexOf("export function SideMenu"), client.indexOf("export interface Confirm"));
assert.match(side, new RegExp(`document\\.cookie = \`\\$\\{SIDE_COOKIE\\}=`), "the toggle keeps the choice in the cookie");
assert.doesNotMatch(side, /router\.refresh|fetch\(|startTransition/, "folding is a class and a cookie: no request, no refresh");
assert.match(side, /aria-label=\{rail \? "Expand menu" : "Collapse menu"\}/, "the toggle says what it does");
assert.equal(SIDE_COOKIE, "cr_side");
assert.match(readFileSync("dashboard/components/deptTabs.tsx", "utf8"), /className=\{`side-dept[^>]*title=\{name\}/, "a department dot shows its name on hover");
assert.match(client, /className=\{"side-item"[^>]*title=\{label\}/, "so does every icon in the rail");
assert.ok(css.includes(`(max-width: ${AUTO_RAIL_MAX_WIDTH}px)`), "the CSS folds an untouched sidebar at the same width as the rules");
assert.ok(!css.includes(".main:has(> .dp) > .askbar { margin: 0 0 14px; }"), "the old Ask bar spacing on these pages is gone");

// 3. layout
type Page = { setContent(html: string): Promise<void>; evaluate(js: string): Promise<unknown>; close(): Promise<void> };
type Chromium = { launch(): Promise<{ newPage(o: { viewport: { width: number; height: number } }): Promise<Page>; close(): Promise<void> }> };
let chromium: Chromium | undefined;
try { chromium = createRequire(`${process.cwd()}/package.json`)("playwright").chromium; } catch { /* not installed here */ }

const item = (label: string, extra = "") => `<a class="side-item" title="${label}"><svg width="17" height="17"></svg><span class="side-t" style="flex:1;min-width:0;white-space:nowrap">${label}</span>${extra}</a>`;
const depts = Array.from({ length: 8 }, (_, i) => `<a class="side-dept" title="Department ${i + 1}" style="--hue:#9AA4FF"><i class="hue"></i><span class="t">Department ${i + 1}<span class="sub">Lead · Head of it</span></span>${i === 1 ? '<span class="n">2</span>' : ""}</a>`).join("");
const sidebar = (mode: string) => `<aside class="side side-${mode}"><button class="side-fold" aria-label="Collapse menu"><span class="fold-close"><svg width="18" height="18"></svg></span><span class="fold-open"><svg width="18" height="18"></svg></span></button>
  <div class="side-scroll"><div class="side-group">${item("Company", '<span class="count red">3</span>')}${item("Handbook")}</div>
  <div class="side-group"><span class="side-h6">Departments</span>${depts}</div><div class="side-group"><span class="side-h6">More</span>${item("Activity")}${item("Connections")}</div></div>${item("Settings")}</aside>`;
const cards = Array.from({ length: 12 }, () => '<div class="dp-panel" style="height:220px">A card</div>').join("");
const page = (mode: string, tight: boolean) => `<!doctype html><html><head><style>${css}</style><style>*{transition:none!important;animation:none!important}</style></head><body>
  <div class="page"><div class="ws"><header class="topbar" style="height:80px"></header><div class="body">${sidebar(mode)}
  <main class="main"${tight ? " data-tight" : ""}><form class="askbar"><span class="askbar-ic"></span><input placeholder="Ask your team anything"><button>Ask</button></form>
    <div class="dp" style="--hue:#F2C94C"><div class="dp-head"><div class="dp-icon"><i></i></div><div><h1>Good morning</h1><div class="dp-led">9 departments · 3 agents on duty · Avery, chief of staff</div></div>
      <div class="dp-stat"><span class="dp-pill">AI spend $0.68 of $40.00</span><a class="dp-gear">G</a></div></div>
      <div class="dp-stage"><div class="dp-tabs"><a>Overview</a><a>Departments</a></div><div class="dp-pane"><div class="dp-scroll">${cards}</div></div></div></div>
  </main></div></div></div></body></html>`;
const READ = `(() => {
  const r = (s) => document.querySelector(s).getBoundingClientRect().toJSON();
  const named = [...document.querySelectorAll(".side a")].every((a) => a.textContent.trim().length > 0 && a.title);
  return { side: r(".side"), ask: r(".askbar"), head: r(".dp-head"), stat: r(".dp-stat"), h1: r(".dp-head h1"), scroll: r(".dp-scroll"), led: r(".dp-led"),
    askShown: getComputedStyle(document.querySelector(".askbar")).display !== "none", named,
    label: r(".side .side-t"), close: getComputedStyle(document.querySelector(".fold-close")).display, open: getComputedStyle(document.querySelector(".fold-open")).display };
})()`;
type M = { side: DOMRect; ask: DOMRect; head: DOMRect; stat: DOMRect; h1: DOMRect; scroll: DOMRect; led: DOMRect; askShown: boolean; named: boolean; label: DOMRect; close: string; open: string };

async function measure() {
  if (!chromium) { console.log("check:compact: Playwright not installed, layout part skipped"); return; }
  const browser = await chromium.launch();
  const at = async (w: number, h: number, mode: string, tight: boolean) => {
    const tab = await browser.newPage({ viewport: { width: w, height: h } });
    await tab.setContent(page(mode, tight));
    const m = await tab.evaluate(READ) as M;
    await tab.close();
    return m;
  };
  try {
    // a wide screen with the menu open, and a narrow laptop as it starts (the menu folded by itself)
    for (const [w, h, mode] of [[1440, 900, "open"], [1000, 800, "auto"]] as const) {
      const where = `${w}x${h}`;
      const full = await at(w, h, mode, false), tight = await at(w, h, mode, true);
      assert.ok(full.ask.bottom <= full.head.top + 0.5, `${where}: at the top, the Ask bar sits above the header`);
      assert.ok(tight.scroll.height - full.scroll.height >= 70, `${where}: scrolled, the pane gains at least 70px (${(tight.scroll.height - full.scroll.height).toFixed(0)})`);
      assert.ok(Math.abs(tight.ask.top - tight.head.top) < 8 && tight.ask.height <= 40.5, `${where}: scrolled, the Ask bar is in the header row`);
      assert.ok(tight.stat.right <= tight.ask.left + 0.5, `${where}: the Ask bar doesn't cover the header pills (${tight.stat.right} > ${tight.ask.left})`);
      assert.ok(tight.h1.height < full.h1.height && tight.led.height < 1, `${where}: the title drops to one small line and the subtitle hides`);
    }
    const open = await at(1440, 900, "open", false), rail = await at(1440, 900, "rail", false);
    assert.ok(Math.abs(open.side.width - 228) < 1, "open, the sidebar is 228px");
    assert.ok(Math.abs(rail.side.width - 68) < 1, `folded, it is a 68px rail (${rail.side.width})`);
    assert.ok(rail.label.width <= 1 && rail.named, "folded, the labels hide but every link keeps its name and a hover title");
    assert.ok(rail.scroll.width - open.scroll.width >= 150, "folded, the page gains the width");
    assert.ok(open.close !== "none" && open.open === "none" && rail.close === "none" && rail.open !== "none", "the toggle's icon says which way it goes");
    assert.ok(Math.abs((await at(1000, 800, "auto", false)).side.width - 68) < 1, "untouched, it folds on a narrow laptop");
    assert.ok(Math.abs((await at(1440, 900, "auto", false)).side.width - 228) < 1, "untouched, it stays open on a wide screen");
    assert.ok(Math.abs((await at(1000, 800, "open", false)).side.width - 228) < 1, "opened by the person, it stays open on a narrow laptop");
    const phone = await at(390, 844, "rail", true);
    assert.ok(!phone.askShown, "phone: no Ask bar (the header's Ask button stays)");
    assert.ok(phone.side.right <= 0, "phone: the sidebar is still the closed drawer, whatever the cookie says");
  } finally { await browser.close(); }
}

measure().then(() => console.log("check:compact ok"), (e) => { console.error(e); process.exit(1); });
