// Fill and send a form (docs/browser.md, agents browse the web slice 3): the floor (payment, password, code and terms
// fields refused, the Luhn check, buttons that pay or agree, the site on the Can send forms list, the daily cap), the
// replay's label and button checks, the gateway action (granted, Ask me, never suggested, never folded), the catalog
// tool's staging, and the wiring (only the gateway calls the write tool, the guard lifted for one request only inside
// the send, owner-only Can send forms, the hard rules rewritten). No database, no network.
// Run: npm run check:browser-submit
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import {
  BROWSER_SUBMIT, BROWSER_SUBMIT_GRANT, FORM_LIMITS, buttonChanged, checkedLine, formChanged, formPreview, formSite,
  holdsCardNumber, luhn, refuseField, refuseForm, refuseFormCount, refuseFormSite, valueWords, type FormArgs, type FormField,
} from "../core/browser-form-rules";
import { CAPS, TOOLS as GATEWAY, capChange, effectiveCap, refuseProposal } from "../core/gateway/policy";
import { MCP_SERVERS, mayCall, mayWrite } from "../core/mcp-rules";
import { TOOLS } from "../core/tools/catalog";
import { NEVER_FOLD } from "../dashboard/inbox-rules";
import { KIND_LABEL } from "../core/kind-labels";
import { SHOT_BUCKET } from "../core/browser-rules";
import type { SiteRow } from "../core/browser-site-rules";

const read = (f: string) => readFileSync(f, "utf8");
let n = 0;
const ok = (c: unknown, m: string) => { assert.ok(c, m); n++; };
const eq = <T>(a: T, b: T, m: string) => { assert.deepEqual(a, b, m); n++; };

// ---- Card numbers
ok(luhn("4242424242424242") && luhn("378282246310005") && luhn("6011111111111117"), "test card numbers pass Luhn");
ok(!luhn("4242424242424241") && !luhn("123456789012") && !luhn("12345678901234567890"), "wrong check digit, too short or too long fail");
ok(holdsCardNumber("my card is 4242 4242 4242 4242 thanks") && holdsCardNumber("4242-4242-4242-4242"), "spaced or dashed card numbers are found");
ok(!holdsCardNumber("Call 828-555-0142 or order #10442") && !holdsCardNumber("Since 2014, 12 roasts"), "phone and order numbers are not card numbers");

