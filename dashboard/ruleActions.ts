"use server";
// Saved rules for departments and jobs (docs/rules.md, saved rules slice 1, decided 2026-12-22): the owner's taps. Save a
// page written as text (Edit as text), Add a rule, Forget a rule, and Go back to an earlier version. Each one is a new
// version that every step reads from its next run. Owner only, each checks the role first with asRole and is logged on
// Audit. The client never refreshes the page itself: revalidatePath redraws it.
import { revalidatePath } from "next/cache";
import { audit } from "@/core/audit";
import { readDept } from "@/core/jobmap-rules";
import { addRule, deptKey, deptRulesHref, forgetRule, isPart, jobRulesHref, keepSources, readRulesText, type RuleSrc } from "@/core/rule-page-rules";
import { decideSuggestion, importRules, livePage, savePage, versionPage, type Target } from "@/core/rule-pages";
import { asRole, getTz } from "./data";

interface Result { ok: boolean; text: string }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = (e: unknown): Result => ({ ok: false, text: e instanceof Error ? e.message : String(e) });

/** What a page's form names, read on the server: a department by its label, or a job by its id. */
function targetOf(scope: unknown, ref: unknown): Target | null {
  if (scope === "dept") { const name = readDept(ref); return name ? { scope: "dept", key: deptKey(name), name } : null; }
  if (scope === "job" && typeof ref === "string" && UUID.test(ref)) return { scope: "job", jobId: ref };
  return null;
}
const hrefOf = (t: Target) => (t.scope === "dept" ? deptRulesHref(t.name) : jobRulesHref(t.jobId));
function redraw(t: Target) {
  revalidatePath(hrefOf(t));
  if (t.scope === "dept") revalidatePath("/handbook/dept/[name]", "page");
  revalidatePath("/handbook");
  if (t.scope === "job") revalidatePath(`/jobs/${t.jobId}`);
}
const nameOf = (t: Target) => (t.scope === "dept" ? t.name : "this job");
const you = (): RuleSrc => ({ kind: "you", at: new Date().toISOString() });
const saved = (t: Target, v: number) => `Saved as v${v}. ${t.scope === "dept" ? `Every ${t.name} job` : "Every step of this job"} reads it from its next run.`;

/** Edit as text: the whole page as the owner wrote it, like a CLAUDE.md. Rules that were already there keep where they came from. Owner only. */
export async function saveRulesText(scope: "dept" | "job", ref: string, text: string): Promise<Result> {
  const { me, no } = await asRole("owner"); if (no) return no;
  const t = targetOf(scope, ref);
  if (!t) return { ok: false, text: "Unknown page." };
  try {
    const read = readRulesText(text, t.scope === "dept");
    if ("problem" in read) return { ok: false, text: read.problem };
    const old = await livePage(t);
    if ("problem" in old) return { ok: false, text: old.problem };
    const r = await savePage(t, { purpose: read.purpose, lines: keepSources(old.lines, read.lines, you()) }, "you edited it", me.email);
    if (!r.ok) return r;
    if (r.version === null) return { ok: true, text: "Nothing changed." };
    await audit(me, "rules_edit", t.scope === "dept" ? `dept:${t.key}` : `job:${t.jobId}`, { page: nameOf(t), version: r.version, rules: read.lines.length });
    redraw(t);
    return { ok: true, text: saved(t, r.version) };
  } catch (e) { return fail(e); }
}

/** Add a rule at the end of its part (Always, Never or Good to know). Owner only. */
export async function addRuleTo(scope: "dept" | "job", ref: string, part: string, text: string): Promise<Result> {
  const { me, no } = await asRole("owner"); if (no) return no;
  const t = targetOf(scope, ref);
  if (!t || !isPart(part)) return { ok: false, text: "Unknown page." };
  try {
    const page = await livePage(t);
    if ("problem" in page) return { ok: false, text: page.problem };
    const next = addRule(page, part, text, you());
    if ("problem" in next) return { ok: false, text: next.problem };
    const r = await savePage(t, next, "you added a rule", me.email);
    if (!r.ok) return r;
    if (r.version === null) return { ok: true, text: "Nothing changed." };
    await audit(me, "rules_add", t.scope === "dept" ? `dept:${t.key}` : `job:${t.jobId}`, { page: nameOf(t), version: r.version, part });
    redraw(t);
    return { ok: true, text: saved(t, r.version) };
  } catch (e) { return fail(e); }
}

