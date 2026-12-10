// Skills library (docs/skills.md, skills library slice 1): the rules (caps, cleaning, change notes, counting uses and the
// Good share, the run's list and its tool) and the wiring (tables, owner-only actions, runs, lint, the agent page tab).
// Pure: reads source, no database, no network.
// Run: npm run check:skills
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  SKILL_CAPS, SKILL_TOOL, agentRoom, changeNote, cleanSkill, countUses, goodShare, libraryRoom, missingUses, onForWords, readFilter, sameWords, shortId,
  skillListBlock, stepLines, stepSkill, tidySteps, usesWords,
} from "../core/skill-rules";
import { skillReadTool } from "../core/skill-tool";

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
const mig = read("supabase/migrations/20270213090000_skills.sql");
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
for (const m of ["**/core/skills", "**/core/skill-rules", "**/core/skill-tool"]) assert.ok(lint.includes(`"${m}"`), `the gateway and integrations never import ${m}`);

const rules = read("dashboard/agent-page-rules.ts");
assert.match(rules, /AGENT_TABS = \["how", "desk", "skills", "score"\]/, "the Skills tab sits between Desk and Scoreboard");
const route = read("app/(room)/agents/[id]/page.tsx");
assert.match(route, /skillOn: me\.role === "owner" \? setSkillOn\.bind\(null, id\) : null/, "only the owner switches skills on the agent page");
const page = read("app/(room)/skills/[id]/page.tsx");
assert.match(page, /act=\{owner \?/, "only the owner gets the skill page's taps");
assert.match(read("app/(room)/layout.tsx"), /href: "\/skills"[^\n]*label: "Skills"/, "Skills in the sidebar");
assert.ok(read("app/(room)/layout.tsx").indexOf('label: "Handbook"') < read("app/(room)/layout.tsx").indexOf('label: "Skills"'), "after Handbook");
assert.match(read("CLAUDE.md"), /- Skills \(`docs\/skills\.md`\)/, "the hard rule is written down");

console.log("check:skills passed");
