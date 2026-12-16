"use client";
// Setup's first step, Your AI key (decided 2026-12-16): OPERATOR has no AI of its own (decided 2026-12-15), so a new
// business starts by locking its own Claude key in the vault. The key form is the same card as Connections > Claude
// (server-rendered, passed in); Next and Skip each call one server action that moves setup on to Your tools.
// When the key starts working while the step is open, the card gives way to the living brain (brainWire.tsx).
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import type { ActionResult } from "@/dashboard/actions";
import { Toast } from "./client";
import { BrainWire } from "./brainWire";

export function KeyStep({ ready, owner, card, next }: {
  /** The business's Claude works now: its own key, or its AI Gateway key. */
  ready: boolean; owner: boolean;
  /** The Claude key card (claudeKeyCard.tsx). */
  card: ReactNode;
  next: () => Promise<ActionResult>;
}) {
  const [t, setT] = useState<ActionResult | null>(null);
  const [busy, run] = useTransition();
  // the brain plays only when the key goes from not working to working here, not on a page that opens already connected
  const was = useRef(ready);
  const [live, setLive] = useState(0);
  useEffect(() => { if (ready && !was.current) setLive(1); was.current = ready; }, [ready]);
  const on = live > 0 && ready;
  const go = () => run(async () => {
    let r: ActionResult;
    try { r = await next(); } catch (e) { r = { ok: false, text: e instanceof Error ? e.message : "Something went wrong." }; }
    if (!r.ok) setT(r);
  });
  return (
    <section className="bs wg-enter">
      <div className="bs-head" key={`h${live}`}>
        <div className="wg-eyebrow">Your AI key · about 2 minutes</div>
        {on ? <>
          <div className="kb-swap">
            <h1 className="ob-h1 kb-before" aria-hidden="true">Connect the AI your jobs run on.</h1>
            <h1 className="ob-h1 kb-after">It’s alive. OPERATOR can think.</h1>
          </div>
          <div className="kb-swap">
            <p className="ob-lede kb-before" aria-hidden="true">OPERATOR has no AI of its own. Your jobs, your handbook interview and job chat all run on your own Claude key, and Anthropic bills you for what they use.</p>
            <p className="ob-lede kb-after late">Claude is connected and locked in your vault. Every job, interview and chat thinks with it from now on.</p>
          </div>
        </> : <>
          <h1 className="ob-h1">Connect the AI your jobs run on.</h1>
          <p className="ob-lede">OPERATOR has no AI of its own. Your jobs, your handbook interview and job chat all run on your own Claude key, and Anthropic bills you for what they use.</p>
        </>}
      </div>
      {on ? <BrainWire key={live} /> : <div className="bs-claude">
        {ready
          ? <div className="ks-ok"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg> Claude is connected.</div>
          : null}
        {card}
        <span className="ks-more">You can add OpenAI, Gemini, Grok or Runway keys later on Connections, for jobs that use them.</span>
      </div>}
      <div className={on ? "bs-go kb-after last" : "bs-go"} key={`g${live}`}>
        {on && <div className="ks-ok"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg> Claude is connected</div>}
        {!owner ? <span className="ob-sub">An owner of this business adds the key.</span>
          : <button type="button" className="ob-btn wide" disabled={busy || !ready} onClick={go}>{busy ? "Saving…" : "Next: your tools"}</button>}
        {owner && !ready && <button type="button" className="ob-link" disabled={busy} onClick={go}>Skip for now</button>}
        {on && <button type="button" className="kb-again" onClick={() => setLive((n) => n + 1)}>Replay the animation</button>}
      </div>
      <Toast t={t} onDone={() => setT(null)} />
    </section>
  );
}
