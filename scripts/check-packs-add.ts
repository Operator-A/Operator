// Checks Add a department, Fill a seat and Add from a file on the Packs pages (docs/department-pages.md, "Pages
// instead of drawers" slice 5): their addresses, the page's title for each kind, what an agent card says it can ask
// to do, and the wiring: old ?add=dept, ?fill= and ?upload links landing on the pages, the chief of staff first, the
// file tile last and previewing a file before it's kept, filling a seat only from the owner's pack page on a seat the
// pack fits, toggles that start off, the same owner-only actions as the sheets had, and the sheets gone.
// No database, no network.
// Run: npm run check:packs-add
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fillSeatHref, packsHead, readSeat } from "../core/pack-market-view";
import { marketCards, readFilter } from "../core/pack-market-rules";
import { addDeptHref } from "../dashboard/company-rules";
import { packPreview } from "../core/pack-export-rules";
import { AGENT_PACKS, DEPT_PACKS } from "../core/packs";

const read = (f: string) => readFileSync(f, "utf8");
let n = 0;
const ok = (c: unknown, m: string) => { assert.ok(c, m); n++; };
const eq = (a: unknown, b: unknown, m: string) => { assert.deepEqual(a, b, m); n++; };

// ---- the addresses
const SEAT = "0b9f6f4e-3c1a-4d2b-9e8f-1a2b3c4d5e6f";
eq(readSeat(SEAT), SEAT, "a seat id reads back");
eq(readSeat(SEAT.toUpperCase()), SEAT, "in lower case");
eq(readSeat("../x"), null, "anything else doesn't");
eq(readSeat(["a"]), null, "nor a list");
eq(fillSeatHref(SEAT), `/packs?kind=agent&seat=${SEAT}`, "Fill from a pack opens the agent packs that fit the seat");
eq(fillSeatHref(SEAT, "conversion-analyst"), `/packs/conversion-analyst?seat=${SEAT}`, "with a pack, that pack's page with the seat's confirm");
eq(addDeptHref(), "/packs?kind=department", "Add a department is the Packs page");
eq(readFilter({ kind: "dept" }, []).kind, "department", "?kind=dept reads as departments too");
eq(readFilter({ kind: "nope" }, []).kind, "all", "an unknown kind shows everything");

// ---- the title follows the kind
eq(packsHead("department"), { title: "Add a department", sub: "Start from a pack, or have your chief of staff design one around your business." }, "the mockup's title and line");
eq(packsHead("all").title, "Packs", "everything is Packs");
eq(packsHead("agent").title, "Add an agent", "agents");
eq(packsHead("task").title, "Add a task", "tasks");
eq(packsHead("department", "Site and conversion").title, "Fill Site and conversion", "filling a seat names it");

// ---- an agent card says what it can ask to do; a department card doesn't
{
  const cost = () => ({ perRun: 0.1, month: 1, atMost: 2 });
  const cards = marketCards({ depts: DEPT_PACKS.slice(0, 1), agents: AGENT_PACKS, connected: new Set(), have: [], seats: [], cost });
  const agent = cards.find((c) => c.kind === "agent" && AGENT_PACKS.find((p) => p.id === c.id)!.suggests.length > 0);
  ok(agent && agent.can.length > 0 && agent.can.every((x) => typeof x === "string" && x.length > 0), "an agent pack's card lists what it can ask to do, by name");
  eq(cards.filter((c) => c.kind === "department").map((c) => c.can), [[]], "a department pack's card lists none");
}

// ---- a file's preview reads like the Export page's
{
  const p = packPreview(DEPT_PACKS[0]);
  ok(p.kind === "department" && p.seats.length > 0, "a department file previews its seats");
}

// ---- the wiring
const market = read("dashboard/components/packMarket.tsx"), packs = read("app/(room)/packs/page.tsx"), page = read("app/(room)/packs/[id]/page.tsx");
const company = read("app/(room)/page.tsx"), dept = read("app/(room)/dept/[id]/page.tsx"), acts = read("dashboard/packActions.ts");
ok(/if \(sp\.add === "dept"\) redirect\(addDeptHref\(\)\)/.test(company), "an old /?add=dept link opens Add a department");
ok(/const fillSeat = readSeat\(sp\.fill\);\s*if \(fillSeat\) redirect\(fillSeatHref\(fillSeat,/.test(dept), "an old ?fill= link opens the seat's page, with its pack when it named one");
ok(/if \(sp\.upload != null\) redirect\("\/packs"\)/.test(packs), "an old ?upload link opens the Packs page");
ok(/marketData\(readSeat\(sp\.seat\)\)/.test(packs) && /const seat = owner && data\.seat \?/.test(packs), "only the owner fills a seat, and only an open one (worked out with the cards, in one round)");
ok(/\.filter\(\(c\) => !fit \|\| fit\.has\(c\.id\)\)/.test(market), "filling a seat shows only the agent packs that fit it");
ok(/href=\{seat \? fillSeatHref\(seat\.id, c\.id\) : packHref\(c\.id\)\}/.test(market), "a card opens the pack's page, with the seat when filling one");
const grid = market.slice(market.indexOf('<div className="pa-grid">'));
ok(grid.indexOf('className="pa-cos"') < grid.indexOf("{shown.map(") && grid.indexOf("{shown.map(") < grid.indexOf("<FileTile "), "the chief of staff first, then the packs, then Add from a file (the mockup's order)");
ok(/const cos = f\.kind === "department" && !seat;/.test(market), "the chief of staff's card is Add a department's");
ok(/You see what it adds before anything is created\./.test(market) && /<PackHolds p=\{check\.preview\} \/>/.test(market), "a file shows what it adds before it's kept");
ok(/upload\(next, false\)/.test(market) && /upload\(text, true\)/.test(market), "checking a file keeps nothing; only Save does");
ok(/if \(!save\) return \{ ok: true, id: c\.pack\.id, name: c\.pack\.name, holds: c\.holds, preview: packPreview\(c\.pack\)/.test(acts), "the preview comes from the same checked pack, before anything is saved");
ok(/const fill = owner && p\.kind === "agent" && !p\.cant \? p\.fits\.find\(\(x\) => x\.seatId === seatId\)/.test(page), "a pack's page fills only a seat the pack fits, for the owner");
ok(/<FillSeat key=\{fill\.seatId\}[^\n]*install=\{installSeatPack\}/.test(page), "filling is the same owner-only action as the sheet's");
ok(/export async function installSeatPack[^\n]*\n  const \{ me, no \} = await asRole\("owner"\)/.test(acts), "which checks the owner first");
ok(/const \[on, setOn\] = useState<string\[\]>\(\[\]\);/.test(market), "what it can do starts off");
ok(/router\.push\(agentHref\(r\.agentId\)\)/.test(market), "after filling, its page opens, where its playbook waits");
ok(/fillSeatHref\(x\.id, p\.id\)/.test(read("core/operator-mcp.ts")), "Claude's list_packs links fill a seat on the pack's page");
ok(!/router\.refresh/.test(market + packs + page), "no refresh after an action");
ok(!existsSync("dashboard/components/packSheet.tsx") && !existsSync("dashboard/components/packSheetFor.tsx"), "the sheets are gone");
ok(!/UploadSheet|SheetSkel/.test(read("dashboard/components/packFiles.tsx") + read("dashboard/components/skeletons.tsx")), "and the upload sheet and the sheet skeleton with them");
ok(!/\.ag\.pk|\.pk-choice|\.pf-drop/.test(read("app/globals.css")), "and their CSS");

console.log(`check:packs-add ok (${n} checks)`);
