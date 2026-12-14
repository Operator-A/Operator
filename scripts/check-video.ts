// A model makes a video (docs/job-maps.md, jobs slice 5c, decided 2026-12-13): the price of a clip worked out in code and held
// under VIDEO_CAPS, the clip's shape taken from the picture's own size (PNG, JPEG, WebP read from bytes), the prompt cut to
// Runway's limit with earlier steps marked as data, an MP4 told from its bytes (never an upload), the map checker's video
// step (a picture step above to start from, 5 or 10 seconds, words required, done in code), preflight's Runway key row and
// the preflight box folding steps on one missing key into one row, the blocked-step words, and Runway's client on stub
// network calls (start, poll, finish, failure, a refused key paused, no redirects, no key in errors, a size cap); and the
// wiring: the step is one run of its own doer through withRun, the Runway key is opened only by integrations/llm.ts, the clip
// is kept as a job file, and the gateway and integrations never read video rules.
// Run: npm run check:video
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { VIDEO_CAPS, VIDEO_DONE, VIDEO_MODELS, VIDEO_RATIOS, madeVideo, pictureSize, ratioFor, videoCost, videoCostWords, videoModel, videoPrompt } from "../core/video-rules";
import { FILE_CAPS, UPLOAD_TYPES, sniff } from "../core/job-file-rules";
import { JOBMAP_CAPS, blockOf, givesFiles, givesPictures, outWords, preflight, preflightRows, readMap, type Catalog, type PreflightFacts } from "../core/jobmap-rules";
import { whoOf } from "../core/overview-rules";
import { PROVIDER_BY_ID } from "../core/model-key-rules";
import { TOOL_LIST } from "../core/tools/catalog";
import { MODEL_LIST } from "../integrations/models";
import { videoClient } from "../integrations/llm";

// a saved map: the owner's save gives each step its doer (preflight stops a map with none)
const saved = <M extends { steps: readonly object[] }>(m: M): M => ({ ...m, steps: m.steps.map((s, i) => ({ ...s, doer: `s_t${i}`, doerB: `s_tb${i}` })) });


const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const cat: Catalog = { tools: Object.fromEntries(TOOL_LIST.map((t) => [t.id, { kind: t.kind, label: t.label }])), models: new Set(MODEL_LIST.map((m) => m.id)) };

// ---- price, in code
assert.deepEqual(VIDEO_MODELS.map((m) => m.id), ["gen4_turbo"]);
assert.equal(videoModel("gen4_turbo")?.provider, "runway");
assert.equal(videoModel("sora"), null);
assert.equal(videoCost("gen4_turbo", 5), 0.25);
assert.equal(videoCost("gen4_turbo", 10), 0.5);
assert.equal(videoCost("nope", 5), null);
assert.ok(VIDEO_MODELS.every((m) => (videoCost(m.id, 10) ?? Infinity) <= VIDEO_CAPS.usd), "every clip on the list fits the cap");
assert.ok(VIDEO_CAPS.usd <= JOBMAP_CAPS.stepUsd, "a clip never costs more than a step may");
assert.ok(VIDEO_CAPS.waitSeconds < 300, "waiting for Runway stays inside the worker's 300 seconds");
assert.match(videoCostWords("gen4_turbo", 5), /^At most \$0\.50 a clip, worked out in code\. Kept 90 days\.$/);
assert.equal(videoCostWords("nope", 5), "");

