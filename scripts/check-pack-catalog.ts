// The community catalog (core/pack-catalog-rules.ts, core/pack-catalog.ts, docs/packs.md, packs slice 7). Run:
// npm run check:pack-catalog. Pure: no database, no network.
// A community pack is offered only when index.json lists it with a sha256 its file matches and it passes checkPack
// (the same checks as an upload); the index never chooses an address; a built-in pack or one the business uploaded
// wins over a community pack with its id; the catalog is read at most once an hour with no redirects and a size cap;
// adding one keeps a copy in the business's packs; and OPERATOR never writes to GitHub.
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { PACKS, packById } from "../core/packs";
import { OPERATOR_VERSION } from "../core/version";
import { CATALOG_CAPS, CATALOG_URL, catalogBase, catalogFile, catalogFileHref, checkEntry, communityHere, mergedWords, readIndex, sha256, type CommunityPack } from "../core/pack-catalog-rules";
import { matchCards, noMatchWords } from "../core/pack-market-view";
import { agentPage, commPage, marketCards, readFilter } from "../core/pack-market-rules";
import type { AgentPack, Pack } from "../core/pack-rules";

const read = (f: string) => readFileSync(f, "utf8");
let n = 0;
const ok = (v: unknown, msg: string) => { assert.ok(v, msg); n++; };
const eq = <T>(a: T, b: T, msg: string) => { assert.deepEqual(a, b, msg); n++; };
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const BUILT = PACKS.map((p) => p.id);
const store = packById("store-analytics", "department")!;
const analyst = PACKS.find((p) => p.kind === "agent") as AgentPack;
const as = <P extends Pack>(p: P, id: string, version = 1): P => ({ ...clone(p), id, version });
const file = (p: Pack) => JSON.stringify(p, null, 2);
const entry = (p: Pack, extra: Record<string, unknown> = {}) => ({ id: p.id, kind: p.kind, version: p.version, sha256: sha256(file(p)), ...extra });
const index = (...xs: unknown[]) => JSON.stringify({ packs: xs });

// ---- the address: https only, fixed paths
eq(catalogBase(undefined), CATALOG_URL, "the default is the community repo's main branch");
ok(CATALOG_URL.startsWith("https://raw.githubusercontent.com/Operator-A/packs/"), "read from Operator-A/packs");
eq(catalogBase("https://packs.example.org/x"), "https://packs.example.org/x/", "a self-hoster may point it elsewhere");
for (const bad of ["http://packs.example.org/", "https://u:p@packs.example.org/", "https://packs.example.org:8443/", "https://packs.example.org/?a=1", "file:///etc/", "nonsense"]) eq(catalogBase(bad), null, `${bad} turns the catalog off`);
eq(catalogBase(""), null, "empty turns it off");
eq(catalogFile("review-replies"), "packs/review-replies.json", "a file's path comes from its id alone");
eq(catalogFileHref("review-replies"), "https://github.com/Operator-A/packs/blob/main/packs/review-replies.json", "and so does its GitHub link");

