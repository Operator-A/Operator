"use client";
// Hire, train and retire slice 1 (docs/lifecycle.md), as in the approved mockup: the stage strip under the agent's name,
// the training card with its five dots, the finished-training card, and Good / Not quite on a run in training. Every
// count comes from code (core/lifecycle-rules.ts, worked out in dashboard/agentPage.ts); this file only draws it.
import { useEffect, useState } from "react";
import Link from "next/link";
import { agentHref } from "@/dashboard/agent-page-rules";
import { RETIRE_WHY_MAX, TRAINING_RUNS } from "@/core/lifecycle-rules";
import type { LifeView } from "@/dashboard/agentPage";

const TICK = <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>;

/** New hire · In training · On its own: done steps ticked, the current one outlined. */
export function StageStrip({ life, name }: { life: LifeView; name: string }) {
  const order = ["new", "training", "own"] as const;
  const at = order.indexOf(life.stage as (typeof order)[number]);
  const steps = [
    { k: "new", t: "New hire", s: life.lines.new },
    { k: "training", t: "In training", s: life.lines.training },
    { k: "own", t: "On its own", s: life.lines.own },
  ];
  return (
    <ol className="lf-strip" aria-label={`${name}’s stage`}>
      {steps.map((x, i) => {
        const done = i < at || (x.k === "own" && life.stage === "own");
        const now = i === at && !done;
        return (
          <li key={x.k} className={done ? "done" : now ? "now" : ""} aria-current={i === at ? "step" : undefined}>
            <span className="n">{done ? TICK : i + 1}</span>
            <span className="w"><b>{x.t}</b><span>{x.s}</span></span>
          </li>
        );
      })}
    </ol>
  );
}

/** In training, not yet finished: what it is and the five dots. */
export function TrainingCard({ life, name }: { life: LifeView; name: string }) {
  return (
    <section className="lf-train" aria-label="Training">
      <span className="ph"><span className="chip">In training</span><span>{life.good} of {TRAINING_RUNS} good runs in a row</span></span>
      <div className="w">
        <b>{name} is in training</b>
        <span>Rate each run Good or Not quite. After {TRAINING_RUNS} good runs in a row, you can let {name} run on its own. Until then every action waits for you.</span>
      </div>
      <div className="lf-dots" role="img" aria-label={`${life.good} of ${TRAINING_RUNS} good runs`}>
        {Array.from({ length: TRAINING_RUNS }, (_, i) => <i key={i} className={i < life.good ? "on" : ""} />)}
      </div>
      <span className="ph-s">Until {name} finishes, every action waits for you.</span>
    </section>
  );
}

/** Training is done: the owner's tap lets it run on its own. Not yet only hides the card until the page is drawn again. */
export function FinishedCard({ name, owner, busy, onGo }: { name: string; owner: boolean; busy: boolean; onGo: () => void }) {
  const [later, setLater] = useState(false);
  if (later) return <div className="lf-note" role="status">{name} stays in training and keeps asking for a rating. You can let it run on its own any time from here.</div>;
  return (
    <section className="lf-done" aria-label="Finished training">
      <div className="h">
        <div className="w"><b>{name} finished training</b><span>{TRAINING_RUNS} good runs in a row. Let {name} run on its own?</span></div>
        {owner ? <>
          <button type="button" className="ghost" disabled={busy} onClick={() => setLater(true)}>Not yet</button>
          <button type="button" className="solid" disabled={busy} onClick={onGo}>{busy ? "Saving…" : "Let it run on its own"}</button>
        </> : <span className="who">Only the owner decides this.</span>}
      </div>
      <div className="lf-three">
        <div><b>Runs stop asking for a rating</b><span>You can still rate any run.</span></div>
        <div><b>Allow opens on Can do</b><span>Nothing moves to Allow by itself. You pick it per action.</span></div>
        <div><b>Back to training on a slip</b><span>A cap breach sends {name} back at once.</span></div>
      </div>
    </section>
  );
}

/** "How did it do?" on one run: Good, or Not quite with what it should do differently (saved as a rule it follows). */
export function RateBox({ name, busy, rate }: { name: string; busy: boolean; rate: ((verdict: "good" | "not", text: string) => void) | null }) {
  const [asking, setAsking] = useState(false);
  const [text, setText] = useState("");
  if (!rate) return <div className="lf-rate"><span className="dp-note">In training: an approver rates each run.</span></div>;
  return (
    <div className="lf-rate">
      {!asking ? (
        <span className="row"><b>How did {name} do?</b>
          <button type="button" className="solid" disabled={busy} onClick={() => rate("good", "")}>Good</button>
          <button type="button" className="ghost" disabled={busy} onClick={() => setAsking(true)}>Not quite</button>
        </span>
      ) : <>
        <label htmlFor="lf-nq">What should {name} do differently?</label>
        <input id="lf-nq" maxLength={280} value={text} onChange={(e) => setText(e.target.value)} />
        <span className="row"><span className="dp-note">{name} follows this from its next run. The count starts again at 0.</span>
          <button type="button" className="ghost" disabled={busy} onClick={() => { setAsking(false); setText(""); }}>Cancel</button>
          <button type="button" className="solid" disabled={busy || !text.trim()} onClick={() => rate("not", text)}>Save the rule</button>
        </span>
      </>}
    </div>
  );
}

/** A run's rating in its line: Good, Not quite, Failed or Draft turned down. */
export const VERDICT_WORDS: Record<"good" | "not" | "failed" | "turned_down", string> = { good: "Good", not: "Not quite", failed: "Failed", turned_down: "Draft turned down" };

// ---- Retire and rehire (slice 2), as in the approved mockup's Retire, PhoneRetire and Team boards.

