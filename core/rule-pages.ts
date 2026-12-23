import "server-only";
// Saved rules for departments and jobs (docs/rules.md, saved rules slice 1, decided 2026-12-22): the reads and the owner's
// writes. Every query goes through db(), scoped to the current org; the rules (caps, reading text, the block a step reads)
// are in core/rule-page-rules.ts. A rule is words: nothing here grants a tool or an action, and the gateway and
// integrations never import this file (lint).
import { db } from "@/core/db";
import { readDept } from "@/core/jobmap-rules";
import { RULE_CAPS, SUGGEST_CAPS, addRule, isPart, keptSrc, readImport, readSuggestion, suggestRoom, suggestWhy, suggestionGone, type SuggestFrom, deptKey, deptRulesHref, jobRulesHref, monthStart, partOfRule, readLines, readRecord, readRulesRead, readWords, rulesBlock, samePage, usesByRule, deptTiles, type RulePage, type RulesRead } from "@/core/rule-page-rules";

export interface PageRow { id: string; scope: "dept" | "job"; dept_key: string | null; dept_name: string | null; job_id: string | null; version: number; live: boolean; purpose: string; lines: unknown; note: string | null; made_by: string; created_at: string }
export interface Version { version: number; live: boolean; note: string | null; created_at: string; page: RulePage }
export type Target = { scope: "dept"; key: string; name: string } | { scope: "job"; jobId: string };

const COLS = "id, scope, dept_key, dept_name, job_id, version, live, purpose, lines, note, made_by, created_at";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Said wherever the table isn't there yet. */
export const RULES_MISSING = "Saved rules need a database update first (supabase/migrations/20270328090000_rule_pages.sql).";

/** True when the error says rule_pages isn't there yet (the migration hasn't run). */
const missing = (e: { code?: string; message?: string } | null) => !!e && (e.code === "42P01" || e.code === "PGRST205" || (/rule_pages/.test(e.message ?? "") && /does not exist|schema cache/.test(e.message ?? "")));
const pageOf = (r: Pick<PageRow, "purpose" | "lines">): RulePage => ({ purpose: String(r.purpose ?? ""), lines: readLines(r.lines) });
const versionOf = (r: PageRow): Version => ({ version: r.version, live: r.live, note: r.note, created_at: r.created_at, page: pageOf(r) });
type JobLite = { id: string; title: string; department: string | null };

/** The Handbook's departments: every label on a ready job and every department page, with its live rules. Before the migration, the labels with no rules and `missing`. */
export async function loadDeptTiles(): Promise<{ tiles: ReturnType<typeof deptTiles>; missing: boolean }> {
  const [j, p] = await Promise.all([
    db().from("job_maps").select("id, title, department").eq("state", "ready").order("title").limit(200),
    db().from("rule_pages").select(COLS).eq("scope", "dept").eq("live", true).limit(RULE_CAPS.depts),
  ]);
  if (j.error) throw new Error(j.error.message);
  const gone = missing(p.error);
  if (p.error && !gone) throw new Error(p.error.message);
  const pages = gone ? [] : ((p.data ?? []) as PageRow[]).map((r) => ({ key: r.dept_key!, name: r.dept_name!, page: pageOf(r) }));
  return { tiles: deptTiles((j.data ?? []) as JobLite[], pages), missing: gone };
}

export interface DeptPage { key: string; name: string; live: Version | null; versions: Version[]; jobs: { id: string; title: string; own: number }[]; uses: Record<string, number> }