// ---- index.json
{
  const a = as(analyst, "review-replies", 3), d = as(store, "inventory-watch");
  const r = readIndex(index(entry(a, { merged: "2026-11-20", pr: 12 }), entry(d)));
  eq(r.problems, [], "a good index reads clean");
  eq(r.entries.map((e) => [e.id, e.kind, e.version, e.merged, e.pr]), [["review-replies", "agent", 3, "2026-11-20", 12], ["inventory-watch", "department", 1, null, null]], "each line read");
  const bad = readIndex(index(
    { ...entry(a), id: "../etc" }, entry(a), entry(a), { ...entry(d), kind: "widget" }, { ...entry(d, { id: "v0" }), version: 0 },
    { ...entry(d, { id: "nohash" }), sha256: "abc" }, entry(d, { id: "elsewhere", file: "https://evil.example/x.json" }),
    entry(d, { id: "baddate", merged: "Nov 20" }), entry(d, { id: "badpr", pr: -1 }),
  ));
  eq(bad.entries.map((e) => e.id), ["review-replies"], "only the good line is kept");
  ok(bad.problems.some((p) => /Line 1: id/.test(p)), "an id that isn't a pack id is refused");
  ok(bad.problems.some((p) => /listed twice/.test(p)), "an id listed twice is refused");
  ok(bad.problems.some((p) => /kind is department or agent/.test(p)), "an unknown kind is refused");
  ok(bad.problems.some((p) => /version is a whole number/.test(p)), "version 0 is refused");
  ok(bad.problems.some((p) => /sha256 is 64/.test(p)), "a missing hash is refused");
  ok(bad.problems.some((p) => /elsewhere: its file is packs\/elsewhere\.json/.test(p)), "the index can't point a file anywhere else");
  ok(bad.problems.some((p) => /merged is a date/.test(p)) && bad.problems.some((p) => /pr is a pull request number/.test(p)), "merged and pr are checked");
  eq(readIndex("not json").problems, ["index.json isn’t JSON"], "not JSON");
  eq(readIndex("{}").problems, ["index.json needs a packs list"], "no list");
  ok(/at most 100 KB/.test(readIndex(`{"packs":[],"pad":"${"x".repeat(CATALOG_CAPS.indexBytes)}"}`).problems[0]), "an index over the cap is refused");
  const many = readIndex(index(...Array.from({ length: CATALOG_CAPS.entries + 5 }, (_, i) => entry(as(store, `p-${i}`)))));
  eq(many.entries.length, CATALOG_CAPS.entries, `at most ${CATALOG_CAPS.entries} packs are read`);
}

// ---- each file: its hash, the same checks as an upload, and what the index says
{
  const a = as(analyst, "review-replies", 3);
  const [e] = readIndex(index(entry(a, { merged: "2026-11-20", pr: 12 }))).entries;
  const c = checkEntry(e, file(a), OPERATOR_VERSION, BUILT);
  ok("ok" in c && c.ok.pack.id === "review-replies" && c.ok.merged === "2026-11-20" && c.ok.pr === 12, "a listed file that matches its hash and passes is offered");
  ok(/doesn’t match its sha256/.test(JSON.stringify(checkEntry(e, file({ ...a, about: "Changed after review." } as Pack), OPERATOR_VERSION, BUILT))), "a file changed after its hash was listed is left out");
  const linked = { ...clone(a), about: "Read more at https://example.com" } as Pack;
  const le = readIndex(index(entry(linked))).entries[0];
  ok(/link/i.test(JSON.stringify(checkEntry(le, file(linked), OPERATOR_VERSION, BUILT))), "a link in any text is refused, as for an upload");
  const shadow = as(store, "store-analytics");
  const se = readIndex(index(entry(shadow))).entries[0];
  ok("problems" in checkEntry(se, file(shadow), OPERATOR_VERSION, BUILT), "a community pack can't take a built-in pack's id");
  const v2 = readIndex(index({ ...entry(a), version: 4 })).entries[0];
  ok(/version 3, not 4/.test(JSON.stringify(checkEntry({ ...v2, sha256: sha256(file(a)) }, file(a), OPERATOR_VERSION, BUILT))), "the file must be the version the index says");
  const granted = { ...clone(a), spec: { ...(clone(a).spec ?? {}), tools: [...((a.spec as { tools?: string[] })?.tools ?? []), "shopify_refund"] } } as Pack;
  const ge = readIndex(index(entry(granted))).entries[0];
  ok("problems" in checkEntry(ge, file(granted), OPERATOR_VERSION, BUILT), "a pack that grants an action is refused");
  eq(mergedWords({ merged: "2026-11-20", pr: 12 }), "Nov 20, pull request #12", "where it came from, in words");
  eq([mergedWords({ merged: null, pr: 3 }), mergedWords({ merged: null, pr: null })], ["Pull request #3", null], "or what's known of it");
}

