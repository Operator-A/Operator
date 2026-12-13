"use client";
// One tap on any piece of work (docs/learning.md, slice 1), ported from the approved learning loop mockup: Good saves
// at once; Not this opens a words box (optional) with who follows it, saved through the same react action as before
// (core/reactions.ts saveReaction: words become a rule straight away). A rated run shows a check or a cross, and a tap
// on it changes the rating. The same row sits on Its work, the Desk's Past work, the run replay and a report's run chips.
import { useState, useTransition } from "react";
import type { ActionResult} from "../actions";
import { Toast } from "./client";
import { RATED_CHIP, type Rated } from "@/core/learning-rules";

const MAX = 280;
type Scope = "agent" | "department" | "crew";
/** Saves a rating: the verdict, the owner's words ("" for none) and who follows them. */
export type RateSave = (verdict: "good" | "not", text: string, scope: Scope) => Promise<ActionResult>;

/** The Rate row. `save` is null when the member can't rate (not an approver): a rated run still shows its chip. */
export function RateRow({ name, deptName, rated, save, wide, onRated }: {
  name: string; deptName: string | null; rated: Rated | null; save: RateSave | null;
  /** The popover's look: the two buttons share the width. */
  wide?: boolean;
  onRated?: (r: Rated) => void;
}) {
  const [now, setNow] = useState<Rated | null>(rated);
  const [was, setWas] = useState(rated);
  if (was !== rated) { setWas(rated); setNow(rated); }
  const [changing, setChanging] = useState(false);
  const [asking, setAsking] = useState(false);
  const [text, setText] = useState("");
  const [scope, setScope] = useState<Scope>("agent");
  const [toast, setToast] = useState<ActionResult | null>(null);
  const [busy, start] = useTransition();
  const go = (verdict: "good" | "not") => {
    if (!save) return;
    const before = now, said: Rated = { verdict, text: verdict === "not" && text.trim() ? text.trim() : null };
    // the tap shows at once; a refusal puts it back
    setNow(said); setAsking(false); setChanging(false);
    start(async () => {
      let r: ActionResult;
      try { r = await save(verdict, verdict === "good" ? "" : text, scope); } catch (e) { r = { ok: false, text: e instanceof Error ? e.message : "Couldn’t save that." }; }
      if (r.ok) { setText(""); setScope("agent"); onRated?.(said); setToast(verdict === "good" ? { ok: true, text: `Good. ${name}’s next run sees it.` } : r); }
      else { setNow(before); setToast(r); }
    });
  };
  const scopes: [Scope, string][] = [["agent", name], ...(deptName ? [["department", deptName] as [Scope, string]] : []), ["crew", "Everyone"]];
  return (
    <>
      {now && !changing && !asking ? (
        save
          ? <button type="button" className={`rt-chip ${now.verdict}`} aria-label={`Rated ${now.verdict === "good" ? "Good" : "Not this"}. Change rating`} disabled={busy} onClick={() => setChanging(true)}>{RATED_CHIP[now.verdict]}</button>
          : <span className={`rt-chip ${now.verdict}`}>{RATED_CHIP[now.verdict]}</span>
      ) : save ? (
        <span className={`rt-btns${wide ? " wide" : ""}`} onKeyDown={(e) => { if (e.key === "Escape" && now) { setChanging(false); setAsking(false); } }}>
          <button type="button" className="rt-b good" disabled={busy} onClick={() => go("good")}>Good</button>
          <button type="button" className="rt-b" aria-expanded={asking} disabled={busy} onClick={() => setAsking(!asking)}>{wide ? "Not this…" : "Not this"}</button>
        </span>
      ) : null}
      {asking && save && (
        <div className="rt-ask">
          <label>What should {name} do differently? (optional)
            <input type="text" value={text} maxLength={MAX + 40} autoFocus onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && text.trim().length <= MAX) go("not"); if (e.key === "Escape") setAsking(false); }} />
          </label>
          <span className="rt-who" role="group" aria-label="Who follows it">Who follows it
            {scopes.map(([k, label]) => <button key={k} type="button" aria-pressed={scope === k} className={scope === k ? "on" : undefined} disabled={busy} onClick={() => setScope(k)}>{label}</button>)}
            <span className="sp" />
            <button type="button" className="rt-save" disabled={busy || text.trim().length > MAX} onClick={() => go("not")}>Save</button>
          </span>
        </div>
      )}
      <Toast t={toast} onDone={() => setToast(null)} />
    </>
  );
}
