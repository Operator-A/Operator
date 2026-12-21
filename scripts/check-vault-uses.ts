// Key use (docs/tenancy.md, "Key use", vault hardening slice 2, decided 2026-12-21): every opener counts a use, no row holds a
// secret or token, the table is org-scoped, old rows are pruned, and the words on Settings › System and the Sign-ins tab.
// Pure: no database, no network. Run: npm run check:vault-uses
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { migration } from "./lib/schema";
import { TENANT_TABLES } from "../core/tenancy";
import { KEEP_DAYS, addUse, agoWords, byWords, connName, hourOf, pruneBefore, summarize, todayLine, todayStart, type UseRow, type Waiting } from "../core/vault-use-rules";

const ORG = "0e1a7c4e-0001-4000-8000-000000000001", ORG2 = "0e1a7c4e-0002-4000-8000-000000000002";
const RUN = "11111111-2222-4333-8444-555555555555";
const T = Date.UTC(2026, 11, 21, 15, 42, 10);
const src = (f: string) => readFileSync(join(process.cwd(), f), "utf8");

// counting: one entry per business, connection and hour; plain ids only
{
  const m = new Map<string, Waiting>();
  assert.ok(addUse(m, ORG, "shopify", { kind: "run", run: RUN }, T));
  assert.ok(addUse(m, ORG, "shopify", { kind: "page" }, T + 60_000));
  assert.ok(addUse(m, ORG2, "shopify", { kind: "page" }, T));
  assert.ok(addUse(m, ORG, "shopify", { kind: "scheduler" }, T + 3_600_000), "the next hour is its own row");
  assert.equal(m.size, 3);
  const w = m.get(`${ORG}|shopify|${hourOf(T)}`)!;
  assert.equal(w.n, 2);
  assert.equal(w.by, "page", "the last opener is kept");
  assert.equal(w.run, null, "only a run keeps a run id");
  assert.equal(hourOf(T), "2026-12-21T15:00:00.000Z");
  assert.ok(addUse(m, ORG, "site:shop.example.com", { kind: "run", run: RUN }, T), "a Browser site sign-in is counted by its host");
  for (const bad of ["sk-ant-abc.def", "Bearer x", "a".repeat(65), "shopify key", "site:EXAMPLE.com/x"]) assert.equal(addUse(m, ORG, bad, { kind: "page" }, T), false, `refused ${bad}`);
  assert.equal(addUse(m, "not-an-org", "shopify", { kind: "page" }, T), false);
  assert.equal(addUse(m, ORG, "shopify", { kind: "run", run: "not a uuid" }, T + 5).valueOf(), true);
  assert.equal(m.get(`${ORG}|shopify|${hourOf(T)}`)!.run, null, "a run id that isn't one is dropped");
}

// totals: per connection, most used first, the latest opener wins, rows before the window left out
{
  const rows: UseRow[] = [
    { conn: "anthropic_key", hour: "2026-12-21T15:00:00.000Z", uses: 400, last_by: "run", last_run: RUN, last_at: "2026-12-21T15:40:00.000Z" },
    { conn: "anthropic_key", hour: "2026-12-20T10:00:00.000Z", uses: 12, last_by: "page", last_run: null, last_at: "2026-12-20T10:10:00.000Z" },
    { conn: "shopify", hour: "2026-12-21T14:00:00.000Z", uses: 96, last_by: "approval", last_run: null, last_at: "2026-12-21T14:30:00.000Z" },
    { conn: "google", hour: "2026-12-01T09:00:00.000Z", uses: 50, last_by: "page", last_run: null, last_at: "2026-12-01T09:00:00.000Z" },
    { conn: "gmail", hour: "2026-12-21T13:00:00.000Z", uses: 3, last_by: "oops", last_run: null, last_at: "2026-12-21T13:00:00.000Z" },
  ];
  const s = summarize(rows, T - 7 * 86_400_000);
  assert.deepEqual(s.map((l) => l.conn), ["anthropic_key", "shopify", "gmail"], "older than 7 days is left out");
  assert.equal(s[0].uses, 412);
  assert.equal(s[0].by, "run");
  assert.equal(s[0].run, RUN, "the latest opener wins");
  assert.equal(s[2].by, "page", "an unknown opener reads as a page");
}