// ---- what a business sees: built in and its own uploads win; the newer of the catalog's and its kept copy
{
  const c = (p: Pack, pr: number | null = null): CommunityPack => ({ pack: p, merged: "2026-11-20", pr });
  const rr3 = as(analyst, "review-replies", 3), rr2 = as(analyst, "review-replies", 2), inv = as(store, "inventory-watch"), gone = as(store, "left-the-repo");
  const here = communityHere([c(rr3, 12), c(inv), c(as(store, "my-own"))], [rr2, gone], BUILT, ["my-own"]);
  eq(here.map((x) => [x.pack.id, x.pack.version, x.kept]), [["review-replies", 3, false], ["inventory-watch", 1, false], ["left-the-repo", 1, true]], "the catalog's newer version wins; a pack that left the repo stays from its copy; an own upload's id hides the community one");
  eq(communityHere([c(as(store, "store-analytics"))], [], BUILT, []), [], "never a built-in id");
  eq(communityHere([c(rr2)], [rr3], BUILT, [])[0].pack.version, 3, "a newer kept copy wins");
}

// ---- the Packs page: Community beside Built in and Yours
{
  const cost = () => ({ perRun: 0.01, month: 1, atMost: 2 });
  const comm = as(analyst, "review-replies", 3), own = as(store, "my-copy");
  const cards = marketCards({ depts: [own, store], agents: [analyst, comm], connected: new Set(), have: [], seats: [], cost, mine: new Map([[own.id, { source: "upload" as const, byMe: true, by: "a", at: "2026-11-28T00:00:00Z" }]]), community: new Set([comm.id, own.id]) });
  eq(cards.map((c) => [c.id, c.from, c.mine, c.community]), [["my-copy", "Uploaded by you", true, false], ["store-analytics", "Built in", false, false], [analyst.id, "Built in", false, false], ["review-replies", "Community", false, true]], "community cards say so; an own pack is never also community");
  ok(cards.find((c) => c.id === "review-replies")!.tags.some((t) => t.text === "Community" && t.tone === "acc"), "tagged Community");
  const f = { q: "", kind: "all" as const, tile: null, from: "community" as const };
  eq(matchCards(cards, f).map((c) => c.id), ["review-replies"], "From Community");
  eq(matchCards(cards, { ...f, from: "builtin" }).map((c) => c.id), ["store-analytics", analyst.id], "From Built in leaves community packs out");
  eq(matchCards(cards, { ...f, from: "yours" }).map((c) => c.id), ["my-copy"], "From Yours");
  eq(readFilter({ from: "community" }, []).from, "community", "From is read from the address");
  ok(/among community packs/.test(noMatchWords({ ...f, q: "zzz" }, null)), "nothing matches, in words");
}

// ---- a community pack's page
{
  const comm = as(analyst, "review-replies", 3);
  const page = agentPage(comm, { connected: new Set(), seats: [], deptName: (d) => d, head: () => null, cost: () => ({ perRun: 0.01, month: 1, atMost: 2 }), comm: { merged: "2026-11-20", pr: 12, kept: false } });
  ok(page.comm && page.comm.merged === "Nov 20, pull request #12" && page.comm.href.endsWith("/packs/review-replies.json") && page.own === null, "it says where it came from and links to its file");
  ok(page.comm!.told.length === 1 && page.comm!.told[0].job.length > 0, "every instruction in full");
  eq(commPage(comm, undefined), null, "nothing extra for any other pack");
}

