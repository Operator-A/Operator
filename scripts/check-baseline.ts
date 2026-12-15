// The clean starting migration (card 127): `npm run check:baseline`. Pure: reads files, no database.
// supabase/baseline/operator_baseline.sql is what a fresh install starts from (scripts/baseline.mjs
// makes it from a schema-only dump). It must hold every tenant table with org_id, row level security
// and the org_rows policy, and no rows but the receipts bucket and an empty home org. Since the
// public repo became the only repo (card 136), the starting migrations never change: a later migration
// adds a table, held to the same rules (org_id, row level security, org_rows).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { HOME_ORG_ID, ORGS_TABLE, TENANT_TABLES } from "../core/tenancy";
import { JOB_KINDS } from "../core/job-rules";
import { MCP_EVENTS } from "../core/mcp-rules";
import { BASELINE, EE_TABLES, isEeTable, laterMigrations } from "./lib/schema";
import { brandWords } from "./lib/brand.mjs";

const sql = readFileSync(BASELINE, "utf8");
// tables made by a migration after the starting two (card 151 on): held to the same rules below
const later = laterMigrations();
const laterMade = later.flatMap(({ file, sql: s }) => [...s.replace(/--.*$/gm, "").matchAll(/^create table ([a-z_]+) \(([\s\S]*?)\n\);/gm)].map((m) => ({ file, sql: s, name: m[1], body: m[2] })));
// a later rename (handbook slice 1) keeps the table under its new name: both names count as made later
const renames = later.flatMap(({ sql: s }) => [...s.matchAll(/^alter table ([a-z_]+) rename to ([a-z_]+);/gm)].map((m) => ({ from: m[1], to: m[2] })));
const renamedAway = new Set(renames.map((r) => r.from));
// a later migration may drop a table only when an earlier later migration made it (jobs slice 2 removed projects and
// hand-offs, decided 2026-12-12); the starting tables are never dropped
const droppedLater = later.flatMap(({ file, sql: s }) => [...s.replace(/--.*$/gm, "").matchAll(/^drop table (?:if exists )?([a-z_]+);/gm)].map((m) => ({ file, name: m[1] })));
// an ee_ table may also be dropped when ee_tables.sql made it (decided 2026-12-15: the plan's table went with billing)
const eeFileMade = new Set([...readFileSync(EE_TABLES, "utf8").matchAll(/^create table ([a-z_]+) \(/gm)].map((m) => m[1]));
for (const d of droppedLater) {
  const made = laterMade.find((t) => t.name === d.name);
  assert.ok((made && made.file < d.file) || (isEeTable(d.name) && eeFileMade.has(d.name)), `${d.file}: drops ${d.name}, which no earlier later migration made`);
  assert.ok(!(TENANT_TABLES as readonly string[]).includes(d.name), `${d.name} is dropped, so it leaves TENANT_TABLES`);
}
const gone = new Set(droppedLater.map((d) => d.name));
const laterNames = new Set([...laterMade.map((t) => t.name), ...renames.map((r) => r.to)]);
// ee_* tables are the paid layer's: the baseline has core's, ee_tables.sql the ones from before card
// 151, and a later migration the rest (card 128 slice 4's credit ledger), held to the same rules
const eeOnly = TENANT_TABLES.filter((t) => isEeTable(t) && !laterNames.has(t));
const coreTables = TENANT_TABLES.filter((t) => !isEeTable(t) && !laterNames.has(t));
const tables = [...sql.matchAll(/^CREATE TABLE public\.([a-z_]+) \(([\s\S]*?)\n\);/gm)].map((m) => ({ name: m[1], body: m[2] }));
const names = tables.map((t) => t.name).sort();
assert.deepEqual(names, [...coreTables, ORGS_TABLE].sort(), "the baseline has exactly core's tenant tables and orgs: run scripts/baseline.mjs again after a migration adds or drops a table");

for (const t of tables) {
  assert.match(sql, new RegExp(`^ALTER TABLE public\\.${t.name} ENABLE ROW LEVEL SECURITY;`, "m"), `${t.name}: row level security`);
  if (t.name === ORGS_TABLE) continue;
  assert.match(t.body, /^\s+org_id uuid NOT NULL,?$/m, `${t.name}: org_id uuid not null`);
  assert.match(sql, new RegExp(`^CREATE POLICY org_rows ON public\\.${t.name} TO authenticated USING \\(\\(org_id = \\( SELECT public\\.jwt_org_id\\(\\)`, "m"), `${t.name}: the org_rows policy`);
  assert.match(sql, new RegExp(`^ALTER TABLE ONLY public\\.${t.name}\\n\\s+ADD CONSTRAINT \\w+ FOREIGN KEY \\(org_id\\) REFERENCES public\\.orgs\\(id\\)`, "m"), `${t.name}: org_id references orgs`);
}
assert.match(sql, /^CREATE POLICY org_self ON public\.orgs /m, "orgs: each org reads only its own row");

const inserts = [...sql.matchAll(/^INSERT INTO ([a-z_.]+)/gm)].map((m) => m[1]);
assert.deepEqual(inserts, ["storage.buckets", "public.orgs"], "no rows but the receipts bucket and the home org");
assert.ok(sql.includes(`VALUES ('${HOME_ORG_ID}', 'home', 'My business')`), "the home org starts empty and unnamed");
const rest = sql.replace(HOME_ORG_ID, "");
assert.doesNotMatch(rest, /0e1a7c4e/, "the home org id appears only in its own row");
for (const re of brandWords()) assert.doesNotMatch(rest, re, "the baseline names no business");
assert.doesNotMatch(sql, /^ALTER DEFAULT PRIVILEGES /m, "no default privileges: Supabase sets its own");

// what the history checks (check:jobs, check:mcp, check:audit) read from single migrations
const quoted = (constraint: string) => [...(new RegExp(`CONSTRAINT ${constraint} CHECK \\((.*)\\),?$`, "m").exec(sql)?.[1] ?? "").matchAll(/'([a-z_]+)'::text/g)].map((m) => m[1]);
// a later migration may widen jobs.kind (overview slice 2 added 'report'); the newest one that sets it wins
const laterKinds = later.map(({ sql: s }) => /add constraint jobs_kind_check check \(kind in \(([^)]*)\)\)/.exec(s)?.[1]).filter(Boolean).pop();
const jobKinds = laterKinds ? laterKinds.split(",").map((k) => k.trim().replace(/'/g, "")) : quoted("jobs_kind_check");
assert.deepEqual(jobKinds, [...JOB_KINDS], "jobs.kind allows exactly the job kinds");
assert.deepEqual(quoted("mcp_connection_events_event_check"), [...MCP_EVENTS], "connection events allow exactly MCP_EVENTS");
assert.match(sql, /^ALTER TABLE ONLY public\.jobs\n\s+ADD CONSTRAINT \w+ UNIQUE \(org_id, dedupe_key\)/m, "a job is queued once per dedupe key");
const auditGrants = [...sql.matchAll(/^GRANT (\S+) ON TABLE public\.audit_log TO /gm)].map((m) => m[1]);
assert.ok(auditGrants.length && auditGrants.every((g) => !/ALL|UPDATE|DELETE|TRUNCATE/.test(g)), "the audit log can't be changed or emptied");

// the old paid layer's own file (ee/ is gone, its history stays): exactly the ee_ tables, each held to its org like every other table
const ee = readFileSync(EE_TABLES, "utf8");
const eeMade = [...ee.matchAll(/^create table ([a-z_]+) \(([\s\S]*?)\n\);/gm)];
// a later migration may drop one (billing, decided 2026-12-15) or rename it out of ee_ (ee/ folded into core the same day)
assert.deepEqual(eeMade.map((m) => m[1]).filter((t) => !gone.has(t) && !renamedAway.has(t)).sort(), [...eeOnly].sort(), "ee_tables.sql makes exactly the ee_ tables in TENANT_TABLES (and any a later migration dropped or renamed)");
for (const [, t, body] of eeMade) {
  assert.match(body, /^\s+org_id uuid not null references orgs\(id\)/m, `${t}: org_id references orgs`);
  assert.match(ee, new RegExp(`^alter table ${t} enable row level security;`, "m"), `${t}: row level security`);
  assert.match(ee, new RegExp(`^create policy org_rows on ${t} for all to authenticated using \\(org_id = \\(select public\\.jwt_org_id\\(\\)\\)\\)`, "m"), `${t}: the org_rows policy`);
}
assert.doesNotMatch(ee, /^\s*(insert|update|delete) /im, "ee_tables.sql holds no rows");
for (const re of brandWords()) assert.doesNotMatch(ee, re, "ee_tables.sql names no business");

// later migrations: every table they make is a tenant table held to its org, and they never drop one
for (const r of renames) assert.ok((TENANT_TABLES as readonly string[]).includes(r.to), `${r.to} (renamed from ${r.from}) must be in TENANT_TABLES`);
for (const t of laterMade) {
  if (gone.has(t.name)) continue;
  assert.ok(renamedAway.has(t.name) || (TENANT_TABLES as readonly string[]).includes(t.name), `${t.file}: ${t.name} must be in TENANT_TABLES`);
  assert.match(t.body, /^\s+org_id uuid not null references orgs\(id\)/m, `${t.file}: ${t.name}.org_id uuid not null references orgs(id)`);
  assert.match(t.sql, new RegExp(`^alter table ${t.name} enable row level security;`, "m"), `${t.file}: ${t.name} row level security`);
  assert.match(t.sql, new RegExp(`^create policy org_rows on ${t.name} for all to authenticated using \\(org_id = \\(select public\\.jwt_org_id\\(\\)\\)\\)`, "m"), `${t.file}: ${t.name} the org_rows policy`);
}
for (const { file, sql: s } of later) {
  for (const m of s.replace(/--.*$/gm, "").matchAll(/^[ \t]*drop table .*$/gim)) assert.match(m[0].trim(), /^drop table (?:if exists )?[a-z_]+;$/, `${file}: one table per drop, checked above`);
  for (const re of brandWords()) assert.doesNotMatch(s, re, `${file} names no business`);
}

console.log(`check:baseline ok (${tables.length} tables, ${eeOnly.length} in ee_tables.sql, ${laterMade.length} in ${later.length} later migration${later.length === 1 ? "" : "s"})`);