type Res = { ok: boolean; text: string };
type Preview = Res & { lines?: { head: string; sub: string }[] };

/**
 * The Retire confirm: what happens, with real names read fresh when it opens (retirePreview), an optional reason only the
 * owner sees, then Retire. A dialog in the middle on a wide screen, a sheet from the bottom on a phone (CSS only).
 */
export function RetireDialog({ name, preview, retire, onClose, onDone }: {
  name: string; preview: () => Promise<Preview>; retire: (why: string) => Promise<Res>; onClose: () => void; onDone: (r: Res) => void;
}) {
  const [p, setP] = useState<Preview | null>(null);
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { let live = true; preview().then((r) => { if (live) setP(r); }, (e) => { if (live) setP({ ok: false, text: e instanceof Error ? e.message : String(e) }); }); return () => { live = false; }; }, [preview]);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy) onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [busy, onClose]);
  const go = async () => {
    setBusy(true); setErr(null);
    try { const r = await retire(why); if (r.ok) onDone(r); else setErr(r.text); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  };
  return (
    <div className="lf-scrim" onClick={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="lf-rt" className="lf-rt">
        <span className="grab" aria-hidden="true" />
        <h2 id="lf-rt">Retire {name}?</h2>
        <span className="lede">{name} leaves the team. Nothing is deleted, and you can rehire it later from its department’s Agents tab.</span>
        {!p ? <span className="dp-note">Reading what changes…</span> : !p.ok ? <span className="lf-err" role="alert">{p.text}</span> : (
          <ul>{p.lines!.map((l) => <li key={l.head}><b>{l.head}</b><span>{l.sub}</span></li>)}</ul>
        )}
        <label htmlFor="lf-why">Why? (optional, only you see it)</label>
        <input id="lf-why" value={why} maxLength={RETIRE_WHY_MAX} onChange={(e) => setWhy(e.target.value)} disabled={busy} />
        {err && <span className="lf-err" role="alert">{err}</span>}
        <span className="btns">
          <button type="button" className="ghost" disabled={busy} onClick={onClose}>Cancel</button>
          <button type="button" className="red" disabled={busy || !p?.ok} onClick={go}>{busy ? "Retiring…" : `Retire ${name}`}</button>
        </span>
      </div>
    </div>
  );
}

/** OPERATOR's retire suggestion (slice 3), as on the Retire board: why, Keep (snoozes 30 days) and Retire… (opens the
 *  confirm). Only the owner sees the buttons; OPERATOR never retires on its own. */
export function RetireHint({ name, hint, busy, keep, retire }: { name: string; hint: string; busy: boolean; keep: (() => void) | null; retire: (() => void) | null }) {
  return (
    <section className="lf-hint" aria-label="OPERATOR suggests">
      <span className="ic" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><circle cx="12" cy="12" r="9" /><path d="M12 7v6M12 16.5v.5" /></svg></span>
      <span className="w"><b>Retire {name}?</b><span>{hint}. OPERATOR never retires on its own.</span></span>
      {keep && <button type="button" className="ghost" disabled={busy} onClick={keep}>{busy ? "Keeping…" : "Keep"}</button>}
      {retire && <button type="button" className="solid" disabled={busy} onClick={retire}>Retire…</button>}
    </section>
  );
}

/** On a retired agent's page: when it retired, that nothing was deleted, and Rehire for the owner. */
export function RetiredBar({ name, since, busy, rehire }: { name: string; since: string; busy: boolean; rehire: (() => void) | null }) {
  return (
    <section className="lf-retired" aria-label={`${name} is retired`}>
      <span className="w"><b>Retired {since}</b><span>Off the team: it never runs. Its runs, versions, memory and scoreboard history are kept.</span></span>
      {rehire && <button type="button" className="ghost" disabled={busy} onClick={rehire}>{busy ? "Rehiring…" : "Rehire"}</button>}
    </section>
  );
}

/** The department Agents tab's folded Retired (n) list, with Rehire for the owner (back as a new hire, off duty). */
export function RetiredList({ rows, rehire }: { rows: { id: string; name: string; line: string }[]; rehire: ((agentId: string) => Promise<Res>) | null }) {
  const [open, setOpen] = useState(false);
  const [back, setBack] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [busy, setBusy] = useState<string | null>(null);
  if (!rows.length) return null;
  const re = async (id: string) => {
    if (!rehire) return;
    setBusy(id);
    try { const r = await rehire(id); setBack((b) => ({ ...b, [id]: { ok: r.ok, text: r.ok ? "Back as a new hire, off duty. Try it, then put it on duty." : r.text } })); } catch (e) { setBack((b) => ({ ...b, [id]: { ok: false, text: e instanceof Error ? e.message : String(e) } })); }
    setBusy(null);
  };
  return (
    <div className="lf-ret">
      <button type="button" className="tg" aria-expanded={open} onClick={() => setOpen(!open)}>Retired ({rows.length})<span className="s">Off the team. Nothing deleted.</span><span className="sp" /><span className="w">{open ? "Hide" : "Show"}</span></button>
      {open && rows.map((r) => (
        <span key={r.id} className="row">
          <span className="av">{r.name.slice(0, 1).toUpperCase()}</span>
          <span className="t"><Link href={agentHref(r.id)}><b>{r.name}</b></Link><span>{back[r.id]?.text ?? r.line}</span></span>
          {rehire && <button type="button" className="ghost" disabled={busy !== null || !!back[r.id]?.ok} onClick={() => re(r.id)}>{busy === r.id ? "Rehiring…" : back[r.id]?.ok ? "Rehired" : "Rehire"}</button>}
        </span>
      ))}
    </div>
  );
}
