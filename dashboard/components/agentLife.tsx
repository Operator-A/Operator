"use client";
// Hire, train and retire slice 1 (docs/lifecycle.md), as in the approved mockup: the stage strip under the agent's name,
// the training card with its five dots, the finished-training card, and Good / Not quite on a run in training. Every
// count comes from code (core/lifecycle-rules.ts, worked out in dashboard/agentPage.ts); this file only draws it.
import { useState } from "react";
import { TRAINING_RUNS } from "@/core/lifecycle-rules";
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
