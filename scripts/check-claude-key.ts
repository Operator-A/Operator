// `npm run check:claude-key` (card 162; decided 2026-12-15): agents think only on the business's own keys, its own
// Claude key or its own AI Gateway key. OPERATOR has no Claude key of its own, no credits and no plan, so nothing
// can sell or lend a business a model. Pure: no database, no network.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";
import { claudeReady, type ClaudeState } from "../core/claude-key-rules";

const st = (s: Partial<ClaudeState>): ClaudeState => ({ ownKey: false, ownKeyPaused: false, ...s });

// ready: an own key that works, or the gateway key
assert.equal(claudeReady(st({})), false, "no key: Avery can't think yet");
assert.equal(claudeReady(st({ ownKey: true })), true);
assert.equal(claudeReady(st({ ownKey: true, ownKeyPaused: true })), false, "a paused key is not ready");
assert.equal(claudeReady(st({ gateway: true })), true, "the AI Gateway key alone is enough");
assert.equal(claudeReady(st({ gateway: true, ownKey: true, ownKeyPaused: true })), true);

// the Claude client: the business's own key, else the run is refused; there is no other key to fall back on
const anth = readFileSync("integrations/anthropic.ts", "utf8");
assert.match(anth, /const own = await claudeKey\(\);\n\s+if \(!own\) throw new Error\(NO_CLAUDE_KEY\);\n\s+return new Anthropic\(\{ apiKey: own \}\);/, "own key or refused");
assert.doesNotMatch(anth, /pooled|credits|edition/i, "no hosted key, credits or edition switch decides who pays");

// the screens: setup and Connections offer the own key, and read readiness from the rules
const start = readFileSync("app/start/page.tsx", "utf8");
assert.match(start, /!claudeReady\(claude\) \? <ClaudeKey state=\{claude\} owner=\{owner\} \/>/, "the Brand book interview waits on a key only when none is ready");
assert.match(readFileSync("dashboard/data.ts", "utf8"), /h\.claude = h\.web = claudeReady\(await claudeState\(/, "health reads the same rule");

// nothing anywhere sells credits, a plan or a hosted key (decided 2026-12-15)
const SKIP = new Set(["node_modules", ".next", ".git", ".schemas"]);
const files: string[] = [];
const walk = (d: string) => { for (const f of readdirSync(d)) { if (SKIP.has(f)) continue; const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.(ts|tsx|mjs)$/.test(f) && !/^check/.test(f)) files.push(p); } };
for (const d of ["app", "core", "dashboard", "integrations", "agents", "ee"]) if (existsSync(d)) walk(d);
for (const f of files) {
  const src = readFileSync(f, "utf8");
  assert.doesNotMatch(src, /OPERATOR_CLAUDE_KEY|pooledKey|planBlock|ee_credit_ledger|ee_subscriptions|buyCredits|HostedClaude/, `${f}: no hosted Claude, credits or plan`);
  assert.doesNotMatch(src, /appSubscriptionCreate|appUsageRecordCreate|appPurchaseOneTimeCreate/, `${f}: no Shopify Billing`);
}
for (const gone of ["ee/credits.ts", "ee/plan.ts", "ee/billing.ts", "ee/stripe.ts", "ee/shopify-billing.ts", "core/shopify-billing.ts", "app/api/ee", "app/shopify/approve", "app/shopify/billed"]) {
  assert.ok(!existsSync(gone), `${gone} is gone`);
}

console.log("check:claude-key ok");
