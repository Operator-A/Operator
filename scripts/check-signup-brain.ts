// Sign-up codes, the shared brain's bank and OPERATOR's playbook (folded in from ee/, decided 2026-12-15):
// `npm run check:signup-brain`. Pure: no database, no network.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { checkShopifySignup, checkSignup, codeHash, nameFromShop, newCode, normalCode, slugFor } from "../core/signup-rules";
import { cohortsFor, pickSimilar, recallTags } from "../core/shared-brain-rules";
import { BANK_DIRECTIVE, BANK_SETTINGS, PATTERN_PREFIX, RETAIN_BATCH, SYNC_EVERY_MS, cohortWords, docIdOf, statementOf, statementProblem, syncDue, syncPlan, syncWith, tagsOf, type Bank } from "../core/shared-brain-rules";
import type { PatternRow } from "../core/brain-rules";
import { PLAYBOOK_PREFIX, howToOf, lessonDoc, lessonProblem, playbookPlan, readLesson, syncPlaybook } from "../core/playbook-lessons-rules";

// Invite-only sign-up: codes, the form, and one code making one business
{
  const code = newCode(Buffer.from([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 255]));
  assert.match(code, /^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/, "codes use letters that can't be misread");
  assert.match(newCode(), /^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/);
  assert.notEqual(newCode(), newCode());
  assert.equal(normalCode(` ${code.toLowerCase()} `), code.replace(/-/g, ""), "typed any case, with or without dashes");
  assert.equal(normalCode("ABCD-EFGH-IJK0"), null, "0, 1, I, L and O never appear in a code");
  assert.equal(codeHash("ABCDEFGHJKMN"), codeHash("ABCDEFGHJKMN"));
  assert.match(codeHash("ABCDEFGHJKMN"), /^[0-9a-f]{64}$/);
  assert.equal(slugFor("Café Olé & Sons!", "a1b2c3"), "cafe-ole-sons-a1b2c3");
  assert.equal(slugFor("!!", "a1b2c3"), "business-a1b2c3");
  assert.match(slugFor("x".repeat(200)), /^[a-z0-9][a-z0-9-]{1,40}$/, "a slug core/install accepts");
  const good = { code: code.toLowerCase(), business: "  Acme   Coffee ", ownerName: "Sam", email: "Sam@Acme.example" };
  assert.deepEqual(checkSignup(good), { ok: { code: code.replace(/-/g, ""), business: "Acme Coffee", ownerName: "Sam", email: "sam@acme.example" } });
  assert.ok("problem" in checkSignup({ ...good, code: "nope" }));
  assert.ok("problem" in checkSignup({ ...good, email: "sam@acme" }));
  assert.ok("problem" in checkSignup({ ...good, business: "" }));
  const signup = readFileSync("core/signup.ts", "utf8");
  assert.match(signup, /\.update\(\{ used_at: now \}\)\.eq\("code_hash", codeHash\(f\.code\)\)\.is\("used_at", null\)\.gt\("expires_at", now\)/, "a code is used once, only while it's open, before anything is made");
  assert.ok(signup.indexOf("if (!claimed)") < signup.indexOf("await newOrg("), "no business without a used code");
  assert.doesNotMatch(signup, /trial|ee_subscriptions|plan/i, "a new business starts no plan or trial: OPERATOR is free (decided 2026-12-15)");
  assert.doesNotMatch(signup, /\.delete\(|core\/vault|core\/gateway/, "codes are ended, never deleted");
  const actions = readFileSync("dashboard/signupActions.ts", "utf8");
  assert.ok(actions.indexOf("checkSignup(") < actions.indexOf("signUpBusiness(ok)"), "the form is checked first");
  assert.equal(actions.match(/if \(me\.orgId !== adminOrgId\(\)\)/g)?.length, 2, "only the admin business makes and ends codes");
  assert.equal(signup.match(/withOrg\(/g)?.length, 3, "codes are read and written only as the admin business (asAdmin), and each new business (by code, or from a Shopify claim) as itself");
  assert.ok(signup.indexOf("codeHash(claimCodeKey(f.shop))") < signup.lastIndexOf("await newOrg("), "a Shopify claim uses its store's one-time code before the business is made");
  assert.match(signup, /if \(!admin\) return Promise\.reject\(new Error\(SIGNUP_CLOSED\)\)/, "no admin business: sign-up is closed");
  const admin = readFileSync("core/admin-org.ts", "utf8");
  assert.match(admin, /process\.env\.OPERATOR_ADMIN_ORG_ID/, "the admin business is one setting");
  assert.match(readFileSync("dashboard/components/signupPage.tsx", "utf8"), /if \(!adminOrgId\(\)\)/, "/signup says when sign-up is closed");
  // a deployment for one business (no admin business) has no sign-up pages at all, and the Shopify claim only offers sign-in
  for (const p of ["app/signup/page.tsx", "app/shopify/signup/page.tsx"]) assert.match(readFileSync(p, "utf8"), /if \(!hostsManyBusinesses\(\)\) notFound\(\);/, `${p} is not found without an admin business`);
  assert.match(readFileSync("app/shopify/claim/page.tsx", "utf8"), /const signup = hostsManyBusinesses\(\);/);
  assert.match(admin, /export const hostsManyBusinesses = \(\) => adminOrgId\(\) !== null;/, "one switch: an admin business is set");
  // the no-code form from a fresh Shopify claim (slice 5b)
  const shopForm = { business: " Harbor  Candles ", ownerName: "Sam", email: "Sam@Harbor.example" };
  assert.deepEqual(checkShopifySignup(shopForm), { ok: { business: "Harbor Candles", ownerName: "Sam", email: "sam@harbor.example" } });
  assert.ok("problem" in checkShopifySignup({ ...shopForm, email: "nope" }));
  assert.equal(nameFromShop("harbor-candles.myshopify.com"), "Harbor Candles");
  assert.doesNotMatch(readFileSync("dashboard/components/shopifySignupPage.tsx", "utf8"), /a month|trial|PLAN/, "the Shopify sign-up names no price");
}

// the shared brain's bank (card 232): one plain statement per counted pattern, list words and counted numbers only
{
  const kits = { finance: "Finance", email_marketing: "Email marketing" };
  const row = (cohort: string, pattern: string, orgs: number, hits: number, num: number | null = null, den: number | null = null): PatternRow => ({ cohort, pattern, orgs, hits, num, den });
  assert.equal(cohortWords("all"), "Among businesses on OPERATOR");
  assert.equal(cohortWords("kind:online_store|rev:under_10k"), "Among online stores under $10k a month on OPERATOR");
  for (const bad of ["kind:nope", "kind:online_store|rev:unknown", "kind:online_store|rev:x", "name:Acme", "kind:online_store|rev:under_10k|x"]) assert.equal(cohortWords(bad), null, `${bad} is not a cohort from the lists`);
  assert.equal(statementOf(row("kind:online_store|rev:under_10k", "tool:list:klaviyo", 26, 18), kits), "Among online stores under $10k a month on OPERATOR, 18 of 26 use Klaviyo for email marketing.");
  assert.equal(statementOf(row("all", "dept:finance", 12, 7), kits), "Among businesses on OPERATOR, 7 of 12 that are 60 or more days in run a Finance department.");
  assert.equal(statementOf(row("kind:services", "action:gmail.create_draft", 9, 9, 41, 50), kits), "Among service businesses on OPERATOR, 9 businesses decided 50 Gmail drafts to leads in the last 30 days, and 82% went through unedited.");
  assert.equal(statementOf(row("all", "level:calendar.hold", 8, 5), kits), "Among businesses on OPERATOR, 5 of 8 that used calendar holds earned enough trust to let them act with an undo window or on their own.");
  // under the floor, off a list, or numbers that don't add up: never a statement
  for (const r of [row("all", "tool:list:klaviyo", 4, 4), row("all", "tool:list:klaviyo", 9, 4), row("all", "tool:list:klaviyo", 5, 6), row("all", "tool:list:acme_secret", 9, 6), row("all", "tool:nopart:klaviyo", 9, 6),
    row("all", "dept:my_bespoke_team", 9, 6), row("all", "action:gmail.create_draft", 9, 9, 51, 50), row("all", "action:gmail.create_draft", 9, 9, null, 50), row("all", "free text", 9, 6), row("all", "tool:list:klaviyo:x", 9, 6)])
    assert.equal(statementOf(r, kits), null, `${r.cohort} ${r.pattern} ${r.orgs}/${r.hits} is not said`);
  assert.equal(statementProblem("Among businesses on OPERATOR, 5 of 8 use Klaviyo."), null);
  for (const bad of ["", "x".repeat(301), "Reach me at a@b.co", "See https://x.co", "Line\nbreak", "Acme’s \"secret\""]) assert.ok(statementProblem(bad), `${bad.slice(0, 20)} is refused`);
  // document ids are stable and tags carry cohort and kind
  assert.equal(docIdOf({ cohort: "kind:online_store|rev:under_10k", pattern: "tool:list:klaviyo" }), "pat-kind:online_store--rev:under_10k--tool:list:klaviyo");
  assert.ok(docIdOf({ cohort: "all", pattern: "dept:finance" }).startsWith(PATTERN_PREFIX));
  assert.deepEqual(tagsOf({ cohort: "kind:services|rev:none", pattern: "action:calendar.hold" }), ["cohort:kind:services|rev:none", "pattern:action", "kind:services"]);
  assert.deepEqual(tagsOf({ cohort: "all", pattern: "dept:finance" }), ["cohort:all", "pattern:dept"]);
  // the plan: every pattern that can be said, and only stale pattern documents removed (the playbook stays)
  const rows = [row("all", "tool:list:klaviyo", 10, 6), row("all", "dept:finance", 10, 5), row("all", "tool:list:acme_secret", 10, 6), row("all", "tool:list:mailchimp", 4, 4)];
  const plan = syncPlan(rows, ["pat-all--tool:list:klaviyo", "pat-all--tool:list:mailchimp", "playbook-onboarding", "pat-all--dept:old"], kits);
  assert.deepEqual(plan.retain.map((r) => r.documentId), ["pat-all--tool:list:klaviyo", "pat-all--dept:finance"]);
  assert.deepEqual(plan.remove, ["pat-all--tool:list:mailchimp", "pat-all--dept:old"]);
  for (const r of plan.retain) {
    assert.equal(statementProblem(r.content), null);
    assert.ok(!/acme|secret/i.test(JSON.stringify(r)), "nothing off a list is sent");
    assert.deepEqual(Object.keys(r.metadata).sort(), ["cohort", "pattern"]);
  }
  // a sync against a fake bank: the bank is set first, the directive added once, retains in batches, stale deleted
  const fake = (existing: string[], directives: string[] = []) => {
    const calls: string[] = [];
    const batches: number[] = [];
    const bank: Bank = {
      async setBank() { calls.push("setBank"); },
      async directives() { calls.push("directives"); return directives; },
      async addDirective(name) { calls.push(`addDirective:${name}`); directives.push(name); },
      async documents() { calls.push("documents"); return existing; },
      async retain(docs) { calls.push("retain"); batches.push(docs.length); },
      async remove(id) { calls.push(`remove:${id}`); },
    };
    return { bank, calls, batches };
  };
  void (async () => {
    const f = fake(["pat-all--dept:old", "playbook-onboarding"]);
    const many = Array.from({ length: 120 }, (_, i) => row(i % 2 ? "all" : "kind:services", i < 60 ? "tool:list:klaviyo" : "dept:finance", 10 + i, 6));
    const uniq = new Set(many.map((r) => docIdOf(r))).size;
    const r = await syncWith(f.bank, many, kits);
    assert.equal(f.calls[0], "setBank", "the bank is set before anything else");
    assert.ok(f.calls.includes(`addDirective:${BANK_DIRECTIVE.name}`));
    assert.ok(f.batches.every((n) => n <= RETAIN_BATCH) && f.batches.reduce((a, b) => a + b, 0) === 120, "every statement retained, at most a batch per call");
    assert.ok(uniq <= 120);
    assert.deepEqual(r, { retained: 120, removed: 1 });
    assert.ok(f.calls.includes("remove:pat-all--dept:old") && !f.calls.some((c) => c.includes("playbook")), "only stale pattern documents are deleted");
    const g = fake([], [BANK_DIRECTIVE.name]);
    await syncWith(g.bank, [], kits);
    assert.ok(!g.calls.some((c) => c.startsWith("addDirective")), "the directive is added once");
  })().catch((e) => { console.error(e); process.exit(1); });
  assert.equal(BANK_SETTINGS.retainExtractionMode, "verbatim", "statements kept word for word");
  assert.equal(BANK_SETTINGS.enableObservations, false, "no model writes new memories from them");
  // the weekly gate
  const now = Date.parse("2026-12-01T00:00:00Z");
  assert.equal(syncDue(null, now), true);
  assert.equal(syncDue("not a date", now), true);
  assert.equal(syncDue(new Date(now - SYNC_EVERY_MS).toISOString(), now), true);
  assert.equal(syncDue(new Date(now - 6 * 864e5).toISOString(), now), false);
  // Hindsight is reached from one file, and only with both settings and an admin business
  const brain = readFileSync("core/shared-brain.ts", "utf8");
  assert.match(brain, /if \(!hindsightReady\(\) \|\| !admin\) return "off";/);
  assert.match(readFileSync("app/api/dispatch/route.ts", "utf8"), /const brain = await syncBrain\(now\);/, "the scheduler runs the weekly sync once a round, after every business");
  assert.match(brain, /export async function syncBrain[\s\S]*?try \{ return await syncBrainNow\(now\); \}\s*catch/, "the sync never stops the scheduler");
  const callers = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.name === "node_modules" || e.name.startsWith(".") ? [] : e.isDirectory() ? callers(`${dir}/${e.name}`) : /\.(ts|tsx)$/.test(e.name) && /from "@vectorize-io\/hindsight-client"/.test(readFileSync(`${dir}/${e.name}`, "utf8")) ? [`${dir}/${e.name}`] : []);
  assert.deepEqual(["app", "core", "dashboard", "integrations", "scripts"].flatMap((d) => { try { return callers(d); } catch { return []; } }), ["core/shared-brain.ts"], "only core/shared-brain.ts talks to Hindsight");
}

// the OPERATOR playbook (card 235): staff lessons, no counts, percentages or addresses, kept apart from the counts in the bank
{
  const ok = { title: "Start email with a welcome series", body: "Before any campaign, set up a short welcome series so new subscribers hear from you while they still care.", kind: null };
  assert.equal(lessonProblem(ok), null);
  assert.equal(lessonProblem({ ...ok, body: "Send weekly, not daily, while the list is under 1,000 subscribers." }), null, "small numbers in advice are fine");
  for (const [bad, why] of [[{ ...ok, title: "x" }, "title"], [{ ...ok, body: "short" }, "body"], [{ ...ok, title: "t".repeat(81) }, "long title"], [{ ...ok, body: "b".repeat(601) }, "long body"],
    [{ ...ok, body: "About 80% of stores kept the email department after two months." }, "percent"], [{ ...ok, body: "Eighteen percent of stores kept the email department after two months." }, "percent word"],
    [{ ...ok, body: "We saw 18 of 26 online stores keep email marketing after sixty days." }, "count"], [{ ...ok, body: "Write to founders@example.com with questions about this lesson." }, "email"],
    [{ ...ok, body: "Read the full guide at https://example.com before setting this up." }, "link"], [{ ...ok, body: "Bad\u0000character in a lesson body that is long enough." }, "control"]] as const)
    assert.ok(lessonProblem(bad as typeof ok), `${why} is refused`);
  assert.deepEqual(readLesson({ title: "  Two\nlines ", body: " a  b\r\n\n\n\nc ", kind: "nope" }), { title: "Two lines", body: "a b\n\nc", kind: null, howTo: null });
  assert.equal(readLesson({ title: "t", body: "b", kind: "online_store" }).kind, "online_store");
  // card 285: a lesson may be a setup how-to; its steps and page are checked by the setup check's own rules
  const how = { tile: "analytics", topic: "ga4.data_retention", steps: "1. Open Admin\n2. Data collection and modification, Data retention\n3. Pick 14 months, Save", help_url: "https://support.google.com/analytics/answer/7667196#x" };
  const hl = readLesson({ ...ok, setup_tile: "analytics", setup_topic: " GA4.Data_Retention ", steps: how.steps, help_url: how.help_url });
  assert.equal(lessonProblem(hl), null);
  const got = howToOf(hl);
  assert.ok(got && "howTo" in got);
  assert.deepEqual(got.howTo, { tile: "analytics", topic: "ga4.data_retention", title: ok.title, steps: ["Open Admin", "Data collection and modification, Data retention", "Pick 14 months, Save"], help_url: "https://support.google.com/analytics/answer/7667196" }, "numbering stripped, the page's hash dropped");
  assert.equal(readLesson({ ...ok, setup_tile: "" }).howTo, null, "no tool: not a how-to");
  for (const [bad, why] of [[{ ...how, tile: "stripe" }, "a tool with no check"], [{ ...how, topic: "Data Retention" }, "a topic that isn't a tag"], [{ ...how, steps: "" }, "no steps"],
    [{ ...how, steps: "Open https://example.com" }, "a link in a step"], [{ ...how, steps: "Keep 100% of data" }, "a percentage in a step"], [{ ...how, help_url: "https://example.com/help" }, "a page off the tool's help site"],
    [{ ...how, steps: Array.from({ length: 9 }, (_, i) => `Step ${i}`).join("\n") }, "more than 8 steps"]] as const)
    assert.ok(lessonProblem({ ...ok, howTo: bad }), `${why} is refused`);
  const id = "0b9d6e1a-1111-4222-8333-444455556666";
  const doc = lessonDoc({ id, ...ok, kind: "online_store" });
  assert.equal(doc.documentId, `${PLAYBOOK_PREFIX}${id}`);
  assert.match(doc.content, /^OPERATOR's playbook, for online stores: Start email with a welcome series\. Before any campaign/);
  assert.deepEqual(doc.tags, ["source:playbook", "kind:online_store"]);
  assert.deepEqual(doc.metadata, { source: "playbook", lesson: id });
  assert.deepEqual(lessonDoc({ id, ...ok }).tags, ["source:playbook", "kind:all"]);
  // the plan keeps patterns and other documents, and drops playbook documents no longer published
  const plan = playbookPlan([{ id, ...ok }, { id: "bad", ...ok, body: "80% of everyone, which is not allowed here." }], [`${PLAYBOOK_PREFIX}old`, `${PLAYBOOK_PREFIX}${id}`, "pat-all--dept:finance"]);
  assert.deepEqual(plan.retain.map((d) => d.documentId), [`${PLAYBOOK_PREFIX}${id}`], "a lesson that breaks the rules is never sent");
  assert.deepEqual(plan.remove, [`${PLAYBOOK_PREFIX}old`]);
  // and the pattern sync never deletes a playbook document
  assert.deepEqual(syncPlan([], [`${PLAYBOOK_PREFIX}${id}`, "pat-all--x"], {}).remove, ["pat-all--x"]);
  void (async () => {
    const calls: string[] = [];
    const bank: Bank = { async setBank() {}, async directives() { return []; }, async addDirective() {}, async documents() { return [`${PLAYBOOK_PREFIX}gone`, "pat-all--dept:finance"]; },
      async retain(docs) { calls.push(`retain:${docs.length}`); }, async remove(d) { calls.push(`remove:${d}`); } };
    assert.deepEqual(await syncPlaybook(bank, [{ id, ...ok }]), { retained: 1, removed: 1 });
    assert.deepEqual(calls, ["retain:1", `remove:${PLAYBOOK_PREFIX}gone`]);
  })().catch((e) => { console.error(e); process.exit(1); });
  // written only in the admin business, by its owners, and audited
  const acts = readFileSync("dashboard/playbookActions.ts", "utf8");
  for (const fn of ["playbookSave", "playbookRemove"]) {
    const body = acts.split(`export async function ${fn}`)[1].split("\nexport ")[0];
    assert.match(body, /await asRole\("owner"\)/, `${fn} is owners only`);
    assert.match(body, /me\.orgId !== adminOrgId\(\)/, `${fn} is the admin business only`);
    assert.match(body, /await audit\(me, /, `${fn} is audited`);
  }
  // Publish in the editor saves the edits first, then publishes, each audited (docs/settings.md)
  assert.match(acts, /then === "publish" \|\| then === "unpublish"[\s\S]*await setPublished\(saved, then === "publish"\)[\s\S]*await audit\(me, then === "publish" \? "playbook_publish" : "playbook_unpublish", saved\)/, "publish from the editor saves, then publishes, and is audited");
  assert.match(readFileSync("dashboard/components/playbookCard.tsx", "utf8"), /if \(me\.orgId !== adminOrgId\(\) \|\| me\.role !== "owner"\) return null;/, "only the admin business's owners see the card");
  assert.match(readFileSync("core/playbook-lessons.ts", "utf8"), /return withOrg\(admin, fn\);/, "lessons are read and written as the admin business only");
}

// slice 4 (card 233): Hindsight only orders; code says every count from the live rows and every lesson from the table
{
  const kits = { finance: "Finance", email_marketing: "Email marketing" };
  const row = (cohort: string, pattern: string, orgs: number, hits: number, num: number | null = null, den: number | null = null): PatternRow => ({ cohort, pattern, orgs, hits, num, den });
  assert.deepEqual(cohortsFor("online_store", "under_10k"), ["kind:online_store|rev:under_10k", "kind:online_store", "all"]);
  assert.deepEqual(cohortsFor("online_store", "unknown"), ["kind:online_store", "all"]);
  assert.deepEqual(cohortsFor(null, "under_10k"), ["all"]);
  assert.deepEqual(recallTags("services"), ["kind:services", "kind:all", "cohort:all"]);
  assert.deepEqual(recallTags(null), ["kind:all", "cohort:all"]);
  const rows = [
    row("all", "tool:list:klaviyo", 40, 20), row("kind:online_store", "tool:list:klaviyo", 26, 18), row("kind:online_store|rev:under_10k", "tool:list:klaviyo", 12, 9),
    row("kind:online_store", "tool:list:mailchimp", 26, 6), row("kind:services", "tool:list:kit", 9, 7), row("kind:online_store", "tool:books:xero", 26, 8),
    row("kind:online_store", "dept:finance", 20, 12),
  ];
  const lessons = [
    { id: "a1", title: "Start email with a welcome series", body: "Body one, long enough to be a lesson.", kind: "online_store" as const },
    { id: "a2", title: "Connect the bank first", body: "Body two, long enough to be a lesson.", kind: null },
    { id: "a3", title: "Invoice the day the work is done", body: "Body three, long enough to be a lesson.", kind: "agency" as const },
  ];
  const ask = { topic: "list" as const, kind: "online_store" as const, revenue: "under_10k" as const };
  const s = pickSimilar({ ask, rows, lessons, kits, ranked: null });
  assert.deepEqual(s.counts.map((c) => [c.cohort, c.pattern]), [["kind:online_store|rev:under_10k", "tool:list:klaviyo"], ["kind:online_store", "tool:list:mailchimp"]], "one line per pattern, the most specific cohort, on topic, this kind only");
  assert.equal(s.counts[0].statement, "Among online stores under $10k a month on OPERATOR, 9 of 12 use Klaviyo for email marketing.");
  assert.deepEqual(s.playbook.map((l) => l.title), ["Start email with a welcome series", "Connect the bank first"], "this kind's lessons first, never another kind's");
  assert.equal(s.playbook[0].for, "online stores");
  // with Hindsight: its order wins, lessons only those it found, and a document it names that is no longer counted is dropped
  const r = pickSimilar({ ask, rows, lessons, kits, ranked: ["pat-kind:online_store--tool:list:mailchimp", "pat-all--tool:list:gone", "play-a2"] });
  assert.equal(r.counts[0].pattern, "tool:list:mailchimp");
  assert.ok(!r.counts.some((c) => c.pattern === "tool:list:gone"), "a pattern under the floor now never comes back");
  assert.deepEqual(r.playbook.map((l) => l.title), ["Connect the bank first"]);
  // no kind: every business only; a count's numbers are the live row's, never Hindsight's text
  const none = pickSimilar({ ask: { topic: "starting", kind: null, revenue: "unknown" }, rows, lessons, kits, ranked: null });
  assert.deepEqual(none.counts.map((c) => c.pattern), ["tool:list:klaviyo"]);
  assert.deepEqual(none.playbook.map((l) => l.title), ["Connect the bank first"]);
  for (const c of [...s.counts, ...r.counts]) assert.match(c.statement, new RegExp(`${c.hits} of ${c.orgs}`), "the numbers in the words are the row's");
  assert.match(readFileSync("core/shared-brain.ts", "utf8"), /c\.recall\(BANK_ID, askWords\(ask\), \{ tags: recallTags\(ask\.kind\), tagsMatch: "any_strict"/, "Hindsight is searched only with words from code (askWords) and the kind's tags");
  // slice 4b (card 234): result patterns, said by code, and an agent's ask covers only its action type
  assert.equal(statementOf(row("kind:creator", "result:klaviyo.campaign_draft:subject_short", 7, 6), kits), "Among creators and media businesses on OPERATOR, 6 of 7 that sent Klaviyo campaign drafts with subjects of 40 characters or fewer usually saw opens of 35% or more.");
  assert.equal(statementOf(row("all", "result:mailchimp.campaign_draft:time_morning", 9, 5), kits), "Among businesses on OPERATOR, 5 of 9 that sent Mailchimp campaign drafts with a morning send usually saw opens of 35% or more.");
  for (const bad of ["result:gmail.create_draft:subject_short", "result:klaviyo.campaign_draft:Jane", "result:klaviyo.campaign_draft"]) assert.equal(statementOf(row("all", bad, 9, 6), kits), null, `${bad} is not said`);
  const act = [...rows, row("kind:online_store", "result:klaviyo.campaign_draft:subject_short", 14, 9), row("kind:online_store", "action:klaviyo.campaign_draft", 14, 14, 80, 100), row("kind:online_store", "result:mailchimp.campaign_draft:subject_short", 10, 6)];
  const forAgent = pickSimilar({ ask: { ...ask, topic: "approvals", action: "klaviyo.campaign_draft" }, rows: act, lessons, kits, ranked: null });
  assert.deepEqual(forAgent.counts.map((c) => c.pattern).sort(), ["action:klaviyo.campaign_draft", "result:klaviyo.campaign_draft:subject_short"], "only the agent's own action type");
  for (const c of forAgent.counts) assert.equal(statementProblem(c.statement), null, c.statement);
  // at most five counts, however many are counted on the topic
  const lots = [...rows, row("kind:online_store", "dept:email_marketing", 20, 11), row("kind:online_store", "tool:store:shopify", 26, 20), row("kind:online_store", "tool:money:mercury", 26, 9)];
  assert.equal(pickSimilar({ ask: { ...ask, topic: "starting" }, rows: lots, lessons, kits, ranked: null }).counts.length, 5, "Avery's ask: at most five");
  assert.match(readFileSync("core/shared-brain.ts", "utf8"), /export async function similarBusinesses[\s\S]*?if \(!hostsManyBusinesses\(\)\) return null;\s*try \{ return await similarNow\(ask\); \} catch \{ return null; \}/, "businesses like yours: only where many businesses are hosted, and it never throws");
}

console.log("check:signup-brain ok (sign-up codes, Shopify sign-up form, shared brain bank, playbook, businesses like yours)");
