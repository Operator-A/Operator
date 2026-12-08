"use client";
// The goal form (goals from connector numbers slice 2, docs/company-mode.md), ported from the approved mockup: on the
// left the numbers this department's agents read today, grouped by connector, each with today's value; on the right the
// direction, target, date and name, with where the goal would stand today, worked out by the same `progress` code a saved
// goal uses. Save goes through saveGoal, which checks the role and every part again. No timers; one trip per save.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { Mark } from "./mark";
import type { MarkData } from "@/core/connection-marks";
import { SHAPE_WORDS, possessive, previewOf, startShape, startTarget, titleFor, valueText, visibleGroups, type FormGroup, type FormMetric, type FormStart } from "@/core/goal-form-rules";
import type { MeasureShape } from "@/core/goal-rules";
import type { ActionResult } from "@/dashboard/actions";
import type { GoalFormInput } from "@/dashboard/goalActions";

export interface GoalFormView {
  deptName: string; head: string | null;
  groups: (Omit<FormGroup, "mark"> & { mark: MarkData | null })[];
  start: FormStart;
  /** "YYYY-MM-DD" in the business's time zone. */
  today: string;
  editing: boolean;
  /** The department is at its goal cap (a new goal only). */
  full: string | null;
  cancelHref: string;
}

const numText = (n: number | null) => (n == null ? "" : String(n));
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