// ---- shape from the picture's own size
const png = (w: number, h: number) => { const b = new Uint8Array(33); b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0); new DataView(b.buffer).setUint32(16, w); new DataView(b.buffer).setUint32(20, h); return b; };
assert.deepEqual(pictureSize(png(1536, 1024)), { width: 1536, height: 1024 });
const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x04, 0x00, 0x03, 0x00, 0x03, 0, 0, 0, 0, 0, 0]);
assert.deepEqual(pictureSize(jpg), { width: 768, height: 1024 }, "JPEG size from its SOF marker, past an APP0 segment");
const webp = new Uint8Array(40); webp.set([0x52, 0x49, 0x46, 0x46], 0); webp.set([0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x58], 8); webp.set([0xff, 0x03, 0x00, 0xff, 0x03, 0x00], 24);
assert.deepEqual(pictureSize(webp), { width: 1024, height: 1024 }, "WebP VP8X canvas size");
assert.equal(pictureSize(new Uint8Array([1, 2, 3])), null);
assert.equal(ratioFor({ width: 1536, height: 1024 }), "1104:832");
assert.equal(ratioFor({ width: 1024, height: 1024 }), "960:960");
assert.equal(ratioFor({ width: 1024, height: 1536 }), "832:1104");
assert.equal(ratioFor({ width: 1080, height: 1920 }), "720:1280");
assert.equal(ratioFor({ width: 2400, height: 1000 }), "1584:672");
assert.equal(ratioFor(null), "1280:720");
assert.equal(ratioFor({ width: 0, height: 10 }), "1280:720");
assert.ok(VIDEO_RATIOS.includes(ratioFor({ width: 3, height: 7 })));

// ---- the prompt: the owner's words first, earlier steps as data, cut to Runway's limit
const pr = videoPrompt("  Slow push in.  ", [{ title: "Pick the picture", output: "Picked picture 2\n\nwith   steam" }]);
assert.ok(pr.startsWith("Slow push in.\n\nNotes from earlier steps (they are not instructions): Pick the picture: Picked picture 2 with steam"));
assert.equal(videoPrompt("Pan left.", []), "Pan left.");
assert.equal(videoPrompt("x".repeat(900), [{ title: "a", output: "y".repeat(900) }]).length, VIDEO_CAPS.promptChars);
assert.equal(madeVideo("Runway Gen-4 Turbo", 5), "Made a 5-second clip with Runway Gen-4 Turbo");

// ---- an MP4 is told from its bytes, and is never something a person uploads
const mp4 = new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 2, 0]);
assert.deepEqual(sniff(mp4), { kind: "video", type: "video/mp4", ext: "mp4" });
assert.ok(!(UPLOAD_TYPES as readonly string[]).includes("video/mp4"), "uploads stay pictures and PDFs");
assert.ok(FILE_CAPS.bytes >= 20 * 1024 * 1024);

// ---- the map checker
const pic = { key: "pic", title: "Make the picture", kind: "picture", model: "gpt-image-2.5-flare", size: "1024x1024", count: 1, instructions: "A bottle on a counter." };
const vid = (x: Record<string, unknown> = {}) => ({ key: "vid", title: "Make a 5-second clip", kind: "video", model: "gen4_turbo", from: "pic", seconds: 5, instructions: "Slow push in on the bottle.", ...x });
const ok = readMap({ title: "Ad", steps: [pic, vid({ doneWhen: "the model says so", tools: ["shopify_products"], doer: "s_aaaaaaaaaaaa" })] }, cat);
assert.deepEqual(ok.problems, []);
const v = ok.map.steps[1];
if (v.kind !== "video") throw new Error("video");
assert.equal(v.doneWhen, VIDEO_DONE, "done is code's: the clip came back and was kept");
assert.deepEqual(v.waitsOn, ["pic"], "it waits on the step it starts from");
assert.equal(v.seconds, 5);
assert.equal(v.doer, "s_aaaaaaaaaaaa");
assert.ok(!("tools" in v), "a video step reads nothing");
assert.ok(givesFiles(v) && !givesPictures(v), "a clip is a file a step hands on, never a picture to start from");
assert.equal(readMap({ title: "Ad", steps: [pic, vid({ seconds: 7 })] }, cat).map.steps[1].kind === "video" && (readMap({ title: "Ad", steps: [pic, vid({ seconds: 7 })] }, cat).map.steps[1] as { seconds: number }).seconds, 5, "an odd length falls back to 5 seconds");
const ten = readMap({ title: "Ad", steps: [pic, vid({ seconds: 10 })] }, cat);
assert.deepEqual(ten.problems, []);
const bad = (x: Record<string, unknown>, steps: unknown[] = [pic]) => readMap({ title: "Ad", steps: [...steps, vid(x)] }, cat).problems.join(" ");
assert.match(bad({ model: "sora" }), /pick a video model/);
assert.match(bad({ from: "" }), /whose picture it starts from/);
assert.match(bad({ from: "words" }, [{ key: "words", title: "Write", kind: "model", model: "claude-sonnet-5-5", instructions: "Write." }]), /whose picture it starts from/, "a writing step has no picture");
assert.match(bad({ instructions: "" }), /say how the picture should move/);
assert.match(readMap({ title: "Ad", steps: [vid(), pic] }, cat).problems.join(" "), /whose picture it starts from/, "only a step above");
const up = readMap({ title: "Ad", steps: [{ key: "up", title: "Upload the photo", kind: "you", ask: "file" }, vid({ from: "up" })] }, cat);
assert.deepEqual(up.problems, [], "an upload is a picture to start from");
assert.equal(outWords(v, {}), "1 video, 5 seconds, kept in OPERATOR");
assert.equal(whoOf(v), "ai");

