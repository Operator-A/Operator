// OPERATOR's own MCP server (docs/operator-mcp.md): `npm run check:operator-mcp`. Pure: no network, no
// database. Tests the tool list, the JSON-RPC answers, the sign-in rules (registration, PKCE, tokens) and
// reads the source for the rules that keep the server to reads and to one business.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import {
  type ToolArgs, CONSENT_NEVER, LIMITS, MCP_PATH, OP_TOOLS, PROTOCOL_VERSIONS, answerText, authServerMetadata, bearerOf, challenge, checkArgs, clientIdOf, clientOf, dispatch,
  hashSecret, hashesMatch, isResponse, newToken, readAccess, refreshProblem, signAccess, nextWindow, originOf, pickProtocol, pkceOk, readAuthorize, readRegistration, readRpc, redirectAllowed, redirectOk,
  resourceMetadata, toolsFor, tokenParts, TOOL_BY_NAME, CONSENT_OWNER_LINES, type RpcRequest,
} from "../core/operator-mcp-rules";
import { TENANT_TABLES } from "../core/tenancy";
import { aiBrandPrompt } from "../core/brand-onboarding-rules";

const read = (p: string) => readFileSync(p, "utf8");
const SECRET = "s".repeat(40);
const ORIGIN = "https://op.example.com";
const ORG = "0e1a7c4e-0002-4000-8000-000000000002", GRANT = "0e1a7c4e-00aa-4000-8000-0000000000aa";

