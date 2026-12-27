// Error reports (docs/errors.md): what may leave for the error tracker, and that it stays off until its address is set.
// Pure: no network. Run: npm run check:errors
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { cleanEvent, cleanText, reportOptions } from "../core/error-report-rules";
import { scrubSecrets } from "../core/mcp-rules";

// ---- text: everything scrubSecrets hides is hidden here too, plus addresses and query strings
const samples = [
  "Mercury said 401 for Bearer abcdefgh12345678xyz",
  '{"access_token":"tok_123456789","refresh_token":"r_987654321"}',
  "callback?code=abc123def456&state=x",
  "token=zzzzzzzzzzzz&next=1",
];
for (const s of samples) {
  const ours = cleanText(s);
  for (const piece of ["abcdefgh12345678xyz", "tok_123456789", "r_987654321", "abc123def456", "zzzzzzzzzzzz"]) {
    if (s.includes(piece)) {
      if (!scrubSecrets(s).includes(piece)) assert.ok(!ours.includes(piece), `cleanText hides ${piece}, as scrubSecrets does`);
    }
  }
}
assert.equal(cleanText("No lead for jane.doe@example.com"), "No lead for [address]");
assert.equal(cleanText("GET https://api.example.com/v1/x?key=secret123&id=4 failed"), "GET https://api.example.com/v1/x failed");
assert.ok(!cleanText("key sk_live_abcdefghijklmnop leaked").includes("abcdefghijklmnop"));
assert.ok(!cleanText("anthropic sk-ant-api03-abcdefghijklmnopqrstuv").includes("abcdefghijklmnopqrstuv"));
assert.ok(cleanText("x".repeat(5000)).length <= 1000);

// ---- an event keeps the error's words and where it was, nothing about the person or the request
const ev = cleanEvent({
  message: "Failed for a@b.co",
  user: { id: "u1", email: "a@b.co", ip_address: "1.2.3.4" },
  breadcrumbs: [{ message: "fetch https://x.io?token=1" }],
  extra: { body: "secret" },
  server_name: "host-1",
  request: { url: "https://app.test/inbox?open=abc", method: "POST", cookies: { sb: "x" }, headers: { authorization: "Bearer zzzzzzzzzzzz" }, data: { a: 1 }, query_string: "open=abc" },
  contexts: { os: { name: "iOS" }, state: { secret: 1 } },
  tags: { route: "/inbox?x=1" },
  exception: { values: [{ type: "Error", value: "Bearer abcdefghijklmnop refused", stacktrace: { frames: [{ filename: "a.ts", vars: { token: "x" } }] } }] },
})!;
assert.equal(ev.message, "Failed for [address]");
assert.equal(ev.user, undefined);
assert.equal(ev.breadcrumbs, undefined);
assert.equal(ev.extra, undefined);
assert.equal(ev.server_name, undefined);
assert.deepEqual(ev.request, { url: "https://app.test/inbox", method: "POST" });
assert.deepEqual(Object.keys(ev.contexts), ["os"]);
assert.equal(ev.exception.values[0].value, "Bearer [hidden] refused");
assert.equal((ev.exception.values[0].stacktrace.frames[0] as { vars?: unknown }).vars, undefined);

// ---- Node's own runtime warnings (printed through console.error) are not errors: never sent (decided 2026-12-18)
const warn = (m: string) => cleanEvent({ message: m, exception: { values: [{ value: m }] } });
assert.equal(warn("(node:7) ExperimentalWarning: vm.USE_MAIN_CONTEXT_DEFAULT_LOADER is an experimental feature"), null);
assert.equal(warn("(node:12) DeprecationWarning: Buffer() is deprecated"), null);
assert.notEqual(warn("[jobs] abc answered 508"), null);
assert.notEqual(warn("ExperimentalWarning in my own code failed"), null);

// ---- Safari skipping a page's slide because the phone was locked or the tab hidden is not an error (decided 2026-12-24)
assert.equal(warn("InvalidStateError: Transition was aborted because of invalid state. Document hidden"), null);
assert.equal(warn("Transition was aborted because of invalid state. Document hidden"), null);
assert.notEqual(warn("InvalidStateError: The object is in an invalid state."), null, "any other invalid state is still reported");
assert.notEqual(warn("InvalidStateError: Transition was aborted because of invalid state. Duplicate name"), null, "a slide that broke is still reported");

// ---- options: errors only
const o = reportOptions("https://k@o1.ingest.sentry.io/1");
assert.equal(o.sendDefaultPii, false);
assert.equal(o.tracesSampleRate, 0);
assert.equal(o.maxBreadcrumbs, 0);
assert.equal(o.beforeSend, cleanEvent);

// ---- wiring: off without the address; no replay, feedback or traces; Sentry stays out of OpenTelemetry
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
for (const f of ["instrumentation.node.ts", "instrumentation-client.ts", "instrumentation.ts", "app/global-error.tsx"]) {
  const src = read(f);
  assert.match(src, /NEXT_PUBLIC_SENTRY_DSN/, `${f} does nothing without the address`);
  assert.ok(!/replayIntegration|feedbackIntegration|browserTracingIntegration|sendDefaultPii:\s*true/.test(src), `${f} sends errors only`);
}
for (const f of ["instrumentation.node.ts", "instrumentation-client.ts"]) assert.match(read(f), /reportOptions\(dsn\)/, `${f} uses the shared options`);
assert.match(read("instrumentation.node.ts"), /enableOpenTelemetrySetup: false/);
assert.match(read("instrumentation.ts"), /export async function onRequestError/);
// only these files talk to Sentry
const users = execSync("git grep -l '@sentry/' -- '*.ts' '*.tsx' ':!scripts/**'", { encoding: "utf8" }).trim().split("\n").sort();
assert.deepEqual(users, ["app/global-error.tsx", "instrumentation-client.ts", "instrumentation.node.ts", "instrumentation.ts"]);
console.log("check:errors ok");