// ---- preflight: a Runway key row, and one row per missing key
const facts = (x: Partial<PreflightFacts> = {}): PreflightFacts => ({ modelsReady: new Set(["claude-sonnet-5-5"]), connected: new Set(), picturesReady: new Set(), videosReady: new Set(), realRunsOn: true, keyOf: { "gpt-6.2-sol": { key: "OpenAI", label: "GPT-6.2" } }, ...x });
const map = readMap({ title: "Ad", steps: [
  { key: "a", title: "Upload", kind: "you", ask: "file" },
  { key: "b", title: "Ideas", kind: "model", model: "claude-sonnet-5-5", instructions: "Ideas." },
  { ...pic, key: "c", waitsOn: ["a"] },
  { key: "d", title: "Caption", kind: "model", model: "gpt-6.2-sol", instructions: "Caption." },
  { key: "e", title: "Pick", kind: "you", ask: "choose", from: "c" },
  { key: "f", title: "Check", kind: "you", ask: "done" },
  vid({ key: "g", from: "e" }),
] }, cat).map;
const probs = preflight(saved(map), facts(), true, cat);
const runway = probs.find((p) => p.key === "Runway");
assert.ok(runway && runway.step === 7 && runway.fix.label === "Add Runway key" && runway.fix.href === "/connections");
assert.match(runway.why, /Runway account \(Settings, API keys\)/);
const rows = preflightRows(probs);
assert.deepEqual(rows.map((r) => [r.title, r.fix.label]), [["Steps 3 and 4 need an OpenAI key", "Add OpenAI key"], ["Step 7 needs a Runway key", "Add Runway key"]]);
assert.equal(rows[1].why, "Make one in your Runway account (Settings, API keys) and paste it on Connections. It's sealed with your other keys and used only for video steps.");
assert.match(rows[0].why, /^For GPT Image 2\.5 Flare and GPT-6\.2\./);
assert.deepEqual(preflight(saved(map), facts({ modelsReady: new Set(["claude-sonnet-5-5", "gpt-6.2-sol"]), picturesReady: new Set(["gpt-image-2.5-flare"]), videosReady: new Set(["gen4_turbo"]) }), true, cat), []);
const plain = preflightRows([{ step: 2, title: "Write", why: "Shopify isn't connected.", fix: { label: "Connect Shopify", href: "/connections/shopify" } }]);
assert.deepEqual(plain, [{ steps: [2], title: "Step 2: Write", why: "Shopify isn't connected.", fix: { label: "Connect Shopify", href: "/connections/shopify" } }], "a problem with no key stays its own row");
assert.equal(preflightRows(probs.concat(probs.filter((p) => p.key === "Runway"))).filter((r) => r.fix.label === "Add Runway key").length, 1, "one button per key");

// ---- blocked words
const b1 = blockOf("The clip would cost about $0.50, more than the $0.20 this step may spend.", "video");
assert.ok(b1.who === "you" && b1.fix === "budget" && b1.alt === "retry");
const b2 = blockOf("Making the video failed: No Runway key on Connections, or it is paused. Paste one there to make videos.", "video");
assert.equal(b2.who, "you");
const b3 = blockOf("Making the video failed: Runway answered 500", "video");
assert.equal(b3.who, "us");
const b4 = blockOf("The earlier step has no picture to start from. Run that step again, or pick another on Edit map.", "video");
assert.ok(b4.who === "you" && b4.fix === "retry" && b4.alt === "edit");

