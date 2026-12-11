"use client";
// Edit on an approval card (approval cards slice 1, docs/trust.md, decided 2026-12-11): the card's draft and its buttons,
// with Edit beside Approve and Not this. Edit swaps the draft for boxes holding only the words the kind lets a person
// change (core/edit-rules.ts); "Approve with my edits" sends only the fields that changed, with optional Teach words.
// Follows the approved mockup: pill buttons on a computer; on a phone a row of icon chips over a full-width Approve.
import { useRef, useState, useTransition } from "react";
import { approveEdited } from "@/dashboard/editActions";
import { dimCard, Toast } from "@/dashboard/components/client";
import type { CardField } from "@/core/edit-rules";
import type { ActionResult } from "@/dashboard/actions";

export const PencilIcon = () => <svg className="ce-ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z" /></svg>;
export const CrossIcon = () => <svg className="ce-ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>;
const LockIcon = () => <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>;

const TEACH_MAX = 280;

/** Class names for the two places a card is drawn: a department card (`card`) and the Inbox's open card (`inbox`). */
const KIT = {
  card: { bar: "dp-btns ce-bar", edit: "dp-btn ce-chip", go: "ce-go", cancel: "ce-cancel", acts: "ce-acts", box: "ce-box" },
  inbox: { bar: "ibx-foot", edit: "ibx-btn", go: "ibx-btn dark", cancel: "ibx-btn", acts: "ibx-foot ce-ibx-acts", box: "ce-box ce-ibx-box" },
} as const;

/**
 * `draft` is the card's read view; `lead` and `tail` are the buttons drawn before and after Edit in the card's bar,
 * `middle` anything between the draft and the bar. `edit` is null for a kind with no Edit (then the card is as before).
 */
export function CardEdit({ id, agentName, deptName, edit, draft, middle, lead, tail, kit = "card" }: { id: string; agentName: string; deptName: string | null; edit: { fields: CardField[]; locked: string } | null; draft: React.ReactNode; middle?: React.ReactNode; lead?: React.ReactNode; tail?: React.ReactNode; kit?: keyof typeof KIT }) {
  const k = KIT[kit];
  const [editing, setEditing] = useState(false);
  const [vals, setVals] = useState<Record<string, string>>({});
  const [teach, setTeach] = useState("");
  const [scope, setScope] = useState("agent");
  const [toast, setToast] = useState<ActionResult | null>(null);
  const [busy, start] = useTransition();
  const btn = useRef<HTMLButtonElement>(null);

  const open = () => { setVals(Object.fromEntries((edit?.fields ?? []).map((f) => [f.key, f.value]))); setEditing(true); };
  const changed = () => Object.fromEntries((edit?.fields ?? []).filter((f) => (vals[f.key] ?? f.value).trim() !== f.value.trim()).map((f) => [f.key, vals[f.key] ?? ""]));
  const save = () => {
    const edits = changed();
    if (!Object.keys(edits).length) { setToast({ ok: false, text: "Nothing was changed. Edit the words, or Cancel." }); return; }
    const card = dimCard(btn.current);
    start(async () => {
      let r: ActionResult;
      try { r = await approveEdited(id, edits, teach.trim() ? { text: teach, scope } : undefined); } catch (e) { r = { ok: false, text: e instanceof Error ? e.message : "Something went wrong." }; }
      if (!r.ok) card?.restore(); else setEditing(false);
      setToast(r);
    });
  };

  if (!editing || !edit) return (
    <>
      {draft}
      {middle}
      <div className={k.bar}>
        {lead}
        {edit && <button type="button" className={k.edit} onClick={open}><PencilIcon />Edit</button>}
        {tail}
      </div>
      <Toast t={toast} onDone={() => setToast(null)} />
    </>
  );

  return (
    <>
      <div className={k.box}>
        {edit.fields.map((f) => (
          <label key={f.key} className="ce-f">{f.label}
            {f.kind === "text"
              ? <textarea rows={f.key === "body" || f.key === "description" ? 9 : 4} value={vals[f.key] ?? ""} disabled={busy} onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })} />
              : <input value={vals[f.key] ?? ""} disabled={busy} onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })} />}
          </label>
        ))}
      </div>
      <span className="ce-lock"><LockIcon />{edit.locked}</span>
      <span className="ce-teach" data-typed={teach.trim() ? "" : undefined}>
        <label className="ce-t">Teach {agentName} (optional)
          <input placeholder="e.g. Lead with what the customer gets" value={teach} maxLength={TEACH_MAX} disabled={busy} onChange={(e) => setTeach(e.target.value)} />
        </label>
        <label className="ce-t ce-who">Who follows it
          <select value={scope} disabled={busy} onChange={(e) => setScope(e.target.value)}>
            <option value="agent">{agentName}</option>
            {deptName && <option value="department">Everyone in {deptName}</option>}
            <option value="crew">Everyone</option>
          </select>
        </label>
      </span>
      <div className={k.acts}>
        <button ref={btn} type="button" className={k.go} disabled={busy} onClick={save}>{busy ? "Approving…" : "Approve with my edits"}</button>
        <button type="button" className={k.cancel} disabled={busy} onClick={() => setEditing(false)}>Cancel</button>
      </div>
      <Toast t={toast} onDone={() => setToast(null)} />
    </>
  );
}
