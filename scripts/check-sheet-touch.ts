// Bottom sheets on a phone (decided 2026-12-15): `npm run check:sheet-touch`.
// 1. Source: every bottom sheet in globals.css (a box with only its top corners round) and the Overview's step card
//    carries the swipe-down ref on the element that slides; the shared dropdown's sheet closes on a press outside
//    through `closeOnPressOutside`; no panel closes on a document `mousedown` (on a phone that comes after the finger
//    lifts, too late to stop the tap underneath).
// 2. Touch, in Chromium with a touch screen: a layer that closes when a finger goes down outside it no longer lets that
//    tap through to the button under it (and the bug is shown without the fix first, so the test can see it); the next
//    tap works. A drag down a sheet's handle past a quarter closes it, a short one springs back, a drag inside a list
//    that is scrolled down scrolls and leaves the sheet, and nothing moves where the sheet isn't a sheet (media).
//    Skipped, and said so, where Playwright isn't installed.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import ts from "typescript";

let n = 0;
const ok = (c: unknown, m: string) => { assert.ok(c, m); n++; };

// 1. source
const css = readFileSync("app/globals.css", "utf8");
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? (f === "node_modules" ? [] : walk(p)) : [p]; });
const tsx = [...walk("dashboard"), ...walk("app")].filter((f) => f.endsWith(".tsx")).map((f) => [f, readFileSync(f, "utf8")] as const);

