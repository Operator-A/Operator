// A click answers right away, with one server trip (card 201, docs/speed.md): `npm run check:speed`. Pure: no database.
// 1. Every exported server action refreshes the page itself (revalidatePath or refresh() from next/cache),
//    or redirects, or is named below as read-only. In a server action that refresh comes back in the
//    action's own reply, so the browser never has to ask for the page a second time.
// 2. So no client code calls router.refresh() after an action. The few that refresh for another reason
//    say so on the same line: `// refresh-ok: <reason>`.
// 3. The Control Room has a loading frame (app/(room)/loading.tsx): a click shows it at once, and Next.js
//    pre-loads dynamic pages up to it.
// 4-14. Pages load only what they show; pages just seen come back from the browser (staleTimes); navigation
//    starts loading on hover, touch or focus (IntentLink). Each rule is below, where it is checked.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { statusMap } from "../core/mcp-rules";
import { REFRESH_GAP_MS, liveKey, refreshWait, runOfPath, runSig, shouldRefresh } from "../dashboard/live-rules";

// actions that change nothing the page shows: they answer with text only
const READ_ONLY = new Set([
  // the Inbox one by one (docs/inbox.md): what became of cards decided there, read while one is still being written
  "dashboard/inboxActions.ts:writeStatus",
  // New job's chat (decided 2026-12-14): it saves a draft and its talk, which only the chat shows; the chat draws the
  // turns and map it gets back itself
  "dashboard/jobmapActions.ts:talkJob", "dashboard/jobmapActions.ts:noteJobEdits", "dashboard/jobmapActions.ts:undoJobChange", "dashboard/jobmapActions.ts:putBackJobStep", "dashboard/jobmapActions.ts:startDeskUpload",
  // where to send an upload (jobs slice 5a): a one-time link only; the step changes in finishJobUpload, which redraws
  "dashboard/jobmapActions.ts:startJobUpload",
  // New project (decided 2026-12-11): a live read of the picked number, shown by the page itself; it saves nothing
  // Settings › Channels: Connect only hands back a one-time link (the card shows it itself); the status poll only reads
  "dashboard/channelActions.ts:channelConnect", "dashboard/channelActions.ts:channelStatus",
  // Talk on an approval card (approval cards slice 3): the panel shows the thread it gets back; Revise with this refreshes
  // through sendBackCard, which it returns
  "dashboard/editActions.ts:openCardTalk", "dashboard/editActions.ts:talkOnCard", "dashboard/editActions.ts:reviseWithTalk",
  "dashboard/actions.ts:dryRun",
  "dashboard/connectionActions.ts:customScopes", "dashboard/authActions.ts:signIn",
  // the setup check card (card 281) keeps its own state: starting answers at once and the card polls the row
  "dashboard/setupCheckActions.ts:startSetupCheck", "dashboard/setupCheckActions.ts:setupCheckState", "dashboard/setupCheckActions.ts:fixFinding",
  // the tools ticked in setup, kept right before a Connect leaves /start for a sign-in: the page is left, nothing to redraw
  "dashboard/setupActions.ts:setupUses",
  // Your AI's status, polled while the step waits for the sign-in: reads only
  "dashboard/mcpActions.ts:myAppStatus",
  // the brand book step's Start: reads the book and returns where the walk opens; with the book done it hands on to setupBrandDone, which revalidates
  "dashboard/setupActions.ts:setupBrandStart",
]);

