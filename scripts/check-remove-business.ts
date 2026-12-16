// Removing a business (docs/tenancy.md "Removing a business", decided 2026-12-16).
// Run: npm run check:remove-business. No database, no network: the pure rules plus static checks on the wiring.
//  1. Only an owner of the admin business removes one; never the admin business; only with its exact name typed.
//  2. The migration finds tables from the catalog (no hand list to fall behind), runs only on the service role,
//     and refuses while files are still stored; it doesn't touch storage.objects with SQL.
//  3. Only core/db.ts calls the two database functions; only core/remove-business.ts calls those helpers, and it
//     checks the rules before anything, removes files before rows, and writes the audit line.
//  4. Every storage bucket a migration makes is listed below with how its files are found, so a new bucket fails
//     here until someone checks business_files() finds its files.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileBatches, nameMatches, removeBlock, removedSummary, seesBusinesses } from "../core/remove-business-rules";

const ADMIN = "bb20ddbf-0000-4000-8000-000000000001";
const OTHER = "2bf40f6d-0000-4000-8000-000000000002";
const owner = { orgId: ADMIN, role: "owner" };

// ---- 1. the rules
assert.equal(removeBlock({ me: owner, adminId: ADMIN, target: { id: OTHER, name: "Harbor Candles" }, typed: "Harbor Candles" }), null, "an admin owner with the exact name");
assert.equal(removeBlock({ me: owner, adminId: ADMIN, target: { id: OTHER, name: "Harbor Candles" }, typed: "  Harbor Candles " }), null, "spaces at the ends don't count");
assert.match(removeBlock({ me: owner, adminId: null, target: { id: OTHER, name: "Harbor Candles" }, typed: "Harbor Candles" })!, /admin business/, "no admin business set: no removing");
assert.match(removeBlock({ me: { orgId: OTHER, role: "owner" }, adminId: ADMIN, target: { id: ADMIN, name: "Ops" }, typed: "Ops" })!, /Only owners of the admin business/, "an owner of another business can't");
assert.match(removeBlock({ me: { orgId: ADMIN, role: "approver" }, adminId: ADMIN, target: { id: OTHER, name: "Harbor Candles" }, typed: "Harbor Candles" })!, /Only owners/, "an approver of the admin business can't");
assert.match(removeBlock({ me: owner, adminId: ADMIN, target: { id: ADMIN, name: "Ops" }, typed: "Ops" })!, /admin business can't be removed/, "never the admin business");
assert.match(removeBlock({ me: owner, adminId: ADMIN, target: null, typed: "x" })!, /doesn't exist/);
assert.match(removeBlock({ me: owner, adminId: ADMIN, target: { id: "not-an-id", name: "x" }, typed: "x" })!, /doesn't exist/);
for (const typed of ["harbor candles", "Harbor", "Harbor Candles!", "", null, undefined, 42, ["Harbor Candles"]])
  assert.match(removeBlock({ me: owner, adminId: ADMIN, target: { id: OTHER, name: "Harbor Candles" }, typed })!, /exactly/, `typed ${JSON.stringify(typed)}`);
assert.equal(nameMatches("", ""), false, "an empty name never matches");
assert.equal(nameMatches("   ", "  "), false);

// who sees Settings > Businesses
assert.equal(seesBusinesses(owner, ADMIN), true);
assert.equal(seesBusinesses({ orgId: ADMIN, role: "approver" }, ADMIN), false, "approvers don't");
assert.equal(seesBusinesses({ orgId: OTHER, role: "owner" }, ADMIN), false, "owners of other businesses don't");
assert.equal(seesBusinesses(owner, null), false, "no admin business set: nobody");
assert.equal(seesBusinesses(null, ADMIN), false);

// files in batches per bucket, no repeats
const batches = fileBatches([
  ...Array.from({ length: 205 }, (_, i) => ({ bucket: "job-files", name: `${OTHER}/r/${i}.png` })),
  { bucket: "desk", name: `${OTHER}/a/1.md` }, { bucket: "desk", name: `${OTHER}/a/1.md` }, { bucket: "", name: "x" }, { bucket: "desk", name: "" },
]);
assert.deepEqual(batches.map((b) => [b.bucket, b.names.length]), [["desk", 1], ["job-files", 100], ["job-files", 100], ["job-files", 5]]);

// the summary is worked out in code
assert.deepEqual(removedSummary([{ tbl: "members", n: 2 }, { tbl: "job_maps", n: 3 }, { tbl: "agent_runs", n: 40 }, { tbl: "mcp_connections", n: 4 }, { tbl: "audit_log", n: 11 }, { tbl: "x", n: Number.NaN }], 7),
  { people: 2, jobs: 3, runs: 40, connections: 4, files: 7, rows: 60 });
assert.deepEqual(removedSummary([], 0), { people: 0, jobs: 0, runs: 0, connections: 0, files: 0, rows: 0 });

// ---- 2. the migration
const MIG = "supabase/migrations/20270313090000_remove_business.sql";
const sql = readFileSync(MIG, "utf8").replace(/--[^\n]*/g, "");
for (const fn of ["business_files(uuid)", "remove_business(uuid, text)"]) {
  assert.ok(sql.includes(`revoke all on function ${fn} from public;`), `${fn}: revoked from public`);
  assert.ok(sql.includes(`revoke all on function ${fn} from anon, authenticated;`), `${fn}: revoked from people's tokens`);
  assert.ok(sql.includes(`grant execute on function ${fn} to service_role;`), `${fn}: service role only`);
}
const remove = sql.slice(sql.indexOf("create or replace function remove_business"));
assert.match(remove, /information_schema\.columns[\s\S]*column_name = 'org_id'/, "tables come from the catalog");
assert.ok(!/delete from (agents|members|jobs|audit_log|policies)\b/.test(remove), "no hand-written table list");
assert.match(remove, /is distinct from p_name[\s\S]*raise exception/, "the name must match in the database too");
assert.match(remove, /exists \(select 1 from business_files\(p_org\)\)[\s\S]*raise exception/, "files must be gone first");
assert.match(remove, /used_org_id = null where used_org_id = p_org/, "another business's sign-up code loses only the link");
assert.match(remove, /delete from orgs where id = p_org/);
assert.ok(remove.indexOf("delete from orgs") > remove.indexOf("exit when clean"), "the orgs row goes last");
assert.ok(!/delete\s+from\s+storage\./i.test(sql), "no SQL deletes from storage");

// the list functions: counts and named fields only, service role only
const MIG2 = "supabase/migrations/20270314090000_admin_businesses.sql";
const sql2 = readFileSync(MIG2, "utf8").replace(/--[^\n]*/g, "");
for (const fn of ["admin_businesses(text)", "business_size(uuid)"]) {
  assert.ok(sql2.includes(`revoke all on function ${fn} from anon, authenticated;`) && sql2.includes(`grant execute on function ${fn} to service_role;`), `${fn}: service role only`);
}
assert.match(sql2, /returns table \(id uuid, name text, created_at timestamptz, people bigint, last_active timestamptz, owner_email text, mine boolean\)/, "the list returns only these fields");
assert.ok(!/\b(insert|update|delete)\b/i.test(sql2), "the list functions change nothing");
assert.match(sql2, /business_size[\s\S]*information_schema\.columns[\s\S]*select count\(\*\)/, "sizes are counts from the catalog");

// ---- 3. who calls what
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => {
  const p = join(d, f);
  if (["node_modules", ".next", ".git"].includes(f)) return [];
  return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx|mjs)$/.test(f) ? [p] : [];
});
const files = ["app", "core", "dashboard", "integrations", "scripts", "ee"].flatMap((d) => { try { return walk(d); } catch { return []; } });
const callers = (re: RegExp) => files.filter((f) => re.test(readFileSync(f, "utf8"))).filter((f) => f !== "scripts/check-remove-business.ts").sort();
assert.deepEqual(callers(/rpc\(\s*"(remove_business|business_files|admin_businesses|business_size)"/), ["core/db.ts"], "only core/db.ts calls the functions");
for (const fn of ["removeBusinessRows", "businessFiles", "removeStoredFiles", "orgRowName", "adminBusinesses", "businessSize"])
  assert.deepEqual(callers(new RegExp(`\\b${fn}\\s*\\(`)), ["core/db.ts", "core/remove-business.ts"], `only core/remove-business.ts calls ${fn}`);
const core = readFileSync("core/remove-business.ts", "utf8");
assert.match(core, /^import "server-only";/, "server only");
const at = (s: string) => { const i = core.indexOf(s); assert.ok(i > 0, `core/remove-business.ts has ${s}`); return i; };
assert.ok(at("removeBlock({") < at("await businessFiles(") && at("await businessFiles(") < at("await removeStoredFiles(") && at("await removeStoredFiles(") < at("await removeBusinessRows("), "rules, then files, then rows");
assert.ok(at("await removeBusinessRows(") < at('audit(me, "remove_business"'), "the audit line after it worked");
for (const m of core.matchAll(/audit\(me, "([^"]+)"/g)) assert.match(m[1], /^[a-z][a-z0-9_]{1,40}$/, `audit action ${m[1]} fits audit_log's check`);
assert.match(core, /orgRowName\(target\)/, "the name is read from the business's own row");
assert.match(core, /adminOrgId\(\)/, "the admin business comes from the deployment setting");

// the screens: the list and the confirm page check who you are; the action checks the role first and lands on the list
for (const fn of ["listBusinesses", "businessPreview"]) assert.ok(callers(new RegExp(`\\b${fn}\\s*\\(`)).every((f) => f.startsWith("core/remove-business.ts") || f.startsWith("app/(room)/settings/businesses/")), `${fn} is only for the Businesses pages`);
assert.match(core, /export async function listBusinesses[\s\S]*?if \(!seesBusinesses\(me, adminId\)\) return null;/, "the list is null for anyone else");
assert.match(core, /export async function businessPreview[\s\S]*?await listBusinesses\(me\)/, "the confirm page goes through the same check");
const act = readFileSync("dashboard/businessAdminActions.ts", "utf8");
assert.match(act, /^"use server";/);
assert.ok(act.indexOf('asRole("owner")') > 0 && act.indexOf('asRole("owner")') < act.indexOf("removeBusiness(me"), "the role first");
assert.match(act, /form\.get\("typed"\)/, "the typed name goes to the server check");
assert.ok(!/router\.refresh/.test(act + readFileSync("dashboard/components/removeBusinessForm.tsx", "utf8")), "no refresh after the action");
const confirm = readFileSync("app/(room)/settings/businesses/[id]/page.tsx", "utf8");
assert.match(confirm, /if \(!found \|\| found\.line\.admin\) notFound\(\);/, "no confirm page for the admin business or anyone else");
assert.match(readFileSync("dashboard/components/removeBusinessForm.tsx", "utf8"), /disabled=\{!ready \|\| pending\}/, "Remove stays off until the name matches");

// ---- 4. every bucket is accounted for
const KNOWN: Record<string, string> = {
  receipts: "expense_docs.receipt_path",
  "chain-images": "chain_images.path",
  desk: "<org id>/ prefix (desk files, browser shots) and desk_files.path",
  "job-files": "<org id>/ prefix and job_files.path, job_desk_files.path",
};
const buckets = new Set<string>();
for (const f of readdirSync("supabase/migrations")) {
  const text = readFileSync(join("supabase/migrations", f), "utf8");
  for (const m of text.matchAll(/insert into storage\.buckets\s*\([^)]*\)\s*values\s*\('([^']+)'/gi)) buckets.add(m[1]);
}
assert.ok(buckets.size >= 4, "found the buckets");
for (const b of buckets) assert.ok(KNOWN[b], `bucket "${b}" is new: make sure business_files() finds its files (an <org id>/ prefix or a path column), then list it here`);

console.log("check:remove-business ok");