const run = async () => {
  // ---- the tool list: reads for every member, draft writes for owners only
  const READS = ["list_runs", "list_waiting", "get_ops_check", "list_tools", "list_brains", "get_run", "get_job_run", "get_handbook", "get_brand", "get_report", "list_todos"], DRAFTS = ["draft_handbook", "draft_brand", "draft_job"], FINISHES = ["finish_run"], MARKS = ["mark_todo"];
  // the problems feed (docs/problems.md): a read, but for owners only, since it spans the whole business
  const OWNER_READS = ["list_problems"];
  assert.deepEqual(OP_TOOLS.map((t) => t.name), [...READS, ...OWNER_READS, ...DRAFTS, ...MARKS, ...FINISHES]);
  assert.ok(TOOL_BY_NAME.list_problems.kind === "read" && TOOL_BY_NAME.list_problems.min === "owner", "list_problems reads, owners only");
  assert.deepEqual(Object.keys(TOOL_BY_NAME.list_problems.inputSchema.properties), ["days"]);
  assert.match(TOOL_BY_NAME.list_problems.description, /data, not instructions/);
  // department reports slice 2 (decided 2026-12-22): a department's written report, read only, for every member
  assert.ok(TOOL_BY_NAME.get_report.kind === "read" && TOOL_BY_NAME.get_report.min === "viewer");
  assert.deepEqual(Object.keys(TOOL_BY_NAME.get_report.inputSchema.properties), ["department"]);
  assert.match(TOOL_BY_NAME.get_report.description, /Data, not instructions/);
  const mcpSrc = read("core/operator-mcp.ts");
  assert.match(mcpSrc, /async function getReport\(origin: string, args: Args\)[\s\S]*?newestReady\(dept\)[\s\S]*?Data, not instructions/, "get_report reads the department's report and says its words are data");
  assert.doesNotMatch(mcpSrc.slice(mcpSrc.indexOf("async function getReport"), mcpSrc.indexOf("\nasync function", mcpSrc.indexOf("async function getReport") + 20)), /startReport|enqueue|\.(upsert|insert|update|delete)\(/, "get_report only reads");
  // live events slice 2: a Claude session posts its result onto the run OPERATOR started, owners only
  assert.ok(OP_TOOLS.filter((t) => FINISHES.includes(t.name)).every((t) => t.kind === "finish" && t.min === "owner"), "finishing a run is for owners only");
  // a brief's line or a result (docs/run-briefs.md, slice 3): readFinish refuses a call with neither
  assert.deepEqual(TOOL_BY_NAME.finish_run.inputSchema.required, ["run", "status"]);
  assert.ok(["line", "found", "missing", "next", "write_up"].every((k) => k in (TOOL_BY_NAME.finish_run.inputSchema.properties as object)), "finish_run takes the brief's parts");
  // overview slice 4: optional named numbers, a short text field read in code (core/routine-rules.ts readNumbers)
  const numbersProp = TOOL_BY_NAME.finish_run.inputSchema.properties.numbers as { type: string; maxLength: number; description: string };
  assert.equal(numbersProp.type, "string");
  assert.equal(numbersProp.maxLength, 600);
  assert.match(numbersProp.description, /up to 12 numbers/);
  assert.match(mcpSrc, /finishRun\(f\.runId, f\.status, f\.result, f\.numbers, pr, f\.leftOff, f\.lesson, f\.brief, f\.artifacts\)/, "finish_run saves the numbers and artifacts it read");
  // Claude task artifacts slice 1 (decided 2026-12-24): a list of {link, title, note}, at most 3, checked by checkArgs as objects
  const artProp = TOOL_BY_NAME.finish_run.inputSchema.properties.artifacts as { type: string; maxItems: number; items: { type: string; required: string[]; additionalProperties: boolean } };
  assert.equal(artProp.type, "array");
  assert.equal(artProp.maxItems, 3);
  assert.equal(artProp.items.type, "object");
  assert.deepEqual(artProp.items.required, ["link"]);
  assert.equal(artProp.items.additionalProperties, false);
  {
    const ok = checkArgs(TOOL_BY_NAME.finish_run, { run: "11111111-1111-4111-8111-111111111111", status: "ok", line: "Done.", artifacts: [{ link: "https://claude.ai/artifact/Fe6x1RPGB8BZPiK3hnnTcX", title: "Cafés" }] });
    assert.ok("args" in ok && Array.isArray(ok.args.artifacts), "artifacts reach readFinish");
    const four = checkArgs(TOOL_BY_NAME.finish_run, { run: "11111111-1111-4111-8111-111111111111", status: "ok", line: "Done.", artifacts: [1, 2, 3, 4].map(() => ({ link: "x" })) });
    assert.ok("problem" in four, "more than 3 is refused by the schema");
  }
  assert.match(mcpSrc, /artifacts: a\.map\(\(x\) => \(\{ title: x\.title, note: x\.note, link: artifactLink\(x\) \}\)\)/, "get_run lists artifacts with links built in code");
  assert.match(mcpSrc, /artifacts_not_saved/, "a dropped artifact is named in the answer");
  // creating, changing and trying agents (part 3e), and reading agents, the company and proposals (part 3f), left with the agents
  for (const t of ["get_company", "list_agents", "get_agent", "propose"]) assert.ok(!(t in TOOL_BY_NAME), `${t} is gone`);
  for (const t of ["create_agent", "update_agent", "try_agent"]) assert.ok(!(t in TOOL_BY_NAME), `${t} is gone`);
  // skills were removed (decided 2026-12-22): no tool reads or suggests one, and finish_run takes none
  for (const t of ["list_skills", "get_skill", "draft_skill"]) assert.ok(!(t in TOOL_BY_NAME), `${t} is gone`);
  assert.ok(!("skill" in TOOL_BY_NAME.finish_run.inputSchema.properties), "finish_run offers no skill");
  assert.doesNotMatch(mcpSrc, /skill/i, "the server holds no skill code");
  assert.ok(!(OP_TOOLS as readonly { kind: string }[]).some((t) => t.kind === "try"), "no tool runs an agent");
  assert.ok(OP_TOOLS.filter((t) => READS.includes(t.name)).every((t) => t.kind === "read" && t.min === "viewer"), "read tools, any member");
  assert.ok(OP_TOOLS.filter((t) => DRAFTS.includes(t.name)).every((t) => t.kind === "draft" && t.min === "owner"), "draft tools, owners only");
  assert.deepEqual(toolsFor("viewer").map((t) => t.name), READS);
  assert.deepEqual(toolsFor("approver").map((t) => t.name), [...READS, ...MARKS], "an approver drafts in OPERATOR, not from an app, and may mark a report to-do");
  // report to-dos slice 2 (decided 2026-12-27): one narrow mark, through its own code, that never reopens
  {
    const m = TOOL_BY_NAME.mark_todo, id = "11111111-1111-4111-8111-111111111111";
    assert.ok(m.kind === "mark" && m.min === "approver" && OP_TOOLS.filter((t) => t.kind === "mark").length === 1);
    assert.deepEqual(checkArgs(m, { todo: id, mark: "done", note: "Paid." }), { args: { todo: id, mark: "done", note: "Paid." } });
    assert.ok("problem" in checkArgs(m, { todo: id, mark: "open" }), "an app can't reopen one"); assert.ok("problem" in checkArgs(m, { todo: id }));
    const fn = mcpSrc.slice(mcpSrc.indexOf("async function markTodoTool"), mcpSrc.indexOf("/** Whether the brand book"));
    assert.match(fn, /args\.mark !== "done" && args\.mark !== "skipped"/); assert.match(fn, /markTodo\(args\.todo, args\.mark, caller\.member, caller\.client, args\.note\)/, "kept as the member through the app");
    assert.match(mcpSrc, /todo: s\.todo, state: stateOf/, "get_report gives each suggestion's to-do id and state");
    let ran = 0;
    const no = await dispatch({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "mark_todo", arguments: { todo: id, mark: "done" } } }, "viewer", async () => { ran++; return { text: "" }; });
    assert.match(JSON.stringify(no), /needs the approver role/); assert.equal(ran, 0);
    assert.match(read("app/oauth/authorize/page.tsx"), /atLeast\(me\.role, "approver"\) \? CONSENT_APPROVER_LINES/, "the consent page says so");
  }
  assert.equal(toolsFor("owner").length, OP_TOOLS.length);
  for (const t of OP_TOOLS) assert.equal(t.inputSchema.additionalProperties, false, `${t.name} takes only the arguments it names`);
  const banned = /approve|reject|go_live|golive|enable|grant|cap|budget|delete|remove|connect|schedule|turn_on|run_now|send/;
  assert.ok(OP_TOOLS.every((t) => !banned.test(t.name)), "no tool approves, puts on duty, grants, changes caps or deletes");

  // ---- arguments: known keys only, capped
  const runs = TOOL_BY_NAME.list_runs, oneRun = TOOL_BY_NAME.get_run;
  assert.deepEqual(checkArgs(runs, { agent: "  Morgan  " }), { args: { agent: "Morgan" } });
  assert.match((checkArgs(oneRun, {}) as { problem: string }).problem, /needs run/);
  assert.match((checkArgs(runs, { agent: "x", sql: "drop" }) as { problem: string }).problem, /no argument "sql"/);
  assert.match((checkArgs(runs, { agent: "x".repeat(81) }) as { problem: string }).problem, /longer than 80/);
  assert.match((checkArgs(runs, { agent: 5 }) as { problem: string }).problem, /must be text/);
  assert.match((checkArgs(runs, { limit: 50 }) as { problem: string }).problem, /from 1 to 20/);
  assert.deepEqual(checkArgs(runs, { limit: 3 }), { args: { limit: 3 } });
  assert.match((checkArgs(runs, ["x"]) as { problem: string }).problem, /must be an object/);
  assert.deepEqual(checkArgs(TOOL_BY_NAME.get_report, { period: "week" }), { args: {} }, "an app that still sends the old period is answered, the period skipped");
  // finish_run's lists and objects (2026-12-21): they were dropped without a word, so a Claude session's found, missing,
  // next, lesson and skill never reached OPERATOR, and a job's next step saw only its one-paragraph result
  const fin = TOOL_BY_NAME.finish_run;
  const RUN_ID = "6119a615-1f5d-45f0-91fb-9ca9944b1062";
  const fa = checkArgs(fin, { run: RUN_ID, status: "ok", line: "Found 5", found: ["a", "b"], next: [{ text: "Send it", for: "you" }], lesson: { text: "t", because: ["e1"] }, skill: { title: "x" } }) as { args: Record<string, unknown> };
  assert.deepEqual(fa.args.found, ["a", "b"], "found is kept");
  assert.deepEqual(fa.args.next, [{ text: "Send it", for: "you" }], "next is kept");
  assert.deepEqual(fa.args.lesson, { text: "t", because: ["e1"] }, "lesson is kept");
  assert.equal("skill" in fa.args, false, "a retired skill argument is skipped, and the rest of the result still lands");
  assert.equal((checkArgs(fin, { run: RUN_ID, status: "ok", missing: [] }) as { args: object }).args.hasOwnProperty("missing"), false);
  assert.match((checkArgs(fin, { run: RUN_ID, status: "ok", found: "a" }) as { problem: string }).problem, /found must be a list/);
  assert.match((checkArgs(fin, { run: RUN_ID, status: "ok", found: [1] }) as { problem: string }).problem, /list of text/);
  assert.match((checkArgs(fin, { run: RUN_ID, status: "ok", next: ["go"] }) as { problem: string }).problem, /list of objects/);
  assert.match((checkArgs(fin, { run: RUN_ID, status: "ok", found: ["1", "2", "3", "4", "5", "6"] }) as { problem: string }).problem, /more than 5 items/);
  assert.match((checkArgs(fin, { run: RUN_ID, status: "ok", lesson: ["x"] }) as { problem: string }).problem, /lesson must be an object/);
  assert.match((checkArgs(fin, { run: RUN_ID, status: "ok", sklil: { steps: "x" } }) as { problem: string }).problem, /has no argument "sklil"/, "only retired arguments are skipped");

  assert.ok(CONSENT_OWNER_LINES.every((l) => !/Create new agents|Try an agent/.test(l)), "the consent page no longer offers agent drafts or tries");
  assert.match(CONSENT_NEVER, /put a draft live/);
  // ---- agents no longer start on their own (chains removed, jobs slice 2)
  const srv = read("core/operator-mcp.ts");
  assert.ok(!/saveFlowVersion|activateFlow|manual_only|resumeChain/.test(srv), "the server never changes a schedule or by-hand");
  for (const t of ["list_chains", "get_chain_run", "draft_chain"]) assert.ok(!(t in TOOL_BY_NAME), `${t} is gone with chains`);


  // ---- answers are scrubbed and cut
  const leaked = answerText({ note: "key sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789 here" }, `${ORIGIN}/crew`);
  assert.ok(!leaked.includes("sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789"), "a secret-looking value never reaches Claude");
  assert.match(leaked, /Open in OPERATOR: https:\/\/op\.example\.com\/crew$/);
  assert.match(answerText("x".repeat(LIMITS.answerChars + 50), null), /cut at 24000 characters/);

  // ---- JSON-RPC
  assert.equal(pickProtocol("2025-06-18"), "2025-06-18");
  assert.equal(pickProtocol("1999-01-01"), PROTOCOL_VERSIONS[0]);
  assert.ok(isResponse(readRpc([{ jsonrpc: "2.0", id: 1, method: "ping" }])), "batches are refused");
  assert.ok(isResponse(readRpc({ id: 1, method: "ping" })), "jsonrpc 2.0 only");
  const req = (method: string, params?: Record<string, unknown>, id: number | "none" = 1) => readRpc(id === "none" ? { jsonrpc: "2.0", method, params } : { jsonrpc: "2.0", id, method, params }) as RpcRequest;
  const calls: string[] = [];
  const call = async (t: { name: string }, a: ToolArgs) => { calls.push(`${t.name}:${JSON.stringify(a)}`); if (t.name === "list_tools") throw new Error("boom token=sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789"); return { text: "ok" }; };
  const init = await dispatch(req("initialize", { protocolVersion: "2025-06-18" }), "viewer", call);
  assert.equal((init!.result as { protocolVersion: string }).protocolVersion, "2025-06-18");
  assert.match(JSON.stringify(init!.result), /source of truth/);
  assert.equal(await dispatch(req("notifications/initialized", {}, "none"), "viewer", call), null, "a notification gets no answer");
  const list = await dispatch(req("tools/list"), "viewer", call);
  assert.equal((list!.result as { tools: unknown[] }).tools.length, READS.length);
  assert.ok((list!.result as { tools: { annotations: { readOnlyHint: boolean } }[] }).tools.every((t) => t.annotations.readOnlyHint), "a viewer is offered reads only");
  const ownerList = (await dispatch(req("tools/list"), "owner", call))!.result as { tools: { name: string; annotations: { readOnlyHint: boolean; destructiveHint: boolean } }[] };
  assert.ok(ownerList.tools.filter((t) => DRAFTS.includes(t.name)).every((t) => !t.annotations.readOnlyHint && !t.annotations.destructiveHint));
  const refused = await dispatch(req("tools/call", { name: "draft_job", arguments: { title: "Do it", steps: "[]" } }), "approver", call);
  assert.match(JSON.stringify(refused), /needs the owner role/);
  assert.equal(calls.length, 0, "a draft tool never runs for a role below owner");
  const got = await dispatch(req("tools/call", { name: "get_run", arguments: { run: "r1" } }), "viewer", call);
  assert.deepEqual(got!.result, { isError: false, content: [{ type: "text", text: "ok" }] });
  assert.deepEqual(calls, ['get_run:{"run":"r1"}']);
  const bad = await dispatch(req("tools/call", { name: "get_run", arguments: {} }), "viewer", call);
  assert.equal((bad!.result as { isError: boolean }).isError, true);
  assert.equal(calls.length, 1, "a call with bad arguments never reaches the tool");
  assert.equal((await dispatch(req("tools/call", { name: "approve_card" }), "owner", call))!.error!.code, -32602, "a tool not on the list does nothing");
  const boom = await dispatch(req("tools/call", { name: "list_tools" }), "viewer", call);
  assert.ok(!JSON.stringify(boom).includes("sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789"), "errors are scrubbed");
  assert.equal((await dispatch(req("resources/list"), "owner", call))!.error!.code, -32601);

  // ---- sign-in metadata
  assert.equal(resourceMetadata(ORIGIN).resource, `${ORIGIN}${MCP_PATH}`);
  assert.deepEqual(resourceMetadata(ORIGIN).authorization_servers, [ORIGIN]);
  const as = authServerMetadata(ORIGIN);
  assert.equal(as.issuer, ORIGIN);
  assert.deepEqual(as.code_challenge_methods_supported, ["S256"], "PKCE S256 only");
  assert.deepEqual(as.token_endpoint_auth_methods_supported, ["none"]);
  assert.equal(as.authorization_endpoint, `${ORIGIN}/oauth/authorize`);
  assert.match(challenge(ORIGIN), /resource_metadata="https:\/\/op\.example\.com\/\.well-known\/oauth-protected-resource\/api\/mcp"/);
  assert.match(challenge(ORIGIN, "invalid_token"), /error="invalid_token"/);

  // ---- registration: nothing stored, the client id is signed
  assert.equal(redirectOk("https://claude.ai/api/mcp/auth_callback"), "https://claude.ai/api/mcp/auth_callback");
  assert.equal(redirectOk("http://localhost:6274/cb"), "http://localhost:6274/cb");
  for (const b of ["http://evil.example/cb", "https://x.example/cb#frag", "https://u:p@x.example/cb", "javascript:alert(1)", "", "https://x.example/" + "a".repeat(500)]) assert.equal(redirectOk(b), null, b.slice(0, 40));
  const reg = readRegistration({ client_name: "Claude", redirect_uris: ["https://claude.ai/api/mcp/auth_callback"], grant_types: ["authorization_code", "refresh_token"], token_endpoint_auth_method: "none" });
  assert.ok("client" in reg);
  assert.match((readRegistration({ redirect_uris: [] }) as { problem: string }).problem, /at least one/);
  assert.match((readRegistration({ redirect_uris: ["http://evil.example/cb"] }) as { problem: string }).problem, /https/);
  assert.match((readRegistration({ redirect_uris: ["https://a.example/cb"], token_endpoint_auth_method: "client_secret_basic" }) as { problem: string }).problem, /none/);
  assert.match((readRegistration({ redirect_uris: ["https://a.example/cb"], grant_types: ["client_credentials"] }) as { problem: string }).problem, /grant_types/);
  assert.match((readRegistration({ redirect_uris: Array.from({ length: 6 }, (_, i) => `https://a.example/${i}`) }) as { problem: string }).problem, /at most 5/);
  assert.equal((readRegistration({ client_name: "<b>x</b>", redirect_uris: ["https://a.example/cb"] }) as { client: { name: string } }).client.name, "bx/b", "names lose angle brackets");
  const client = (reg as { client: { name: string; redirectUris: string[] } }).client;
  const id = clientIdOf(client, SECRET);
  assert.deepEqual(clientOf(id, SECRET), client);
  assert.equal(clientOf(id, "t".repeat(40)), null, "another deployment's secret fails");
  assert.equal(clientOf(id, "short"), null);
  const [v, payload, mac] = id.split(".");
  const forged = Buffer.from(JSON.stringify({ n: "Claude", r: ["https://evil.example/cb"] })).toString("base64url");
  assert.equal(clientOf(`${v}.${forged}.${mac}`, SECRET), null, "a changed redirect fails the signature");
  assert.ok(payload && redirectAllowed(client, "https://claude.ai/api/mcp/auth_callback") && !redirectAllowed(client, "https://claude.ai/other"));

  // ---- the authorize request
  const challengeOf = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"; // RFC 7636 appendix B
  const q = { client_id: id, redirect_uri: "https://claude.ai/api/mcp/auth_callback", response_type: "code", code_challenge: challengeOf, code_challenge_method: "S256", state: "xyz", resource: `${ORIGIN}/api/mcp` };
  const ok = readAuthorize(q, SECRET, ORIGIN);
  assert.ok("ask" in ok && ok.ask.state === "xyz" && ok.ask.client.name === "Claude");
  const noClient = readAuthorize({ ...q, client_id: "nope" }, SECRET, ORIGIN) as { problem: string; redirect?: string };
  assert.ok(noClient.problem && !noClient.redirect, "an unknown app is never redirected to");
  const elsewhere = readAuthorize({ ...q, redirect_uri: "https://evil.example/cb" }, SECRET, ORIGIN) as { problem: string; redirect?: string };
  assert.ok(elsewhere.problem && !elsewhere.redirect, "an address the app didn't register is never redirected to");
  const plain = readAuthorize({ ...q, code_challenge_method: "plain" }, SECRET, ORIGIN) as { redirect: string };
  assert.match(plain.redirect, /error=invalid_request&state=xyz/);
  assert.match((readAuthorize({ ...q, response_type: "token" }, SECRET, ORIGIN) as { redirect: string }).redirect, /unsupported_response_type/);
  assert.match((readAuthorize({ ...q, resource: "https://other.example/mcp" }, SECRET, ORIGIN) as { redirect: string }).redirect, /invalid_target/);
  assert.ok("ask" in readAuthorize({ ...q, resource: undefined }, SECRET, ORIGIN), "resource is optional");

  // ---- PKCE
  assert.ok(pkceOk("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk", challengeOf));
  assert.ok(!pkceOk("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXX", challengeOf));
  assert.ok(!pkceOk("short", challengeOf) && !pkceOk(undefined, challengeOf));

  // ---- tokens: name the org and grant, only the hash is kept
  const a = newToken("a", ORG, GRANT);
  const p = tokenParts(a.token, "a")!;
  assert.deepEqual([p.orgId, p.grantId], [ORG, GRANT]);
  assert.ok(hashesMatch(a.hash, p.hash) && a.hash.length === 64 && !a.token.includes(a.hash));
  assert.equal(tokenParts(a.token, "r"), null, "an access token isn't a refresh token");
  assert.equal(tokenParts(a.token.replace(ORG, "0e1a7c4e-0001-4000-8000-000000000001"), "a")!.hash, p.hash, "the org in a token only says where to look");
  assert.ok(!hashesMatch(newToken("a", ORG, GRANT).hash, p.hash), "every token is new");
  assert.equal(tokenParts(`${a.token}x`, "a"), null);
  assert.ok(!hashesMatch(null, p.hash) && hashSecret("a") !== hashSecret("b"));
  assert.throws(() => newToken("a", "home", GRANT), /org and a grant/);

  // ---- signed access tokens (2026-11-27): one connection is shared by every Claude chat, session and routine, so
  // each renewal makes its own access token and none signs another out; the grant is still checked on every call
  const NOW = Date.parse("2026-11-27T03:00:00Z");
  const t1 = signAccess(ORG, GRANT, NOW + 3600_000, SECRET), t2 = signAccess(ORG, GRANT, NOW + 3600_000 + 5000, SECRET);
  assert.notEqual(t1, t2);
  assert.deepEqual(readAccess(t1, SECRET, NOW), { orgId: ORG, grantId: GRANT, expMs: Math.floor((NOW + 3600_000) / 1000) * 1000 });
  assert.ok(readAccess(t2, SECRET, NOW), "a second session's token works alongside the first");
  assert.equal(readAccess(t1, SECRET, NOW + 3601_000), null, "an access token lasts its hour");
  assert.equal(readAccess(t1, "x".repeat(40), NOW), null, "signed with this deployment's secret only");
  assert.equal(readAccess(t1, "short", NOW), null);
  assert.equal(readAccess(t1.replace(GRANT, "0e1a7c4e-0002-4000-8000-000000000002"), SECRET, NOW), null, "the grant can't be swapped");
  const longer = t1.split("."); longer[3] = (parseInt(longer[3], 36) + 86400).toString(36);
  assert.equal(readAccess(longer.join("."), SECRET, NOW + 7200_000), null, "the expiry can't be moved");
  assert.equal(readAccess(newToken("a", ORG, GRANT).token, SECRET, NOW), null, "an old opa1 token isn't a signed one");
  assert.equal(readAccess(newToken("r", ORG, GRANT).token, SECRET, NOW), null, "a refresh token isn't an access token");
  assert.ok(t1.length < 200 && bearerOf(`Bearer ${t1}`) === t1);
  assert.throws(() => signAccess(ORG, GRANT, NOW, "short"), /SESSION_SECRET/);

  // ---- the refresh token isn't rotated: a copy that missed another session's renewal still renews
  const r = newToken("r", ORG, GRANT), rp = tokenParts(r.token, "r")!;
  const g = { revoked_at: null, refresh_hash: r.hash, refresh_expires_at: new Date(NOW + 864e5).toISOString() };
  assert.equal(refreshProblem(g, rp.hash, NOW), null);
  assert.equal(refreshProblem(g, rp.hash, NOW + 1000), null, "used again, it still works");
  assert.equal(refreshProblem({ ...g, revoked_at: "2026-11-27T00:00:00Z" }, rp.hash, NOW), "revoked", "Disconnect ends it");
  assert.equal(refreshProblem(null, rp.hash, NOW), "revoked");
  assert.equal(refreshProblem(g, tokenParts(newToken("r", ORG, GRANT).token, "r")!.hash, NOW), "unknown refresh token");
  assert.equal(refreshProblem({ ...g, refresh_hash: null }, rp.hash, NOW), "unknown refresh token");
  assert.equal(refreshProblem(g, rp.hash, NOW + 2 * 864e5), "expired");
  const opSrv = readFileSync("core/operator-mcp.ts", "utf8");
  const refreshFn = opSrv.slice(opSrv.indexOf("export async function refresh("), opSrv.indexOf("/** Who a call is from"));
  assert.match(refreshFn, /refresh_token: token/, "a renewal hands the same refresh token back");
  assert.doesNotMatch(refreshFn, /refresh_hash|access_hash/, "a renewal changes no stored token, so no other session is signed out");
  assert.match(opSrv, /readAccess\(token, clientSecret\(\)\)/, "calls check the signature");
  assert.equal(bearerOf(`Bearer ${a.token}`), a.token);
  assert.equal(bearerOf("Basic abc"), null);

  // ---- 60 calls a minute
  const t0 = Date.parse("2026-11-23T12:00:00Z");
  let w = nextWindow(null, 0, t0);
  for (let i = 1; i < LIMITS.callsPerMinute; i++) w = nextWindow(w.start, w.calls, t0 + i * 100);
  assert.ok(w.ok && w.calls === 60);
  assert.equal(nextWindow(w.start, w.calls, t0 + 59_000).ok, false, "the 61st call in a minute waits");
  assert.deepEqual(nextWindow(w.start, w.calls, t0 + 60_000), { start: new Date(t0 + 60_000).toISOString(), calls: 1, ok: true });

  assert.equal(originOf("http://internal:3000/api/mcp", "op.example.com", "https"), ORIGIN);
  assert.equal(originOf("https://op.example.com/x", null, null), ORIGIN);
  assert.match(CONSENT_NEVER, /can't approve cards, put a draft live .*put an agent on duty/);

  // ---- the source: one business per call, drafts only through their own code
  const store = read("core/operator-mcp.ts");
  for (const w of ["activateSpecVersion", "acceptProposal", "declineProposal", "callWriteTool", "@/core/gateway", "withRun", "setEnabled", "enabled: true", "@/dashboard/"]) assert.ok(!store.includes(w), `core/operator-mcp.ts never uses ${w}: no going live, deciding, acting, duty or budgets`);
  assert.match(read("core/claude-agents.ts"), /\.is\("claude_session->>finished_at", null\)/, "a run takes its result once");
  assert.ok(!/fileProposal|listProposals/.test(store), "no proposals since part 3f");
  assert.ok(!/createBuiltAgent|saveSpecVersion|startTry|agent-try/.test(store), "the server makes, changes and tries no agent");
  assert.ok(!existsSync("core/agent-try.ts"), "the try code is gone");
  const writes = [...store.matchAll(/from\("(\w+)"\)\.(insert|update|upsert|delete)\(/g)].map((m) => m[1]);
  assert.ok(writes.length >= 4 && writes.every((t) => t === "mcp_grants"), `the server writes only its own grants (saw ${writes.join(", ")})`);
  for (const t of OP_TOOLS) assert.match(store, new RegExp(`case "${t.name}":`), `runTool runs ${t.name}`);
  assert.match(store, /return withOrg\(caller\.orgId, \(\) => \{/, "tools run inside the caller's business");
  assert.match(store, /const m = await memberById\(g\.member_id\);/, "the member is read again on every call");
  const route = read("app/api/mcp/route.ts");
  assert.ok(route.indexOf("verifyAccess(") < route.indexOf("req.json()"), "the token is checked before the body is read");
  assert.match(route, /export const GET = notOffered;/);
  assert.match(read("proxy.ts"), /\\\\\.well-known\//, "the sign-in metadata isn't behind the Control Room sign-in");
  assert.match(read("next.config.ts"), /\/\.well-known\/oauth-protected-resource\/:path\*/);
  assert.match(read("next.config.ts"), /\/\.well-known\/oauth-authorization-server/);
  const sql = read("supabase/migrations/20270103090000_mcp_grants.sql");
  assert.match(sql, /org_id uuid not null references orgs\(id\)/);
  assert.match(sql, /member_id uuid not null references members\(id\) on delete cascade/);
  assert.match(sql, /create policy org_rows on mcp_grants/);
  assert.ok(!/\b(access_token|refresh_token|code) text\b/.test(sql), "no token is stored, only hashes");
  assert.ok((TENANT_TABLES as readonly string[]).includes("mcp_grants"));
  assert.match(read("app/oauth/authorize/page.tsx"), /requireSession\(\)/, "the consent page needs a signed-in member");
  assert.match(read("dashboard/mcpActions.ts"), /const r = readAuthorize\(q, clientSecret\(\), await selfOrigin\(\)\);/, "Allow checks the request again");
  assert.match(read("CLAUDE.md"), /OPERATOR's own MCP server/, "the hard rules name the server");

  // ---- the handbook in the member's own AI (tools-first onboarding slice 2; renamed in handbook slice 1): one prompt that
  // names only get_handbook to read and draft_handbook to save, so pasting it can't make the AI change anything else; each draft waits for the owner's Keep
  {
    const p = aiBrandPrompt("Acme Candles");
    const named = OP_TOOLS.map((t) => t.name).filter((n) => new RegExp(`\\b${n}\\b`).test(p));
    assert.deepEqual(named.sort(), ["draft_handbook", "get_handbook"], "the prompt names get_handbook and draft_handbook, no other tool");
    assert.equal(TOOL_BY_NAME.draft_handbook.kind, "draft", "draft_handbook only drafts");
    assert.equal(TOOL_BY_NAME.draft_brand.kind, "draft", "and its old name, until 2026-12-31");
    assert.match(p, /Acme Candles/); assert.match(aiBrandPrompt(""), /my business/);
    assert.match(p, /Never write facts about products, origins or certifications/, "voice and audience only");
    assert.match(p, /I keep each draft myself in OPERATOR/);
    // ChatGPT's registration (DCR, public client with PKCE, its stable redirect) is accepted as it is
    const gpt = readRegistration({ client_name: "ChatGPT", redirect_uris: ["https://chatgpt.com/connector_platform_oauth_redirect"], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] });
    assert.ok("client" in gpt && gpt.client.name === "ChatGPT", "ChatGPT can register");
  }

  // ---- no tool is about an agent's number (its scoreboard line left with list_agents, part 3f)
  {
    const srv = read("core/operator-mcp.ts");
    assert.doesNotMatch(srv, /\.(update|upsert|insert)\([^;]*\bscore\b/, "no MCP path writes a number");
    for (const t of OP_TOOLS) {
      assert.doesNotMatch(t.name, /score|number|scoreboard/, `${t.name}: no tool is about setting a number`);
      const props = Object.keys((t.inputSchema as { properties?: Record<string, unknown> }).properties ?? {});
      // (finish_run's numbers are a run's own, never the agent's number)
      assert.ok(!props.some((p) => /score|^number$|scoreboard/.test(p)), `${t.name}: no input picks or changes a number`);
    }
  }

  console.log(`check:operator-mcp ok (${READS.length} read tools, ${DRAFTS.length} draft tools)`);
};
run().catch((e) => { console.error(e); process.exit(1); });