/** Forget one rule, by its place on the live page and its words (so a page that changed meanwhile isn't cut in the wrong place). Owner only. */
export async function forgetRuleAt(scope: "dept" | "job", ref: string, index: number, text: string): Promise<Result> {
  const { me, no } = await asRole("owner"); if (no) return no;
  const t = targetOf(scope, ref);
  if (!t || !Number.isInteger(index)) return { ok: false, text: "Unknown rule." };
  try {
    const page = await livePage(t);
    if ("problem" in page) return { ok: false, text: page.problem };
    if (page.lines[index]?.text !== text) return { ok: false, text: "The page changed. Open it again." };
    const next = forgetRule(page, index);
    if (!next) return { ok: false, text: "Unknown rule." };
    const r = await savePage(t, next, "you forgot a rule", me.email);
    if (!r.ok) return r;
    await audit(me, "rules_forget", t.scope === "dept" ? `dept:${t.key}` : `job:${t.jobId}`, { page: nameOf(t), version: r.version, rule: text.slice(0, 120) });
    redraw(t);
    return { ok: true, text: "Forgotten. Go back on Versions brings it back." };
  } catch (e) { return fail(e); }
}

/** Go back to an earlier version: its words become a new live version. Owner only. */
export async function goBackRules(scope: "dept" | "job", ref: string, version: number): Promise<Result> {
  const { me, no } = await asRole("owner"); if (no) return no;
  const t = targetOf(scope, ref);
  if (!t || !Number.isInteger(version) || version < 1) return { ok: false, text: "Unknown version." };
  try {
    const page = await versionPage(t, version);
    if (!page) return { ok: false, text: "That version is gone." };
    const r = await savePage(t, page, `you went back to v${version}`, me.email);
    if (!r.ok) return r;
    if (r.version === null) return { ok: true, text: "That's the live version already." };
    await audit(me, "rules_back", t.scope === "dept" ? `dept:${t.key}` : `job:${t.jobId}`, { page: nameOf(t), version: r.version, from: version });
    redraw(t);
    return { ok: true, text: saved(t, r.version) };
  } catch (e) { return fail(e); }
}

// ---- Suggested rules wait for your Keep (saved rules slice 3)

/** Keep, Only for that job, or Not this on a waiting suggestion. Owner only, audited; the page it lands on redraws. */
export async function decideRuleSuggestion(id: string, how: string): Promise<Result> {
  const { me, no } = await asRole("owner"); if (no) return no;
  if (how !== "page" && how !== "job" && how !== "drop") return { ok: false, text: "Unknown choice." };
  try {
    const r = await decideSuggestion(String(id ?? "").slice(0, 40), how, me.email);
    if (!r.ok) return r;
    await audit(me, how === "drop" ? "rules_suggest_drop" : "rules_suggest_keep", id, { how, ...(r.target ? { page: r.target.scope === "dept" ? `dept:${r.target.key}` : `job:${r.target.jobId}` } : {}) });
    revalidatePath("/handbook", "layout");
    if (r.target) redraw(r.target);
    return { ok: true, text: r.text };
  } catch (e) { return fail(e); }
}

/** Import a CLAUDE.md or SKILL.md (pasted, or a file's text read in the browser): each rule line waits here for the owner's Keep. Owner only, audited. */
export async function importRulesFile(scope: "dept" | "job", ref: string, text: string, file: string): Promise<Result> {
  const { me, no } = await asRole("owner"); if (no) return no;
  const t = targetOf(scope, ref);
  if (!t) return { ok: false, text: "Unknown page." };
  try {
    const name = String(file ?? "").replace(/[^\w .-]/g, "").slice(0, 60) || "a pasted file";
    const r = await importRules(t, String(text ?? ""), name, me.email, await getTz());
    if (!r.ok) return r;
    await audit(me, "rules_import", t.scope === "dept" ? `dept:${t.key}` : `job:${t.jobId}`, { file: name, waiting: r.n, skipped: r.skipped });
    redraw(t);
    return { ok: true, text: `${r.n} rule${r.n === 1 ? "" : "s"} wait${r.n === 1 ? "s" : ""} for your Keep below.${r.skipped ? ` ${r.skipped} line${r.skipped === 1 ? " was" : "s were"} left out (a link, an address, a phone number, too long, or already here).` : ""}` };
  } catch (e) { return fail(e); }
}
