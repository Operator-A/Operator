// Support links (decided 2026-12-15): OPERATOR is free, so the only ask is a GitHub star and a tip, as plain
// links out from one file, shown on Settings > General and in the README. Pure: no database, no network.
// Run: npm run check:support-links
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SUPPORT_LINKS, SUPPORT_LINE } from "../core/support-links";

// exactly the two links, https, on the two hosts named
assert.deepEqual(SUPPORT_LINKS.map((l) => l.key), ["star", "tip"]);
const hosts = { star: "github.com", tip: "buymeacoffee.com" } as const;
for (const l of SUPPORT_LINKS) {
  const u = new URL(l.href);
  assert.equal(u.protocol, "https:", `${l.key} is https`);
  assert.equal(u.hostname, hosts[l.key], `${l.key} goes to ${hosts[l.key]}`);
  assert.equal(u.search, "", `${l.key} carries nothing about the business or person`);
  assert.ok(l.label.length > 0 && l.label.length <= 24, `${l.key} label is short`);
}
assert.equal(new URL(SUPPORT_LINKS[0].href).pathname, "/Operator-A/Operator", "the star goes to the public repo");
assert.ok(SUPPORT_LINE.length <= 120 && !/https?:/.test(SUPPORT_LINE), "one short line, no links in it");

// Settings > General shows them from the one file, opens them in a new tab without an opener
const general = readFileSync("app/(room)/settings/page.tsx", "utf8");
assert.match(general, /from "@\/core\/support-links"/, "General reads the links from core/support-links.ts");
assert.match(general, /id="support"/, "General has the #support group");
assert.match(general, /target="_blank" rel="noopener noreferrer"/, "links open in a new tab with no opener");
assert.doesNotMatch(general, /buymeacoffee\.com|github\.com\/Operator-A/, "no link written out on the page itself");

// the README shows the same two links
const readme = readFileSync("README.md", "utf8");
for (const l of SUPPORT_LINKS) assert.ok(readme.includes(`(${l.href})`), `README links ${l.href}`);

// nothing else in the app writes the tip link out (one place to change it)
assert.equal(readFileSync("core/support-links.ts", "utf8").split("buymeacoffee.com/").length - 1, 1);

console.log("check:support-links ok");
