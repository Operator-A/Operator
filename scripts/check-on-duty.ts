// check:on-duty (card 188, docs/org-schedule.md): no path puts an agent on duty without an approved
// playbook. The rule is tested here, and every write that turns agents.enabled on is one of the two
// reviewed paths: setEnabled (which checks the rule) and the first job (which approves first).
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { onDutyProblem } from "../core/on-duty-rules";

assert.equal(onDutyProblem("Morgan", [{ status: "approved" }]), null);
assert.equal(onDutyProblem("Morgan", [{ status: "proposed" }, { status: "approved" }]), null);
assert.match(onDutyProblem("Morgan", [])!, /no approved playbook/);
assert.match(onDutyProblem("Morgan", [{ status: "proposed" }, { status: "retired" }])!, /no approved playbook/);
assert.match(onDutyProblem("Morgan", null)!, /can't be read/, "unreadable playbooks keep it off duty");

// every place code turns an agent on duty
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(f) ? [p] : []; });
const hits: string[] = [];
for (const f of ["app", "dashboard", "core", "ee", "agents", "integrations"].flatMap(walk)) {
  const src = readFileSync(f, "utf8");
  for (const m of src.matchAll(/update\(\{\s*enabled:\s*(true|on)\b/g)) {
    const fn = [...src.slice(0, m.index).matchAll(/export async function (\w+)/g)].pop()?.[1] ?? "?";
    hits.push(`${f}:${fn}`);
  }
}
// the one other path: the owner's save of a job map switches on the Claude tasks its steps name (decided 2026-12-14); a
// Claude task never goes on duty, so it switches on only rows that run in Claude, and only saveJob calls it
assert.deepEqual(hits.sort(), ["core/claude-tasks.ts:enableTasks", "dashboard/actions.ts:setEnabled"], "a new path turns agents on duty: it must check onDutyProblem");
{
  const ct = readFileSync("core/claude-tasks.ts", "utf8");
  assert.match(ct.slice(ct.indexOf("export async function enableTasks")), /update\(\{ enabled: true \}\)\.in\("id", \[\.\.\.new Set\(ids\)\]\)\.eq\("runs_on", "claude"\)/, "only rows that run in Claude");
  const callers = ["app", "dashboard", "core", "ee", "agents", "integrations"].flatMap(walk).filter((f) => /\benableTasks\(/.test(readFileSync(f, "utf8")) && f !== "core/claude-tasks.ts");
  assert.deepEqual(callers, ["core/jobmaps.ts"], "only the owner's save of a map (saveJob) switches tasks on");
}
const actions = readFileSync("dashboard/actions.ts", "utf8");
const setEnabled = actions.slice(actions.indexOf("export async function setEnabled"), actions.indexOf("\n}\n", actions.indexOf("export async function setEnabled")));
assert.match(setEnabled, /onDutyProblem\(/, "setEnabled checks the playbook before putting an agent on duty");
assert.doesNotMatch(actions, /export async function startFirstJob/, "setup's first run left with the agents (decided 2026-12-13)");
assert.doesNotMatch(actions, /export async function turnOnOrg/, "the bulk turn-on is gone");
// a Claude task never goes on duty by itself: it starts only as a job step (decided 2026-12-14)
assert.match(setEnabled, /is a Claude task: it starts only as a step in a job/, "setEnabled refuses a Claude task");
assert.ok(!existsSync("dashboard/runs-on-rules.ts"), "the agent runs-on picker is gone");
console.log("check:on-duty ok");
