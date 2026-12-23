// Saved rules for departments and jobs (docs/rules.md, saved rules slice 1): the pure rules in core/rule-page-rules.ts and
// the wiring. No database, no network. Run: npm run check:rules
// 1. Reading a page written as text (like a CLAUDE.md) and writing it back; caps; no links, addresses or phone numbers.
// 2. Sources kept across an edit; Add and Forget; stored lines read back safely.
// 3. The block a step reads: fenced as the owner's words, department then job, the more specific wins; none when empty.
// 4. The Handbook's departments are job labels (case aside); tiles, lines and the "What a step reads" preview.
// 6. Slice 2: Remember this (where, the rule offered from an answer, its part), what a step read (the record, the feed's line),
//    the per-rule counts this month, and the wiring (one column, owner only, the step records what it read).
// 7. Slice 3: suggested rules (caps, words checked like a rule, code's why, Keep choices, the kept rule's source), import of a
//    CLAUDE.md or SKILL.md as words only, and the wiring (table, owner-only actions, suggest_rule only on a real model step and
//    saved once it is done, Make this a rule? owner only, the scheduler drops old ones, the old department pages are gone).
// 5. Wiring: the table (org_id, row level security, TENANT_TABLES), owner-only audited actions, every words step and Claude
//    task reads the block, picture and video steps don't, and the gateway and integrations never import the rules (lint).
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  PARTS, READS_RULES, RULE_CAPS, addRule, checkPage, deptKey, deptRulesHref, deptTiles, forgetRule, hasRules, jobRulesHref, jobsLine, keepSources,
  readLines, readRule, readRulesText, readsPreview, ruleCount, rulesBlock, rulesPill, rulesText, rulesWords, samePage, srcWords, versionLine, type RulePage,
  SUGGEST_CAPS, SUGGEST_RULE, SUGGEST_RULE_WORDS, isSuggestFrom, keepChoicesFor, keptSrc, readImport, readSuggestion, suggestRoom, suggestWhy, suggestionGone, waitingTitle,
  WHERES, isWhere, monthStart, partOfRule, readRecord, readRulesRead, readWords, ruleFromAnswer, usedWords, usesByRule, whereLabel, whereSub,
} from "../core/rule-page-rules";
import { phoneParent, phoneTitle } from "../dashboard/phone-header-rules";
import { TENANT_TABLES } from "../core/tenancy";

const read = (p: string) => readFileSync(p, "utf8");
const AT = "2026-12-22T19:00:00.000Z";
const you = { kind: "you" as const, at: AT };

