import "server-only";
// Saved rules for departments and jobs (docs/rules.md, saved rules slice 1, decided 2026-12-22): the reads and the owner's
// writes. Every query goes through db(), scoped to the current org; the rules (caps, reading text, the block a step reads)
// are in core/rule-page-rules.ts. A rule is words: nothing here grants a tool or an action, and the gateway and
// integrations never import this file (lint).
import { db } from "@/core/db";
import { readDept } from "@/core/jobmap-rules";
import { RULE_CAPS, deptKey, deptTiles, readLines, rulesBlock, samePage, type RulePage } from "@/core/rule-page-rules";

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

export interface DeptPage { key: string; name: string; live: Version | null; versions: Version[]; jobs: { id: string; title: string; own: number }[] }

/** One department's page by its label (case aside): its live rules, its versions, and the jobs that read them. Null when no job has the label and no page exists; "missing" before the migration. */
export async function loadDeptPage(label: string): Promise<DeptPage | null | "missing"> {
  const name = readDept(label);
  if (!name) return null;
  const key = deptKey(name);
  const [v, j, own] = await Promise.all([
    db().from("rule_pages").select(COLS).eq("scope", "dept").eq("dept_key", key).order("version", { ascending: false }).limit(RULE_CAPS.versionsShown),
    db().from("job_maps").select("id, title, department").eq("state", "ready").order("title").limit(200),
    db().from("rule_pages").select("job_id, lines").eq("scope", "job").eq("live", true).limit(200),
  ]);
  if (missing(v.error)) return "missing";
  for (const r of [v, j, own]) if (r.error) throw new Error(r.error.message);
  const versions = ((v.data ?? []) as PageRow[]).map(versionOf);
  const jobs = ((j.data ?? []) as JobLite[]).filter((x) => x.department && deptKey(x.department) === key);
  if (!jobs.length && !versions.length) return null;
  const counts = new Map(((own.data ?? []) as { job_id: string; lines: unknown }[]).map((x) => [x.job_id, readLines(x.lines).length]));
  const stored = ((v.data ?? []) as PageRow[])[0]?.dept_name ?? null;
  return { key, name: readDept(jobs[0]?.department) || stored || name, live: versions.find((x) => x.live) ?? null, versions, jobs: jobs.map((x) => ({ id: x.id, title: x.title, own: counts.get(x.id) ?? 0 })) };
}

export interface JobRules { job: { id: string; title: string; department: string | null; steps: { title: string; kind: string }[] }; live: Version | null; versions: Version[]; dept: { name: string; page: RulePage | null; others: number } | null }

/** One job's rules page: the job, its rules and versions, and its department's live rules. Null when the job is gone; "missing" before the migration. */
export async function loadJobRules(jobId: string): Promise<JobRules | null | "missing"> {
  if (!UUID.test(jobId)) return null;
  const [j, v, d, all] = await Promise.all([
    db().from("job_maps").select("id, title, department, steps").eq("id", jobId).eq("state", "ready").maybeSingle(),
    db().from("rule_pages").select(COLS).eq("scope", "job").eq("job_id", jobId).order("version", { ascending: false }).limit(RULE_CAPS.versionsShown),
    db().from("rule_pages").select(COLS).eq("scope", "dept").eq("live", true).limit(RULE_CAPS.depts),
    db().from("job_maps").select("id, department").eq("state", "ready").limit(200),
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
  return { job: { id: job.id, title: job.title, department: label || null, steps }, live: versions.find((x) => x.live) ?? null, versions, dept: label ? { name: label, page: deptRow ? pageOf(deptRow) : null, others } : null };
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
 * then the job's own. One read round. Null when there are none, or before the migration.
 */
export async function rulesForStep(jobId: string): Promise<string | null> {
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
  return rulesBlock({ dept: label ? { name: label, page: dept ? pageOf(dept) : null } : null, job: job ? pageOf(job) : null });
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