/** One department's page by its label (case aside): its live rules, its versions, and the jobs that read them. Null when no job has the label and no page exists; "missing" before the migration. */
export async function loadDeptPage(label: string, tz = "UTC"): Promise<DeptPage | null | "missing"> {
  const name = readDept(label);
  if (!name) return null;
  const key = deptKey(name);
  const [v, j, own, uses] = await Promise.all([
    db().from("rule_pages").select(COLS).eq("scope", "dept").eq("dept_key", key).order("version", { ascending: false }).limit(RULE_CAPS.versionsShown),
    db().from("job_maps").select("id, title, department").eq("state", "ready").order("title").limit(200),
    db().from("rule_pages").select("job_id, lines").eq("scope", "job").eq("live", true).limit(200),
    ruleUses({ scope: "dept", key, name }, tz).catch(() => ({})),
  ]);
  if (missing(v.error)) return "missing";
  for (const r of [v, j, own]) if (r.error) throw new Error(r.error.message);
  const versions = ((v.data ?? []) as PageRow[]).map(versionOf);
  const jobs = ((j.data ?? []) as JobLite[]).filter((x) => x.department && deptKey(x.department) === key);
  if (!jobs.length && !versions.length) return null;
  const counts = new Map(((own.data ?? []) as { job_id: string; lines: unknown }[]).map((x) => [x.job_id, readLines(x.lines).length]));
  const stored = ((v.data ?? []) as PageRow[])[0]?.dept_name ?? null;
  return { key, name: readDept(jobs[0]?.department) || stored || name, live: versions.find((x) => x.live) ?? null, versions, jobs: jobs.map((x) => ({ id: x.id, title: x.title, own: counts.get(x.id) ?? 0 })), uses };
}

export interface JobRules { job: { id: string; title: string; department: string | null; steps: { title: string; kind: string }[] }; live: Version | null; versions: Version[]; dept: { name: string; page: RulePage | null; others: number } | null; uses: Record<string, number> }

/** One job's rules page: the job, its rules and versions, and its department's live rules. Null when the job is gone; "missing" before the migration. */
export async function loadJobRules(jobId: string, tz = "UTC"): Promise<JobRules | null | "missing"> {
  if (!UUID.test(jobId)) return null;
  const [j, v, d, all, uses] = await Promise.all([
    db().from("job_maps").select("id, title, department, steps").eq("id", jobId).eq("state", "ready").maybeSingle(),
    db().from("rule_pages").select(COLS).eq("scope", "job").eq("job_id", jobId).order("version", { ascending: false }).limit(RULE_CAPS.versionsShown),
    db().from("rule_pages").select(COLS).eq("scope", "dept").eq("live", true).limit(RULE_CAPS.depts),
    db().from("job_maps").select("id, department").eq("state", "ready").limit(200),
    ruleUses({ scope: "job", jobId }, tz).catch(() => ({})),
  ]);
  if (j.error) throw new Error(j.error.message);
  if (!j.data) return null;
  if (missing(v.error)) return "missing";
  for (const r of [v, d, all]) if (r.error) throw new Error(r.error.message);
  const job = j.data as { id: string; title: string; department: string | null; steps: unknown };
  const label = readDept(job.department);
  const key = label ? deptKey(label) : null;
  const deptRow = key ? ((d.data ?? []) as PageRow[]).find((r) => r.dept_key === key) ?? null : null;
  const others = key ? ((all.data ?? []) as { id: string; department: string | null }[]).filter((x) => x.id !== job.id && x.department && deptKey(x.department) === key).length : 0;
  const steps = (Array.isArray(job.steps) ? job.steps : []).map((s) => { const o = (s ?? {}) as Record<string, unknown>; return { title: String(o.title ?? ""), kind: String(o.kind ?? "") }; });
  const versions = ((v.data ?? []) as PageRow[]).map(versionOf);
  return { job: { id: job.id, title: job.title, department: label || null, steps }, live: versions.find((x) => x.live) ?? null, versions, dept: label ? { name: label, page: deptRow ? pageOf(deptRow) : null, others } : null, uses };
}

/** How many of its own rules a job has, for the Rules link on its page. 0 before the migration. */
export async function jobRuleCount(jobId: string): Promise<number> {
  if (!UUID.test(jobId)) return 0;
  const { data, error } = await db().from("rule_pages").select("lines").eq("scope", "job").eq("job_id", jobId).eq("live", true).maybeSingle();
  if (error) { if (missing(error)) return 0; throw new Error(error.message); }
  return data ? readLines((data as { lines: unknown }).lines).length : 0;
}

