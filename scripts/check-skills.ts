// Skills library (docs/skills.md, skills library slices 1, 2 and 3): the rules (caps, cleaning, change notes, counting uses and the
// Good share, the run's list and its tool) and the wiring (tables, owner-only actions, runs, lint, the agent page tab).
// Pure: reads source, no database, no network.
// Run: npm run check:skills
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  SKILL_CAPS, SKILL_TOOL, agentRoom, changeNote, cleanSkill, countUses, goodShare, libraryRoom, missingUses, onForWords, readFilter, sameWords, shortId,
  skillListBlock, stepLines, stepSkill, tidySteps, usesWords,
  cleanSuggestion, suggestionRoom, suggestionGone, diffLines, changedLines, stepsWithLine, fireSkillsBlock,
} from "../core/skill-rules";
import { skillReadTool } from "../core/skill-tool";
import { checkSkillFile, checkSkillEntry, readSkillIndex, readRef, refOf, updateFor, skillFileFor, idFromTitle, mergedLine, sha256, skillCatalogFile, type SkillFile } from "../core/skill-catalog-rules";
import { parseSkillMd, leftWords } from "../core/skill-md-rules";
import { packProblems, packSkillProblems, PACK_SKILLS } from "../core/pack-rules";
import { readdirSync } from "node:fs";
import { brandWords } from "./lib/brand.mjs";

const read = (p: string) => readFileSync(p, "utf8");
const known = new Set(["shopify_products", "klaviyo_lists"]);
const ok = { title: "Write a subject line", when: "Every campaign draft.", steps: "1. Name the product.\n2. Up to 6 words.", uses: ["klaviyo_lists"] };

// ---- caps (the spec's numbers)
assert.equal(SKILL_CAPS.library, 100); assert.equal(SKILL_CAPS.perAgent, 12); assert.equal(SKILL_CAPS.title, 60);
assert.equal(SKILL_CAPS.when, 160); assert.equal(SKILL_CAPS.steps, 4000); assert.equal(SKILL_CAPS.uses, 6);
assert.equal(SKILL_TOOL, "skill_read");

// ---- cleaning: tidied, refused whole over a cap or with an address, phone or link, uses only known tools
const c = cleanSkill({ ...ok, title: "  Write  a subject line ", steps: " 1. Name it.  \r\n\n\n\n2.   Short. " }, known);
assert.ok("skill" in c); assert.equal(c.skill.title, "Write a subject line"); assert.equal(c.skill.steps, "1. Name it.\n\n2. Short.");
assert.equal(tidySteps("a\n\n\n\nb"), "a\n\nb");
assert.match((cleanSkill({ ...ok, title: "" }, known) as { problem: string }).problem, /title/);
assert.match((cleanSkill({ ...ok, when: "" }, known) as { problem: string }).problem, /when to use/i);
assert.match((cleanSkill({ ...ok, steps: " " }, known) as { problem: string }).problem, /steps/);
assert.match((cleanSkill({ ...ok, title: "t".repeat(61) }, known) as { problem: string }).problem, /60 characters/);
assert.match((cleanSkill({ ...ok, when: "w".repeat(161) }, known) as { problem: string }).problem, /160/);
assert.match((cleanSkill({ ...ok, steps: "s".repeat(4001) }, known) as { problem: string }).problem, /4,000/, "over the cap is refused, never cut");
for (const bad of ["Email buyer@example.com", "Call 555-123-4567", "Open https://example.com", "See www.example.com"]) {
  assert.match((cleanSkill({ ...ok, steps: `1. ${bad}` }, known) as { problem: string }).problem, /address, a phone number or a link/, `refused: ${bad}`);
  assert.ok("problem" in cleanSkill({ ...ok, title: bad.slice(0, 40) }, known), `refused in the title: ${bad}`);
}
assert.match((cleanSkill({ ...ok, uses: ["shopify_refund"] }, known) as { problem: string }).problem, /Not a tool/, "only tools agents can be given");
assert.match((cleanSkill({ ...ok, uses: ["a", "b", "c", "d", "e", "f", "g"] }, known) as { problem: string }).problem, /at most 6/);
const dup = cleanSkill({ ...ok, uses: ["klaviyo_lists", "klaviyo_lists"] }, known);
assert.ok("skill" in dup && dup.skill.uses.length === 1, "a tool named twice counts once");
assert.ok("problem" in cleanSkill(null, known));