export function GoalForm({ v, save, refresh, from, canEdit }: { v: GoalFormView; save: (input: GoalFormInput, from: string | null) => Promise<ActionResult & { href?: string }>; refresh: () => Promise<ActionResult>; from: string | null; canEdit: boolean }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  // Refresh numbers (slice 3): code looks at the tools again; the server draws the new values
  const [looking, look] = useTransition();
  const [found, setFound] = useState<string | null>(null);
  const rows = useMemo(() => v.groups.flatMap((g) => g.rows), [v.groups]);
  const first = rows.find((r) => r.key === v.start.measure) ?? rows.find((r) => r.scoped) ?? rows[0] ?? null;
  const [picked, setPicked] = useState<string | null>(first?.key ?? null);
  const [all, setAll] = useState(!!first && !first.scoped);
  const [dir, setDir] = useState<MeasureShape | null>(first ? startShape(first, v.start.shape) : null);
  const [target, setTarget] = useState(numText(v.start.target ?? (first && dir ? startTarget(first, dir) : null)));
  const [due, setDue] = useState(v.start.dueOn ?? "");
  // the name follows the pick until the owner types one; an edit keeps the goal's own name
  const [title, setTitle] = useState(v.start.title ?? "");
  const [named, setNamed] = useState(!!v.start.title);
  const [said, setSaid] = useState<string | null>(null);

  const m: FormMetric | null = rows.find((r) => r.key === picked) ?? null;
  const shape = m ? startShape(m, dir) : null;
  const t = target.trim() === "" ? null : Number(target.replace(/[$,\s]/g, ""));
  const autoTitle = m && shape ? titleFor(m, shape, t) : "";
  const name = named ? title : autoTitle;
  const preview = m && shape ? previewOf(m, shape, t, shape === "total" ? due || null : null, v.today) : null;
  const groups = visibleGroups(v.groups.map((g) => ({ ...g, mark: null })), all, v.deptName).map((g) => ({ ...g, mark: v.groups.find((x) => x.id === g.id)?.mark ?? null }));
  const hasMore = v.groups.some((g) => g.rows.some((r) => !r.scoped));

  const pick = (r: FormMetric) => {
    const s = startShape(r, r.key === v.start.measure ? v.start.shape : null);
    setPicked(r.key); setDir(s); setTarget(numText(r.key === v.start.measure && v.start.target != null ? v.start.target : startTarget(r, s))); setSaid(null);
  };
  const pickDir = (s: MeasureShape) => {
    setDir(s); setSaid(null);
    if (m && (t == null || !Number.isFinite(t))) setTarget(numText(startTarget(m, s)));
  };
  const submit = () => start(async () => {
    setSaid(null);
    const r = await save({ measure: m?.key ?? null, shape, target: t == null ? null : target, dueOn: shape === "total" ? due || null : null, title: name }, from);
    if (!r.ok) { setSaid(r.text); return; }
    if (r.href) router.push(r.href);
  });

  const off = !canEdit || !!v.full;
  return (
    <div className="gf">
      <div className="gf-crumb"><Link href={v.cancelHref}>{v.deptName}</Link><span aria-hidden="true">›</span><span>Goals</span><span aria-hidden="true">›</span><b>{v.editing ? "Edit goal" : "New goal"}</b></div>
      <h1 className="gf-h1">{v.editing ? "Edit goal" : `New goal for ${v.deptName}`}</h1>
      {v.full && <span className="gf-warn">{v.full}</span>}
      {!canEdit && <span className="gf-warn">Only the owner or an approver can set goals.</span>}

      <div className="gf-cols">
        <section aria-labelledby="gf-what" className="gf-card gf-what">
          <div className="gf-row">
            <h2 id="gf-what">1. What to track</h2>
            {canEdit && <button type="button" className="gf-all" disabled={looking} onClick={() => look(async () => { const r = await refresh(); setFound(r.text); })}>{looking ? "Looking…" : "Refresh numbers"}</button>}
            {hasMore && <button type="button" className="gf-all" onClick={() => setAll(!all)}>{all ? `Only ${possessive(v.deptName)}` : "Show all connectors"}</button>}
          </div>
          <span className="gf-sub">{found ?? `Numbers ${possessive(v.deptName)} agents can read today, from their connectors.`}</span>
          {!groups.length && <span className="gf-sub">No numbers yet. Give one of {possessive(v.deptName)} agents a read tool on its page, or turn a tool on under Connections.</span>}
          {groups.map((g) => (
            <div key={g.id} className="gf-group">
              <div className="gf-gh">
                {g.mark ? <Mark m={g.mark} size="m" /> : <span aria-hidden="true" className="gf-gm">{g.name.slice(0, 1).toUpperCase()}</span>}
                <b>{g.name}</b>{g.note && <span>{g.note}</span>}
              </div>
              {g.rows.map((r) => {
                const on = r.key === picked;
                return (
                  <button key={r.key} type="button" className={`gf-pick${on ? " on" : ""}`} aria-pressed={on} onClick={() => pick(r)} disabled={off}>
                    <span aria-hidden="true" className="gf-dot" />
                    <span className="gf-pl"><b>{r.label}</b><small>{r.sub}</small></span>
                    <span className="gf-pv">{r.value == null ? "—" : valueText(r, r.value)}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </section>

        <section aria-labelledby="gf-goal" className="gf-card gf-goal">
          <h2 id="gf-goal">2. The goal</h2>
          {m && shape ? (
            <>
              <div className="gf-field">
                <span className="gf-lbl">{m.label}{m.value != null ? ` · today ${valueText(m, m.value)}` : ""}</span>
                <div role="group" aria-label="Direction" className="gf-dirs">
                  {m.shapes.map((s) => <button key={s} type="button" aria-pressed={s === shape} className={s === shape ? "on" : ""} onClick={() => pickDir(s)} disabled={off}>{SHAPE_WORDS[s]}</button>)}
                </div>
              </div>
              <div className="gf-two">
                <label className="gf-field">Target
                  <input type="number" inputMode="decimal" min={0} step="any" value={target} onChange={(e) => { setTarget(e.target.value); setSaid(null); }} className="gf-in big" disabled={off} />
                </label>
                {shape === "total" && (
                  <label className="gf-field">By
                    <input type="date" min={addDays(v.today, 1)} value={due} onChange={(e) => { setDue(e.target.value); setSaid(null); }} className="gf-in" disabled={off} />
                  </label>
                )}
              </div>
              <label className="gf-field">Name
                <input type="text" maxLength={120} value={name} onChange={(e) => { setTitle(e.target.value); setNamed(true); setSaid(null); }} className="gf-in" disabled={off} />
              </label>
              {preview ? (
                <div className={`gf-prev${preview.good ? "" : " bad"}`}>
                  <span><b>{preview.word}</b> {preview.line}</span>
                  <div role="img" aria-label={`${preview.pct}% of the target`} className="gf-bar"><i style={{ width: `${Math.max(2, preview.pct)}%` }} /></div>
                </div>
              ) : <div className="gf-prev none"><span>{m.value == null ? "Code reads this number once the goal is saved." : shape === "total" && !due ? "Pick the date to reach it by." : "Type a target to see where it stands today."}</span></div>}
              <span className="gf-note">Code reads this number once a day.{v.head ? ` ${v.head} sees the goal in every run.` : ""}</span>
            </>
          ) : <span className="gf-sub">Pick a number on the left.</span>}
          {said && <span className="gf-bad" role="alert">{said}</span>}
          <div className="gf-btns">
            <Link href={v.cancelHref} className="gf-btn">Cancel</Link>
            <button type="button" className="gf-btn dark" onClick={submit} disabled={off || busy || !m}>{busy ? "Saving…" : "Save goal"}</button>
          </div>
        </section>
      </div>
    </div>
  );
}