/**
 * The rules block one step of a job reads, from the owner's live pages: the job's department's (by its label, case aside),
 * then the job's own. One read round. Null when there are none, or before the migration. Given the step, it also keeps on
 * the step which versions it read (saved rules slice 2), for the run feed and the pages' counts; that write never stops the step.
 */
export async function rulesForStep(jobId: string, stepId?: string): Promise<string | null> {
  if (!UUID.test(jobId)) return null;
  const [j, p] = await Promise.all([
    db().from("job_maps").select("department").eq("id", jobId).maybeSingle(),
    db().from("rule_pages").select(COLS).eq("live", true).or(`job_id.eq.${jobId},scope.eq.dept`).limit(RULE_CAPS.depts + 1),
  ]);
  if (missing(p.error)) return null;
  if (j.error) throw new Error(j.error.message);
  if (p.error) throw new Error(p.error.message);
  const rows = (p.data ?? []) as PageRow[];
  const label = readDept((j.data as { department?: string | null } | null)?.department);
  const dept = label ? rows.find((r) => r.scope === "dept" && r.dept_key === deptKey(label)) : null;
  const job = rows.find((r) => r.scope === "job" && r.job_id === jobId);
  if (stepId && UUID.test(stepId)) {
    const read = readRecord(label && dept ? { key: deptKey(label), name: label, version: dept.version, page: pageOf(dept) } : null, job ? { id: jobId, version: job.version, page: pageOf(job) } : null);
    // before the slice 2 migration the column isn't there: the update fails quietly and the step runs as before
    if (read) await db().from("job_map_steps").update({ rules_read: read }).eq("id", stepId).then(() => null, () => null);
  }
  return rulesBlock({ dept: label ? { name: label, page: dept ? pageOf(dept) : null } : null, job: job ? pageOf(job) : null });
}

// ---- What runs read (saved rules slice 2)

export interface RunRead { words: string; dept: { name: string; v: number; lines: string[]; href: string } | null; job: { v: number; lines: string[]; href: string } | null }

