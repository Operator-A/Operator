"use client";
// Saved rules for departments and jobs (docs/rules.md, saved rules slice 1): the taps on a rules page, to the approved
// mockup. Edit as text (a CLAUDE.md-like box with a character count), Add a rule, and a rule's ⋯ menu with Forget. Each
// calls an owner-only server action; the page redraws itself (revalidatePath on the server).
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Toast } from "@/dashboard/components/client";
import { Select } from "@/dashboard/components/select";
import { addRuleTo, forgetRuleAt, saveRulesText } from "@/dashboard/ruleActions";

type Res = { ok: boolean; text: string };

/** Edit as text: the whole page in one box, saved as a new version. Cancel and Save go back to the page. */
export function RulesText({ scope, refId, text, back, max, label }: { scope: "dept" | "job"; refId: string; text: string; back: string; max: number; label: string }) {
  const [value, setValue] = useState(text);
  const [toast, setToast] = useState<Res | null>(null);
  const [busy, start] = useTransition();
  const router = useRouter();
  // what the page counts: the words, not the headings or the "- " in front of each rule
  const chars = value.split("\n").filter((l) => !/^\s*#/.test(l)).map((l) => l.replace(/^\s*(?:[-*•+]|\d{1,2}[.)])\s+/, "").trim()).join("").length;
  const save = () => start(async () => {
    let r: Res;
    try { r = await saveRulesText(scope, refId, value); } catch (e) { r = { ok: false, text: e instanceof Error ? e.message : "Something went wrong." }; }
    setToast(r);
    if (r.ok) router.push(back);
  });
  return (
    <section className="rl-edit" aria-label="Edit as text">
      <label htmlFor="rules-text" className="rl-edit-l">{label}</label>
      <textarea id="rules-text" className="rl-text" value={value} onChange={(e) => setValue(e.target.value)} spellCheck />
      <div className="rl-edit-f"><span>Links, email addresses and phone numbers are refused.</span><span className={chars > max ? "over" : undefined}>{chars.toLocaleString("en-US")} of {max.toLocaleString("en-US")} characters</span></div>
      <div className="rl-btns">
        <button type="button" className="rl-btn2" onClick={() => router.push(back)} disabled={busy}>Cancel</button>
        <button type="button" className="rl-btn" onClick={save} disabled={busy}>{busy ? "Saving…" : "Save"}</button>
      </div>
      <Toast t={toast} onDone={() => setToast(null)} />
    </section>
  );
}

const PART_OPTIONS = [{ value: "always", label: "Always" }, { value: "never", label: "Never" }, { value: "know", label: "Good to know" }];

/** Add a rule: one line at the end of its part. A department page picks the part; a job's rules go under Always unless picked. */
export function AddRule({ scope, refId, placeholder }: { scope: "dept" | "job"; refId: string; placeholder: string }) {
  const [text, setText] = useState("");
  const [part, setPart] = useState("always");
  const [toast, setToast] = useState<Res | null>(null);
  const [busy, start] = useTransition();
  const add = () => start(async () => {
    let r: Res;
    try { r = await addRuleTo(scope, refId, part, text); } catch (e) { r = { ok: false, text: e instanceof Error ? e.message : "Something went wrong." }; }
    setToast(r);
    if (r.ok) setText("");
  });
  return (
    <form id="add-rule" className="rl-add" onSubmit={(e) => { e.preventDefault(); if (text.trim()) add(); }}>
      <label htmlFor="rl-new" className="sr-only">New rule</label>
      <Select options={PART_OPTIONS} value={part} onChange={setPart} label="Which part" size="sm" className="rl-pick" />
      <input id="rl-new" className="rl-in" value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} maxLength={240} disabled={busy} />
      <button type="submit" className="rl-btn" disabled={busy || !text.trim()}>{busy ? "Adding…" : "Add"}</button>
      <Toast t={toast} onDone={() => setToast(null)} />
    </form>
  );
}

/** A rule's ⋯ menu: Forget (a new version; Go back brings it back). */
export function RuleMenu({ scope, refId, index, text }: { scope: "dept" | "job"; refId: string; index: number; text: string }) {
  const [open, setOpen] = useState(false);
  const [toast, setToast] = useState<Res | null>(null);
  const [busy, start] = useTransition();
  const forget = () => start(async () => {
    let r: Res;
    try { r = await forgetRuleAt(scope, refId, index, text); } catch (e) { r = { ok: false, text: e instanceof Error ? e.message : "Something went wrong." }; }
    setToast(r);
    setOpen(false);
  });
  return (
    <span className="rl-menu">
      <button type="button" className="rl-dots" aria-label="Rule options" aria-expanded={open} onClick={() => setOpen((o) => !o)}>⋯</button>
      {open && (
        <span className="rl-pop" role="menu">
          <button type="button" role="menuitem" onClick={forget} disabled={busy}>{busy ? "Forgetting…" : "Forget this rule"}</button>
        </span>
      )}
      <Toast t={toast} onDone={() => setToast(null)} />
    </span>
  );
}