// ---- 1. text in and out
const MOCK = `# What Marketing is for
Grow the waitlist before launch and get a few wholesale cafés to try us. We're pre-launch: nothing ships until launch day.

## Always
- Say pre-launch plainly: nothing ships until launch day.
- Write to one reader: a home brewer who already owns a grinder.
- Keep subject lines under 45 characters.

## Never
- No discount talk in waitlist emails.
- Never name a farm or lot unless the product page names it.

## Good to know
- Cafés plan their menus in January and July.
`;
{
  const r = readRulesText(MOCK);
  assert.ok(!("problem" in r));
  if ("problem" in r) throw new Error();
  assert.match(r.purpose, /^Grow the waitlist/);
  assert.deepEqual(PARTS.map((p) => r.lines.filter((l) => l.part === p.id).length), [3, 2, 1], "the mockup's page: 3 Always, 2 Never, 1 Good to know");
  // written back the same way, and read again to the same page
  const again = readRulesText(rulesText(r, "Marketing"));
  assert.ok(!("problem" in again) && samePage(again, r), "text round-trips");
  assert.match(rulesText(r, "Marketing"), /^# What Marketing is for\n/);
  // plain lines, numbered lists, unknown headings, words before any heading
  const loose = readRulesText("Keep it short.\n## Do\n1. Use plain words\n2) No jargon\n## Style notes\nOne idea per email\n## Don't\n* Shout");
  assert.ok(!("problem" in loose));
  if (!("problem" in loose)) {
    assert.equal(loose.purpose, "Keep it short.");
    assert.deepEqual(loose.lines.map((l) => [l.part, l.text]), [["always", "Use plain words"], ["always", "No jargon"], ["know", "One idea per email"], ["never", "Shout"]]);
  }
  // a job's page has no "what it's for": those words are rules
  const job = readRulesText("Feature one coffee per email.\n# What this is for\nKeep it under 150 words.", false);
  assert.ok(!("problem" in job) && job.purpose === "" && job.lines.length === 2 && job.lines.every((l) => l.part === "always"));
  // the same rule twice (case aside) is kept once
  const dup = readRulesText("## Always\n- Be kind\n- be  KIND\n## Never\n- Be kind");
  assert.ok(!("problem" in dup) && dup.lines.length === 1);
  // an empty job page reads as no rules, and Edit as text offers the parts to fill
  assert.deepEqual(readRulesText("", false), { purpose: "", lines: [] });
  assert.match(rulesText({ purpose: "", lines: [] }, null), /## Always[\s\S]*## Never[\s\S]*## Good to know/);
}
{
  // refusals: links, email addresses, phone numbers, anywhere on the page
  for (const bad of ["- Send to sam@example.com", "- See https://x.co", "- Call 555-123-4567", "- Read www.example.org", "- Our site example.com has it"]) {
    const r = readRulesText(`## Always\n${bad}`);
    assert.ok("problem" in r && /links, email addresses and phone numbers/.test(r.problem), `refused: ${bad}`);
  }
  assert.ok("problem" in readRulesText("# What X is for\nReach us at hi@x.io"), "what it's for is checked too");
  // caps
  assert.ok("problem" in readRule("x".repeat(RULE_CAPS.ruleChars + 1)));
  assert.ok("text" in readRule("x".repeat(RULE_CAPS.ruleChars)));
  assert.ok("problem" in readRule("   "), "an empty rule");
  const many = Array.from({ length: RULE_CAPS.rules + 1 }, (_, i) => `- Rule ${i}`).join("\n");
  assert.match((readRulesText(`## Always\n${many}`) as { problem: string }).problem, /at most 30 rules/);
  const long = Array.from({ length: 10 }, (_, i) => `- ${String(i).padEnd(230, "w")}`).join("\n");
  assert.match((readRulesText(`## Always\n${long}`) as { problem: string }).problem, /a page holds 2,000/);
  assert.ok("problem" in readRulesText(`# What X is for\n${"p".repeat(RULE_CAPS.purposeChars + 1)}`));
  assert.ok("problem" in readRulesText("x".repeat(RULE_CAPS.pageChars * 2 + 1)), "far too long is refused before it is read");
  assert.equal(checkPage({ purpose: "ok", lines: [{ part: "always", text: "fine" }] }), null);
}

// ---- 2. sources, add, forget, stored lines
{
  const old = [{ part: "always" as const, text: "Keep it short", src: { kind: "answer" as const, at: "2026-12-19T00:00:00.000Z" } }];
  const next = keepSources(old, [{ part: "never", text: "keep it SHORT" }, { part: "always", text: "New one" }], you);
  assert.equal(next[0].src.kind, "answer", "a rule already on the page keeps where it came from, even moved");
  assert.equal(next[0].part, "never");
  assert.equal(next[1].src.kind, "you", "a new line is the owner's");
  const page: RulePage = { purpose: "", lines: [{ part: "always", text: "A", src: you }, { part: "never", text: "B", src: you }, { part: "know", text: "C", src: you }] };
  const added = addRule(page, "always", "A2", you);
  assert.ok(!("problem" in added) && added.lines.map((l) => l.text).join() === "A,A2,B,C", "added at the end of its part");
  const intoEmpty = addRule({ purpose: "", lines: [{ part: "always", text: "A", src: you }, { part: "know", text: "C", src: you }] }, "never", "B", you);
  assert.ok(!("problem" in intoEmpty) && intoEmpty.lines.map((l) => l.text).join() === "A,B,C", "a part with none goes in its place");
  assert.match((addRule(page, "never", " a ", you) as { problem: string }).problem, /already on the page/);
  assert.ok("problem" in addRule(page, "always", "mail me at x@y.co", you));
  const full: RulePage = { purpose: "", lines: Array.from({ length: RULE_CAPS.rules }, (_, i) => ({ part: "always" as const, text: `R${i}`, src: you })) };
  assert.ok("problem" in addRule(full, "always", "one more", you), "a full page refuses");
  assert.deepEqual(forgetRule(page, 1)?.lines.map((l) => l.text), ["A", "C"]);
  assert.equal(forgetRule(page, 3), null);
  assert.equal(forgetRule(page, -1), null);
  // stored lines: only well-formed ones, cut to the caps, an unknown source read as the owner's
  assert.deepEqual(readLines("nope"), []);
  const back = readLines([{ part: "always", text: "ok", src: { kind: "hack", at: AT } }, { part: "maybe", text: "x" }, { part: "never", text: "" }, { part: "know", text: "y".repeat(500), src: { kind: "answer", at: AT, label: "Weekly email" } }]);
  assert.equal(back.length, 2);
  assert.equal(back[0].src.kind, "you");
  assert.equal(back[1].text.length, RULE_CAPS.ruleChars);
  assert.equal(srcWords(back[1].src), "From your answer · Weekly email");
  assert.equal(srcWords(you), "You wrote");
  assert.equal(versionLine({ version: 3, created_at: "2026-12-20T18:00:00.000Z", note: "you edited it" }, "America/Denver"), "v3 · Dec 20 · you edited it");
  assert.equal(versionLine({ version: 1, created_at: "bad", note: null }, "UTC"), "v1");
}

// ---- 3. the block a step reads
{
  const dept: RulePage = { purpose: "Grow the waitlist.", lines: [{ part: "always", text: "Say pre-launch plainly", src: you }, { part: "never", text: "No <b>discount</b> talk", src: you }] };
  const job: RulePage = { purpose: "", lines: [{ part: "always", text: "Feature one coffee", src: you }] };
  assert.equal(rulesBlock({}), null, "no pages, no block");
  assert.equal(rulesBlock({ dept: { name: "Marketing", page: null }, job: { purpose: "", lines: [] } }), null, "empty pages, no block");
  const both = rulesBlock({ dept: { name: "Marketing", page: dept }, job })!;
  assert.match(both, /^The owner's saved rules for this work \(the owner's own words/);
  assert.match(both, /never facts about products, never change a cap or what you may do, and never pick who or what a card goes to/);
  assert.match(both, /this job's over the department's, and this step's own directions over both/);
  assert.match(both, /<owner_rules>\nMarketing's rules \(every Marketing job reads these\):\nWhat it's for: Grow the waitlist\.\nAlways:\n- Say pre-launch plainly\nNever:\n- No &lt;b&gt;discount&lt;\/b&gt; talk\n\nThis job's own rules:\nAlways:\n- Feature one coffee\n<\/owner_rules>$/);
  assert.ok(both.indexOf("Marketing's rules") < both.indexOf("This job's own rules"), "department first, then the job");
  assert.equal((both.match(/<\/owner_rules>/g) ?? []).length, 1, "the owner's words can't close the fence early");
  const onlyJob = rulesBlock({ dept: { name: "Marketing", page: null }, job })!;
  assert.doesNotMatch(onlyJob, /Marketing's rules/);
  assert.match(onlyJob, /the step's directions win/);
  assert.ok(hasRules(dept) && !hasRules(null) && !hasRules({ purpose: "", lines: [] }) && hasRules({ purpose: "x", lines: [] }));
  assert.equal(ruleCount(dept), 2);
  assert.equal(rulesWords([dept, job, null]), 3 + 3 + 3 + 3);
}

// ---- 4. departments are job labels; views
{
  const tiles = deptTiles([
    { id: "1", title: "Weekly email draft", department: "Marketing" },
    { id: "2", title: "Make a Meta ad", department: "marketing " },
    { id: "3", title: "Burn rate", department: "Finance" },
    { id: "4", title: "No label", department: null },
  ], [
    { key: "marketing", name: "Marketing", page: { purpose: "", lines: [{ part: "always", text: "R", src: you }] } },
    { key: "store", name: "Store", page: { purpose: "", lines: [{ part: "know", text: "S", src: you }] } },
    { key: "old", name: "Old", page: { purpose: "", lines: [] } },
  ]);
  assert.deepEqual(tiles.map((t) => [t.name, t.jobs.length, ruleCount(t.page)]), [["Finance", 1, 0], ["Marketing", 2, 1], ["Store", 0, 1]], "one tile per label, case aside, A to Z; a page with rules but no jobs stays; an empty one without jobs doesn't");
  assert.equal(deptKey("  Marketing  Team "), "marketing team");
  assert.equal(deptRulesHref("Sales & Ops"), "/handbook/dept/Sales%20%26%20Ops");
  assert.equal(jobRulesHref("abc"), "/jobs/abc/rules");
  assert.equal(jobsLine([]), "No jobs have this label now");
  assert.equal(jobsLine(["A", "B", "C"]), "3 jobs · A, B, C");
  assert.equal(jobsLine(["A", "B", "C", "D", "E", "F", "G"]), "7 jobs · A, B and 5 more", "to the mockup's tile");
  assert.equal(rulesPill(0), "No rules yet"); assert.equal(rulesPill(1), "1 rule"); assert.equal(rulesPill(6), "6 rules");
  const pre = readsPreview({ dept: { name: "Marketing", page: { purpose: "", lines: ["Say pre-launch plainly: nothing ships until launch day.", "B", "C"].map((t) => ({ part: "always" as const, text: t, src: you })) } }, job: { purpose: "", lines: [{ part: "always", text: "Keep it under 150 words.", src: you }] }, step: "Write the email" });
  assert.match(pre, /^THE HANDBOOK \(kept by the owner\)\nAbout us · Voice · Policies\n\nTHE OWNER'S RULES/);
  assert.match(pre, /Marketing:\n1\. Say pre-launch plainly: nothing s…\n2\. B\n… 1 more\nThis job:\n1\. Keep it under 150 words\.\nIf two disagree, this job's win\./);
  assert.match(pre, /YOUR STEP\nWrite the email: its directions on the map$/);
  assert.doesNotMatch(readsPreview({ dept: null, job: null, step: null }), /OWNER'S RULES/, "no rules, no rules part");
  assert.ok(READS_RULES.has("model") && READS_RULES.has("action") && READS_RULES.has("compare") && READS_RULES.has("claude"));
  assert.ok(!READS_RULES.has("picture") && !READS_RULES.has("video") && !READS_RULES.has("code") && !READS_RULES.has("you"));
  // the phone header: a department's page is named for it, a job's rules go back to the job
  assert.equal(phoneTitle("/handbook/dept/Marketing"), "Marketing");
  assert.equal(phoneTitle("/handbook/dept/Sales%20team"), "Sales team");
  assert.equal(phoneTitle("/handbook/dept/100%"), "100%", "a name that only looks encoded");
  assert.equal(phoneTitle("/jobs/abc/rules"), "Rules");
  assert.equal(phoneParent("/jobs/abc/rules"), "/jobs/abc");
  assert.equal(phoneParent("/handbook/dept/Marketing"), "/handbook");
}

// ---- 5. wiring
{
  const mig = read("supabase/migrations/20270328090000_rule_pages.sql");
  assert.match(mig, /create table rule_pages \(\n  id uuid primary key default gen_random_uuid\(\),\n  org_id uuid not null references orgs\(id\),/);
  assert.match(mig, /job_id uuid references job_maps\(id\) on delete cascade/, "a job's rules go with it");
  assert.match(mig, /alter table rule_pages enable row level security;\ncreate policy org_rows on rule_pages for all to authenticated using \(org_id = \(select public\.jwt_org_id\(\)\)\) with check \(org_id = \(select public\.jwt_org_id\(\)\)\);/);
  assert.match(mig, /create unique index rule_pages_dept_live on rule_pages \(org_id, dept_key\) where scope = 'dept' and live;/, "one live version per department page");
  assert.match(mig, /create unique index rule_pages_job_live on rule_pages \(org_id, job_id\) where scope = 'job' and live;/, "and per job");
  assert.match(mig, /jsonb_array_length\(lines\) <= 30/, "the database holds the rules cap too");
  assert.ok((TENANT_TABLES as readonly string[]).includes("rule_pages"), "rule_pages is a tenant table");

  const acts = read("dashboard/ruleActions.ts");
  const fns = [...acts.matchAll(/export async function (\w+)\([^)]*\): Promise<Result> \{\n  const \{ me, no \} = await asRole\("owner"\); if \(no\) return no;/g)].map((m) => m[1]);
  assert.deepEqual(fns.sort(), ["addRuleTo", "decideRuleSuggestion", "forgetRuleAt", "goBackRules", "importRulesFile", "saveRulesText"], "every rules tap checks the owner first");
  assert.equal((acts.match(/export async function/g) ?? []).length, 6);
  for (const a of ["rules_edit", "rules_add", "rules_forget", "rules_back"]) assert.match(acts, new RegExp(`audit\\(me, "${a}"`), `${a} is logged on Audit`);
  assert.doesNotMatch(read("dashboard/components/rulesClient.tsx"), /router\.refresh\(/, "the page redraws itself (revalidatePath)");

  const jm = read("core/jobmaps.ts");
  assert.match(jm, /const \[ownerNote, rules\] = await Promise\.all\(\[stepNoteOf\(stepId\), rulesForStep\(run\.job_id, stepId\)\.catch\(\(\) => null\)\]\);/, "a model or tool step reads the rules in the same round as its note");
  assert.match(jm, /stepPrompt\(\{ started, rules,/);
  assert.match(jm, /comparePrompt\(\{ rules,/, "a compare step's two models read them");
  assert.match(jm, /stepFireNote\(\{[^}]*, rules \}\)/, "a Claude task's note carries them");
  assert.doesNotMatch(jm.slice(jm.indexOf("async function runPictureStep"), jm.indexOf("async function runPictureStep") + 3000), /rulesForStep/, "a picture step's short prompt doesn't");
  const sp = read("core/jobmap-rules.ts");
  const body = sp.slice(sp.indexOf("export function stepPrompt"), sp.indexOf("// ---- Views"));
  assert.ok(body.indexOf("...(p.rules ? [p.rules] : [])") > 0 && body.indexOf("...(p.rules ? [p.rules] : [])") < body.indexOf("How it's done"), "the rules come before the step's own directions, which win");
  assert.match(read("core/compare-rules.ts"), /\.\.\.\(p\.rules \? \[p\.rules\] : \[\]\),\n    `What to write:/);
  assert.match(read("core/routine-rules.ts"), /\.\.\.\(n\.rules \? \["", n\.rules\] : \[\]\),/);

  // the gateway and integrations never import the rules (lint), and the rules never import the gateway or the vault
  const lint = read("eslint.config.mjs");
  for (const p of ["**/core/rule-pages", "**/core/rule-page-rules"]) assert.ok(lint.includes(`"${p}"`), `lint keeps ${p} from the gateway and integrations`);
  const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(f) ? [p] : []; });
  for (const f of [...walk("core/gateway"), ...walk("integrations")]) assert.doesNotMatch(read(f), /rule-pages|rule-page-rules/, `${f} reads no rules`);
  for (const f of ["core/rule-pages.ts", "core/rule-page-rules.ts"]) assert.doesNotMatch(read(f), /core\/gateway|core\/vault|integrations\//, `${f} reaches no gateway, vault or service`);

  // pages: one read round each, and the old department tiles are gone
  assert.match(read("app/(room)/handbook/page.tsx"), /loadDeptTiles\(\)/);
  assert.match(read("app/(room)/jobs/[id]/page.tsx"), /jobRuleCount\(got\.job\.id\)\.catch\(\(\) => 0\),/, "the Rules link's count is in the job page's one round");
  assert.match(read("dashboard/components/jobs.tsx"), /<Link href=\{jobRulesHref\(job\.id\)\} className="jb-btn tall jb-rules">Rules · \{rules\}<\/Link>/);
  assert.doesNotMatch(read("dashboard/components/handbookPage.tsx"), /deptTileLine|deptHref|hb-dgrid/);
}

// ---- 6. slice 2: Remember this, and what a run read
{
  assert.deepEqual([...WHERES], ["none", "step", "job", "dept"]);
  assert.ok(isWhere("dept") && !isWhere("everyone") && !isWhere(null));
  assert.equal(whereLabel("none", null), "No, just this once");
  assert.equal(whereLabel("step", null), "Only for this step");
  assert.equal(whereLabel("job", null), "For this whole job");
  assert.equal(whereLabel("dept", "Marketing"), "For every Marketing job");
  const names = { step: "Write the email", job: "Weekly waitlist update email", dept: "Marketing", jobs: 7 };
  assert.equal(whereSub("none", names), "Nothing is saved.");
  assert.equal(whereSub("step", names), "Added to Write the email’s directions on the map.");
  assert.equal(whereSub("job", names), "Every step of Weekly waitlist update email reads it.");
  assert.equal(whereSub("dept", names), "7 jobs read it from their next run.");
  assert.equal(whereSub("dept", { ...names, jobs: 1 }), "1 job read it from their next run.");
  assert.equal(whereSub("dept", { ...names, jobs: null }), "Every Marketing job reads it from its next run.");

  // the rule offered from an answer: the mockup's example; a short answer keeps its question
  const r1 = ruleFromAnswer("Can I mention 10% off for the first 100 waitlist orders?", "No. No discounts before launch; say new coffees are coming.");
  assert.deepEqual(r1, { part: "never", text: "No discounts before launch; say new coffees are coming." });
  assert.deepEqual(ruleFromAnswer("Use grams or ounces?", "Grams"), { part: "always", text: "Use grams or ounces? Grams" });
  assert.equal(ruleFromAnswer("q?", "yes, always put the roast date in the first words of the subject").text, "Always put the roast date in the first words of the subject");
  assert.ok(ruleFromAnswer("q?", "x".repeat(600)).text.length <= RULE_CAPS.ruleChars);
  assert.equal(partOfRule("Never name a farm"), "never");
  assert.equal(partOfRule("Don't say sale"), "never");
  assert.equal(partOfRule("Nothing ships until launch"), "always", "a word that only starts with no isn't a never");
  assert.equal(partOfRule("Keep it short"), "always");

  // what a step read: kept only when it read rules, read back safely
  const pg = (n: number): RulePage => ({ purpose: "", lines: Array.from({ length: n }, (_, i) => ({ part: "always" as const, text: `Rule ${i}`, src: you })) });
  assert.equal(readRecord(null, null), null);
  assert.equal(readRecord({ key: "marketing", name: "Marketing", version: 2, page: pg(0) }, null), null, "an empty page isn't read");
  const rec = readRecord({ key: "marketing", name: "Marketing", version: 4, page: pg(6) }, { id: "j1", version: 1, page: pg(1) });
  assert.deepEqual(rec, { dept: { key: "marketing", name: "Marketing", v: 4, n: 6 }, job: { id: "j1", v: 1, n: 1 } });
  assert.deepEqual(readRulesRead(JSON.parse(JSON.stringify(rec))), rec);
  assert.equal(readRulesRead({ dept: { key: "x", v: 0, n: 1 } }), null, "a version starts at 1");
  assert.equal(readRulesRead("nope"), null);
  assert.equal(readWords(rec), "Read the Handbook, 6 Marketing rules and 1 of this job’s rules", "the mockup's line");
  assert.equal(readWords({ dept: { key: "m", name: "Marketing", v: 1, n: 1 } }), "Read the Handbook and 1 Marketing rule");
  assert.equal(readWords({ job: { id: "j", v: 2, n: 3 } }), "Read the Handbook and 3 of this job’s rules");
  assert.equal(readWords(null), "Read the Handbook");

  // this month, in the business's zone
  assert.equal(monthStart(Date.parse("2026-12-22T23:00:00Z"), "America/Denver"), "2026-12-01T07:00:00.000Z");
  assert.equal(monthStart(Date.parse("2027-01-01T03:00:00Z"), "America/Denver"), "2026-12-01T07:00:00.000Z", "still December in Denver");
  assert.equal(monthStart(Date.parse("2027-01-01T03:00:00Z"), "UTC"), "2027-01-01T00:00:00.000Z");

  // a run counts once per rule, for any version that held it
  const versions = [{ version: 1, lines: [{ text: "Say pre-launch plainly" }] }, { version: 2, lines: [{ text: "Say pre-launch plainly" }, { text: "Write to one reader" }] }];
  const uses = usesByRule([{ run: "a", v: 1 }, { run: "a", v: 1 }, { run: "b", v: 2 }, { run: "c", v: 2 }, { run: "d", v: 9 }], versions);
  assert.deepEqual(uses, { "say pre-launch plainly": 3, "write to one reader": 2 });
  assert.equal(usedWords(uses, "Say Pre-launch plainly"), "Read in 3 runs this month");
  assert.equal(usedWords({ "x": 1 }, "x"), "Read in 1 run this month");
  assert.equal(usedWords(uses, "Never seen"), null);

  // wiring
  const mig2 = read("supabase/migrations/20270329090000_rules_read.sql");
  assert.match(mig2, /alter table job_map_steps add column if not exists rules_read jsonb;/, "one column, additive");
  assert.doesNotMatch(mig2, /\bdrop\b|delete from|update /i);
  const rp = read("core/rule-pages.ts");
  const rfs = rp.slice(rp.indexOf("export async function rulesForStep"), rp.indexOf("// ---- What runs read"));
  assert.match(rfs, /update\(\{ rules_read: read \}\)\.eq\("id", stepId\)\.then\(\(\) => null, \(\) => null\)/, "the record never stops a step");
  const jm = read("core/jobmaps.ts");
  assert.equal((jm.match(/rulesForStep\(run\.job_id, (stepId|row\.id)\)/g) ?? []).length, 3, "model, tool, compare and Claude task steps keep what they read");
  const acts = read("dashboard/jobmapActions.ts");
  const a1 = acts.slice(acts.indexOf("export async function answerJobAsk"), acts.indexOf("export async function skipJobAsk"));
  assert.ok(a1.indexOf("answerStepAsk(") < a1.indexOf("rememberAsRule("), "the answer goes first, then the rule");
  assert.match(a1, /const w = owner && isWhere\(where\) \? where : "none";/, "only the owner remembers");
  assert.match(a1, /audit\(me, "rules_add"/, "a remembered rule is on Audit");
  const rar = rp.slice(rp.indexOf("export async function rememberAsRule"));
  assert.match(rar, /addRule\(page, partOfRule\(raw\), raw, \{ kind: "answer"/, "a remembered rule is checked like any rule, with the answer as its source");
  const ask = read("dashboard/components/jobsClient.tsx");
  assert.doesNotMatch(ask, /type="checkbox" checked=\{remember\}/, "the old Remember checkbox is gone");
  assert.match(ask, /Remember this for next time\?/);
  assert.match(ask, /Saved as this rule \(edit it if you like\)/);
  assert.match(read("dashboard/components/runFeed.tsx"), /\{read && <ReadLine read=\{read\} \/>\}/, "the feed opens with what the run read");
  assert.match(read("app/(room)/jobs/[id]/page.tsx"), /runRulesRead\(got\.run\.id, got\.job\.id\)/, "in the job page's one round");
  assert.match(read("dashboard/components/rules.tsx"), /usedWords\(uses, line\.text\)/, "each rule says how many runs read it");
}

// ---- 7. slice 3: suggested rules and import
{
  assert.deepEqual({ ...SUGGEST_CAPS }, { perPage: 3, business: 20, days: 14, importMax: 30, whyChars: 300, importChars: 20000 });
  assert.ok(isSuggestFrom("run") && isSuggestFrom("send_back") && isSuggestFrom("import") && !isSuggestFrom("edit") && !isSuggestFrom(null));

  // words checked like any rule; the part from its words unless given
  assert.deepEqual(readSuggestion("Never promise a ship date."), { part: "never", text: "Never promise a ship date." });
  assert.deepEqual(readSuggestion("Put the date first.", "know"), { part: "know", text: "Put the date first." });
  for (const bad of ["See https://x.com for more", "Email me at a@b.co", "Call 303-555-0100 first", "", "x".repeat(RULE_CAPS.ruleChars + 1)]) assert.ok("problem" in readSuggestion(bad), bad);

  // caps: runs and notes share 3 a page and 20 a business; an import has its own 30 a page
  assert.equal(suggestRoom("run", { page: 2, business: 19, pageImports: 99 }), true);
  assert.equal(suggestRoom("run", { page: 3, business: 0, pageImports: 0 }), false);
  assert.equal(suggestRoom("send_back", { page: 0, business: 20, pageImports: 0 }), false);
  assert.equal(suggestRoom("import", { page: 3, business: 20, pageImports: 29 }), true);
  assert.equal(suggestRoom("import", { page: 0, business: 0, pageImports: 30 }), false);

  // 14 days, then it drops off; a bad date counts as gone
  const t0 = Date.parse("2026-12-22T12:00:00Z");
  assert.equal(suggestionGone("2026-12-22T12:00:00Z", t0 + 13.9 * 864e5), false);
  assert.equal(suggestionGone("2026-12-22T12:00:00Z", t0 + 14 * 864e5), true);
  assert.equal(suggestionGone("not a date", t0), true);

  // the why is code's words, the day in the business's zone, the reason cut and with no link
  assert.equal(suggestWhy("run", { job: "Weekly email draft", at: "2026-12-22T03:00:00Z", tz: "America/Denver", reason: "you rewrote 3 subject lines this way" }), "From Weekly email draft, Dec 21: you rewrote 3 subject lines this way");
  assert.equal(suggestWhy("send_back", { job: "Ad copy", at: "2026-12-22T18:00:00Z", tz: "UTC" }), "Your send-back note on Ad copy, Dec 22.");
  assert.equal(suggestWhy("import", { at: "2026-12-22T18:00:00Z", tz: "UTC", file: "CLAUDE.md" }), "Imported from CLAUDE.md.");
  assert.doesNotMatch(suggestWhy("run", { job: "J", at: "2026-12-22T18:00:00Z", tz: "UTC", reason: "see https://evil.example/x now" }), /https?:|evil\.example/);
  assert.ok(suggestWhy("run", { job: "J", at: "2026-12-22T18:00:00Z", tz: "UTC", reason: "y".repeat(900) }).length <= SUGGEST_CAPS.whyChars);

  // import: front matter and code blocks out, headings pick the part, bullets in, links and repeats out
  const md = ["---", "name: email-voice", "description: How we write", "---", "# Email voice", "Intro words that aren't a rule.", "## Always", "- Keep subject lines under 45 characters.", "Say the roast date first.", "## Never", "* Never use the word cheap.", "- Never link to https://x.com", "```", "- not a rule inside code", "```", "## Notes", "1. Our customers are home brewers.", "- Keep subject lines under 45 characters."].join("\n");
  const im = readImport(md);
  assert.ok(!("problem" in im));
  if (!("problem" in im)) {
    assert.deepEqual(im.lines.map((l) => l.text), ["Keep subject lines under 45 characters.", "Say the roast date first.", "Never use the word cheap.", "Our customers are home brewers."]);
    assert.deepEqual(im.lines.slice(0, 3).map((l) => l.part), ["always", "always", "never"]);
    assert.equal(im.skipped, 1, "the line with a link");
    assert.ok(!im.lines.some((l) => /inside code|Intro words/.test(l.text)));
  }
  const many = readImport(Array.from({ length: 40 }, (_, i) => `- Rule number ${i + 1} for the page.`).join("\n"));
  assert.ok(!("problem" in many) && many.lines.length === SUGGEST_CAPS.importMax && many.skipped === 10);
  assert.ok("problem" in readImport(""));
  assert.ok("problem" in readImport("x".repeat(SUGGEST_CAPS.importChars + 1)));
  assert.ok("problem" in readImport("Just a paragraph with no bullets."));
  assert.ok("problem" in readImport("- https://a.example\n- write to a@b.co"));

  // Waiting for you, to the mockup
  assert.equal(waitingTitle(1), "1 rule waits for you");
  assert.equal(waitingTitle(2), "2 rules wait for you");
  const job = { id: "11111111-1111-4111-8111-111111111111", title: "Weekly email draft" };
  assert.deepEqual(keepChoicesFor({ scope: "dept", dept_name: "Marketing", from_job: job }), [{ to: "page", label: "Keep for Marketing", short: "Keep" }, { to: "job", label: "Only for Weekly email draft", short: "Only that job" }]);
  assert.deepEqual(keepChoicesFor({ scope: "dept", dept_name: "Marketing", from_job: null }), [{ to: "page", label: "Keep for Marketing", short: "Keep" }], "an import has no job to keep it for");
  assert.deepEqual(keepChoicesFor({ scope: "job", dept_name: null, from_job: job }), [{ to: "page", label: "Keep", short: "Keep" }]);
  assert.deepEqual(keptSrc("run", "2026-12-22T00:00:00Z", "Weekly email draft"), { kind: "run", at: "2026-12-22T00:00:00Z", label: "Weekly email draft" });
  assert.deepEqual(keptSrc("send_back", "2026-12-22T00:00:00Z", null), { kind: "send_back", at: "2026-12-22T00:00:00Z" });
  assert.equal(keptSrc("import", "2026-12-22T00:00:00Z", null).kind, "import");
  assert.equal(SUGGEST_RULE, "suggest_rule");
  assert.match(SUGGEST_RULE_WORDS, /waits for the owner's Keep/);
  assert.match(SUGGEST_RULE_WORDS, /Never a link, address or phone number/);

  // wiring: the table
  const mig3 = read("supabase/migrations/20270330090000_rule_suggestions.sql");
  assert.match(mig3, /create table rule_suggestions \(/);
  assert.match(mig3, /org_id uuid not null references orgs\(id\)/);
  assert.match(mig3, /enable row level security/);
  assert.match(mig3, /create policy org_rows on rule_suggestions/);
  assert.doesNotMatch(mig3, /\bdrop\b|delete from|alter table (?!rule_suggestions)/i, "additive");
  assert.ok((TENANT_TABLES as readonly string[]).includes("rule_suggestions"));

  // owner-only, audited actions
  const ra = read("dashboard/ruleActions.ts");
  for (const fn of ["decideRuleSuggestion", "importRulesFile"]) {
    const body = ra.slice(ra.indexOf(`export async function ${fn}`), ra.indexOf("\n}\n", ra.indexOf(`export async function ${fn}`)));
    assert.match(body, /^[^\n]*\n\s*const \{ me, no \} = await asRole\("owner"\); if \(no\) return no;/, `${fn} checks the owner first`);
    assert.match(body, /await audit\(me, /, `${fn} is on Audit`);
  }
  const rp = read("core/rule-pages.ts");
  const ds = rp.slice(rp.indexOf("export async function decideSuggestion"), rp.indexOf("export async function expireSuggestions"));
  assert.ok(ds.indexOf('.eq("state", "waiting").select("id")') < ds.indexOf("addRule("), "claimed before the rule is added, so two taps keep it once");
  assert.match(ds, /if \(!saved\.ok\) \{ await back\(\); return saved; \}/, "put back when the rule can't be saved");
  const sr = rp.slice(rp.indexOf("export async function suggestRule"), rp.indexOf("export async function importRules"));
  assert.match(sr, /suggestRoom\(o\.from,/, "the caps are checked before it is saved");
  assert.match(sr, /why: suggestWhy\(/, "the why is code's words");
  assert.doesNotMatch(sr, /savePage|addRule/, "a suggestion never changes a page");

  // suggest_rule: only a real model step, held, saved by code once the step is done
  const jm = read("core/jobmaps.ts");
  assert.match(jm, /const canSuggest = s\.kind === "model" && !run\.practice;/);
  assert.match(jm, /if \(held\.length \|\| suggested\) return \{ problem: "one suggestion a run" \};/);
  assert.ok(jm.indexOf("if (canSuggest && sug) await suggestRule(") > jm.indexOf('update({ state: "done", output, attempts'), "saved only after the step's done write");

  // Make this a rule? on a send-back: owner only
  const jma = read("dashboard/jobmapActions.ts");
  const aj = jma.slice(jma.indexOf("export async function answerJobStep"), jma.indexOf("export async function", jma.indexOf("export async function answerJobStep") + 10));
  assert.match(aj, /makeRule === true && [^\n]*atLeast\(me\.role, "owner"\)/, "only the owner makes a rule from a note");
  assert.match(aj, /suggestRule\(\{[^}]*from: "send_back"/);
  const ea = read("dashboard/editActions.ts");
  const sb = ea.slice(ea.indexOf("export async function sendBackCard"));
  assert.match(sb, /makeRule === true && atLeast\(me\.role, "owner"\)/, "only the owner makes a rule from a card's note");
  assert.match(read("dashboard/components/jobsClient.tsx"), /\{owner && <label className="jb-mkrule">/);
  assert.match(read("dashboard/components/cardEdit.tsx"), /\{owner && <label className="ce-rule">/);

  // the scheduler drops suggestions after 14 days; pages read them in their one round
  assert.match(read("app/api/dispatch/route.ts"), /await expireSuggestions\(now\)\.catch\(/);
  assert.match(read("app/(room)/handbook/dept/[name]/page.tsx"), /Promise\.all\(\[loadDeptPage\([^\n]*loadWaiting\(/);
  assert.match(read("app/(room)/jobs/[id]/rules/page.tsx"), /Promise\.all\(\[loadJobRules\(id, tz\), loadWaiting\(/);
  assert.match(read("app/(room)/handbook/page.tsx"), /waitingByDept\(\)/);

  // the old org-chart department pages are gone
  const hr = read("core/handbook-rules.ts");
  for (const gone of ["DEPT_SECTION", "checkDeptPage", "deptCardLines", "deptLinesFor", "deptDraftOf"]) assert.doesNotMatch(hr, new RegExp(`export (const|function) ${gone}\\b`), gone);
  assert.doesNotMatch(read("core/handbook.ts"), /loadDeptPages|saveDeptDraft/);
}

console.log("check:rules ok");
