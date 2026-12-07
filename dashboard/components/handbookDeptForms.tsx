"use client";
// A department's Handbook page controls (handbook slice 3), to the approved mockup's department page: How we work with
// Edit (the owner's words, kept as saved) and the rules this team follows, with Add a rule and Forget. Each saves through
// an owner-only server action that revalidates the page; nothing here calls router.refresh.
import { useState, useTransition } from "react";
import type { ActionResult } from "@/dashboard/actions";
import { Toast } from "./client";
import { DEPT_FIELDS, DEPT_HINTS } from "@/core/handbook-rules";

type Act = () => Promise<ActionResult>;
function useAct() {
  const [toast, setToast] = useState<ActionResult | null>(null);
  const [busy, start] = useTransition();
  const run = (f: Act, then?: () => void) => start(async () => {
    let r: ActionResult;
    try { r = await f(); } catch (e) { r = { ok: false, text: e instanceof Error ? e.message : "Something went wrong." }; }
    setToast(r); if (r.ok) then?.();
  });
  return { busy, run, toast: <Toast t={toast} onDone={() => setToast(null)} /> };
}

/** How we work: four short fields shown as label and words; Edit turns them into a form. */
export function HowWeWork({ fields, canEdit, save, startEditing = false }: { fields: Record<string, string> | null; canEdit: boolean; save: (f: Record<string, string>) => Promise<ActionResult>; startEditing?: boolean }) {
  const empty = Object.fromEntries(DEPT_FIELDS.map((d) => [d.key, ""]));
  const [editing, setEditing] = useState(startEditing), [f, setF] = useState<Record<string, string>>({ ...empty, ...(fields ?? {}) });
  const { busy, run, toast } = useAct();
  return (
    <>
      <span className="hbd-st"><b>How we work</b>{canEdit && !editing && <button type="button" className="hbp-link" onClick={() => { setF({ ...empty, ...(fields ?? {}) }); setEditing(true); }}>{fields ? "Edit" : "Write it"}</button>}</span>
      {editing ? (
        <div className="hbd-form">
          {DEPT_FIELDS.map((d) => {
            const max = d.kind === "text" ? d.max : 400;
            return (
              <label key={d.key} className="hbd-fl">
                <span>{d.label}{d.optional ? "" : " *"}</span>
                <textarea className="input" rows={max > 200 ? 3 : 2} maxLength={max} value={f[d.key] ?? ""} onChange={(e) => setF({ ...f, [d.key]: e.target.value })} />
                <span className="hbp-foot">{DEPT_HINTS[d.key]}</span>
              </label>
            );
          })}
          <span className="row" style={{ gap: 8, justifyContent: "flex-end" }}>
            <button type="button" className="btn ghost sm" disabled={busy} onClick={() => setEditing(false)}>Cancel</button>
            <button type="button" className="btn dark sm" disabled={busy || !f.purpose?.trim()} onClick={() => run(() => save(f), () => setEditing(false))}>{busy ? "Saving…" : "Save"}</button>
          </span>
        </div>
      ) : fields ? (
        <div className="hbd-grid">
          {DEPT_FIELDS.filter((d) => fields[d.key]).map((d) => <span key={d.key} className="hbd-kv"><span>{d.label}</span><span>{fields[d.key]}</span></span>)}
        </div>
      ) : (
        <p className="hbd-none">Not written yet. A few lines on what this team is for, what it watches and how work moves, so every agent here starts on the same page.</p>
      )}
      {toast}
    </>
  );
}

/** The rules this team follows (department rules): each in the owner's words, with Forget, and Add a rule. */
export function DeptRules({ rules, canEdit, add, forget }: { rules: { id: string; text: string }[]; canEdit: boolean; add: (text: string) => Promise<ActionResult>; forget: (id: string) => Promise<ActionResult> }) {
  const [draft, setDraft] = useState("");
  const { busy, run, toast } = useAct();
  return (
    <>
      <span className="hbd-st"><b>Rules you gave this team</b><span className="hbp-foot">{rules.length} rule{rules.length === 1 ? "" : "s"}</span></span>
      {rules.map((r) => (
        <span key={r.id} className="hbd-rule">
          <span>{r.text}</span>
          {canEdit && <button type="button" className="hbp-x" aria-label="Forget this rule" title="Forget" disabled={busy} onClick={() => run(() => forget(r.id))}>×</button>}
        </span>
      ))}
      {!rules.length && <span className="hbp-hint">No rules yet.</span>}
      {canEdit && (
        <>
          <label htmlFor="hbd-rule" className="hbd-lab">Add a rule</label>
          <span className="hbd-add">
            <input id="hbd-rule" className="input" value={draft} maxLength={300} placeholder="Never mention a competitor by name" onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && draft.trim()) run(() => add(draft), () => setDraft("")); }} />
            <button type="button" className="btn dark sm" disabled={busy || !draft.trim()} onClick={() => run(() => add(draft), () => setDraft(""))}>Save</button>
          </span>
          <span className="hbp-foot">Saved straight away, in your words. Only this team reads it.</span>
        </>
      )}
      {toast}
    </>
  );
}