/** What a run's steps read, for the feed: the newest step's record and those versions' rules. Null when its steps read no rules, or before the migration. */
export async function runRulesRead(runId: string, jobId: string): Promise<RunRead | null> {
  if (!UUID.test(runId) || !UUID.test(jobId)) return null;
  const { data, error } = await db().from("job_map_steps").select("rules_read").eq("run_id", runId).not("rules_read", "is", null).order("started_at", { ascending: false }).limit(1);
  if (error || !data?.length) return null;
  const read = readRulesRead((data[0] as { rules_read: unknown }).rules_read);
  if (!read) return null;
  const [d, j] = await Promise.all([
    read.dept ? db().from("rule_pages").select("lines").eq("scope", "dept").eq("dept_key", read.dept.key).eq("version", read.dept.v).maybeSingle() : Promise.resolve({ data: null }),
    read.job ? db().from("rule_pages").select("lines").eq("scope", "job").eq("job_id", jobId).eq("version", read.job.v).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const linesOf = (r: { data: unknown }) => readLines((r.data as { lines?: unknown } | null)?.lines).map((l) => l.text);
  return {
    words: readWords(read),
    dept: read.dept ? { name: read.dept.name, v: read.dept.v, lines: linesOf(d), href: deptRulesHref(read.dept.name) } : null,
    job: read.job ? { v: read.job.v, lines: linesOf(j), href: jobRulesHref(jobId) } : null,
  };
}

/** How many runs read each rule of a page this month, by the rule's words (case aside). Empty before the migration. */
export async function ruleUses(t: Target, tz: string): Promise<Record<string, number>> {
  const since = monthStart(Date.now(), tz);
  const steps = db().from("job_map_steps").select("run_id, rules_read").gte("started_at", since).limit(3000);
  const vers = db().from("rule_pages").select("version, lines").order("version", { ascending: false }).limit(100);
  const [s, v] = await Promise.all([
    t.scope === "dept" ? steps.eq("rules_read->dept->>key", t.key) : steps.eq("rules_read->job->>id", t.jobId),
    t.scope === "dept" ? vers.eq("scope", "dept").eq("dept_key", t.key) : vers.eq("scope", "job").eq("job_id", t.jobId),
  ]);
  if (s.error || v.error) return {};
  const reads = ((s.data ?? []) as { run_id: string; rules_read: unknown }[]).flatMap((r) => {
    const read: RulesRead | null = readRulesRead(r.rules_read);
    const at = t.scope === "dept" ? read?.dept?.v : read?.job?.v;
    return at ? [{ run: r.run_id, v: at }] : [];
  });
  return usesByRule(reads, ((v.data ?? []) as { version: number; lines: unknown }[]).map((x) => ({ version: x.version, lines: readLines(x.lines) })));
}

/** How many ready jobs carry a department label (case aside), for Remember this's "7 jobs read it". */
export async function deptJobCount(label: string | null | undefined): Promise<number | null> {
  const name = readDept(label);
  if (!name) return null;
  const { data, error } = await db().from("job_maps").select("department").eq("state", "ready").not("department", "is", null).limit(200);
  if (error) return null;
  return ((data ?? []) as { department: string | null }[]).filter((x) => x.department && deptKey(x.department) === deptKey(name)).length;
}

// ---- The owner's writes (dashboard/ruleActions.ts checks the role first)

/** The page a target names, as it stands: its live version, or none. Refuses a job that is gone or a department no job has. */
export async function currentPage(t: Target): Promise<{ live: PageRow | null; top: number } | { problem: string }> {
  const q = db().from("rule_pages").select(COLS).order("version", { ascending: false }).limit(1);
  const [top, live, check] = await Promise.all([
    t.scope === "dept" ? q.eq("scope", "dept").eq("dept_key", t.key) : q.eq("scope", "job").eq("job_id", t.jobId),
    t.scope === "dept" ? db().from("rule_pages").select(COLS).eq("scope", "dept").eq("dept_key", t.key).eq("live", true).maybeSingle() : db().from("rule_pages").select(COLS).eq("scope", "job").eq("job_id", t.jobId).eq("live", true).maybeSingle(),
    t.scope === "job" ? db().from("job_maps").select("id").eq("id", t.jobId).eq("state", "ready").maybeSingle() : db().from("rule_pages").select("dept_key").eq("scope", "dept").eq("live", true).limit(RULE_CAPS.depts + 1),
  ]);
  if (missing(top.error) || missing(live.error)) return { problem: RULES_MISSING };
  for (const r of [top, live, check]) if (r.error) return { problem: r.error.message };
  if (t.scope === "job" && !check.data) return { problem: "That job is gone." };
  if (t.scope === "dept" && !live.data) {
    const keys = new Set(((check.data ?? []) as { dept_key: string }[]).map((x) => x.dept_key));
    if (!keys.has(t.key) && keys.size >= RULE_CAPS.depts) return { problem: `A business keeps rules for at most ${RULE_CAPS.depts} departments.` };
  }
  return { live: (live.data as PageRow | null) ?? null, top: ((top.data ?? []) as PageRow[])[0]?.version ?? 0 };
}

/**
 * Saves a page as a new live version (the one before it stays, for Go back). Nothing is saved when the words didn't change.
 * Returns the new version, or null when nothing changed.
 */
export async function savePage(t: Target, next: RulePage, note: string, by: string): Promise<{ ok: true; version: number | null } | { ok: false; text: string }> {
  const cur = await currentPage(t);
  if ("problem" in cur) return { ok: false, text: cur.problem };
  if (cur.live && samePage(pageOf(cur.live), next)) return { ok: true, version: null };
  if (!cur.live && !next.purpose && !next.lines.length) return { ok: true, version: null };
  const version = cur.top + 1;
  const row: Record<string, unknown> = {
    scope: t.scope, version, live: false, purpose: next.purpose, lines: next.lines, note: note.slice(0, 120), made_by: by.slice(0, 200),
    dept_key: t.scope === "dept" ? t.key : null, dept_name: t.scope === "dept" ? t.name : null, job_id: t.scope === "job" ? t.jobId : null,
  };
  const ins = await db().from("rule_pages").insert(row).select("id").single();
  if (ins.error) return { ok: false, text: ins.error.code === "23505" ? "Someone saved this page at the same time. Open it again." : ins.error.message };
  const newId = (ins.data as { id: string }).id;
  if (cur.live) {
    const off = await db().from("rule_pages").update({ live: false }).eq("id", cur.live.id).eq("live", true);
    if (off.error) { await db().from("rule_pages").delete().eq("id", newId); return { ok: false, text: off.error.message }; }
  }
  const on = await db().from("rule_pages").update({ live: true }).eq("id", newId);
  if (on.error) {
    if (cur.live) await db().from("rule_pages").update({ live: true }).eq("id", cur.live.id);
    await db().from("rule_pages").delete().eq("id", newId);
    return { ok: false, text: on.error.message };
  }
  return { ok: true, version };
}

/** The live page of a target, for an add or a forget. */
export async function livePage(t: Target): Promise<RulePage | { problem: string }> {
  const cur = await currentPage(t);
  if ("problem" in cur) return cur;
  return cur.live ? pageOf(cur.live) : { purpose: "", lines: [] };
}

/** An earlier version's words, for Go back. */
export async function versionPage(t: Target, version: number): Promise<RulePage | null> {
  const q = db().from("rule_pages").select(COLS).eq("version", version);
  const { data, error } = await (t.scope === "dept" ? q.eq("scope", "dept").eq("dept_key", t.key) : q.eq("scope", "job").eq("job_id", t.jobId)).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? pageOf(data as PageRow) : null;
}

/**
 * Remember this for next time, kept as a rule (saved rules slice 2): the owner's answer (as the owner edited it) goes on the
 * job's page or its department's, with the answer as its source. The caller checks the role (owner) and audits. Refused like
 * any rule: too long, already there, a full page, or a link, address or phone number.
 */
export async function rememberAsRule(jobId: string, where: "job" | "dept", raw: string, by: string, runId: string | null): Promise<{ ok: true; text: string; target: Target; version: number | null } | { ok: false; text: string }> {
  if (!UUID.test(jobId)) return { ok: false, text: "That job is gone." };
  const { data, error } = await db().from("job_maps").select("title, department").eq("id", jobId).eq("state", "ready").maybeSingle();
  if (error) return { ok: false, text: error.message };
  if (!data) return { ok: false, text: "That job is gone." };
  const job = data as { title: string; department: string | null };
  const label = readDept(job.department);
  if (where === "dept" && !label) return { ok: false, text: "This job has no department." };
  const t: Target = where === "dept" ? { scope: "dept", key: deptKey(label!), name: label! } : { scope: "job", jobId };
  const cur = await currentPage(t);
  if ("problem" in cur) return { ok: false, text: cur.problem };
  const page = cur.live ? pageOf(cur.live) : { purpose: "", lines: [] };
  const next = addRule(page, partOfRule(raw), raw, { kind: "answer", at: new Date().toISOString(), label: String(job.title).slice(0, 60), ...(runId && UUID.test(runId) ? { run_id: runId } : {}) });
  if ("problem" in next) return { ok: false, text: next.problem };
  const r = await savePage(t, next, "from your answer", by);
  if (!r.ok) return r;
  const n = where === "dept" ? await deptJobCount(label) : null;
  return { ok: true, target: t, version: r.version, text: where === "dept" ? `Saved to ${label}’s rules. ${n ? `${n} job${n === 1 ? "" : "s"} read it` : `Every ${label} job reads it`} from their next run.` : `Saved as a rule of ${job.title}. Its steps read it from the next run.` };
}

// ---- Suggested rules wait for your Keep (saved rules slice 3)

export interface SuggestionRow { id: string; scope: "dept" | "job"; dept_key: string | null; dept_name: string | null; job_id: string | null; from_job: string | null; source: SuggestFrom; part: string; text: string; why: string; run_id: string | null; created_at: string }
export interface Waiting extends Omit<SuggestionRow, "from_job"> { from_job: { id: string; title: string } | null }
const S_COLS = "id, scope, dept_key, dept_name, job_id, from_job, source, part, text, why, run_id, created_at";
const sMissing = (e: { code?: string; message?: string } | null) => !!e && (e.code === "42P01" || e.code === "PGRST205" || (/rule_suggestions/.test(e.message ?? "") && /does not exist|schema cache/.test(e.message ?? "")));
const fresh = () => new Date(Date.now() - SUGGEST_CAPS.days * 864e5).toISOString();

/** Where a job's suggestions wait: its department's page when it has one (with Only for this job), else its own page. */
async function targetOfJob(jobId: string): Promise<{ t: Target; title: string } | null> {
  if (!UUID.test(jobId)) return null;
  const { data } = await db().from("job_maps").select("title, department").eq("id", jobId).eq("state", "ready").maybeSingle();
  if (!data) return null;
  const job = data as { title: string; department: string | null };
  const label = readDept(job.department);
  return { t: label ? { scope: "dept", key: deptKey(label), name: label } : { scope: "job", jobId }, title: String(job.title) };
}

const pageMatch = (t: Target): Record<string, string> => (t.scope === "dept" ? { scope: "dept", dept_key: t.key } : { scope: "job", job_id: t.jobId });

/**
 * Saves one suggestion from a finished model step's suggest_rule or a send-back note the owner ticked (saved rules slice 3),
 * on the job's department page (or the job's own page), within SUGGEST_CAPS. Its words are checked like a rule. Never throws:
 * a suggestion that can't be saved is said in the returned words and stops nothing.
 */
export async function suggestRule(o: { jobId: string; from: "run" | "send_back"; text: string; reason?: string | null; runId?: string | null; by: string; tz: string }): Promise<string> {
  try {
    const w = readSuggestion(o.text);
    if ("problem" in w) return `Rule not suggested: ${w.problem}`;
    const got = await targetOfJob(o.jobId);
    if (!got) return "Rule not suggested: that job is gone.";
    const [page, business, dup] = await Promise.all([
      db().from("rule_suggestions").select("id", { count: "exact", head: true }).eq("state", "waiting").neq("source", "import").gte("created_at", fresh()).match(pageMatch(got.t)),
      db().from("rule_suggestions").select("id", { count: "exact", head: true }).eq("state", "waiting").neq("source", "import").gte("created_at", fresh()),
      db().from("rule_suggestions").select("text").eq("state", "waiting").gte("created_at", fresh()).match(pageMatch(got.t)).limit(SUGGEST_CAPS.importMax + SUGGEST_CAPS.perPage),
    ]);
    if (sMissing(page.error) || sMissing(business.error)) return "Rule not suggested: suggested rules need a database update first.";
    for (const r of [page, business, dup]) if (r.error) return `Rule not suggested: ${r.error.message}`;
    if (!suggestRoom(o.from, { page: page.count ?? 0, business: business.count ?? 0, pageImports: 0 })) return "Rule not suggested: enough rules already wait for the owner.";
    if (((dup.data ?? []) as { text: string }[]).some((x) => x.text.toLowerCase() === w.text.toLowerCase())) return "Rule not suggested: the same one already waits.";
    const live = await livePage(got.t);
    if (!("problem" in live) && live.lines.some((l) => l.text.toLowerCase() === w.text.toLowerCase())) return "Rule not suggested: it's already a rule.";
    const at = new Date().toISOString();
    const ins = await db().from("rule_suggestions").insert({
      scope: got.t.scope, dept_key: got.t.scope === "dept" ? got.t.key : null, dept_name: got.t.scope === "dept" ? got.t.name : null, job_id: got.t.scope === "job" ? got.t.jobId : null,
      from_job: o.jobId, source: o.from, part: w.part, text: w.text, why: suggestWhy(o.from, { job: got.title, at, tz: o.tz, reason: o.reason ?? null }),
      run_id: o.runId && UUID.test(o.runId) ? o.runId : null, made_by: o.by.slice(0, 200),
    });
    if (ins.error) return `Rule not suggested: ${ins.error.message}`;
    return got.t.scope === "dept" ? `A rule waits for the owner's Keep on ${got.t.name}'s rules.` : `A rule waits for the owner's Keep on ${got.title}'s rules.`;
  } catch (e) { return `Rule not suggested: ${e instanceof Error ? e.message : String(e)}`; }
}

/** An import (saved rules slice 3): every rule line of a pasted CLAUDE.md or SKILL.md waits on the page for the owner's Keep. The caller checks the role (owner). */
export async function importRules(t: Target, raw: string, file: string, by: string, tz: string): Promise<{ ok: true; n: number; skipped: number } | { ok: false; text: string }> {
  const r = readImport(raw);
  if ("problem" in r) return { ok: false, text: r.problem };
  const cur = await currentPage(t);
  if ("problem" in cur) return { ok: false, text: cur.problem };
  const { data, error } = await db().from("rule_suggestions").select("text, source").eq("state", "waiting").gte("created_at", fresh()).match(pageMatch(t)).limit(200);
  if (sMissing(error)) return { ok: false, text: "Suggested rules need a database update first (supabase/migrations/20270330090000_rule_suggestions.sql)." };
  if (error) return { ok: false, text: error.message };
  const waiting = (data ?? []) as { text: string; source: string }[];
  const have = new Set([...waiting.map((x) => x.text.toLowerCase()), ...(cur.live ? readLines(cur.live.lines).map((l) => l.text.toLowerCase()) : [])]);
  let room = SUGGEST_CAPS.importMax - waiting.filter((x) => x.source === "import").length;
  const at = new Date().toISOString();
  const why = suggestWhy("import", { at, tz, file });
  const rows = r.lines.filter((l) => !have.has(l.text.toLowerCase())).filter(() => room-- > 0).map((l) => ({
    scope: t.scope, dept_key: t.scope === "dept" ? t.key : null, dept_name: t.scope === "dept" ? t.name : null, job_id: t.scope === "job" ? t.jobId : null,
    source: "import", part: l.part, text: l.text, why, made_by: by.slice(0, 200),
  }));
  if (!rows.length) return { ok: false, text: room < 0 ? `${SUGGEST_CAPS.importMax} imported rules already wait here. Keep or drop some first.` : "Every rule in it is already on this page or waiting." };
  const ins = await db().from("rule_suggestions").insert(rows);
  if (ins.error) return { ok: false, text: ins.error.message };
  return { ok: true, n: rows.length, skipped: r.skipped + (r.lines.length - rows.length) };
}

/** A page's waiting suggestions, oldest first, with the job each came from; [] before the migration. */
export async function loadWaiting(t: Target): Promise<Waiting[]> {
  const { data, error } = await db().from("rule_suggestions").select(S_COLS).eq("state", "waiting").gte("created_at", fresh()).match(pageMatch(t)).order("created_at").limit(SUGGEST_CAPS.importMax + SUGGEST_CAPS.perPage);
  if (error) { if (!sMissing(error)) console.error("[rules] waiting", error.message); return []; }
  const rows = (data ?? []) as SuggestionRow[];
  const ids = [...new Set(rows.flatMap((r) => (r.from_job ? [r.from_job] : [])))];
  const titles = new Map<string, string>();
  if (ids.length) for (const j of ((await db().from("job_maps").select("id, title").in("id", ids)).data ?? []) as { id: string; title: string }[]) titles.set(j.id, j.title);
  return rows.map((r) => ({ ...r, from_job: r.from_job && titles.has(r.from_job) ? { id: r.from_job, title: titles.get(r.from_job)! } : null }));
}

/** How many suggestions wait on each department's page (by key), for the Handbook's tiles; {} before the migration. */
export async function waitingByDept(): Promise<Record<string, number>> {
  const { data, error } = await db().from("rule_suggestions").select("dept_key").eq("scope", "dept").eq("state", "waiting").gte("created_at", fresh()).limit(500);
  if (error) return {};
  const out: Record<string, number> = {};
  for (const r of (data ?? []) as { dept_key: string | null }[]) if (r.dept_key) out[r.dept_key] = (out[r.dept_key] ?? 0) + 1;
  return out;
}

/**
 * Keep (saved rules slice 3): the suggestion becomes a rule on its page, or, for a department's suggestion from one job, Only
 * for that job's page, with where it came from as its source; then it is marked kept. Not this drops it. The caller checks
 * the role (owner) and audits. Claimed first, so two taps keep it once; put back to waiting when the rule can't be saved.
 */
export async function decideSuggestion(id: string, how: "page" | "job" | "drop", by: string): Promise<{ ok: true; text: string; target: Target | null } | { ok: false; text: string }> {
  if (!UUID.test(id)) return { ok: false, text: "That suggestion is gone." };
  const { data, error } = await db().from("rule_suggestions").select(S_COLS).eq("id", id).eq("state", "waiting").maybeSingle();
  if (error) return { ok: false, text: error.message };
  const r = data as SuggestionRow | null;
  if (!r || suggestionGone(r.created_at, Date.now())) return { ok: false, text: "That suggestion was decided or dropped off." };
  const now = new Date().toISOString();
  const claim = await db().from("rule_suggestions").update({ state: how === "drop" ? "dropped" : "kept", decided_by: by.slice(0, 200), decided_at: now }).eq("id", id).eq("state", "waiting").select("id");
  if (claim.error) return { ok: false, text: claim.error.message };
  if (!claim.data?.length) return { ok: false, text: "Someone decided that one already." };
  if (how === "drop") return { ok: true, text: "Not kept.", target: null };
  const back = () => db().from("rule_suggestions").update({ state: "waiting", decided_by: null, decided_at: null }).eq("id", id);
  const t: Target | null = how === "job" ? (r.from_job ? { scope: "job", jobId: r.from_job } : null)
    : r.scope === "dept" ? { scope: "dept", key: r.dept_key!, name: r.dept_name! } : { scope: "job", jobId: r.job_id! };
  if (!t) { await back(); return { ok: false, text: "That job is gone." }; }
  const jobTitle = r.from_job ? (((await db().from("job_maps").select("title").eq("id", r.from_job).maybeSingle()).data as { title: string } | null)?.title ?? null) : null;
  const page = await livePage(t);
  if ("problem" in page) { await back(); return { ok: false, text: page.problem }; }
  const next = addRule(page, isPart(r.part) ? r.part : partOfRule(r.text), r.text, keptSrc(r.source, now, r.source === "import" ? null : jobTitle));
  if ("problem" in next) { await back(); return { ok: false, text: next.problem }; }
  const saved = await savePage(t, next, r.source === "import" ? "kept an imported rule" : "kept a suggestion", by);
  if (!saved.ok) { await back(); return saved; }
  return { ok: true, target: t, text: t.scope === "dept" ? `Kept. Every ${t.name} job reads it from its next run.` : `Kept for ${jobTitle ?? "this job"}. Its steps read it from the next run.` };
}

/** Suggestions that waited SUGGEST_CAPS.days drop off (the scheduler, per business). */
export async function expireSuggestions(nowMs = Date.now()): Promise<number> {
  const { data, error } = await db().from("rule_suggestions").update({ state: "expired", decided_at: new Date(nowMs).toISOString() }).eq("state", "waiting").lt("created_at", new Date(nowMs - SUGGEST_CAPS.days * 864e5).toISOString()).select("id");
  return error ? 0 : (data ?? []).length;
}
