// The phone header and Ask pill (decided 2026-12-09, docs/handoffs.md): `npm run check:phone-ask`.
// 1. Source: the phone header shows the OPERATOR mark (a plain tile and the word, a link home), not the business's name
//    or "Mission control", and holds no Ask button; the team's Ask pill left the frame with the chief of staff chat (jobs
//    slice 2 part 3), so Ask is only a department's own pill on its page, saying "Ask".
// 2. Layout: the real globals.css in Chromium at phone sizes: the header is one row 60px tall with nothing overlapping,
//    a plain page shows no pill, a department page's pill shows bottom right and says Ask, and a wide screen shows no
//    pill. Skipped, and said so, where Playwright isn't installed.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const read = (p: string) => readFileSync(p, "utf8");
const css = read("app/globals.css");
const frame = read("app/(room)/layout.tsx");
const dept = read("app/(room)/dept/[id]/page.tsx");

// 1. source
assert.match(frame, /className="brand phone-only" aria-label="OPERATOR home">\s*<span className="brand-mark" aria-hidden="true" \/>\s*<span className="brand-word">OPERATOR<\/span>/, "the phone header shows the OPERATOR mark, a link home");
assert.ok(!/Mission control/.test(frame), "no Mission control line in the phone header");
assert.ok(!/AskButton|hp-ask/.test(frame + css), "the header's Ask button is gone");
assert.ok(!/dp-askfab/.test(dept + css), "the round department button became the Ask pill");
assert.ok(!/AskFab|AskBar/.test(frame), "the team's Ask bar and pill left the frame with the chief of staff chat (jobs slice 2 part 3)");
assert.match(dept, /href=\{askHref\(id, tab\)\} className="ask-fab ask-fab-dept"[^>]*>\{ASK\}<span>Ask<\/span>/, "a department's pill asks its head and says Ask");
assert.match(read("app/icon.svg"), /^<svg[^>]*><rect [^>]*fill="#111114"\/><\/svg>\s*$/, "the tab icon is the plain black tile");
assert.ok(!/brand-mark">OP</.test(read("app/login/card.tsx")), "the sign-in mark is the plain tile too");

// 2. layout
type Box = { l: number; t: number; r: number; b: number; w: number; h: number } | null;
type Page = { setContent(html: string): Promise<void>; evaluate(js: string): Promise<unknown>; close(): Promise<void> };
type Chromium = { launch(): Promise<{ newPage(o: { viewport: { width: number; height: number } }): Promise<Page>; close(): Promise<void> }> };
let chromium: Chromium | undefined;
try { chromium = createRequire(`${process.cwd()}/package.json`)("playwright").chromium; } catch { /* not installed here */ }

const BUBBLE = `<svg viewBox="0 0 24 24"><path d="M3 3h18v18z"/></svg>`;
const topbar = `<header class="topbar"><button class="round menu-btn" id="menu">M</button>
  <a class="brand phone-only" id="brand"><span class="brand-mark"></span><span class="brand-word">OPERATOR</span></a>
  <div class="top-right"><div class="hp"><button class="hp-live quiet" id="live"><i class="hp-pulse"></i><span class="hp-n"></span><span class="hp-word">All quiet</span></button></div>
  <a class="round hp-bell" id="bell">B</a><div class="hp"><button class="hp-me">Z</button></div></div></header>`;
const cards = Array.from({ length: 8 }, (_, i) => `<div style="height:120px">Card ${i}</div>`).join("");
const PAGES: Record<string, string> = {
  plain: `<div>${cards}</div>`,
  dept: `<div class="dp"><div class="dp-ttl"><b>Finance</b><span>Head, CFO</span></div><div class="dp-stage"><div class="dp-pane"><div class="dp-scroll">${cards}</div></div></div>
    <a class="ask-fab ask-fab-dept" id="deptfab">${BUBBLE}<span>Ask</span></a></div>`,
};
const html = (inner: string) => `<!doctype html><html><head><style>${css}</style><style>*{transition:none!important;animation:none!important}</style></head><body>
  <div class="page"><div class="ws">${topbar}<div class="body"><aside class="side"></aside><main class="main">${inner}</main></div></div></div></body></html>`;
const READ = `(() => {
  const box = (id) => { const e = document.getElementById(id); if (!e) return null; const s = getComputedStyle(e); if (s.display === "none" || s.visibility === "hidden") return null;
    const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
  const head = document.querySelector(".topbar").getBoundingClientRect();
  const t = document.getElementById("team"), d = document.getElementById("deptfab");
  return { head: { h: head.height }, menu: box("menu"), brand: box("brand"), live: box("live"), bell: box("bell"),
    team: box("team"), dept: box("deptfab"), foot: box("foot"), word: (box("team") ? t : d)?.textContent || "", winW: innerWidth, winH: innerHeight };
})()`;
type M = { head: { h: number }; menu: Box; brand: Box; live: Box; bell: Box; team: Box; dept: Box; foot: Box; word: string; winW: number; winH: number };

async function measure() {
  if (!chromium) { console.log("check:phone-ask: Playwright not installed, layout part skipped"); return; }
  const browser = await chromium.launch();
  try {
    for (const [w, h] of [[375, 667], [390, 844], [430, 932]] as const) {
      const look = async (name: string) => { const p = await browser.newPage({ viewport: { width: w, height: h } }); await p.setContent(html(PAGES[name])); const m = await p.evaluate(READ) as M; await p.close(); return m; };
      const at = `at ${w}x${h}`;
      const plain = await look("plain");
      assert.ok(plain.head.h <= 61, `${at}: the header is one row (${plain.head.h}px)`);
      const row = [plain.menu, plain.brand, plain.live, plain.bell];
      assert.ok(row.every(Boolean), `${at}: menu, mark, working dot and bell all show`);
      for (let i = 1; i < row.length; i++) assert.ok(row[i]!.l >= row[i - 1]!.r - 0.5, `${at}: header item ${i} doesn't overlap the one before it`);
      assert.ok(row.every((b) => b!.h <= 44 && b!.r <= w), `${at}: every header item fits the row and the screen`);
      assert.equal(plain.team, null, `${at}: no team pill outside a department (jobs slice 2 part 3)`);
      const d = await look("dept");
      assert.ok(d.dept && d.word.trim() === "Ask", `${at}: the department's pill shows and says Ask`);
      assert.ok(d.dept!.r <= w - 12 && d.dept!.b <= h - 12 && d.dept!.r > w - 40, `${at}: the pill sits at the bottom right`);
      assert.ok(d.dept!.h >= 44, `${at}: the pill is big enough to tap`);
    }
    const p = await browser.newPage({ viewport: { width: 1280, height: 800 } }); await p.setContent(html(PAGES.dept)); const wide = await p.evaluate(READ) as M; await p.close();
    assert.ok(!wide.dept, "a wide screen shows no pill: it has the department's header button");
  } finally { await browser.close(); }
}

measure().then(() => console.log("check:phone-ask ok")).catch((e) => { console.error(e); process.exit(1); });
