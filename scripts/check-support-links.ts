// Support links (decided 2026-12-15): OPERATOR is free, so the only ask is a GitHub star and a tip, as plain
// links out from one file, shown in the sidebar under Settings, on Settings > General and in the README. Pure: no database, no network.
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

// the sidebar shows them under Settings, from the same file, icons only when folded
const layout = readFileSync("app/(room)/layout.tsx", "utf8");
assert.match(layout, /from "@\/core\/support-links"/, "the sidebar reads the links from core/support-links.ts");
assert.ok(layout.indexOf('className="side-support"') > layout.indexOf('label="Settings"'), "the links sit under Settings");
assert.match(layout, /side-support[\s\S]*target="_blank" rel="noopener noreferrer"[\s\S]*className="side-t"/, "new tab, no opener, label hides when folded");
assert.doesNotMatch(layout, /buymeacoffee\.com|github\.com\/Operator-A/, "no link written out in the layout");
const icons = readFileSync("dashboard/components/Icon.tsx", "utf8");
for (const l of SUPPORT_LINKS) assert.match(icons, new RegExp(`\\b${l.icon}: `), `Icon has ${l.icon}`);

// the README shows the same two links
const readme = readFileSync("README.md", "utf8");
for (const l of SUPPORT_LINKS) assert.ok(readme.includes(`(${l.href})`), `README links ${l.href}`);

// nothing else in the app writes the tip link out (one place to change it)
assert.equal(readFileSync("core/support-links.ts", "utf8").split("buymeacoffee.com/").length - 1, 1);

console.log("check:support-links ok");