const SHARED = new Set(["modal", "rich"]); // classes a sheet shares with things that aren't sheets
const sheetClasses = new Set<string>(["ov-step"]); // the Overview's step card rises from the bottom on a phone
for (const m of css.matchAll(/^\s*([^{}@/]+)\{[^}]*border-radius: \d+px \d+px 0 0/gm)) {
  // the last compound's own class: ".modal.ce-sheet" is the ce-sheet, ".sel-pop.rich" the sel-pop
  for (const sel of m[1].split(",")) { const cls = [...(sel.trim().split(/\s+/).pop() ?? "").matchAll(/\.([\w-]+)/g)].map((x) => x[1]).filter((c) => !SHARED.has(c)); if (cls[0]) sheetClasses.add(cls[0]); }
}
ok(sheetClasses.size >= 8, `the bottom sheets are found in globals.css (${[...sheetClasses].join(", ")})`);
for (const cls of sheetClasses) {
  const found = tsx.flatMap(([f, src]) => [...src.matchAll(new RegExp(`["\`\\s]${cls}(?=[\\s"\`$])`, "g"))].map((m) => {
    const tag = src.slice(src.lastIndexOf("<", m.index), m.index);
    return { f, ref: /\bref=\{\w+\}/.test(tag) };
  }));
  ok(found.length > 0, `.${cls} is drawn somewhere`);
  for (const x of found) ok(x.ref, `${x.f}: the .${cls} sheet takes the swipe-down ref (useSwipeDown, dashboard/sheet-touch.ts)`);
}
const select = readFileSync("dashboard/components/select.tsx", "utf8");
ok(/<R\.Content ref=\{swipe\} onPointerDownOutside=\{closeOnPressOutside\}/.test(select), "the dropdown's sheet swipes down and its backdrop tap stops there");
ok(/open=\{open\}\s+onOpenChange=\{setOpen\}/.test(select), "the dropdown's open state is ours, so a swipe can close it");
for (const [f, src] of tsx) ok(!/addEventListener\("mousedown"/.test(src), `${f}: close on "pointerdown" with closeOnPressOutside, not on "mousedown"`);
const core = readFileSync("dashboard/sheet-touch.ts", "utf8");
ok(!/from "react"/.test(core), "the touch side has no React, so it runs here on its own");

// 2. touch
type CDP = { send(m: string, p?: object): Promise<unknown> };
type Page = { setContent(h: string): Promise<void>; evaluate(js: string): Promise<unknown>; waitForTimeout(ms: number): Promise<void>; context(): { newCDPSession(p: Page): Promise<CDP> } };
type Chromium = { launch(): Promise<{ newContext(o: object): Promise<{ newPage(): Promise<Page> }>; close(): Promise<void> }> };
let chromium: Chromium | undefined;
try { chromium = createRequire(`${process.cwd()}/package.json`)("playwright").chromium; } catch { /* not installed here */ }

const lib = ts.transpileModule(core, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const page0 = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;height:100vh;font:16px sans-serif}
  #under{position:absolute;left:20px;top:300px;width:300px;height:60px}
  #layer{position:fixed;inset:0;background:rgba(0,0,0,.4)}
  #sheet{position:fixed;left:0;right:0;bottom:0;height:420px;background:#fff;border-radius:24px 24px 0 0}
  #grip{height:40px} #list{height:380px;overflow-y:auto} #list div{height:60px;border-bottom:1px solid #ddd}</style>
  <button id="under">Under</button><script>(function(){var exports={};${lib};window.ST=exports;})();
  window.clicks=0; document.getElementById("under").addEventListener("click",function(){window.clicks++;});</script>`;

if (!chromium) {
  console.log(`check:sheet-touch ok (${n} source checks; touch skipped, Playwright isn't installed)`);
} else void (async (chromium: Chromium) => {
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    const cdp = await page.context().newCDPSession(page);
    const touch = async (type: "touchStart" | "touchMove" | "touchEnd", x: number, y: number) =>
      cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
    const tap = async (x: number, y: number) => { await touch("touchStart", x, y); await page.waitForTimeout(40); await touch("touchEnd", x, y); await page.waitForTimeout(120); };
    const drag = async (x: number, y: number, dy: number, steps = 10, ms = 16) => {
      await touch("touchStart", x, y);
      for (let i = 1; i <= steps; i++) { await page.waitForTimeout(ms); await touch("touchMove", x, y + (dy * i) / steps); }
      await touch("touchEnd", x, y + dy); await page.waitForTimeout(450);
    };
    // a layer like the dropdown's sheet: closes when a finger goes down outside it
    const layer = (fix: boolean) => page.evaluate(`(() => { const l = document.createElement("div"); l.id = "layer"; document.body.append(l);
      const away = (e) => { document.removeEventListener("pointerdown", away); ${fix ? "ST.closeOnPressOutside(e);" : ""} l.remove(); };
      document.addEventListener("pointerdown", away); window.clicks = 0; })()`);

    await page.setContent(page0);
    await layer(false); await tap(170, 330);
    ok((await page.evaluate("window.clicks")) === 1, "without the fix, the tap that closes the layer also taps the button under it (the bug)");
    await page.waitForTimeout(800);
    await layer(true); await tap(170, 330);
    ok((await page.evaluate("window.clicks")) === 0, "with closeOnPressOutside, the tap that closes the layer stops there");
    ok((await page.evaluate("!document.getElementById('layer')")) === true, "and the layer is closed");
    await page.waitForTimeout(800); await tap(170, 330);
    ok((await page.evaluate("window.clicks")) === 1, "the next tap reaches the button");

    const sheet = (media = "") => page.evaluate(`(() => { document.getElementById("sheet")?.remove(); const s = document.createElement("div"); s.id = "sheet";
      s.innerHTML = '<div id="grip"></div><div id="list">' + "<div></div>".repeat(20) + "</div>"; document.body.append(s);
      window.shut = 0; ST.swipeDown(s, () => { window.shut++; }${media ? `, ${JSON.stringify(media)}` : ""}); })()`).then(() => page.waitForTimeout(150)); // a frame for the new touch listeners
    const top = 844 - 420;
    await sheet(); await drag(195, top + 20, 200);
    ok((await page.evaluate("window.shut")) === 1, "a drag down the handle past a quarter of the sheet closes it");
    await sheet(); await drag(195, top + 20, 40, 10, 40);
    ok((await page.evaluate("window.shut")) === 0, "a short, slow drag doesn't close it");
    await page.waitForTimeout(300);
    ok((await page.evaluate("document.getElementById('sheet').style.transform")) === "", "it springs back to where it was");
    await sheet(); await drag(195, top + 20, 96, 2, 0); // under a quarter (105px), fast at the end
    ok((await page.evaluate("window.shut")) === 1, "a quick flick down closes it");
    await sheet(); await page.evaluate("document.getElementById('list').scrollTop = 300"); await drag(195, top + 200, 200);
    ok((await page.evaluate("window.shut")) === 0, "a drag inside a list that is scrolled down scrolls it, the sheet stays");
    await sheet(); await drag(195, top + 200, 200);
    ok((await page.evaluate("window.shut")) === 1, "from the list at its top, a drag down closes the sheet");
    await sheet("(min-width: 2000px)"); await drag(195, top + 20, 200);
    ok((await page.evaluate("window.shut")) === 0, "where it isn't drawn as a sheet (media), a drag does nothing");
    console.log(`check:sheet-touch ok (${n} checks, touch in Chromium at 390px)`);
  } finally { await browser.close(); }
})(chromium).catch((e) => { console.error(e); process.exit(1); });