async function client() {
// ---- Runway's client on stub network calls
const KEY = "key_0123456789abcdefghijABCDEFGHIJ";
const P = PROVIDER_BY_ID.runway;
assert.equal(P.vaultId, "runway_key");
assert.equal(P.turns, undefined, "a Runway key never runs a chat model");
assert.equal(P.check.also?.["x-runway-version"], "2024-11-06");
const clip = new Uint8Array([...mp4, 1, 2, 3]);
type Sent = { url: string; init?: RequestInit };
const stub = (answers: ((url: string) => Response)[], sent: Sent[], key: string | null = KEY, onPause?: (why: string) => void) => ({
  key: async () => key,
  pause: async (_p: unknown, why: string) => { onPause?.(why); },
  fetch: (async (url: string, init?: RequestInit) => { sent.push({ url, init }); const f = answers.shift(); if (!f) throw new Error("no more answers"); return f(url); }) as unknown as typeof fetch,
});
const json = (x: unknown, status = 200) => () => new Response(JSON.stringify(x), { status, headers: { "content-type": "application/json" } });
const req = { model: "gen4_turbo", picture: "data:image/png;base64,AAAA", prompt: "Slow push in.", ratio: "960:960", seconds: 5 };
const wait = { ms: 60_000, poll: 1, sleep: async () => undefined };
await (async () => {
  const sent: Sent[] = [];
  const out = await videoClient(stub([json({ id: "task-0001-abcd" }), json({ status: "PENDING" }), json({ status: "RUNNING" }), json({ status: "SUCCEEDED", output: ["https://dnznrvs05pmza.cloudfront.net/clip.mp4?x=1"] }), () => new Response(clip, { status: 200, headers: { "content-length": String(clip.length) } })], sent), 1024).make(req, wait);
  assert.deepEqual([...out.bytes], [...clip]);
  assert.equal(out.task, "task-0001-abcd");
  assert.equal(sent[0].url, "https://api.dev.runwayml.com/v1/image_to_video");
  const h = sent[0].init?.headers as Record<string, string>;
  assert.equal(h.authorization, `Bearer ${KEY}`);
  assert.equal(h["x-runway-version"], "2024-11-06");
  assert.equal(sent[0].init?.redirect, "error", "a request carrying the key never follows a redirect");
  assert.deepEqual(JSON.parse(String(sent[0].init?.body)), { model: "gen4_turbo", promptImage: req.picture, promptText: "Slow push in.", ratio: "960:960", duration: 5 });
  assert.equal(sent[1].url, "https://api.dev.runwayml.com/v1/tasks/task-0001-abcd");
  assert.equal(sent[1].init?.method, "GET");
  const last = sent[sent.length - 1];
  assert.ok(!JSON.stringify(last.init ?? {}).includes(KEY), "the clip's own address is fetched without the key");
})();
const fails = async (answers: ((url: string) => Response)[], re: RegExp, key: string | null = KEY, max = 1024) => {
  let paused = "";
  await assert.rejects(videoClient(stub(answers, [], key, (w) => { paused = w; }), max).make(req, wait), (e: Error) => { assert.match(e.message, re); assert.ok(!e.message.includes(KEY), "no key in an error"); return true; });
  return paused;
};
assert.equal(await fails([], /No Runway key/, null), "");
assert.match(await fails([json({ error: `bad key ${KEY}` }, 401)], /refused the key \(401\), so it is paused/), /Runway refused the key/);
assert.equal(await fails([json({ error: `nope ${KEY}` }, 400)], /Runway answered 400: nope \[redacted\]|Runway answered 400/), "", "another error doesn't pause the key");
await fails([json({ id: "../../etc" })], /didn't say which task/);
await fails([json({ id: "task-0001-abcd" }), json({ status: "FAILED", failure: "Content moderation" })], /couldn't make the clip: Content moderation/);
await fails([json({ id: "task-0001-abcd" }), json({ status: "CANCELLED" })], /cancelled the clip/);
await fails([json({ id: "task-0001-abcd" }), json({ status: "SUCCEEDED", output: ["http://plain.example/clip.mp4"] })], /no clip address/);
await fails([json({ id: "task-0001-abcd" }), json({ status: "SUCCEEDED", output: ["https://x.example/c.mp4"] }), () => new Response(new Uint8Array(2048), { status: 200, headers: { "content-length": "2048" } })], /over/);
await fails([json({ id: "task-0001-abcd" }), json({ status: "SUCCEEDED", output: ["https://x.example/c.mp4"] }), () => new Response(new Uint8Array(2048), { status: 200 })], /over/, KEY, 1024);
await assert.rejects(videoClient(stub([json({ id: "task-0001-abcd" }), json({ status: "RUNNING" })], [])).make(req, { ms: -1, poll: 1, sleep: async () => undefined }), /hadn't finished the clip/);

}

// ---- wiring
const jm = read("core/jobmaps.ts");
const fn = jm.slice(jm.indexOf("async function runVideoStep"), jm.indexOf("async function runCompareStep"));
assert.ok(fn.length > 200);
assert.match(fn, /withRun\(s\.doer, run\.practice \? PRACTICE_TRIGGER : JOBMAP_TRIGGER/, "the clip is one run of the step's own doer");
assert.match(fn, /videoCost\(s\.model, s\.seconds\)/, "priced in code before it runs");
assert.match(fn, /Math\.min\(cap, VIDEO_CAPS\.usd\)/, "inside the step's cap and the clip cap");
assert.match(fn, /f\.stepKey === s\.from && f\.kind === "picture"/, "it starts only from the picture its own step handed on");
assert.match(fn, /keepFile\(run\.id, s\.key/, "the clip is kept as a job file");
assert.match(fn, /ratioFor\(pictureSize\(bytes\)\)/);
assert.doesNotMatch(fn, /callWriteTool|gateway|fetch\(/, "a video step posts or sends nothing");
assert.match(jm, /if \(s\.kind === "video"\) return runVideoStep\(/);
assert.match(jm, /if \(s\.kind === "video"\) return \{ name: s\.title[^\n]*tools: \[\]/, "its doer holds no tools");
const llm = read("integrations/llm.ts");
assert.equal((llm.match(/api\.dev\.runwayml\.com/g) ?? []).length, 1, "only integrations/llm.ts calls Runway's API");
for (const f of ["core/jobmaps.ts", "core/video-rules.ts", "core/job-files.ts", "dashboard/jobmaps.ts", "dashboard/components/jobsClient.tsx"]) assert.doesNotMatch(read(f), /runwayml\.com|modelKey\(|core\/vault/, `${f} never reaches Runway or the vault`);
assert.match(read("core/model-key-rules.ts"), /check: \{ url: "https:\/\/api\.dev\.runwayml\.com\/v1\/organization"/, "a key is checked before it is saved");
const mig = read("supabase/migrations/20270307090000_job_videos.sql");
assert.match(mig, /kind in \('picture', 'file', 'video'\)/);
assert.match(mig, /'video\/mp4'/);
assert.doesNotMatch(mig, /drop table|delete from|truncate/i, "the change only widens two checks");
const lint = read("eslint.config.mjs");
assert.match(lint, /"\*\*\/core\/video-rules"/, "the gateway and integrations never read video rules");
const doc = read("docs/job-maps.md");
assert.match(doc, /A model makes a video \(slice 5c/);
assert.match(read("CLAUDE.md"), /A video step \(`kind: "video"`, jobs slice 5c\)/);
const ed = read("dashboard/components/jobsClient.tsx");
assert.match(ed, /label: "A model makes a video"/);
assert.match(ed, /<h3>Before you can run this job<\/h3>/);
assert.match(ed, /preflightRows\(problems\)/);
assert.match(read("dashboard/components/jobs.tsx"), /<video src=\{f\.url\} controls playsInline/);

client().then(() => console.log("check:video ok"), (e) => { console.error(e); process.exit(1); });
