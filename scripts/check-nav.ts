// The menu (simpler menu, decided 2026-12-22, docs/control-room.md): `npm run check:nav`.
// Feed is home and Jobs is the map, each its own page; Team left the menu, its teammates listed on Jobs and each one's page
// under /jobs/teammates; Skills left the app (slice 2); old addresses (?view=map|feed|list, /team, /team/<id>, /skills/...)
// still land, and the redirects say when they go.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { HOME_VIEWS, NAV_TOP } from "../dashboard/nav-rules";

const read = (p: string) => readFileSync(p, "utf8");

// the menu's order: Feed first (home), then Jobs, the Inbox and the Handbook
const labels = NAV_TOP.map((n) => n.label);
assert.deepEqual(labels.slice(0, 4), ["Feed", "Jobs", "Inbox", "Handbook"], "Feed, Jobs, Inbox, Handbook, in that order");
assert.ok(!labels.includes("Team") && !labels.includes("Overview") && !labels.includes("Skills"), "Team, Overview and Skills left the menu");
const feed = NAV_TOP[0], jobs = NAV_TOP[1];
assert.equal(feed.href, "/"); assert.deepEqual(feed.match, ["/"], "Feed lights only on Home, not on a job");
assert.equal(jobs.href, "/jobs"); assert.ok(jobs.match.includes("/jobs/*"), "a job, New job and a teammate light Jobs");
assert.ok(new Set(NAV_TOP.map((n) => n.href)).size === NAV_TOP.length, "no two items go to the same place");

// old Home addresses
assert.equal(HOME_VIEWS.map, "/jobs", "?view=map opens Jobs");
assert.equal(HOME_VIEWS.feed, "/"); assert.equal(HOME_VIEWS.list, "/");
assert.equal(HOME_VIEWS[""], undefined, "plain Home doesn't redirect to itself");

// the frame reads the menu from the rules, and the Inbox keeps its red count
const layout = read("app/(room)/layout.tsx");
assert.match(layout, /NAV_TOP\.map\(\(it\) => \(it\.href === INBOX_HREF \? \{ \.\.\.it, count: waiting \? String\(waiting\) : undefined, red: true \} : it\)\)/);
assert.ok(!/label: "(Team|Overview)"/.test(layout), "no Team or Overview left in the frame");

// Team's pages: gone from the menu, teammates under Jobs, old links redirect until 2027-01-21
assert.ok(!existsSync("app/(room)/team"), "the Team page is gone");
assert.ok(existsSync("app/(room)/jobs/teammates/[id]/page.tsx") && existsSync("app/(room)/jobs/teammates/[id]/loading.tsx"), "a teammate's page sits under Jobs");
const cfg = read("next.config.ts");
assert.match(cfg, /\{ source: "\/team", destination: "\/jobs", permanent: false \}/);
assert.match(cfg, /\{ source: "\/team\/:id", destination: "\/jobs\/teammates\/:id", permanent: false \}/);
if (Date.now() > Date.parse("2027-01-21")) console.warn("check:nav: the /team redirects in next.config.ts are past 2027-01-21: remove them");
assert.match(read("app/(room)/jobs/page.tsx"), /<TeammateList|mates=\{mates\}/, "Jobs lists the teammates");
assert.match(read("dashboard/components/jobs.tsx"), /view === "map" && mates && <TeammateList mates=\{mates\} \/>/, "under the map only");

// Skills: its pages, code and built-in files are gone; old links land on Jobs until 2027-01-21
for (const gone of ["app/(room)/skills", "core/skills.ts", "core/skill-rules.ts", "core/skill-tool.ts", "core/skills-catalog.ts", "core/skill-catalog-rules.ts", "dashboard/skills.ts", "dashboard/skillActions.ts", "dashboard/components/skills.tsx", "skills", "docs/skills.md"])
  assert.ok(!existsSync(gone), `${gone} is gone`);
assert.match(cfg, /\{ source: "\/skills", destination: "\/jobs", permanent: false \}/);
assert.match(cfg, /\{ source: "\/skills\/:path\*", destination: "\/jobs", permanent: false \}/);
assert.doesNotMatch(read("package.json"), /check:skills/);

// nothing in the app still links to the old places
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(f) ? [p] : []; });
for (const p of [...walk("app"), ...walk("dashboard"), ...walk("core")]) {
  const s = read(p);
  assert.ok(!/["'`]\/team(\/|["'`])/.test(s), `${p} still links to /team`);
  assert.ok(!/\/\?view=(feed|map|list)/.test(s), `${p} still links to an old Home view`);
  assert.ok(!/["'`]\/skills(\/|["'`?#])/.test(s), `${p} still links to /skills`);
  assert.ok(!/@\/core\/skill|skill_read|skill_suggestions|agent_skills/.test(s) || p.endsWith("tenancy.ts"), `${p} still uses skills`);
}
console.log("check:nav ok");
