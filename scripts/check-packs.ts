// Packs (core/pack-rules.ts, core/packs.ts, docs/packs.md): `npm run check:packs`. Pure: no database.
// Since the clean slate (jobs slice 2 part 3d, decided 2026-12-13) the only pack left is setup's Chief of Staff: one JSON
// file, read only by core/packs.ts, naming only core's tools, installing switched off and never granting an action. The
// department and agent packs, their install, market and upload code stay gone.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { packProblems, versionAtLeast, PACK_MAX_BYTES } from "../core/pack-rules";
import { crewProblems, installRows } from "../core/install-rules";
import { SETUP_PACK } from "../core/packs";
import { SETUP_AGENT } from "../core/setup-rules";
import { TOOLS } from "../core/tools/catalog";
import { OPERATOR_VERSION } from "../core/version";
import { brandWords } from "./lib/brand.mjs";

const exists = (f: string) => { try { statSync(f); return true; } catch { return false; } };

// ---- packs/ holds setup's one pack, as data, and one reader lists it
assert.deepEqual(readdirSync("packs"), ["chief-of-staff.json"], "only setup's Chief of Staff pack is left");
assert.match(readFileSync("core/packs.ts", "utf8"), /from "@\/packs\/chief-of-staff\.json"/, "core/packs.ts reads it");
const walk = (d: string): string[] => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx|mjs)$/.test(n) ? [p] : []; });
for (const f of ["core", "agents", "dashboard", "app", "integrations", "ee", "scripts"].flatMap(walk)) {
  if (f === "core/packs.ts" || f === "scripts/check-packs.ts") continue;
  assert.doesNotMatch(readFileSync(f, "utf8"), /from "(@\/|(\.\.\/)+)packs\//, `${f} reads packs/: only core/packs.ts does`);
}

// ---- what the clean slate removed stays gone
for (const gone of [
  "templates", "packs/index.ts", "core/templates.ts", "core/pack-install.ts", "core/pack-install-rules.ts", "core/org-packs.ts",
  "core/pack-market-rules.ts", "core/pack-market-view.ts", "core/pack-update-rules.ts", "core/pack-upload-rules.ts",
  "core/pack-card-rules.ts", "core/pack-catalog-rules.ts", "core/tasks.ts", "core/task-rules.ts", "core/task-install-rules.ts",
  "core/first-job-rules.ts", "core/start-rules.ts", "core/crew-rules.ts", "tasks/catalog.json", "dashboard/firstJob.ts",
]) assert.ok(!exists(gone), `${gone} is gone`);
const pkg = readFileSync("package.json", "utf8");
for (const s of ["check:templates", "check:pack-install", "check:pack-catalog", "check:tasks", "check:task-install", "check:first-job"]) assert.ok(!pkg.includes(`"${s}"`), `${s} is gone`);
assert.doesNotMatch(readFileSync("core/operator-mcp-rules.ts", "utf8"), /list_packs/, "the MCP list_packs tool went with the packs");

// ---- setup's pack on its own
const file = JSON.parse(readFileSync("packs/chief-of-staff.json", "utf8"));
assert.deepEqual(packProblems(file, OPERATOR_VERSION), [], "its shape");
assert.equal(SETUP_PACK.id, "chief-of-staff");
assert.deepEqual(SETUP_PACK.agents.map((a) => a.id), [SETUP_AGENT], "it holds setup's agent only");
const text = JSON.stringify(SETUP_PACK);
for (const re of brandWords()) assert.doesNotMatch(text, re, "it names no business");
assert.doesNotMatch(text, /\b(coffee|roast\w*|green lots?)\b/i, "it is generic");
assert.deepEqual(crewProblems(SETUP_PACK), [], "it installs");
for (const a of SETUP_PACK.agents) for (const tool of (SETUP_PACK.specs[a.id] as { tools: string[] }).tools) {
  assert.ok(TOOLS[tool], `${a.id} names ${tool}, which isn't a core tool`);
  assert.notEqual(TOOLS[tool].kind, "action", `${a.id}: setup's pack grants no action`);
}
assert.ok(!("projects" in (SETUP_PACK as object)), "no project templates");
const rows = installRows(SETUP_PACK.id, SETUP_PACK);
assert.ok(rows.agents.every((a) => a.enabled === false), "it installs off duty");
assert.ok(rows.agent_playbooks.every((p) => p.status === "proposed"), "its playbook waits for the owner");
assert.ok(!("crew_flow" in rows), "no chains install");
assert.ok(rows.agent_defs.every((d) => String(d.created_by).startsWith("pack:")), "install says where it came from");
const install = readFileSync("core/install.ts", "utf8");
assert.match(install, /if \(count\) throw new Error/, "setup's agent installs only into a business with no agents");
assert.doesNotMatch(install, /DEPT_PACKS|AGENT_PACKS|installPack/, "a new business starts empty");

// ---- a pack that reaches past its rights is refused
const refused = (f: (t: typeof SETUP_PACK) => void, why: RegExp) => { const t = structuredClone(SETUP_PACK); f(t); assert.match(crewProblems(t).join("; "), why); };
const spec = (t: typeof SETUP_PACK) => t.specs[SETUP_AGENT] as { tools: string[]; notionPages: unknown[] };
refused((t) => { spec(t).tools.push("send_money_now"); }, new RegExp(SETUP_AGENT));
const grantedAction = Object.values(TOOLS).find((t) => t.kind === "action" && t.agents === "granted")!;
refused((t) => { spec(t).tools.push(grantedAction.id); }, /only by an approver/);
refused((t) => { spec(t).notionPages = [{ id: "0123456789abcdef0123456789abcdef", label: "Ours" }]; }, /Notion pages/);
refused((t) => { t.agents[0].daily_budget_usd = 51; }, /daily budget/);

// ---- shape and version (the community skills catalog still uses versionAtLeast and PACK_MAX_BYTES)
const head = { id: "x-pack", kind: "department", version: 1, name: "X", about: "A pack.", author: "Someone", license: "MIT", needs_operator: "0.1.0" };
const deptShape = { ...head, departments: [], agents: [], seats: [], chains: [], goals: [], specs: {}, playbooks: {} };
assert.deepEqual(packProblems(deptShape, "0.1.0"), []);
assert.deepEqual(packProblems(null, "0.1.0"), ["a pack is an object"]);
assert.ok(packProblems({ id: "X", name: "", about: "" }, "0.1.0").length >= 6, "every missing field is named");
assert.match(packProblems({ ...deptShape, kind: "theme" }, "0.1.0").join(), /kind/);
assert.match(packProblems({ ...deptShape, needs_operator: "9.0.0" }, "0.1.0").join(), /needs OPERATOR 9\.0\.0 or newer/);
assert.match(packProblems({ ...deptShape, about: "x".repeat(PACK_MAX_BYTES) }, "0.1.0").join(), /at most 200 KB/);
assert.ok(versionAtLeast("0.2.0", "0.1.9") && versionAtLeast("1.0.0", "1.0.0") && !versionAtLeast("0.1.0", "0.1.1") && !versionAtLeast("0.10", "0.1.0"));

console.log("check:packs ok (setup's Chief of Staff only)");