// words
assert.equal(connName("anthropic_key"), "Claude key");
assert.equal(connName("openai_key"), "OpenAI key");
assert.equal(connName("shopify"), "Shopify");
assert.equal(connName("site:shop.example.com"), "Sign-in for shop.example.com");
assert.equal(connName("cr_0123456789abcdef"), "Claude task");
assert.equal(connName("0e1a7c4e-aaaa-4000-8000-000000000001", { "0e1a7c4e-aaaa-4000-8000-000000000001": "Our CRM" }), "Our CRM");
assert.equal(connName("0e1a7c4e-aaaa-4000-8000-000000000009"), "Custom server");
assert.equal(byWords("run", "Write product pages"), "Write product pages");
assert.equal(byWords("run", null), "A job step");
assert.equal(byWords("approval", null), "Approved card");
assert.equal(byWords("event", null), "Live event");
assert.equal(byWords("scheduler", null), "Scheduler");
assert.equal(byWords("page", null), "Control Room page");
assert.equal(agoWords(new Date(T - 3 * 60_000).toISOString(), T), "3 min ago");
assert.equal(agoWords(new Date(T - 2 * 3_600_000).toISOString(), T), "2 h ago");
assert.equal(agoWords(new Date(T - 30 * 3_600_000).toISOString(), T), "Yesterday");
assert.equal(agoWords(new Date(T - 4 * 86_400_000).toISOString(), T), "4 days ago");
assert.equal(agoWords(new Date(T - 10_000).toISOString(), T), "Just now");
assert.equal(todayLine({ conn: "shopify", uses: 14, by: "run", run: RUN, at: "x" }, "Write product pages"), "Opened 14 times today, last by Write product pages");
assert.equal(todayLine({ conn: "shopify", uses: 1, by: "page", run: null, at: "x" }, null), "Opened once today, last by Control Room page");
assert.equal(todayLine(undefined, null), null);
assert.equal(new Date(todayStart("America/Denver", T)).toISOString(), "2026-12-21T07:00:00.000Z", "today starts at the business's own midnight");
assert.equal(pruneBefore(T), hourOf(T - KEEP_DAYS * 86_400_000));

// the table: org-scoped, counts and names only
assert.ok((TENANT_TABLES as readonly string[]).includes("vault_uses"));
const sql = migration("20270325090000_vault_uses.sql");
if (sql) {
  assert.match(sql, /org_id uuid not null references orgs\(id\)/);
  assert.match(sql, /create policy org_rows on vault_uses/);
  assert.match(sql, /enable row level security/);
  const cols = [...sql.matchAll(/^\s{2}([a-z_]+) [a-z]/gm)].map((m) => m[1]).filter((c) => c !== "unique");
  assert.deepEqual(cols, ["id", "org_id", "conn", "hour", "uses", "last_by", "last_run", "last_at"], "no column could hold a secret");
}

// wiring: every opener counts, by what opened it; the scheduler prunes; writes never stop a run
const mcp = src("integrations/mcp.ts");
const readSecret = mcp.slice(mcp.indexOf("async function readSecret"), mcp.indexOf("export interface VaultState"));
assert.match(readSecret, /if \(!s\) return null;\s*await noteUse\(id\);/, "every saved key opened through readSecret is counted");
assert.match(mcp, /if \(c\) await noteUse\(`site:\$\{r\.host\}`\)/, "a Browser site sign-in is counted");
assert.match(mcp, /countUse\(await orgId\(\), conn, openerNow\(\)\)/, "a use is counted with its connection id and opener, never the key");
assert.match(mcp, /withUseBy\(\{ kind: "event" \}, \(\) => readSecret/, "a hook's signing secret counts as a live event");
assert.match(mcp, /kind: "approval" as const/, "an approved card's write counts as one");
assert.match(src("core/runs.ts"), /withUseBy\(\{ kind: "run", run: run\.id \}, \(\) => job\(run\.id, memory\)\)/, "a run's opens name the run");
const dispatch = src("app/api/dispatch/route.ts");
assert.match(dispatch, /withUseBy\(\{ kind: "scheduler" \}/);
assert.match(dispatch, /await pruneVaultUses\(now\)\.catch\(/, "the scheduler prunes and never stops on it");
const uses = src("core/vault-uses.ts");
assert.ok(!/core\/vault"/.test(uses), "Key use never imports the vault");
assert.match(uses, /try \{ after\(flushUses\); \} catch/, "written after the response, never in the way of a run");
assert.ok(!/router\.refresh/.test(src("dashboard/components/keyUseCard.tsx")));
assert.match(src("app/(room)/settings/system/page.tsx"), /Promise\.all\(\[getHealth\(\), vaultLock\(\), vaultKeyInfo\(\), keyUse\(\)/, "Settings › System reads it in the same round");
console.log("vault-uses: ok");