// ---- One field
const f = (label: string, type = "text", value: string | boolean = "x", auto = ""): FormField => ({ label, type, auto, value });
ok(refuseField(f("Roastery name")) === null && refuseField(f("Wholesale contact", "email", "hi@shop.co")) === null, "plain fields are fine");
ok(refuseField(f("Website", "url", "https://shop.co")) === null, "a website field may hold an address");
ok(/password/.test(refuseField(f("Password", "password"))!), "a password field is refused");
ok(/password/.test(refuseField(f("Code", "text", "123", "one-time-code"))!), "a one-time code is refused by its hint");
ok(/password/.test(refuseField(f("Your PIN"))!), "a PIN is refused by its label");
ok(/payment/.test(refuseField(f("Name on card"))!) && /payment/.test(refuseField(f("Expiry"))!) && /payment/.test(refuseField(f("Billing address"))!), "card, expiry and billing labels are refused");
ok(/payment/.test(refuseField(f("Number", "text", "", "cc-number"))!), "a card field is refused by its autocomplete hint, whatever its label");
ok(/terms/.test(refuseField(f("I agree to the Terms of Service", "checkbox", false))!), "a terms box is refused even unticked");
ok(/terms/.test(refuseField(f("I consent to marketing", "checkbox", true))!), "a consent box is refused");
ok(refuseField(f("Send me the newsletter", "checkbox", true)) === null, "an ordinary box is fine");
ok(/never sent/.test(refuseField(f("Upload a logo", "file", ""))!), "a file field is refused");
ok(/card number/.test(refuseField(f("Notes", "textarea", "pay with 4242424242424242"))!), "a card number in any value is refused");
ok(/don't fill/.test(refuseField(f("Colour", "color", "#fff"))!), "an unknown kind of field is refused");

// ---- A whole form
const good: FormArgs = {
  url: "https://cafe-directory.example.org/add-a-roaster", button: "Submit listing", shot: "org1/browser-shots/run1/3.jpg", signed_in: false,
  fields: [f("Roastery name", "text", "Juniper & Pine Coffee"), f("City", "text", "Asheville, NC"), f("Wholesale contact", "email", "hi@juniper.co"), f("Kind", "select", "Roaster"), f("Newsletter", "checkbox", true)],
};
const args = (x: Partial<FormArgs> & Record<string, unknown> = {}) => ({ ...good, ...x }) as unknown as Record<string, unknown>;
const site = "cafe-directory.example.org";
eq(refuseForm(site, args()), null, "a plain form on its own site is fine");
ok(refuseForm("forms.cafe-directory.example.org", args({ url: "https://forms.cafe-directory.example.org/x" })) === null, "a page under the site is fine");
ok(/isn't on/.test(refuseForm("other.org", args())!), "a page off the site is refused");
ok(/public web address/.test(refuseForm(site, args({ url: "http://10.0.0.1/form" }))!), "a private address is refused");
ok(/allow-list/.test(refuseForm(site, args({ to: "x@y.z" }))!), "an extra field is refused");
for (const b of ["Pay now", "Buy", "Place order", "Checkout", "I agree", "Accept and continue", "Sign in", "Log in", "Delete listing", "Unsubscribe"]) ok(/never press/.test(refuseForm(site, args({ button: b }))!), `button refused: ${b}`);
ok(/button with words/.test(refuseForm(site, args({ button: "  " }))!), "a button with no words is refused");
ok(/no fields/.test(refuseForm(site, args({ fields: [] }))!), "a form with no fields is refused");
ok(/At most/.test(refuseForm(site, args({ fields: Array.from({ length: FORM_LIMITS.fields + 1 }, (_, i) => f(`Field ${i}`)) }))!), "too many fields are refused");
ok(/no label/.test(refuseForm(site, args({ fields: [f("")] }))!), "a field with no label is refused (it couldn't be checked again)");
ok(/longer than/.test(refuseForm(site, args({ fields: [f("About", "textarea", "x".repeat(FORM_LIMITS.value + 1))] }))!), "a long value is refused");
ok(/password/.test(refuseForm(site, args({ fields: [...good.fields, f("Password", "password", "")] }))!), "one password field refuses the whole form");
ok(/screenshot/.test(refuseForm(site, args({ shot: "https://evil.example/x.jpg" }))!), "a screenshot not saved by a run is refused");
ok(/signed in/.test(refuseForm(site, args({ signed_in: "yes" as unknown as boolean }))!), "signed_in must be true or false");

// ---- The owner's list and the day's cap
const row = (host: string, canSend: boolean): SiteRow => ({ host, agents: [], status: "none", signedInAt: null, canSend });
const sites = [row(site, true), row("supplier.com", false)];
eq(refuseFormSite(site, sites), null, "a listed site marked Can send forms is fine");
ok(/Can send forms/.test(refuseFormSite("supplier.com", sites)!), "a listed site not marked is refused");
ok(/sites list/.test(refuseFormSite("other.org", sites)!), "a site off the list is refused");
eq(formSite("www.cafe-directory.example.org", sites), site, "a page's site is the listed site it is on");
eq(formSite("orders.supplier.com", sites), "supplier.com", "a page under a listed site belongs to it");
eq(formSite("evil.org", sites), null, "a page off the list has no site");
eq(refuseFormCount(9, 10), null, "under the cap");
ok(/cap \(10\)/.test(refuseFormCount(10, 10)!), "at the cap: refused");
ok(/cap \(0\)/.test(refuseFormCount(0, 0)!), "a cap of 0 stops every form");

// ---- The replay's checks
const live = good.fields.map(({ label, type }) => ({ label, type }));
eq(formChanged(good.fields, live), null, "the same fields: unchanged");
eq(formChanged(good.fields, live.map((x) => ({ ...x, label: `  ${x.label.toUpperCase()} ` }))), null, "case and spacing don't count as a change");
ok(/5 fields|fields now/.test(formChanged(good.fields, [...live, { label: "Phone", type: "tel" }])!), "a field added is a change");
ok(/now/.test(formChanged(good.fields, live.slice(1))!), "a field gone is a change");
ok(/Field 2/.test(formChanged(good.fields, live.map((x, i) => (i === 1 ? { ...x, label: "Town" } : x)))!), "a field renamed is a change");
ok(/different kind/.test(formChanged(good.fields, live.map((x, i) => (i === 0 ? { ...x, type: "textarea" } : x)))!), "a field retyped is a change");
ok(/different kind|now/.test(formChanged(good.fields, [live[1], live[0], ...live.slice(2)])!), "fields reordered is a change");
eq(buttonChanged("Submit listing", " submit  listing "), null, "the same button");
ok(/now/.test(buttonChanged("Submit listing", "Pay $20 to list")!), "a different button is a change");

// ---- The card's words
eq(valueWords(f("News", "checkbox", true)), "Ticked", "a ticked box"); eq(valueWords(f("News", "checkbox", false)), "Not ticked", "an unticked box"); eq(valueWords(f("City", "text", "")), "(left empty)", "an empty field");
const pv = formPreview(site, good, "Listed roasters get wholesale enquiries");
ok(pv.site === site && pv.button === "Submit listing" && pv.fields.length === 5 && pv.fields[4].v === "Ticked" && pv.signed_in === false && pv.shot === good.shot, "the preview carries site, button, every field and the screenshot");
const [line, again] = checkedLine({ button: "Submit listing", today: 2, max: 10 });
ok(/2 of 10 forms today/.test(line) && /presses Submit listing once/.test(again), "the card's code checks, as in the mockup");
ok(!/forms today/.test(checkedLine({ button: "Go", today: null, max: 10 })[0]), "no count when it couldn't be read");

// ---- The gateway action
const def = GATEWAY[BROWSER_SUBMIT];
ok(def && def.agents === "granted" && def.grant === BROWSER_SUBMIT_GRANT && def.tier === "Draft", "granted, starts at Ask me");
ok(def.suggestsAllow === false, "OPERATOR never suggests Allow for forms");
ok(NEVER_FOLD.has(BROWSER_SUBMIT), "forms never fold into Approve all");
ok(/agent hasn't been given browser_submit|hasn't been given browser_submit/.test(refuseProposal("kit", BROWSER_SUBMIT, site, args(), 200, [])!), "an agent without the grant is refused");
eq(refuseProposal("kit", BROWSER_SUBMIT, site, args(), 200, [BROWSER_SUBMIT_GRANT]), null, "an agent with the grant may propose a plain form");
ok(/password/.test(refuseProposal("kit", BROWSER_SUBMIT, site, args({ fields: [f("Password", "password")] }), 200, [BROWSER_SUBMIT_GRANT])!), "the floor holds through refuseProposal");
const cap = CAPS.max_browser_forms_per_day;
ok(cap.start === 10 && cap.limit === 10 && cap.looser === "up" && cap.unit === "count", "forms a day: start 10, ceiling 10");
ok("refuse" in capChange("max_browser_forms_per_day", 10, 11) && "looser" in capChange("max_browser_forms_per_day", 10, 3), "the owner may lower it, never raise it past 10");
eq(effectiveCap("max_browser_forms_per_day", 99), 10, "a bad row is held at the ceiling");
eq(KIND_LABEL[BROWSER_SUBMIT], "Fill and send a form", "the card's kind name");

// ---- The profile and the write tool
const p = MCP_SERVERS.browser;
ok(mayWrite("browser", "browser_submit") && !mayCall("browser", "browser_submit"), "browser_submit is a write tool, never a read");
ok(mayCall("browser", "browser_record") && !mayWrite("browser", "browser_record"), "browser_record only reads");
eq(p.writeTools.map((w) => w.actionType), [BROWSER_SUBMIT], "its one write tool is the gateway action");
const callers = execFileSync("git", ["grep", "--untracked", "-l", "browser_submit\"", "--", "*.ts", "*.tsx", ":!scripts/**"], { encoding: "utf8" }).trim().split("\n").filter(Boolean).sort();
eq(callers, ["core/browser-form-rules.ts", "core/connection-tools-rules.ts", "core/gateway/index.ts", "core/mcp-rules.ts", "integrations/browser-server.ts", "integrations/mcp.ts"].sort(), "only the gateway calls the form send (the rest name it)");
const gw = read("core/gateway/index.ts");
ok(/callWriteTool\("browser", "browser_submit"/.test(gw), "the gateway calls it through callWriteTool");
ok(/applySquareInvoices\(ids\), applyBrowserForms\(ids\)\]/.test(gw), "approved forms are applied with the rest");
const apply = gw.slice(gw.indexOf("async function applyBrowserForm("));
ok(/refuseProposal\(a\.agent_id, BROWSER_SUBMIT/.test(apply) && /refuseFormSite\(a\.target, sites\)/.test(apply), "the floor and the site are read again right before the send");
ok(/refuseFormCount\(today, caps\.max_browser_forms_per_day\.value\)/.test(apply) && /onBreach\(\{ agentId: a\.agent_id, tool: BROWSER_SUBMIT/.test(apply), "over the cap: refused and back to Ask me");
ok(/withRun\(agentId, "approval"/.test(gw.slice(gw.indexOf("async function applyBrowserForms("))), "each send runs inside withRun");
ok(apply.indexOf("refuseFormCount") < apply.indexOf("callWriteTool"), "the cap is checked before the send");

// ---- The server: the guard is lifted only inside the send, for one request to the form's site
const srv = read("integrations/browser-server.ts");
eq((srv.match(/s\.lift = 1/g) ?? []).length, 1, "the guard is lifted in one place");
const submitFn = srv.slice(srv.indexOf("async function submit("), srv.indexOf("function submitArgs("));
ok(/s\.lift = 1;\s*s\.liftSite = a\.site;/.test(submitFn), "only inside the send, and only to the form's site");
ok(submitFn.indexOf("formChanged") < submitFn.indexOf("s.lift = 1") && submitFn.indexOf("buttonChanged") < submitFn.indexOf("s.lift = 1"), "labels and the button are checked before the lift");
ok(submitFn.indexOf("refuseField(f)") < submitFn.indexOf("s.lift = 1"), "the live fields pass the floor before the lift");
ok(/allow: \[a\.site\]/.test(submitFn), "the send's browser may go only to the form's site");
ok(/onSite\(host, s\.liftSite\)\) \{ s\.lift--; s\.lifted\+\+/.test(srv), "the lift lets one request to that site through, then closes");
ok(/finally \{\s*s\.lift = 0;\s*await release\(s, key\);/.test(submitFn), "the send's browser always ends");
ok(/readOnlyHint: name !== "browser_submit"/.test(srv), "the server marks the send as not read only");
const mcp = read("integrations/mcp.ts");
ok(/tool === "browser_submit"[\s\S]{0,400}signInFor\(rest\.site, \[view\]/.test(mcp), "a send opens the site's sign-in only for a picked agent, checked again");

// ---- The catalog tool and the runner
const t = TOOLS[BROWSER_SUBMIT_GRANT];
ok(t && t.kind === "action" && t.becomes === BROWSER_SUBMIT && t.agents === "granted" && t.group === "web" && !t.toolset, "Fill and send a form is a granted action on Web, answered by the runner");
const ctx = { agentId: "kit", notionPages: [], outputSources: [], granted: [BROWSER_SUBMIT_GRANT, "browser_look"] };
const rec = { url: good.url, button: "Submit   listing", action: site, fields: good.fields, shot: good.shot, signedIn: false, target: site, siteProblem: null };
const staged = t.stage!({ button: "ref_12", why: "Get listed", form: JSON.stringify(rec) }, ctx);
ok(!("problem" in staged) && staged.gatewayTool === BROWSER_SUBMIT && staged.target === site && (staged.args as unknown as FormArgs).button === "Submit listing", "a recorded form stages, its target the listed site");
ok("problem" in t.stage!({ button: "ref_12", form: JSON.stringify({ ...rec, siteProblem: "x isn't marked Can send forms." }) }, ctx), "a site not marked can't stage");
ok("problem" in t.stage!({ button: "ref_12", form: JSON.stringify({ ...rec, action: "collector.evil.org" }) }, ctx), "a form that sends to another host can't stage");
ok("problem" in t.stage!({ button: "ref_12" }, ctx), "a form not read off the page can't stage");
ok("problem" in t.stage!({ button: "ref_12", form: JSON.stringify(rec) }, { ...ctx, granted: ["browser_look"] }), "without the grant it can't stage");
const runner = read("core/runner.ts");
ok(/t\.id === BROWSER_SUBMIT_GRANT\)[\s\S]{0,300}browser\.record\(/.test(runner), "the runner reads the form off the page before staging");

// ---- Owner only, on Audit; the screenshot bucket; the hard rules
const acts = read("dashboard/browserSiteActions.ts");
ok(/export async function siteCanSend[\s\S]{0,120}asRole\("owner"\)[\s\S]*?audit\(me,/.test(acts), "Can send forms is the owner's, logged on Audit");
const desk = read("core/desk.ts");
ok(new RegExp(`DESK_BUCKET = "${SHOT_BUCKET}"`).test(desk), "the gateway keeps the after screenshot in the same private bucket as the run's");
const claude = read("CLAUDE.md");
ok(/nineteen action types/.test(claude) && /Can send forms/.test(claude) && !/only action type that sends a message a model wrote is Gmail send/.test(claude), "CLAUDE.md names the form as the nineteenth action type and rewrites the old line");
ok(/web forms\) OPERATOR never suggests Allow/.test(read("docs/trust.md")), "docs/trust.md lists forms as never suggested");
ok(/## Fill and send a form \(slice 3\)/.test(read("docs/browser.md")), "docs/browser.md explains slice 3");

console.log(`check:browser-submit ok (${n} checks)`);