/** Exported server actions in one "use server" file that neither refresh nor redirect. */
export function quietActions(src: string): string[] {
  if (!/^\s*(\/\/[^\n]*\n\s*)*["']use server["']/.test(src)) return [];
  // a helper such as `const done = (...) => { revalidatePath(...); ... }` counts where it is called
  // (top level only: a one-line arrow, or a function whose body refreshes)
  const helpers = [
    ...[...src.matchAll(/^const (\w+) = [^\n]*=>[^\n]*(?:revalidatePath|\brefresh)\(/gm)].map((m) => m[1]),
    ...[...src.matchAll(/^(?:async )?function (\w+)\([\s\S]*?\n\}/gm)].filter((m) => /revalidatePath\(|\brefresh\(\)/.test(m[0])).map((m) => m[1]),
  ];
  return src.split(/\nexport async function /).slice(1).flatMap((part) => {
    const name = part.match(/^(\w+)/)?.[1] ?? "?";
    const body = part.split(/\n(?:export |\/\*\*|async function |function )/)[0];
    const refreshes = /revalidatePath\(|\brefresh\(\)|redirect\(/.test(body) || helpers.some((h) => new RegExp(`\\b${h}\\(`).test(body));
    return refreshes ? [] : [name];
  });
}

/** Lines that call router.refresh() without saying why. */
export function bareRefreshes(src: string): number[] {
  return src.split("\n").flatMap((line, i) => (/\brouter\.refresh\(\)/.test(line) && !/\/\/ refresh-ok: \S/.test(line) ? [i + 1] : []));
}

// the checks check themselves
assert.deepEqual(quietActions(`"use server";\nexport async function a() { await x(); revalidatePath("/"); }\nexport async function b() { return 1; }\n`), ["b"]);
assert.deepEqual(quietActions(`"use server";\nconst done = (t: string) => { revalidatePath("/start"); return t; };\nexport async function a() { return done(""); }\n`), []);
assert.deepEqual(quietActions(`"use server";\nexport async function a() { redirect("/"); }\n`), []);
assert.deepEqual(quietActions(`export async function notAnAction() { return 1; }\n`), []);
assert.deepEqual(bareRefreshes(`a\n  router.refresh();\n  router.refresh(); // refresh-ok: polling\n`), [2]);

const SKIP = new Set(["node_modules", ".git", ".next", ".schemas"]);
const walk = (d: string): string[] => readdirSync(d).flatMap((n) => {
  const p = d === "." ? n : join(d, n);
  if (SKIP.has(p)) return [];
  return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(n) ? [p] : [];
});
const problems: string[] = [];
for (const f of ["app", "dashboard", "core", "packs"].filter(existsSync).flatMap(walk)) {
  const src = readFileSync(f, "utf8");
  for (const a of quietActions(src)) if (!READ_ONLY.has(`${f}:${a}`)) problems.push(`${f}: server action ${a} neither calls revalidatePath nor redirects. Refresh in the action (or add it to READ_ONLY in scripts/check-speed.ts if it changes nothing on screen).`);
  for (const n of bareRefreshes(src)) problems.push(`${f}:${n}: router.refresh() renders the page a second time. The server action should call revalidatePath instead; if this refresh has another reason, end the line with // refresh-ok: <reason>.`);
}
for (const k of READ_ONLY) { const [f, a] = k.split(":"); if (!existsSync(f) || !new RegExp(`export async function ${a}\\b`).test(readFileSync(f, "utf8"))) problems.push(`scripts/check-speed.ts: READ_ONLY names ${k}, which no longer exists.`); }
// 4. Pages load only what they show (card 202): one query for every connection's status, and setup
//    reads which tools are set up (getHealth), not the Desk's whole floor.
const st = statusMap([{ id: "gmail", settings: { mailbox: "a@b.co" }, connected_at: "2026-11-20T00:00:00Z", last_error: null, paused_at: null, tools_seen: { a: "1", b: "2" }, tools_checked_at: null },
  { id: "notion", settings: null, connected_at: null, last_error: "expired", paused_at: "2026-11-20T01:00:00Z", tools_seen: null, tools_checked_at: null }]);
assert.deepEqual(st.gmail, { connected: true, paused: false, connectedAt: "2026-11-20T00:00:00Z", lastError: null, settings: { mailbox: "a@b.co" }, toolsCheckedAt: null, toolsSeen: ["a", "b"], toolsOff: {} });
assert.equal(st.notion.paused, true); assert.deepEqual(st.notion.settings, {}); assert.equal(st.mercury, undefined);
const read = (f: string) => (existsSync(f) ? readFileSync(f, "utf8") : "");
if (/\bgetFloor\(/.test(read("app/start/page.tsx"))) problems.push("app/start/page.tsx calls getFloor: setup needs getHealth only (card 202).");
for (const f of ["dashboard/data.ts", "dashboard/toolsStep.ts"]) if (/\bawait mcpStatus\(/.test(read(f))) problems.push(`${f}: one query per connection; use mcpStatuses() once (card 202).`);
if (!/mcpStatuses\(\)/.test(read("dashboard/data.ts"))) problems.push("dashboard/data.ts: getHealth should read every connection with mcpStatuses() (card 202).");

if (!existsSync("app/(room)/loading.tsx")) problems.push("app/(room)/loading.tsx is missing: Control Room clicks would wait on a blank pause.");

// 5. Pages you just saw come back at once (card 301): the browser keeps a page 1 to 60 s (longer would show
//    old numbers after an agent finishes; 0, the Next 16 default, makes every back-and-forth wait on the server).
export function staleSeconds(config: string): { dynamic: number | null; static: number | null } {
  const block = config.match(/staleTimes:\s*\{([^}]*)\}/)?.[1] ?? "";
  const n = (k: string) => { const m = block.match(new RegExp(`\\b${k}:\\s*(\\d+)`)); return m ? Number(m[1]) : null; };
  return { dynamic: n("dynamic"), static: n("static") };
}
assert.deepEqual(staleSeconds(`experimental: { staleTimes: { dynamic: 30, static: 45 } }`), { dynamic: 30, static: 45 });
assert.deepEqual(staleSeconds(`experimental: {}`), { dynamic: null, static: null });
const stale = staleSeconds(read("next.config.ts"));
for (const k of ["dynamic", "static"] as const) {
  const v = stale[k];
  if (v === null || v < 1 || v > 60) problems.push(`next.config.ts: experimental.staleTimes.${k} should be 1 to 60 seconds (is ${v ?? "unset"}), so pages just seen come back at once without showing old numbers (card 301).`);
}
// 6. Navigation starts loading on intent (card 301): the sidebar, crew chips, agent tabs, the Departments views and Settings
//    sections use IntentLink, which loads the whole page on hover, touch or focus. A plain Link there waits for the click.
export function plainLinks(src: string): number[] {
  return src.split("\n").flatMap((line, i) => (/<Link\b/.test(line) ? [i + 1] : []));
}
assert.deepEqual(plainLinks(`<IntentLink href="/">\n<Link href="/x">`), [2]);
const NAV: [string, RegExp][] = [
  ["dashboard/components/client.tsx", /export function SideLink\b[\s\S]*?\n\}/g],
  ["dashboard/components/settingsNav.tsx", /export function SettingsNav\b[\s\S]*?\n\}/g],
];
for (const [f, part] of NAV) {
  const parts = [...read(f).matchAll(part)].map((m) => m[0]);
  if (!parts.length) problems.push(`${f}: navigation not found for check:speed rule 6; update NAV in scripts/check-speed.ts.`);
  for (const p of parts) if (plainLinks(p).length || !/<IntentLink\b/.test(p)) problems.push(`${f}: navigation should use IntentLink (loads on hover, touch or focus), not a plain Link (card 301).`);
}
// 7. One round of loads per page (card 302): the floor sends its sign-in check and time zone with every other read,
//    pages read the org chart from the floor (f.chart) instead of again, and no page awaits its loads one by one
//    behind conditions (`const x = c ? await a() : null` then `const y = d ? await b() : null`).
export function floorRounds(data: string, name = "getFloor", needTz = true): string[] {
  const body = data.match(new RegExp(`export const ${name} = cache\\(async \\(\\)[\\s\\S]*?\\n\\}\\);`))?.[0] ?? "";
  if (!body) return ["not found"];
  const out: string[] = [];
  if (/await orgTz\(\)/.test(body)) out.push("awaits orgTz() on its own");
  const lines = body.split("\n").filter((l) => /^\s*await requireSession\(\);/.test(l));
  if (lines.length) out.push("awaits requireSession() before its reads");
  const all = body.match(/await Promise\.all\(\[([\s\S]*?)\]\);/)?.[1] ?? "";
  if (!/requireSession\(\),/.test(all) || (needTz && !/orgTz\(\)/.test(all))) out.push(`does not send requireSession()${needTz ? " and orgTz()" : ""} in its one Promise.all`);
  return out;
}
/** Card 304: the whole floor is its pieces in one round, so a page that shows less can ask for less. */
export const FLOOR_PIECES = ["getRoster", "getCounts", "getHealth", "getTz", "getOrgSwitch"] as const;
export function floorIsPieces(data: string): boolean {
  const body = data.match(/export const getFloor = cache\(async \(\)[\s\S]*?\n\}\);/)?.[0] ?? "";
  const all = body.match(/await Promise\.all\(\[([\s\S]*?)\]\)/)?.[1] ?? "";
  return !!all && FLOOR_PIECES.every((p) => all.includes(`${p}()`)) && !/db\(\)/.test(body);
}
export function chainedLoads(src: string): number[] {
  const lines = src.split("\n");
  return lines.flatMap((l, i) => (i > 0 && /^\s*(const|let) [^=]+= [^\n]*\? await \w/.test(l) && /^\s*(const|let) [^=]+= [^\n]*\? await \w/.test(lines[i - 1]) ? [i + 1] : []));
}
assert.deepEqual(floorRounds(`export const getFloor = cache(async (): Promise<Floor> => {\n  await requireSession();\n  const tz = await orgTz();\n  const [a] = await Promise.all([\n    x(),\n  ]);\n});`), ["awaits orgTz() on its own", "awaits requireSession() before its reads", "does not send requireSession() and orgTz() in its one Promise.all"]);
assert.deepEqual(floorRounds(`export const getFloor = cache(async (): Promise<Floor> => {\n  if (!h) { await requireSession(); return e; }\n  const [, tz, a] = await Promise.all([\n    requireSession(),\n    orgTz(),\n    x(),\n  ]);\n});`), []);
assert.deepEqual(chainedLoads(`  const a = x ? await f() : null;\n  const b = y ? await g() : null;\n  const c = await h();`), [2]);
const dataSrc = read("dashboard/data.ts");
for (const [piece, tz] of [["getTz", true], ["getRoster", false], ["getCounts", false], ["getOrgSwitch", false]] as const) {
  for (const p of floorRounds(dataSrc, piece, tz)) problems.push(`dashboard/data.ts: ${piece} ${p}. Send them with its other reads in one round (card 302).`);
}
for (const f of ["app/(room)/layout.tsx"]) {
  if (/\bloadOrg\(/.test(read(f))) problems.push(`${f}: reads the org chart again; use the floor's (f.chart), read in the same round (card 302).`);
}
for (const f of ["app"].filter(existsSync).flatMap(walk).filter((x) => x.startsWith(join("app", "(room)")))) {
  for (const n of chainedLoads(readFileSync(f, "utf8"))) problems.push(`${f}:${n}: loads awaited one after another; start them together with Promise.all (card 302).`);
}
// 8. The page frame draws first (card 303): what calls the business's tools (goal numbers, a connection's account
//    details, how agents think) streams in behind <Suspense>, so the title, tabs and fast cards don't wait for it.
const SUSPENDED = (inner: string) => new RegExp(`<Suspense(?: key=\\{[\\w.]+\\})? fallback=\\{<\\w+[^}]*\\}>${inner}`);
assert.ok(SUSPENDED("<Pane\\b").test(`<Suspense key={tab} fallback={<PaneSkel />}><Pane tab={tab} />`));
assert.ok(!SUSPENDED("<Pane\\b").test(`<section><Pane tab={tab} />`));
const conn = read("app/(room)/connections/page.tsx");
// the AI models row reads its services (connections at a glance slice 5), and so does each AI page's card
const aiPage = read("app/(room)/connections/ai/[kind]/page.tsx");
if (!/<Suspense fallback=\{[\s\S]{0,600}\}>\s*<AiRow \/>/.test(conn) || !SUSPENDED("<AiCard\\b").test(aiPage) || !existsSync("app/(room)/connections/ai/[kind]/loading.tsx")) problems.push("app/(room)/connections: the AI models row and each AI page's card call services; they should sit in <Suspense>, and the AI page needs a loading frame (card 303).");
// a connection's own page (connections at a glance slice 1): its sign-ins call their services, so they stream in behind a skeleton
const connOne = read("app/(room)/connections/[id]/page.tsx");
if (!SUSPENDED("<SignIns\\b").test(connOne) || !existsSync("app/(room)/connections/[id]/loading.tsx")) problems.push("app/(room)/connections/[id]/page.tsx: a connection's sign-ins call services; they should sit in <Suspense>, and the page needs a loading frame.");

// 9. Each page reads only what it shows (card 304): the floor is pieces (the crew and its runs, what waits on the owner,
//    which tools are set up, the time zone, the org switch), each read once per request. Only the pages that show all of
//    it (the frame, the Company page and its Ask page, whose Waiting on you is the bell's count, the Inbox, whose FYIs are the floor's alerts, an agent, a run's replay, Settings > Schedule) and the first-job action ask for the whole floor; the rest
//    name their pieces (getRoster, getCrewFloor, getTz, ...).
assert.ok(floorIsPieces(`export const getFloor = cache(async (): Promise<Floor> => {\n  const [a, b, c, d, e] = await Promise.all([getRoster(), getCounts(), getHealth(), getTz(), getOrgSwitch()]);\n  return x;\n});`));
assert.ok(!floorIsPieces(`export const getFloor = cache(async (): Promise<Floor> => {\n  const [a, b] = await Promise.all([getRoster(), db().from("x").select("y")]);\n  return x;\n});`));
if (!floorIsPieces(dataSrc)) problems.push("dashboard/data.ts: getFloor should be its pieces (getRoster, getCounts, getHealth, getTz, getOrgSwitch) in one round, reading nothing itself (card 304).");
const WHOLE_FLOOR = new Set(["app/(room)/layout.tsx", "app/(room)/inbox/page.tsx", "app/(room)/runs/[id]/page.tsx", "app/(room)/settings/schedule/page.tsx", "dashboard/actions.ts", "dashboard/data.ts"].map((x) => join(...x.split("/"))));
for (const f of ["app", "dashboard"].filter(existsSync).flatMap(walk).filter((x) => /\.tsx?$/.test(x) && !WHOLE_FLOOR.has(x))) {
  if (/\bgetFloor\(\)/.test(readFileSync(f, "utf8"))) problems.push(`${f}: reads the whole floor; ask for only the pieces this page shows (getRoster, getCrewFloor, getTz, getCounts, getHealth, getOrgSwitch; card 304).`);
}
if (!/prefetch=\{warm \? true : null\}/.test(read("dashboard/components/intentLink.tsx"))) problems.push("dashboard/components/intentLink.tsx: IntentLink should pre-load the full page once warm and only to the loading frame before (card 301).");

// 10. No timer renders the whole app (slice 1 of the click-speed fix): while a run is live the frame asks /live which runs are
//     live and renders again only when that set changes (or on a live run's own page). A render on every tick re-ran the
//     frame's 20+ queries every 4 s, threw away every pre-loaded page, and made any button click wait behind it.
export function timerRefreshes(src: string): number[] {
  return src.split("\n").flatMap((line, i) => (/\bsetInterval\(/.test(line) && /\brouter\.refresh\(\)/.test(line) ? [i + 1] : []));
}
assert.deepEqual(timerRefreshes(`const h = setInterval(() => router.refresh(), 4000); // refresh-ok: polls\nconst g = setInterval(tick, 4000);`), [1]);
assert.equal(liveKey(["b", "a", "b"]), "a,b");
assert.equal(shouldRefresh({ shown: "a", got: "a", lastAsked: null, watching: false }), false);
assert.equal(shouldRefresh({ shown: "a", got: "", lastAsked: null, watching: false }), true);
assert.equal(shouldRefresh({ shown: "a", got: "", lastAsked: "", watching: false }), false);
assert.equal(shouldRefresh({ shown: "a", got: "a", lastAsked: "a", watching: true, sig: "running:3", lastSig: null }), false, "a run's page only notes where the run is on the first tick");
assert.equal(shouldRefresh({ shown: "a", got: "a", lastAsked: "a", watching: true, sig: "running:3", lastSig: "running:3" }), false, "a run's page isn't drawn again when no step arrived");
assert.equal(shouldRefresh({ shown: "a", got: "a", lastAsked: "a", watching: true, sig: "running:4", lastSig: "running:3" }), true, "a run's page is drawn again when a step arrived");
assert.equal(shouldRefresh({ shown: "a", got: "", lastAsked: null, watching: false, pageWatches: true }), false, "a page with its own poll is left to it");
assert.equal(shouldRefresh({ shown: "a", got: "a", lastAsked: null, watching: false, always: true }), true, "setup's first job still draws every tick");
assert.equal(runSig("ok", 7), "ok:7");
assert.equal(refreshWait(10_000, 0), 0, "a render long after the last goes at once");
assert.equal(refreshWait(10_000, 8_000), REFRESH_GAP_MS - 2_000, "a render asked for moments after the last waits out the gap");
assert.ok(REFRESH_GAP_MS >= 3000 && REFRESH_GAP_MS <= 10_000, "the gap stays a few seconds");
assert.equal(runOfPath("/runs/982823c3-a066-461d-9a63-d770274d7c6d"), "982823c3-a066-461d-9a63-d770274d7c6d");
assert.equal(runOfPath("/runs"), null);
for (const f of ["app", "dashboard"].filter(existsSync).flatMap(walk)) {
  for (const n of timerRefreshes(readFileSync(f, "utf8"))) problems.push(`${f}:${n}: router.refresh() on a timer renders the whole app every tick. Poll a small route and refresh only when something changed (rule 10).`);
}
const lr = read("dashboard/components/client.tsx").match(/export function LiveRefresher\b[\s\S]*?\n\}/)?.[0] ?? "";
if (!/fetch\([^)]*"\/live"/.test(lr) || !/shouldRefresh\(/.test(lr)) problems.push("dashboard/components/client.tsx: LiveRefresher should ask /live and refresh only when the live runs change (rule 10).");
if (!existsSync("app/(room)/live/route.ts")) problems.push("app/(room)/live/route.ts is missing: LiveRefresher has nothing small to poll (rule 10).");

// 18. A running job doesn't slow the app (decided 2026-12-24). Polls ask small GET routes, never server actions: Next.js
//     runs a page's server actions one at a time, so a poll in that line held up the person's own taps. Every render a
//     poll asks for goes through the refresh gate (dashboard/refresh-gate.ts), at most one every REFRESH_GAP_MS, and a
//     page with its own poll is left to it, so two polls seeing one change cost one render.
const POLLERS: [string, RegExp, string][] = [
  ["dashboard/components/client.tsx", /export function LiveRefresher\b[\s\S]*?\n\}/, "/live"],
  ["dashboard/components/jobsClient.tsx", /export function JobPulse\b[\s\S]*?\n\}/, "/live/job"],
  ["dashboard/components/overview.tsx", /function useMovement\b[\s\S]*?\n\}/, "/live/map"],
];
for (const [f, re, route] of POLLERS) {
  const body = read(f).match(re)?.[0] ?? "";
  if (!body) { problems.push(`${f}: its poll is gone; update rule 18 in scripts/check-speed.ts.`); continue; }
  if (!body.includes(`"${route}`) && !body.includes(`\`${route}`)) problems.push(`${f}: the poll should ask the GET route ${route}, not a server action (rule 18).`);
  if (/router\.refresh\(\)/.test(body) && !/askRefresh\(\(\) => router\.refresh\(\)\)/.test(body)) problems.push(`${f}: a poll's render goes through askRefresh (dashboard/refresh-gate.ts), one per REFRESH_GAP_MS (rule 18).`);
}
for (const r of ["app/(room)/live/job/route.ts", "app/(room)/live/map/route.ts"]) {
  const src = existsSync(r) ? read(r) : "";
  if (!/export async function GET\b/.test(src) || !/memberFromCookie\(/.test(src)) problems.push(`${r}: the poll's GET route should exist and check the sign-in first (rule 18).`);
  if (/\.(insert|update|upsert|delete)\(/.test(src)) problems.push(`${r}: a poll only reads (rule 18).`);
}
if (!/pagePolling\(\)/.test(lr)) problems.push("dashboard/components/client.tsx: LiveRefresher should leave a page with its own poll to it (pagePolling, rule 18).");

// 11. A tap shows at once (slice 2 of the click-speed fix): an approval card fades the moment Approve or Reject is pressed
//     (ActionButton `dim`, RejectButton) and comes back if refused; the agent sheet's duty switch flips at once
//     (useOptimistic); a button says it is working after a confirm too; Run now answers once the run is logged
//     (withRun's onStart), not after the agent's memory and checks load.
const ab = read("dashboard/components/inbox.tsx");
const approves = [...ab.matchAll(/<ActionButton\b[^>]*action=\{approve\.bind/g)].map((m) => m[0]);
if (!approves.length || approves.some((a) => !/\bdim\b/.test(a))) problems.push("dashboard/components/inbox.tsx: every Approve button should fade its card at once (ActionButton dim) (rule 11).");
if (!/dimCard\(btn\.current[,)]/.test(read("dashboard/components/react.tsx"))) problems.push("dashboard/components/react.tsx: Reject should fade its card at once (dimCard) (rule 11).");
if (/busy && !confirm/.test(read("dashboard/components/client.tsx"))) problems.push("dashboard/components/client.tsx: ActionButton should say it is working after a confirm too (rule 11).");

// 12. The department page's queries stay few (slice 3 of the click-speed fix). The trust lines read in two rounds whatever
//     the number of agents (dashboard/trust.ts: specs in one query, every pair's standing at once through standingsOf),
//     a department asks only for its own agents, the roster's 1,000 runs leave out each run's memory record, and the
//     org chart is read once per request (orgChartOnce).
const tv = read("dashboard/trust.ts").match(/export async function trustView\b[\s\S]*?\n\}/)?.[0] ?? "";
if (!tv || /\bloadSpec\(|\bstandingOf\(|for \([^)]*\) \{[^}]*await /.test(tv) || !/standingsOf\(/.test(tv)) problems.push("dashboard/trust.ts: trustView should read specs in one query and every standing at once (standingsOf), never one query per agent or pair (rule 12).");
if (!/select\(ROSTER_RUN_COLS\)/.test(dataSrc) || /ROSTER_RUN_COLS = "[^"]*memory_json/.test(dataSrc)) problems.push("dashboard/data.ts: getRoster should read its runs with ROSTER_RUN_COLS, without memory_json (rule 12).");
if (/\bloadOrg\(\)\.catch/.test(dataSrc)) problems.push("dashboard/data.ts: read the org chart with orgChartOnce(), once per request (rule 12).");

// 13. Something shows at every click (slice 4 of the click-speed fix). The loading frame also sits under a department,
//     a run, an agent and Settings, so moving between two of the same kind shows it at once; a
//     department's pane and the new-agent sheet stream in behind <Suspense> (the sheet slides in as a skeleton); a sheet
//     closes and its page loads at the same moment, not 320 ms later; an agent's page reads in one round (agentPage);
//     the IntentLink just clicked pulses until its page shows (useLinkStatus).
//     Every page now has its own loading screen, drawn like the page: check:skeletons holds each one (dashboard/skeleton-rules.ts).
for (const d of ["runs/[id]", "settings", "jobs", "jobs/[id]"]) if (!existsSync(`app/(room)/${d}/loading.tsx`)) problems.push(`app/(room)/${d}/loading.tsx is missing: moving between these pages would show nothing until the server answers (rule 13; every page's own loading screen is checked by check:skeletons).`);
if (!/useLinkStatus\(\)/.test(read("dashboard/components/intentLink.tsx"))) problems.push("dashboard/components/intentLink.tsx: the link just clicked should show it is loading (useLinkStatus) (rule 13).");

// 14. Fewer, shorter cold starts and less to download (slice 5 of the click-speed fix). Every Control Room page has the
//     same maxDuration as the room layout, so Vercel keeps them in one warm function instead of several; core/mcp-rules.ts
//     (which some client components import for constants) hashes with core/sha256.ts, not node:crypto, whose browser
//     polyfills added about 150 KB to Connections and setup.
const roomMax = Number(read("app/(room)/layout.tsx").match(/export const maxDuration = (\d+)/)?.[1]);
if (!roomMax) problems.push("app/(room)/layout.tsx: set the Control Room's maxDuration (rule 14).");
for (const f of ["app"].filter(existsSync).flatMap(walk).filter((x) => x.startsWith(join("app", "(room)")))) {
  const m = readFileSync(f, "utf8").match(/export const maxDuration = (\d+)/);
  if (m && Number(m[1]) !== roomMax) problems.push(`${f}: maxDuration ${m[1]} differs from the room layout's ${roomMax}; one value keeps every page in one warm function (rule 14).`);
}
if (/from "node:crypto"|from "crypto"/.test(read("core/mcp-rules.ts"))) problems.push("core/mcp-rules.ts: client components import this file; hash with core/sha256.ts, not node:crypto (rule 14).");

// 15. (The Scoreboard card's one-round read left with the agents, jobs slice 2 part 3f.)

// 16. The learning loop (docs/learning.md, slice 1): a work run's evidence is read beside loadMemory in one round, never on a
//     page load; a report's run chip reads its run only when tapped; the Rate row keeps its own busy state (no refresh).
for (const f of [...["app", "dashboard"].filter(existsSync).flatMap(walk).filter((x) => /\.(ts|tsx)$/.test(x)), "core/desk.ts"].filter((x) => x !== "dashboard/actions.ts")) {
  if (/from "@\/core\/learning"/.test(readFileSync(f, "utf8"))) problems.push(`${f}: the evidence read (core/learning.ts) runs with a work run, never on a page load (rule 16).`);
}
{
  const rr = read("dashboard/components/rateRow.tsx");
  if (/router\.refresh\(/.test(rr)) problems.push("dashboard/components/rateRow.tsx: a rating revalidates on the server; no router.refresh() (rule 16).");
  if (!/useTransition\(\)/.test(rr) || !/setNow\(said\)/.test(rr)) problems.push("dashboard/components/rateRow.tsx: a rating should show at once and save in a transition (rule 16).");
  // Did it help (slice 3): never on the agent page's load (the Desk reads it with deskSince), at most 20 kept lessons, and the
  // Monday card's rows only under the Learned chip
  if (/lessonsFor\([^)]*effects/.test(read("core/desk.ts")) || /learning-effects/.test(read("core/desk.ts"))) problems.push("core/desk.ts, dashboard/agentPage.ts: Did it help is read when the Desk opens (deskSince), not on the page load (rule 16).");
  if (!/\.slice\(0, EFFECT\.max\)/.test(read("core/learning-effect-rules.ts"))) problems.push("core/learning-effect-rules.ts: Did it help weighs at most EFFECT.max kept lessons (rule 16).");
  const inboxPage = read("app/(room)/inbox/page.tsx");
  if (!/show === "learned" \? loadLearned\(f\)/.test(inboxPage) || !/show !== "learned"\)/.test(inboxPage)) problems.push("app/(room)/inbox/page.tsx: the Monday card is read only under the Learned chip, and the Inbox then skips what it doesn't draw (rule 16).");
}

if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
// 19. A render reads little (decided 2026-12-24). The frame reads its own small crew piece (getFrame: the last runs and the
//     agents' names), never the whole roster or floor, which read up to 1,000 runs and every agent's setup on every page and
//     every refresh. Every Draft agent's decided approvals are one query (decidedOf in core/trust.ts), not one per doer.
const frame = read("app/(room)/layout.tsx");
if (/\bgetFloor\(|\bgetRoster\(|\bgetCrewFloor\(/.test(frame) || !/\bgetFrame\(\)/.test(frame)) problems.push("app/(room)/layout.tsx: the frame reads getFrame (and getCounts, getHealth), never the whole floor or roster (rule 19).");
const fr = dataSrc.match(/export const getFrame = cache\(async \(\)[\s\S]*?\n\}\);/)?.[0] ?? "";
if (!fr || /\.select\("[^"]*spec/.test(fr) || !/LONG_LIVE_MS/.test(fr)) problems.push("dashboard/data.ts: getFrame reads only the runs of the last LONG_LIVE_MS and no agent's setup (rule 19).");
const so = read("core/trust.ts").match(/export async function standingsOf\b[\s\S]*?\n\}/)?.[0] ?? "";
if (!/await decidedOf\(/.test(so) || /db\(\)\.from\("approvals"\)/.test(so)) problems.push("core/trust.ts: standingsOf reads every Draft agent's decided approvals in one query through decidedOf (rule 19).");

console.log("check:speed ok");