// ---- versions: what changed, worked out in code; no change makes no version
const w = { title: ok.title, when: ok.when, steps: ok.steps, uses: ok.uses };
assert.equal(changeNote(null, w), "First version");
assert.equal(changeNote(w, { ...w, steps: "1. x" }), "Changed the steps");
assert.equal(changeNote(w, { ...w, title: "T", when: "W", steps: "S" }), "Changed the title, when to use it and the steps");
assert.equal(changeNote(w, { ...w, steps: "x" }, "  Up to 6 words  "), "Up to 6 words", "the owner's own note wins");
assert.equal(changeNote(w, w, "n".repeat(200)).length, SKILL_CAPS.note);
assert.ok(sameWords(w, { ...w })); assert.ok(!sameWords(w, { ...w, uses: [] }));

// ---- room
assert.ok("ok" in libraryRoom(99)); assert.match((libraryRoom(100) as { problem: string }).problem, /100 skills/);
assert.ok("ok" in agentRoom(11)); assert.match((agentRoom(12) as { problem: string }).problem, /12 skills/);

// ---- in a run: the list (titles and when, by short id) and the tool that opens only those
assert.equal(shortId("0A1B2C3D-4e5f-6789-abcd-ef0123456789"), "0a1b2c3d");
assert.equal(skillListBlock([]), "", "no skills, nothing added to the prompt");
const runSkills = Array.from({ length: 14 }, (_, i) => ({ id: `id${i}`, short: `0000000${i.toString(16)}`.slice(-8), title: `Skill "${i}" <x>`, when: "When <it> fits", steps: `1. Step ${i}` }));
const block = skillListBlock(runSkills);
assert.equal((block.match(/<skill id=/g) ?? []).length, 12, "at most 12 listed");
assert.match(block, /never override the rules/); assert.match(block, /skill_read/);
assert.doesNotMatch(block, /Step 0/, "the steps are opened, not listed"); assert.doesNotMatch(block, /<x>|<it>/, "no markup from a title or when line");
const tool = skillReadTool(runSkills.slice(0, 3));
assert.equal(tool.id, "skill_read"); assert.equal(tool.group, "desk", "off Can do and out of playbooks"); assert.equal(tool.kind, "read"); assert.equal(tool.trusted, true);
const param = tool.params[0];
assert.ok(param.type === "enum" && param.options.length === 3, "the model picks one of its own skills by id");
const ctx = {} as Parameters<NonNullable<typeof tool.run>>[1];
(async () => {
  const got = await tool.run!({ skill: runSkills[1].short }, ctx);
  assert.deepEqual(got.data, { skill: runSkills[1].short, title: runSkills[1].title, when: runSkills[1].when, steps: runSkills[1].steps });
  const no = await tool.run!({ skill: "ffffffff" }, ctx);
  assert.match(JSON.stringify(no.data), /isn't one of your skills/);
})().catch((e) => { console.error(e); process.exit(1); });

// ---- counting: uses from skill_read steps, once per run; Good share after 3 rated
assert.equal(stepSkill({ skill: "0a1b2c3d" }), "0a1b2c3d"); assert.equal(stepSkill({ skill: "nope" }), null); assert.equal(stepSkill(null), null);
const counted = countUses([{ run_id: "r1", input: { skill: "aaaaaaaa" } }, { run_id: "r1", input: { skill: "aaaaaaaa" } }, { run_id: "r2", input: { skill: "aaaaaaaa" } }, { run_id: "r2", input: { skill: "bbbbbbbb" } }], { r1: "kit", r2: "nova" });
assert.deepEqual(counted.bySkill, { aaaaaaaa: 2, bbbbbbbb: 1 }, "a run that opened one twice counts once");
assert.deepEqual(counted.byAgent, { kit: { aaaaaaaa: 1 }, nova: { aaaaaaaa: 1, bbbbbbbb: 1 } });
assert.equal(usesWords(0), "Not used yet"); assert.equal(usesWords(1), "1 use"); assert.equal(usesWords(18), "18 uses");
assert.equal(goodShare(["a", "b"], { a: "good", b: "good" }).words, "Too early to tell");
assert.deepEqual(goodShare(["a", "b", "c", "d", "x"], { a: "good", b: "good", c: "not", d: "good" }), { good: 3, rated: 4, words: "3 of 4", tone: "good" });
assert.equal(goodShare(["a", "b", "c"], { a: "not", b: "not", c: "good" }).tone, "bad");
assert.deepEqual(missingUses(["a", "b"], ["b"]), ["a"]);
assert.equal(onForWords([]), "On for no one"); assert.equal(onForWords(["Kit", "Nova"]), "On for Kit, Nova"); assert.equal(onForWords(["A", "B", "C", "D"]), "On for A, B and 2 more");
assert.equal(readFilter("own"), "own"); assert.equal(readFilter("x"), "all");
assert.deepEqual(stepLines("1. One\n2) Two"), { ordered: true, lines: ["One", "Two"] });
assert.deepEqual(stepLines("Read it.\n2. Two"), { ordered: false, lines: ["Read it.", "2. Two"] });

// ---- wiring
const mig = read("supabase/migrations/20270214090000_skills.sql");
for (const t of ["skills", "skill_versions", "agent_skills"]) {
  assert.match(mig, new RegExp(`create table ${t} \\(\\n  id uuid primary key default gen_random_uuid\\(\\),\\n  org_id uuid not null references orgs\\(id\\)`), `${t} has org_id`);
  assert.match(mig, new RegExp(`alter table ${t} enable row level security`)); assert.match(mig, new RegExp(`create policy org_rows on ${t}`));
}
const ten = read("core/tenancy.ts");
for (const t of ["skills", "skill_versions", "agent_skills"]) assert.match(ten, new RegExp(`"${t}"`), `${t} is in TENANT_TABLES`);

const acts = read("dashboard/skillActions.ts");
for (const fn of ["newSkill", "saveSkill", "goBackSkillAt", "setSkillOn"]) {
  const body = acts.slice(acts.indexOf(`export async function ${fn}(`)).split("\nexport ")[0];
  assert.match(body, /const \{ me, no \} = await asRole\("owner"\); if \(no\) return no;/, `${fn} is owner only, checked first`);
  assert.match(body, /await audit\(me, /, `${fn} is on Audit`);
  assert.doesNotMatch(body, /router\.refresh/);
}
const skills = read("core/skills.ts").split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
assert.doesNotMatch(skills, /gateway|callWriteTool|trust_levels|grantTool/, "a skill grants nothing");
assert.match(read("dashboard/components/skills.tsx"), /^"use client";/); assert.doesNotMatch(read("dashboard/components/skills.tsx"), /router\.refresh\(/);

const built = read("core/built.ts");
assert.match(built, /opts\.memory \? skillsForRun\(agentId\)\.catch\(\(\) => \[\]\) : Promise\.resolve\(\[\]\)/, "skills come with the desk, and a failed read loads none");
assert.match(built, /skillListBlock\(skills\)/); assert.match(built, /skillReadTool\(skills\)/);
assert.doesNotMatch(built, /spec\.tools\.push|saveSpec/, "never saved on the spec");
assert.match(read("core/playbook.ts"), /t\.group !== "desk"/, "desk-group tools stay out of playbooks");

const lint = read("eslint.config.mjs");
for (const m of ["**/core/skills", "**/core/skill-rules", "**/core/skill-tool", "**/core/skills-catalog", "**/core/skill-catalog-rules", "**/core/skill-md-rules"]) assert.ok(lint.includes(`"${m}"`), `the gateway and integrations never import ${m}`);

const rules = read("dashboard/agent-page-rules.ts");
assert.match(rules, /AGENT_TABS = \["how", "desk", "skills", "score"\]/, "the Skills tab sits between Desk and Scoreboard");
const route = read("app/(room)/agents/[id]/page.tsx");
assert.match(route, /skillOn: me\.role === "owner" \? setSkillOn\.bind\(null, id\) : null/, "only the owner switches skills on the agent page");
const page = read("app/(room)/skills/[id]/page.tsx");
assert.match(page, /act=\{owner \?/, "only the owner gets the skill page's taps");
assert.match(read("app/(room)/layout.tsx"), /href: "\/skills"[^\n]*label: "Skills"/, "Skills in the sidebar");
assert.ok(read("app/(room)/layout.tsx").indexOf('label: "Handbook"') < read("app/(room)/layout.tsx").indexOf('label: "Skills"'), "after Handbook");
assert.match(read("CLAUDE.md"), /- Skills \(`docs\/skills\.md`\)/, "the hard rule is written down");

// ---- slice 2: suggestions (one per finished run, waiting for the owner's Keep)
assert.equal(SKILL_CAPS.waitingPerAgent, 2); assert.equal(SKILL_CAPS.waitingPerBusiness, 10); assert.equal(SKILL_CAPS.suggestDays, 14); assert.equal(SKILL_CAPS.fireChars, 12000);
const liveW = { a1b2c3d4: { title: "Write a subject line", when: "Every campaign draft.", steps: "1. Lead with the offer.\n2. Up to 9 words.", uses: ["klaviyo_lists"] } };
const opened = new Set(["a1b2c3d4"]);
// a new skill: cleaned like the owner's, but never with Uses (those are the owner's to name)
const sn = cleanSuggestion({ title: "Answer a where-is-my-order email", when: "When a customer asks about an order.", steps: "1. Look up the order.", uses: ["klaviyo_lists"] }, opened, liveW);
assert.ok("ok" in sn && sn.ok.kind === "new" && sn.ok.words.uses.length === 0, "a new suggestion carries no tools");
assert.match((cleanSuggestion({ title: "Call them", when: "Always", steps: "Ring 555-123-4567 first." }, opened, liveW) as { problem: string }).problem, /phone number|link/, "refused with a phone number");
assert.match((cleanSuggestion({ title: "See", when: "Always", steps: "Read https://example.com" }, opened, liveW) as { problem: string }).problem, /link/, "refused with a link");
// a change: only to a skill the run opened, only the steps, with a why; the title, when and Uses stay
const sc = cleanSuggestion({ id: "A1B2C3D4", steps: "1. Lead with the product.\n2. Up to 6 words.", why: "Two drafts were turned down for leading with the discount." }, opened, liveW);
assert.ok("ok" in sc && sc.ok.kind === "change" && sc.ok.words.title === "Write a subject line" && sc.ok.words.uses[0] === "klaviyo_lists");
assert.match((cleanSuggestion({ id: "a1b2c3d4", steps: "1. x", why: "y" }, new Set(), liveW) as { problem: string }).problem, /this run opened/, "a change needs a skill the run opened");
assert.match((cleanSuggestion({ id: "a1b2c3d4", steps: "1. x" }, opened, liveW) as { problem: string }).problem, /why/i);
assert.match((cleanSuggestion({ id: "a1b2c3d4", steps: liveW.a1b2c3d4.steps, why: "same" }, opened, liveW) as { problem: string }).problem, /same/);
assert.match((cleanSuggestion(null, opened, liveW) as { problem: string }).problem, /No skill/);
// caps: 2 waiting per agent, 10 per business; 14 days
assert.ok("ok" in suggestionRoom(1, 9)); assert.ok("problem" in suggestionRoom(2, 0)); assert.ok("problem" in suggestionRoom(0, 10));
const day = 864e5, now = Date.parse("2026-12-20T00:00:00Z");
assert.equal(suggestionGone(new Date(now - 13 * day).toISOString(), now), false); assert.equal(suggestionGone(new Date(now - 15 * day).toISOString(), now), true);
// the card's diff, worked out in code
const d = diffLines("1. A\n2. B\n3. C", "1. A\n2. B2\n3. C");
assert.deepEqual(changedLines(d), [{ kind: "del", text: "2. B" }, { kind: "add", text: "2. B2" }]);
assert.deepEqual(diffLines("", "x"), [{ kind: "add", text: "x" }]);
// a kept lesson as the last step: numbered when the steps are, refused past the cap
assert.equal(stepsWithLine("1. A\n2. B", " Keep it short. "), "1. A\n2. B\n3. Keep it short.");
assert.equal(stepsWithLine("Do A.", "Then B."), "Do A.\nThen B.");
assert.equal(stepsWithLine("x".repeat(3995), "too long"), null);
// an agent that runs in Claude: its skills whole, fenced, within 12,000 characters
const fb = fireSkillsBlock([{ short: "a1b2c3d4", title: "T", when: "W", steps: "1. <b>x</b>" }]);
assert.match(fb, /<skill id="a1b2c3d4" title="T" when="W">\n1\. bx\/b\n<\/skill>/, "steps can't open or close a tag");
assert.match(fb, /never override the rules/); assert.equal(fireSkillsBlock([]), "");
assert.ok(fireSkillsBlock(Array.from({ length: 12 }, (_, i) => ({ short: `0000000${i}`.slice(-8), title: "T", when: "W", steps: "s".repeat(3900) }))).length <= SKILL_CAPS.fireChars);

// ---- slice 2 wiring
const migS2 = read("supabase/migrations/20270215090000_skill_suggestions.sql");
assert.match(migS2, /create table skill_suggestions[\s\S]*org_id uuid not null/); assert.match(migS2, /enable row level security/); assert.match(migS2, /create policy org_rows on skill_suggestions/);
assert.match(read("core/tenancy.ts"), /"skill_suggestions"/);
const runner2 = read("core/runner.ts");
assert.match(runner2, /skill: \{ type: "object"[^\n]*description: SKILL_FIELD_WORDS \}/, "finish offers one skill on the desk's finish only");
const runs2 = read("core/runs.ts");
assert.match(runs2, /if \(res\.skill !== undefined\) memoryNote \+= await suggestSkill\(agentId, run\.id, res\.skill, res\.outside \?\? true\)/, "withRun saves it, marked from outside unless the run read nothing outside");
assert.match(runs2, /if \(memory && res\.status === "ok"/, "only from a run that finished ok");
const sk2 = read("core/skills.ts");
assert.match(sk2, /opened: await openedIn\(runId\)/, "a run's change only to a skill it opened (its own skill_read steps)");
assert.match(sk2, /suggestionRoom\(/); assert.match(sk2, /suggestionGone\(/);
assert.match(sk2, /export async function keepSuggestion[\s\S]*?createSkill\([^)]*"agent"/, "Keep makes the skill through the owner's own path");
assert.doesNotMatch(sk2.split("export async function saveSkillSuggestion")[1].split("export async function")[0], /skill_versions|agent_skills|setAgentSkill/, "saving a suggestion changes no skill and switches nothing on");
const acts2 = read("dashboard/skillActions.ts");
for (const f of ["keepSkillSuggestion", "discardSkillSuggestion", "lessonToSkill"]) assert.match(acts2, new RegExp(`export async function ${f}\\([^)]*\\)[^{]*\\{\\n  const \\{ me, no \\} = await asRole\\("owner"\\)`), `${f} is the owner's`);
const ca2 = read("core/claude-agents.ts");
assert.match(ca2, /skills: fireSkillsBlock\(skills\) \|\| null/, "the fire note carries its skills");
assert.match(ca2, /opened: new Set\(s\?\.skills \?\? \[\]\)/, "finish_run changes only a skill its note carried");
assert.match(ca2, /if \(status !== "ok"\) skillNote/, "only from a session that finished ok");
const mcp2 = read("core/operator-mcp.ts");
assert.match(mcp2, /async function draftSkill[\s\S]*?saveSkillSuggestion\(raw, \{ agentId: null[\s\S]*?Nothing changes until the owner keeps it/, "draft_skill only waits for Keep");
assert.match(mcp2, /readWaiting\(\)\.catch\(\(\) => \[\]\)/, "list_waiting counts skill suggestions");

// ---- slice 3: built-in and community skill files, Import a SKILL.md, packs carry skills, update offers
const file = { id: "triage-a-review", kind: "skill", version: 2, author: "Someone", license: "AGPL-3.0-only", needs_operator: "0.1.0", title: "Triage a review", when: "A low review arrives.", steps: "1. Sort it.\n2. Draft a reply.", uses: ["shopify_products"] };
const fc = checkSkillFile(file, known, "0.1.0");
assert.ok("ok" in fc, JSON.stringify(fc)); assert.equal(fc.ok.title, "Triage a review");
const bad = (raw: unknown, re: RegExp) => { const r = checkSkillFile(raw, known, "0.1.0"); assert.ok("problems" in r, `refused: ${re}`); assert.ok(r.problems.some((p) => re.test(p)), `${re} in ${r.problems.join("; ")}`); };
bad({ ...file, id: "Bad Id" }, /^id/); bad({ ...file, kind: "agent" }, /kind/); bad({ ...file, version: 0 }, /version/);
bad({ ...file, author: "me@example" }, /author/); bad({ ...file, needs_operator: "9.0.0" }, /needs OPERATOR/);
bad({ ...file, steps: "Call (555) 123-4567 first." }, /address, a phone number or a link/);
bad({ ...file, steps: "See https://example.org" }, /link/);
bad({ ...file, uses: ["klaviyo_campaign_draft"] }, /Not a tool/);
bad({ ...file, playbook: [] }, /only words/); bad({ ...file, grants: ["x"] }, /only words/);
bad({ ...file, steps: "s".repeat(4001) }, /4,000/);
// the community index: its own skills list, bad lines left out with their reason, hash and id must match, never a built-in id
const text = JSON.stringify(file);
const idx = readSkillIndex(JSON.stringify({ packs: [], skills: [{ id: file.id, version: 2, sha256: sha256(text) }, { id: "BAD", version: 1, sha256: "x" }, { id: file.id, version: 2, sha256: sha256(text) }] }), 100_000);
assert.equal(idx.entries.length, 1); assert.equal(idx.problems.length, 2);
assert.deepEqual(readSkillIndex(JSON.stringify({ packs: [] }), 100_000), { entries: [], problems: [] }, "an index with no skills list is fine");
assert.ok("ok" in checkSkillEntry(idx.entries[0], text, known, "0.1.0", []));
assert.ok("problems" in checkSkillEntry(idx.entries[0], text + " ", known, "0.1.0", []), "a file that doesn't match its hash is refused");
assert.ok("problems" in checkSkillEntry(idx.entries[0], text, known, "0.1.0", [file.id]), "a built-in id is refused");
assert.ok("problems" in checkSkillEntry({ ...idx.entries[0], version: 3 }, text, known, "0.1.0", []), "the index's version must be the file's");
assert.equal(skillCatalogFile("a-b"), "skills/a-b.json");
// where a skill came from and its update: offered only for a higher version, never for one of your own
assert.equal(refOf("a-b", 2), "a-b@2"); assert.deepEqual(readRef("a-b@2"), { id: "a-b", version: 2 }); assert.equal(readRef("nope"), null);
const f2 = fc.ok as SkillFile;
assert.equal(updateFor({ source: "community", source_ref: "triage-a-review@1" }, { builtin: [], community: [f2] })?.version, 2);
assert.equal(updateFor({ source: "community", source_ref: "triage-a-review@2" }, { builtin: [], community: [f2] }), null);
assert.equal(updateFor({ source: "own", source_ref: "triage-a-review@1" }, { builtin: [f2], community: [f2] }), null);
assert.equal(updateFor({ source: "builtin", source_ref: "triage-a-review@1" }, { builtin: [], community: [f2] }), null, "a built-in skill is offered only built-in versions");
// export: a skill file that passes the same checks
const ex = skillFileFor({ title: "Write a subject line", when: "Every draft.", steps: "1. Short.", uses: [] }, { appVersion: "0.1.0" });
assert.equal(ex.id, "write-a-subject-line"); assert.equal(ex.author, "Your name"); assert.ok("ok" in checkSkillFile(ex, known, "0.1.0"));
assert.equal(idFromTitle("Summarize the week’s numbers"), "summarize-the-week-s-numbers");
assert.equal(mergedLine({ merged: "2026-12-07", pr: 6 }), "Merged Dec 7, pull request #6"); assert.equal(mergedLine({ merged: null, pr: null }), "From Operator-A/packs");
// the built-in files: every one passes, ids match file names, no business words
const appV = JSON.parse(read("package.json")).version as string;
const toolIds = new Set([...read("core/tools/catalog.ts").matchAll(/id: "([a-z0-9_]+)"/g)].map((m) => m[1]));
const builtFiles = readdirSync("skills").filter((f) => f.endsWith(".json"));
assert.ok(builtFiles.length >= 5 && builtFiles.length <= 8, "5 to 8 built-in skills");
const catalogSrc = read("core/skills-catalog.ts");
const brand = brandWords();
for (const f of builtFiles) {
  const raw = JSON.parse(read(`skills/${f}`));
  const r = checkSkillFile(raw, toolIds, appV);
  assert.ok("ok" in r, `skills/${f}: ${"problems" in r ? r.problems.join("; ") : ""}`);
  assert.equal(`${raw.id}.json`, f, `skills/${f} is named for its id`);
  assert.ok(catalogSrc.includes(`@/skills/${f}`), `skills/${f} is listed in core/skills-catalog.ts`);
  for (const w of brand) assert.doesNotMatch(read(`skills/${f}`), w, `skills/${f} names a business`);
}
// Import a SKILL.md: name and description become title and when, code blocks, links and addresses left out and named
const md = `---\nname: weekly-numbers\ndescription: Monday reports. Lead with the one number that moved most and why.\n---\n# Weekly numbers\n\n1. Pull the numbers.\n2. Run the script:\n\n\`\`\`python\nprint(1)\n\`\`\`\n\n3. See [the guide](https://example.org/guide) and [calc](scripts/calc.py).\n4. Ask ops@example.org or call 555-123-4567.\n`;
const pm = parseSkillMd(md);
assert.ok("ok" in pm, JSON.stringify(pm));
assert.equal(pm.ok.title, "Weekly numbers"); assert.equal(pm.ok.when, "Monday reports. Lead with the one number that moved most and why.");
assert.doesNotMatch(pm.ok.steps, /print|https?:|@|555|\.py\)|# Weekly/); assert.match(pm.ok.steps, /3\. See the guide and calc\./);
assert.deepEqual(pm.ok.left, ["1 code block", "1 file (calc.py)", "1 link", "2 addresses or phone numbers"]);
assert.ok("skill" in cleanSkill({ ...pm.ok, uses: [] }, known), "an import passes cleanSkill");
assert.equal(leftWords([]), null); assert.equal(leftWords(["1 link"]), "Left out: 1 link");
assert.match((parseSkillMd("---\nname: x\n---\nsteps") as { problem: string }).problem, /description/);
assert.match((parseSkillMd("no front matter at all") as { problem: string }).problem, /name/);
assert.match((parseSkillMd(`---\nname: x\ndescription: y\n---\n${"a ".repeat(2100)}`) as { problem: string }).problem, /4,000/);
const long = parseSkillMd(`---\nname: x\ndescription: >\n  ${"word ".repeat(50)}\n---\nDo it.`);
assert.ok("ok" in long && long.ok.when.length <= SKILL_CAPS.when && long.ok.left.some((l) => /shortened/.test(l)), "a long description is shortened and says so");
// packs carry skills: words only, up to 4, each through cleanSkill, never Uses
assert.equal(PACK_SKILLS, 4); assert.deepEqual(packSkillProblems(undefined), []);
assert.deepEqual(packSkillProblems([{ title: "Do a thing", when: "When.", steps: "1. Do." }]), []);
assert.ok(packSkillProblems([{ title: "Do a thing", when: "When.", steps: "1. Do.", uses: ["x"] }]).some((p) => /only title, when and steps/.test(p)));
assert.ok(packSkillProblems([{ title: "Do a thing", when: "When.", steps: "Visit www.example.org" }]).some((p) => /link/.test(p)));
assert.ok(packSkillProblems(Array.from({ length: 5 }, (_, i) => ({ title: `T${i}`, when: "w", steps: "s" }))).some((p) => /at most 4/.test(p)));
assert.ok(packSkillProblems([{ title: "Same", when: "w", steps: "s" }, { title: "same", when: "w", steps: "s" }]).some((p) => /twice/.test(p)));
assert.match(read("core/pack-rules.ts"), /out\.push\(\.\.\.packSkillProblems\(p\.skills\)\)/, "packProblems checks an agent pack's skills");
void packProblems;
// wiring: adding, importing and taking an update are the owner's, land on for no one, and an update is never applied by itself
const acts3 = read("dashboard/skillActions.ts");
for (const f of ["addCatalogSkill", "importSkillMd", "takeSkillUpdate"]) assert.match(acts3, new RegExp(`export async function ${f}\\([^)]*\\)[^{]*\\{\\n  const \\{ me, no \\} = await asRole\\("owner"\\)`), `${f} is the owner's`);
const sk3 = read("core/skills.ts");
for (const f of ["addFromFile", "importSkill"]) assert.doesNotMatch(sk3.split(`export async function ${f}`)[1].split("export async function")[0], /setAgentSkill|agent_skills/, `${f} switches it on for no one`);
assert.match(sk3, /export async function installPackSkills[\s\S]*?createSkill\(\{ \.\.\.k, uses: \[\] \}/, "a pack's skills carry no Uses");
assert.match(read("core/pack-install.ts"), /installPackSkills\(pack\.skills, plan\.agentId[\s\S]*?\.catch\(\(\) => 0\)/, "an agent pack's skills are added on for its agent, never failing the install");
for (const f of ["core/skills-catalog.ts", "dashboard/skills.ts", "core/runs.ts", "core/built.ts", "core/operator-mcp.ts", "app/api/dispatch/route.ts"]) assert.doesNotMatch(read(f), /takeUpdate\(/, `${f} never takes an update: only the owner's tap does`);
assert.doesNotMatch(read("core/skills-catalog.ts"), /method: "(POST|PUT|PATCH|DELETE)"/, "the catalog only reads");
assert.match(read("core/skills-catalog.ts"), /redirect: "error"/, "no redirects");
assert.match(read("app/(room)/skills/browse/page.tsx"), /act=\{owner \?/, "Browse more adds only for the owner");
assert.doesNotMatch(read("dashboard/components/skills.tsx"), /skill-catalog-rules/, "the client never loads the catalog rules (node:crypto)");

console.log("check:skills passed");