// ---- the packs repo's check runs this same code on a checkout
{
  const dir = mkdtempSync(join(tmpdir(), "packs-"));
  mkdirSync(join(dir, "packs"));
  const a = as(analyst, "review-replies", 3);
  writeFileSync(join(dir, "packs/review-replies.json"), file(a));
  writeFileSync(join(dir, "index.json"), index(entry(a, { merged: "2026-11-20", pr: 12 })));
  const run = () => { try { return { code: 0, out: execFileSync("npx", ["--yes", "tsx", "--conditions=react-server", "scripts/check-community-packs.ts", dir], { encoding: "utf8", stdio: "pipe" }) }; } catch (e) { const x = e as { status: number; stderr: string; stdout: string }; return { code: x.status, out: `${x.stdout}${x.stderr}` }; } };
  const good = run();
  ok(good.code === 0 && /community packs ok \(1 pack/.test(good.out), "a good checkout passes");
  writeFileSync(join(dir, "packs/stray.json"), file(as(store, "stray")));
  const stray = run();
  ok(stray.code === 1 && /stray\.json isn’t in index\.json/.test(stray.out), "a file not in the index fails");
  writeFileSync(join(dir, "index.json"), index(entry(a, { merged: "2026-11-20", pr: 12 }), entry(as(store, "stray")), entry(as(store, "missing"))));
  const missing = run();
  ok(missing.code === 1 && /missing\.json, which isn’t there/.test(missing.out) && !/✕[^\n]*stray/.test(missing.out), "a listed file that isn't there fails");
}

// ---- the reader and where it's used
{
  const r = read("core/pack-catalog.ts");
  ok(/import "server-only"/.test(r), "the reader runs on the server only");
  ok(/redirect: "error"/.test(r) && /method: "GET"/.test(r) && /AbortSignal\.timeout\(/.test(r), "GET only, no redirects, a timeout");
  ok(/content-length/.test(r) && /> cap\) throw/.test(r), "a size cap on every file");
  ok(/kept\.ttl/.test(r) && /CATALOG_CAPS\.everyMs/.test(r) && /CATALOG_CAPS\.retryMs/.test(r), "at most once an hour, a few minutes after a failure");
  ok(/catalogBase\(process\.env\.PACK_CATALOG_URL\)/.test(r), "one address, which a self-hoster may change");
  ok(/checkEntry\(e, t, OPERATOR_VERSION, BUILT_IN\)/.test(r), "every pack checked again before it's offered");
  eq(CATALOG_CAPS.everyMs, 3_600_000, "hourly");
  const all = ["core/pack-catalog.ts", "core/pack-catalog-rules.ts", "dashboard/packMarket.ts", "core/org-packs.ts"].map(read).join("\n");
  ok(!/method: "(POST|PUT|PATCH|DELETE)"|api\.github\.com|GITHUB_TOKEN/.test(all), "OPERATOR never writes to GitHub");
  const org = read("core/org-packs.ts");
  ok(/export async function keepCommunityCopy[\s\S]*?if \(packById\(p\.id, p\.kind\)\) return;[\s\S]*?h\.source !== "community"[\s\S]*?checkPack\(p/.test(org), "a kept copy never replaces a built-in or an own upload, and is checked first");
  const inst = read("core/pack-install.ts");
  eq((inst.match(/await keepCommunityCopy\(/g) ?? []).length, 3, "adding a department, filling a seat, or taking a newer version keeps a copy");
  ok(/source in \('upload', 'export', 'community'\)/.test(read("supabase/migrations/20270117090000_org_packs_community.sql")), "org_packs keeps community copies");
  const mk = read("dashboard/packMarket.ts");
  ok(/export async function agentPacksHere/.test(mk) && /\.\.\.commP\.filter\(isAgent\)\]\.filter\(\(p\) => seatFits\(p, open\)\)/.test(mk) && /agentPacksHere\(\)/.test(read("app/(room)/dept/[id]/page.tsx")), "a seat can be filled from a community agent pack");
  const pg = read("app/(room)/packs/page.tsx") + read("dashboard/components/packMarket.tsx");
  ok(/down=\{data\.catalog === "down"\}/.test(pg) && /couldn’t be read from GitHub just now/.test(pg), "an unreachable catalog is one line; the rest still shows");
  const sheet = read("dashboard/components/exportPage.tsx");
  ok(/Share it with everyone on OPERATOR/.test(sheet) && /href=\{CATALOG_REPO\}/.test(sheet) && /Add file → Upload files/.test(sheet), "the Export page says how to share one by pull request");
  ok(/id="xpg-author"/.test(sheet), "the owner may name the author on export");
  ok(/rel="noopener noreferrer"/.test(read("app/(room)/packs/[id]/page.tsx")), "the GitHub link opens apart from OPERATOR");
}

console.log(`check:pack-catalog ok (${n} checks)`);
