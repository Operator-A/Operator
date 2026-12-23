"use client";
// Saved rules for departments and jobs (docs/rules.md, saved rules slice 1): the taps on a rules page, to the approved
// mockup. Edit as text (a CLAUDE.md-like box with a character count), Add a rule, and a rule's ⋯ menu with Forget. Each
// calls an owner-only server action; the page redraws itself (revalidatePath on the server).
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Toast } from "@/dashboard/components/client";
import { Select } from "@/dashboard/components/select";
import { addRuleTo, decideRuleSuggestion, forgetRuleAt, importRulesFile, saveRulesText } from "@/dashboard/ruleActions";
import { SUGGEST_CAPS, keepChoicesFor, waitingTitle, type RuleScope } from "@/core/rule-page-rules";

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

/** One waiting suggestion as the page draws it (saved rules slice 3): its words, code's why, and where Keep can put it. */
export interface WaitingView { id: string; text: string; why: string; scope: RuleScope; dept_name: string | null; from_job: { id: string; title: string } | null; source: string }

/**
 * Waiting for you (saved rules slice 3, the mockup's yellow box): each suggested rule with Keep for the department (or Keep),
 * Only for the job it came from, and Not this. Owner only; a suggestion does nothing until it is kept.
 */
export function WaitingRules({ items, owner }: { items: readonly WaitingView[]; owner: boolean }) {
  const [gone, setGone] = useState<Record<string, true>>({});
  const [toast, setToast] = useState<Res | null>(null);
  const [busy, start] = useTransition();
  const shown = items.filter((w) => !gone[w.id]);
  if (!shown.length) return <Toast t={toast} onDone={() => setToast(null)} />;
  const decide = (id: string, how: "page" | "job" | "drop") => start(async () => {
    setGone((g) => ({ ...g, [id]: true }));
    let r: Res;
    try { r = await decideRuleSuggestion(id, how); } catch (e) { r = { ok: false, text: e instanceof Error ? e.message : "Something went wrong." }; }
    if (!r.ok) setGone((g) => { const n = { ...g }; delete n[id]; return n; });
    setToast(r);
  });
  const fromRuns = shown.some((w) => w.source !== "import");
  return (
    <section className="rl-wait" aria-label="Rules that wait for you">
      <div className="rl-wait-h"><b>{waitingTitle(shown.length)}</b><span>{fromRuns ? "Suggested from your runs" : "Imported"} · waits for your Keep</span></div>
      {shown.map((w) => (
        <div key={w.id} className="rl-wait-i">
          <b className="rl-wait-t">{w.text}</b>
          <span className="rl-wait-y">{w.why}</span>
          {owner ? (
            <div className="rl-wait-b">
              {keepChoicesFor(w).map((c, i) => <button key={c.to} type="button" className={i ? "rl-btn2" : "rl-btn"} disabled={busy} onClick={() => decide(w.id, c.to)}><span className="rl-lg">{c.label}</span><span className="rl-sm">{c.short}</span></button>)}
              <button type="button" className="rl-not" disabled={busy} aria-label={`Not this: ${w.text}`} onClick={() => decide(w.id, "drop")}><span className="rl-lg">Not this</span><span className="rl-sm" aria-hidden="true">×</span></button>
            </div>
          ) : <span className="rl-small">Only an owner keeps a rule.</span>}
        </div>
      ))}
      <Toast t={toast} onDone={() => setToast(null)} />
    </section>
  );
}

/** Import a CLAUDE.md or SKILL.md (saved rules slice 3): paste it or pick the file; each rule line waits above for your Keep. Words only. */
export function ImportRules({ scope, refId }: { scope: "dept" | "job"; refId: string }) {
  const [text, setText] = useState("");
  const [file, setFile] = useState("");
  const [toast, setToast] = useState<Res | null>(null);
  const [busy, start] = useTransition();
  const pick = (f: File | undefined) => {
    if (!f) return;
    if (f.size > SUGGEST_CAPS.importChars * 4) { setToast({ ok: false, text: "That file is too big for a rules page." }); return; }
    f.text().then((t) => { setText(t.slice(0, SUGGEST_CAPS.importChars + 1)); setFile(f.name); }, () => setToast({ ok: false, text: "That file couldn't be read." }));
  };
  const go = () => start(async () => {
    let r: Res;
    try { r = await importRulesFile(scope, refId, text, file); } catch (e) { r = { ok: false, text: e instanceof Error ? e.message : "Something went wrong." }; }
    if (r.ok) { setText(""); setFile(""); }
    setToast(r);
  });
  return (
    <details className="rl-box rl-import">
      <summary><b>Import a CLAUDE.md or SKILL.md</b><span className="rl-small">Each rule line waits for your Keep</span></summary>
      <label className="rl-edit-l" htmlFor="rules-import">Paste it, or pick the file. Only its words are read: headings sort the rules, code blocks and links are left out.</label>
      <textarea id="rules-import" className="rl-text rl-imp-t" value={text} maxLength={SUGGEST_CAPS.importChars} onChange={(e) => { setText(e.target.value); setFile(""); }} placeholder={"## Always\n- Keep subject lines under 45 characters."} />
      <div className="rl-btns">
        <label className="rl-btn2 rl-file">Pick a file<input type="file" accept=".md,.markdown,.txt,text/markdown,text/plain" onChange={(e) => pick(e.target.files?.[0])} /></label>
        <button type="button" className="rl-btn" disabled={busy || !text.trim()} onClick={go}>{busy ? "Reading…" : "Import"}</button>
      </div>
      {file && <span className="rl-small">From {file}</span>}
      <Toast t={toast} onDone={() => setToast(null)} />
    </details>
  );
}
