// Change this business's key (docs/tenancy.md, "Changing a business's key", vault hardening slice 3, decided 2026-12-21):
// a change keeps the old key until every value is locked again, every value opens throughout, the old key goes only
// once nothing is left on it and the settle time has passed, only an owner can start it, and the card's words.
// Pure: no database, no network. Run: npm run check:key-change
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { KEY_SETTLE_MS, canDestroy, changedTodayLine, daysAgoWords, keyProgress, keyRowWords, type KeyInfo } from "../core/key-change-rules";

const src = (f: string) => readFileSync(join(process.cwd(), f), "utf8");
const NOW = Date.UTC(2026, 11, 21, 18, 0, 0);
const TZ = "America/Chicago";

// the vault side of a change (values open with either key while it runs, only the new one after) is in check:mcp

// when the old key may be destroyed
{
  const at = new Date(NOW - KEY_SETTLE_MS).toISOString();
  assert.ok(canDestroy(at, 0, NOW));
  assert.equal(canDestroy(at, 1, NOW), false, "never while a value is still on it");
  assert.equal(canDestroy(new Date(NOW - KEY_SETTLE_MS + 1000).toISOString(), 0, NOW), false, "not before the settle time");
  assert.equal(canDestroy(null, 0, NOW), false);
  assert.equal(canDestroy("not a date", 0, NOW), false);
  const mcp = src("integrations/mcp.ts");
  const cache = Number(/const ORG_KEY_MS = (\d+) \* 60_000/.exec(mcp)?.[1]) * 60_000;
  assert.ok(cache > 0 && KEY_SETTLE_MS > cache, "the old key outlives every instance's cached key");
}

// the card's words
{
  const k: KeyInfo = { madeAt: new Date(Date.UTC(2026, 11, 14, 16)).toISOString(), changedAt: null, total: 25, onNew: 25, changing: false };
  assert.equal(keyRowWords(k, NOW, TZ), "Made Dec 14, 7 days ago · locks 25 saved keys and sign-ins");
  assert.equal(keyRowWords({ ...k, total: 1 }, NOW, TZ), "Made Dec 14, 7 days ago · locks 1 saved key or sign-in");
  assert.equal(keyRowWords({ ...k, madeAt: null }, NOW, TZ), "Locks 25 saved keys and sign-ins");
  // calendar days in the business's zone: 03:00 UTC on Dec 21 is still Dec 20 in Chicago
  assert.equal(daysAgoWords(Date.UTC(2026, 11, 21, 3), NOW, TZ), "yesterday");
  assert.equal(daysAgoWords(Date.UTC(2026, 11, 21, 7), NOW, TZ), "today");
  assert.deepEqual(keyProgress({ ...k, onNew: 14, changing: true }), { done: 14, of: 25, pct: 56 });
  assert.deepEqual(keyProgress({ ...k, total: 0, onNew: 0 }), { done: 0, of: 0, pct: 100 });
  assert.deepEqual(keyProgress({ ...k, onNew: 30 }), { done: 25, of: 25, pct: 100 });
  const changed = new Date(NOW - 3_600_000).toISOString();
  assert.equal(changedTodayLine({ ...k, madeAt: changed, changedAt: changed }, NOW, TZ), "Key changed today. Old key destroyed.");
  assert.equal(changedTodayLine({ ...k, madeAt: changed, changedAt: changed, changing: true }, NOW, TZ), null, "not while it runs");
  assert.equal(changedTodayLine({ ...k, madeAt: changed }, NOW, TZ), null, "a key made today but never changed says nothing");
}

// wiring: conditional writes, the scheduler, owner only, audit, the migration
{
  const mcp = src("integrations/mcp.ts");
  const relock = mcp.slice(mcp.indexOf("async function relockAll"), mcp.indexOf("export interface KeyChangeResult"));
  assert.match(relock, /\.eq\("secret", v\.sealed\)/, "a relock never overwrites a sign-in that changed meanwhile");
  assert.match(relock, /\.eq\("context_sealed", v\.sealed\)/);
  assert.match(relock, /prev_key_id && ks\.prev\?\.id !== row\.prev_key_id/, "no relock without the old key in hand");
  const change = mcp.slice(mcp.indexOf("export async function changeOrgKey"), mcp.indexOf("export async function finishKeyChange"));
  assert.match(change, /\.is\("prev_key_id", null\)/, "a change under way is carried on, not started twice");
  assert.match(change, /prev_wrapped: row\.wrapped/, "the old key is kept, still wrapped");
  const settle = mcp.slice(mcp.indexOf("async function settleOldKey"), mcp.indexOf("export async function changeOrgKey"));
  assert.match(settle, /canDestroy\(/);
  assert.match(settle, /\.eq\("prev_key_id", row\.prev_key_id\)/);
  const info = mcp.slice(mcp.indexOf("export async function vaultKeyInfo"));
  assert.doesNotMatch(info.slice(0, info.indexOf("\n}\n")), /openSecret|sealed:/, "the card's info only counts: it opens nothing and returns no value");
  assert.match(src("app/api/dispatch/route.ts"), /finishKeyChange\(\)/, "the scheduler carries a half-done change on");
  const act = src("dashboard/connectionActions.ts");
  const a = act.slice(act.indexOf("export async function vaultChangeKey"));
  assert.match(a.slice(0, 200), /asRole\("owner"\)/, "owners only");
  assert.match(a.slice(0, 600), /audit\(me, "vault_change_key"/);
  assert.match(src("scripts/check-audit.ts"), /"vaultChangeKey"/);
  assert.match(src("dashboard/components/vaultCard.tsx"), /\{owner && \(/, "only an owner sees Change key");
  const sql = src("supabase/migrations/20270326090000_org_keys_change.sql");
  for (const c of ["prev_key_id", "prev_wrapped", "prev_wrap_key_id", "changed_at"]) assert.match(sql, new RegExp(`add column if not exists ${c}`));
  assert.match(sql, /prev_wrapped like 'v3\.%'\) or \(prev_wrapped like 'kms1\.%'/, "the old key stays wrapped, never plain");
  assert.match(sql, /org_keys_prev_whole/);
}

console.log("check:key-change ok");
