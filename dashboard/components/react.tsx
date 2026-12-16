"use client";
// The rule picker that Reject on an approval card uses (docs/company-mode.md, slice 1): the owner's words save straight
// away as a rule. Good / Not this on a run is the Rate row (dashboard/components/rateRow.tsx, docs/learning.md).
import { useRef, useState, useTransition } from "react";
import type { ActionResult } from "../actions";
import { Toast, dimCard } from "./client";
import { REJECT_KINDS, REJECT_WORDS, type RejectKind } from "@/core/trust-rules";

const MAX = 280;
export type Scope = "agent" | "department" | "crew";
export type ReactKeep = "always" | "days_30" | "next_run";
export interface RuleChoice { id: string; text: string }
export interface ReactRulesView { deptName: string | null; agent: RuleChoice[]; department: RuleChoice[]; crew: RuleChoice[] }
export interface RuleDraft { text: string; scope: Scope; keep: ReactKeep; replaces: string | null }

const blank: RuleDraft = { text: "", scope: "agent", keep: "always", replaces: null };
const short = (t: string) => (t.length > 110 ? `${t.slice(0, 109)}…` : t);

/** The words, who follows them, for how long, and which old rule (if any) they replace. */
export function RulePicker({ name, rules, draft, set, disabled, placeholder }: { name: string; rules: ReactRulesView; draft: RuleDraft; set: (d: RuleDraft) => void; disabled?: boolean; placeholder?: string }) {
  const left = MAX - draft.text.trim().length;
  const scopes: [Scope, string][] = [["agent", name], ...(rules.deptName ? [["department", `All of ${rules.deptName}`] as [Scope, string]] : []), ["crew", "Everyone"]];
  const keeps: [ReactKeep, string][] = [["always", "Always"], ["days_30", "30 days"], ["next_run", "Next run"]];
  const existing = draft.scope === "crew" ? rules.crew : draft.scope === "department" ? rules.department : rules.agent;
  return (
    <div className="stack" style={{ gap: 12 }}>
      <label className="stack" style={{ gap: 6 }}>
        <span style={{ fontSize: 12.5, fontWeight: 600 }} className="ink2">What’s wrong with it? Say it like you’d say it to {name}.</span>
        <textarea className="input" rows={2} maxLength={MAX + 40} value={draft.text} disabled={disabled} onChange={(e) => set({ ...draft, text: e.target.value })}
          placeholder={placeholder ?? "e.g. Skip chains with more than 3 locations"}
          style={{ height: "auto", borderRadius: 14, padding: "10px 14px", resize: "vertical", lineHeight: 1.45 }} />
        <span className="muted" style={{ fontSize: 11.5, color: left < 0 ? "var(--red-ink)" : undefined, alignSelf: "flex-end" }}>{left}</span>
      </label>
      {draft.text.trim() && (
        <>
          <div className="stack" style={{ gap: 6 }}>
            <span className="muted" style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".05em" }}>WHO SHOULD FOLLOW IT</span>
            <div className="bf-chips sm" role="group" aria-label="Who should follow it">
              {scopes.map(([k, label]) => <button key={k} type="button" className={"bf-chip" + (draft.scope === k ? " on" : "")} aria-pressed={draft.scope === k} disabled={disabled}
                onClick={() => set({ ...draft, scope: k, keep: k === "agent" ? draft.keep : "always", replaces: null })}>{label}</button>)}
            </div>
          </div>
          <div className="stack" style={{ gap: 6 }}>
            <span className="muted" style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".05em" }}>FOR HOW LONG</span>
            <div className="bf-chips sm" role="group" aria-label="For how long">
              {keeps.map(([k, label]) => <button key={k} type="button" className={"bf-chip" + (draft.keep === k ? " on" : "")} aria-pressed={draft.keep === k} disabled={disabled || (draft.scope !== "agent" && k !== "always")}
                onClick={() => set({ ...draft, keep: k })}>{label}</button>)}
            </div>
            {draft.scope !== "agent" && <span className="muted" style={{ fontSize: 11.5 }}>A rule for more than one agent stays until you forget it.</span>}
          </div>
          {existing.length > 0 && (
            <div className="stack" style={{ gap: 6 }}>
              <span className="muted" style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: ".05em" }}>REPLACE A RULE IT ALREADY HAS?</span>
              <label className="row" style={{ gap: 8, fontSize: 13, alignItems: "flex-start" }}><input type="radio" name="replaces" checked={!draft.replaces} disabled={disabled} onChange={() => set({ ...draft, replaces: null })} /><span>No, keep them all</span></label>
              {existing.map((r) => (
                <label key={r.id} className="row" style={{ gap: 8, fontSize: 13, alignItems: "flex-start", lineHeight: 1.4 }}>
                  <input type="radio" name="replaces" checked={draft.replaces === r.id} disabled={disabled} onChange={() => set({ ...draft, replaces: r.id })} />
                  <span className="ink2">“{short(r.text)}”</span>
                </label>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/**
 * Reject on an approval card. Words are optional; when given they save as a rule in the owner's words,
 * straight away, for whoever he picks (the same picker as Not this on a run).
 */
export function RejectButton({ reject, agentName, rules, label = "Reject", className = "btn ghost" }: { reject: (reason: string, scope: Scope, keep: ReactKeep, replaces: string | null, kind: RejectKind) => Promise<ActionResult>; agentName: string; rules: ReactRulesView; label?: React.ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<RuleDraft>(blank);
  const [kind, setKind] = useState<RejectKind | null>(null);
  const [toast, setToast] = useState<ActionResult | null>(null);
  const [busy, start] = useTransition();
  const btn = useRef<HTMLButtonElement>(null);
  // the box closes and the card fades the moment Reject is pressed (click-speed slice 2); the card comes back if refused
  const go = () => {
    if (!kind) return;
    setOpen(false);
    const card = dimCard(btn.current, "reject");
    start(async () => {
      let r: ActionResult;
      try { r = await reject(draft.text, draft.scope, draft.keep, draft.replaces, kind); } catch (e) { r = { ok: false, text: e instanceof Error ? e.message : "Something went wrong." }; }
      if (r.ok) { setDraft(blank); setKind(null); } else card?.restore();
      setToast(r);
    });
  };
  return (
    <>
      <button ref={btn} className={className} disabled={busy} onClick={() => setOpen(true)}>{busy ? "Rejecting…" : label}</button>
      {open && (
        <div className="modal-bg" onClick={busy ? undefined : () => setOpen(false)}>
          <div className="modal" role="dialog" aria-modal="true" aria-label="Reject" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ fontSize: 20, fontWeight: 600, letterSpacing: "-.02em" }}>Reject this?</h3>
            <p style={{ fontSize: 14, lineHeight: 1.55, color: "var(--ink2)" }}>Nothing is sent or written. If you say why, it’s saved as a rule in your words, so {agentName} doesn’t make the same call again.</p>
            <div className="stack" style={{ gap: 6 }}>
              <span style={{ fontSize: 12.5, fontWeight: 600 }} className="ink2">Why?</span>
              <div className="row wrap" style={{ gap: 6 }} role="radiogroup" aria-label="Why">
                {REJECT_KINDS.map((k) => (
                  <button key={k} type="button" role="radio" aria-checked={kind === k} className={`btn sm ${kind === k ? "dark" : "ghost"}`} disabled={busy} onClick={() => setKind(k)}>{REJECT_WORDS[k]}</button>
                ))}
              </div>
              {(kind === "wrong" || kind === "policy") && <span className="muted" style={{ fontSize: 11.5, lineHeight: 1.45 }}>This drops {agentName}’s kind of action back to Draft, so every one waits for you again.</span>}
            </div>
            <RulePicker name={agentName} rules={rules} draft={draft} set={setDraft} disabled={busy} placeholder="Why not? (optional) e.g. Costco runs are supplies, not COGS" />
            <div className="row wrap" style={{ justifyContent: "flex-end", gap: 8, paddingTop: 4 }}>
              <button className="btn ghost" style={{ height: 42 }} onClick={() => setOpen(false)} disabled={busy}>Cancel</button>
              <button className="btn dark" style={{ height: 42 }} onClick={go} disabled={busy || !kind || draft.text.trim().length > MAX}>{busy ? "Working…" : draft.text.trim() ? "Reject and save the rule" : "Reject"}</button>
            </div>
          </div>
        </div>
      )}
      <Toast t={toast} onDone={() => setToast(null)} />
    </>
  );
}
