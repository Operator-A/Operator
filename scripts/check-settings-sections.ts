// Settings in sections (docs/settings.md): `npm run check:settings-sections`. Pure: reads files.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { BRAIN_SECTION, BUSINESSES_SECTION, CORE_SECTIONS, LAST_SECTIONS, OLD_ANCHORS, sectionHref, sectionMenu } from "../dashboard/settings-sections";

const ROOT = "app/(room)/settings";
const read = (p: string) => readFileSync(p, "utf8");
const pageOf = (slug: string) => join(ROOT, slug, "page.tsx");

// every section has its page, and every folder is a section
const core = [...CORE_SECTIONS, BRAIN_SECTION, BUSINESSES_SECTION, ...LAST_SECTIONS];
for (const s of core) assert.ok(existsSync(pageOf(s.slug)), `${sectionHref(s.slug)} has a page`);
const folders = readdirSync(ROOT).filter((f) => statSync(join(ROOT, f)).isDirectory());
for (const f of folders) assert.ok(core.some((s) => s.slug === f), `${ROOT}/${f} is a listed section`);
assert.ok(existsSync(join(ROOT, "layout.tsx")), "the section menu lives in the settings layout");
assert.match(read(join(ROOT, "layout.tsx")), /<SettingsNav sections=\{menu\} \/>/);

// the menu: core first, Shared brain only where many businesses are hosted (core/admin-org.ts), the audit log last
assert.deepEqual(sectionMenu(false).map((s) => s.slug), ["", "business", "people", "channels", "apps", "limits", "system", "audit"], "one business: no Shared brain");
assert.deepEqual(sectionMenu(true).map((s) => s.slug), ["", "business", "people", "channels", "apps", "limits", "system", "brain", "audit"], "many businesses: Shared brain before the audit log");
assert.deepEqual(sectionMenu(true, true).map((s) => s.slug), ["", "business", "people", "channels", "apps", "limits", "system", "brain", "businesses", "audit"], "the admin business's owners: Businesses before the audit log");
assert.deepEqual(sectionMenu(false, true).map((s) => s.slug), sectionMenu(false).map((s) => s.slug), "one business: no Businesses either");
assert.match(read(join(ROOT, "layout.tsx")), /sectionMenu\(hostsManyBusinesses\(\), seesBusinesses\(me, adminOrgId\(\)\)\)/, "the menu asks the deployment and who you are");
assert.match(read(pageOf("businesses")), /if \(rows === null\) notFound\(\);/, "Businesses is not found for anyone but the admin business's owners");
assert.match(read(pageOf("brain")), /if \(!hostsManyBusinesses\(\)\) notFound\(\);/, "Shared brain is not found on a deployment for one business");
for (const to of Object.values(OLD_ANCHORS)) assert.equal(to, BRAIN_SECTION.slug, `old anchor target ${to} is Shared brain`);

// each section loads only its own data
const imports = (slug: string) => [...read(pageOf(slug)).matchAll(/from "([^"]+)"/g)].map((m) => m[1]);
const general = imports("");
for (const heavy of ["@/core/audit", "@/core/members", "@/dashboard/guardrails", "@/core/goals"]) assert.ok(!general.includes(heavy), `General doesn't load ${heavy}`);
assert.ok(!imports("audit").includes("@/dashboard/guardrails"), "the audit log doesn't load caps");
assert.ok(!imports("people").includes("@/core/audit"), "People doesn't load the audit log");
assert.match(read(pageOf("limits")), /capLines\(\)/, "caps live on Limits");
assert.match(read(pageOf("system")), /BEHIND_THE_SCENES/, "the database and vault live on System (connections at a glance slice 5)");
assert.match(read(pageOf("audit")), /FIRST = 25/, "the audit log starts with 25 lines");

// no link or redirect to the old anchors, and actions refresh the whole settings layout
const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(f) ? [p] : []; });
const code = ["app", "dashboard", "core"].flatMap(walk);
for (const p of code) {
  const src = read(p);
  assert.doesNotMatch(src, /\/settings\?[^"`'\s]*#/, `${p} links to an old /settings anchor`);
  assert.doesNotMatch(src, /\/settings#/, `${p} links to an old /settings anchor`);
  assert.doesNotMatch(src, /revalidatePath\("\/settings"\)/, `${p} revalidates only /settings, not its sections`);
}

// every dropdown is the shared Select now (check:dropdowns)

// the playbook editor saves before it publishes
const card = read("dashboard/components/playbookCard.tsx");
assert.match(card, /name="then" value=\{published \? "unpublish" : "publish"\}/, "Publish sends then=publish with the edits");
assert.match(card, /formAction=\{playbookRemove\} formNoValidate/, "Delete needs no filled fields");

console.log("check:settings-sections ok");
