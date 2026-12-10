"use client";
// One tap on any piece of work (docs/learning.md, slice 1), ported from the approved learning loop mockup: Good saves
// at once; Not this opens a words box (optional) with who follows it, saved through the same react action as before
// (core/reactions.ts saveReaction: words become a rule straight away). A rated run shows a check or a cross, and a tap
// on it changes the rating. The same row sits on Its work, the Desk's Past work, the run replay and a report's run chips.
import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import type { ActionResult, RunGlance } from "../actions";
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

/**
 * A report line's run chip (Today and department Overviews): the agent and when, and a check or a cross once its
 * rating is read on a tap or given in this visit (the Overview reads no ratings, to stay fast). A tap opens a small popover with the run's one-line result, read on the tap, and the Rate row.
 */
export function RunChip({ label, runId, failed, glance, rate }: {
  label: string; runId: string; failed: boolean;
  glance: (runId: string) => Promise<RunGlance>;
  rate: (agentId: string, runId: string, itemId: null, verdict: string, text: string, scope: string) => Promise<ActionResult>;
}) {
  const [open, setOpen] = useState(false);
  const [g, setG] = useState<RunGlance | null>(null);
  const [rated, setRated] = useState<Rated | null>(null);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    if (!g) glance(runId).then((x) => { if (live) { setG(x); if (x.ok) setRated(x.rated); } }, (e) => { if (live) setG({ ok: false, text: e instanceof Error ? e.message : String(e) }); });
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away); document.addEventListener("keydown", esc);
    return () => { live = false; document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open, g, glance, runId]);
  const look = open ? " open" : rated ? ` ${rated.verdict}` : "";
  return (
    <span className="rt-cw" ref={box}>
      <button type="button" className={`ov-chip rt-rc${look}`} aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(!open)}>
        {rated ? <b aria-hidden="true">{rated.verdict === "good" ? "✓" : "✕"}</b> : <i className={failed ? "bad" : undefined} />}{label}
      </button>
      {open && (
        <span role="dialog" aria-label="Rate this run" className="rt-pop">
          {!g ? <span className="rt-sub">Reading the run…</span> : !g.ok ? <span className="rt-sub" role="alert">{g.text}</span> : <>
            <span className="rt-ph"><span className="rt-av" style={g.hue ? { background: g.hue } : undefined}>{g.name.slice(0, 1).toUpperCase()}</span><b>{g.name} · {g.at}</b></span>
            <span className="rt-line">{g.line} <Link href={`/runs/${runId}`}>Run ›</Link></span>
            <RateRow wide name={g.name} deptName={g.deptName} rated={rated}
              save={g.canRate ? (verdict, text, scope) => rate(g.agentId, runId, null, verdict, text, scope) : null}
              onRated={setRated} />
            {!g.canRate && !rated && <span className="rt-sub">An approver rates runs.</span>}
          </>}
        </span>
      )}
    </span>
  );
}
