// New business under your own sign-in (business switcher slice 2, docs/tenancy.md): `npm run check:new-business`.
// Pure: no network, no database.
// 1. Rules: the name, the slug, the 30-day count and the limit.
// 2. Wiring: only an owner makes one; it goes through newOrg with the signer as its only owner, its own settings as the
//    new business (no plan or trial: OPERATOR is free, decided 2026-12-15), then a session for it and setup; nothing is copied from the
//    current business; the menu shows New business to owners only; /signup sends a signed-in person here.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { NEW_BUSINESS_ADDED_BY, NEW_BUSINESS_LIMITS, businessName, madeThisMonth, newBusinessBlock, slugFor } from "../core/new-business-rules";

// 1. rules
assert.deepEqual(businessName("  Northside   Ceramics "), { name: "Northside Ceramics" });
assert.ok("problem" in businessName(""), "a blank name is refused");
assert.ok("problem" in businessName("   "), "spaces alone are refused");
assert.ok("problem" in businessName("x".repeat(NEW_BUSINESS_LIMITS.nameMax + 1)), "a name over the limit is refused");
assert.deepEqual(businessName("x".repeat(NEW_BUSINESS_LIMITS.nameMax)), { name: "x".repeat(NEW_BUSINESS_LIMITS.nameMax) });
assert.equal(slugFor("Café Olé & Sons!", "a1b2c3"), "cafe-ole-sons-a1b2c3");
assert.equal(slugFor("!!", "a1b2c3"), "business-a1b2c3");
assert.match(slugFor("x".repeat(200)), /^[a-z0-9][a-z0-9-]{1,40}$/, "a slug core/install accepts");
assert.notEqual(slugFor("Same"), slugFor("Same"), "two businesses with one name never clash");

const NOW = Date.parse("2026-12-03T12:00:00Z"), DAY = 86_400_000;
const at = (days: number) => new Date(NOW - days * DAY).toISOString();
const rows = [
  { addedBy: NEW_BUSINESS_ADDED_BY, createdAt: at(1) },
  { addedBy: NEW_BUSINESS_ADDED_BY, createdAt: at(29) },
  { addedBy: NEW_BUSINESS_ADDED_BY, createdAt: at(31) },
  { addedBy: "org:new", createdAt: at(1) },
  { addedBy: "owner@example.com", createdAt: at(2) },
  { addedBy: NEW_BUSINESS_ADDED_BY, createdAt: null },
];
assert.equal(madeThisMonth(rows, NOW), 2, "only businesses made in the app, in the last 30 days");
assert.equal(NEW_BUSINESS_LIMITS.perPersonPerMonth, 3, "start value (decided 2026-12-03)");
assert.equal(newBusinessBlock(2), null);
assert.match(newBusinessBlock(3) ?? "", /3 businesses in the last 30 days/, "the 4th in 30 days is refused");

// 2. wiring
const read = (p: string) => readFileSync(p, "utf8");
const act = read("dashboard/businessActions.ts");
const fn = act.slice(act.indexOf("export async function createBusiness"));
const pos = (s: string) => { const i = fn.indexOf(s); assert.ok(i > 0, `createBusiness: ${s}`); return i; };
assert.ok(pos('await asRole("owner")') < pos("businessName(") && pos("businessName(") < pos("newBusinessBlock(madeThisMonth(await membershipsOf(me.email)"), "owner first, then the name, then the limit");
assert.ok(pos("newBusinessBlock(") < pos("await newOrg("), "the limit is checked before anything is made");
assert.match(fn, /newOrg\(\{ slug: slugFor\(name\), name, ownerEmail: me\.email, addedBy: NEW_BUSINESS_ADDED_BY \}\)/, "made through newOrg, the signer its only owner, counted by the limit");
assert.ok(!/packs|installPacks|copy|clone/i.test(fn), "nothing is copied from the business you're in");
assert.ok(pos("withOrg(orgId") < pos("saveSettings("), "its own settings, as the new business");
assert.ok(!/extensions|trial|plan\b/i.test(fn), "no plan or trial starts: OPERATOR is free");
assert.match(fn, /saveSettings\(\{ \.\.\.NO_SETTINGS, ownerEmail: me\.email \}\)/, "the brief goes to the signer, an owner of the new business");
assert.ok(pos("recordSignIn(row, userId)") < pos("newSessionToken(owner!.id, orgId)") && pos("newSessionToken(") < pos('redirect("/start")'), "tied to your sign-in, switched in, then setup");
assert.ok(!/router\.refresh/.test(act));
const install = read("core/install.ts");
assert.match(install, /added_by: p\.addedBy \?\? "org:new"/, "newOrg notes who made the owner row");

// the page and the menu
const page = read("app/new-business/page.tsx");
assert.ok(page.indexOf('if (!atLeast(me.role, "owner")) redirect("/")') > 0, "only owners see the page");
assert.ok(!/nb-plan|a month|trial/.test(page), "the page names no price");
assert.match(page, /<form action=\{createBusiness\}/);
const layout = read("app/(room)/layout.tsx");
assert.match(layout, /const canAddBiz = atLeast\(me\.role, "owner"\);/, "New business shows to owners only");
assert.match(layout, /\{canAddBiz && <><div className="biz-sep" \/><NewBusinessRow \/><\/>\}/);
assert.match(layout, /canAdd=\{canAddBiz\}/, "the phone drawer follows the same rule");
const signup = read("app/signup/page.tsx");
assert.ok(signup.indexOf("memberFromCookie(") < signup.indexOf('redirect("/new-business")'), "/signup sends someone already signed in to New business");

// the business menu's classes are its own: Settings > Businesses once reused .biz-row/.biz-name for its table, which turned
// the menu's rows into a five-column grid and cut every name to one letter (2026-12-17). Its table is .bl-*.
const css = read("app/globals.css").replace(/\/\*[\s\S]*?\*\//g, "");
for (const c of ["biz-row", "biz-name", "biz-t", "biz-mark", "biz-sep", "biz-new", "biz-btn"]) {
  const n = (css.match(new RegExp(`^\\.${c} \\{`, "gm")) ?? []).length;
  assert.equal(n, 1, `.${c} is styled once, by the business menu`);
}
for (const f of ["app/(room)/settings/businesses/page.tsx", "app/(room)/settings/businesses/[id]/page.tsx", "dashboard/components/removeBusinessForm.tsx"]) {
  assert.doesNotMatch(read(f), /className="[^"]*\bbiz-/, `${f} uses its own .bl-* classes, not the business menu's`);
}
// header drop-downs are solid: the header is its own layer, so a backdrop blur can't see the page behind it
assert.doesNotMatch(css.slice(css.indexOf(".hp-pop {"), css.indexOf(".hp-pop.narrow")), /backdrop-filter|transparent\)/, "the drop-down is solid, the page doesn't show through");

console.log("check:new-business ok");
