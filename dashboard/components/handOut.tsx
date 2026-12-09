"use client";
// The Can do row "Hand out work" (docs/handoffs.md), as in the approved mockup, for any agent with someone directly
// under its seat (slice 2; slice 1 had it on the company seat only): Off, Ask me or Allow, live at
// once and owner only; Allow asks a confirm first. Who it can hand to comes from the org chart, read on the server.
// Beside it: what each ask stops at, and its latest asks.
import Link from "next/link";
import { useState, useTransition } from "react";
import type { HandOutView } from "@/dashboard/agentPage";
import { HANDOFF_CAPS, handExplain, reachWords, usd } from "@/core/handoff-rules";

type Use = "off" | "ask" | "allow";
interface Result { ok: boolean; text: string }
const WORDS: Record<Use, string> = { off: "Off", ask: "Ask me", allow: "Allow" };
const TINTS = ["ho-t0", "ho-t2", "ho-t1", "ho-t3"];

export function HandOut({ v, name, set }: { v: HandOutView; name: string; set: ((use: Use, confirmed: boolean) => Promise<Result>) | null }) {
  const [use, setUse] = useState<Use>(v.use);
  const [drawn, setDrawn] = useState(v.use);
  if (drawn !== v.use) { setDrawn(v.use); setUse(v.use); }
  const [confirm, setConfirm] = useState<string | null>(null);
  const [said, setSaid] = useState<Result | null>(null);
  const [busy, start] = useTransition();
  const pick = (u: Use, confirmed = false) => {
    if (!set || busy) return;
    start(async () => {
      try {
        const r = await set(u, confirmed);
        if (!r.ok && /^Confirm first/.test(r.text)) { setConfirm(r.text.replace(/^Confirm first: this /, "")); return; }
        setConfirm(null); setSaid(r);
        if (r.ok) setUse(u);
      } catch (e) { setSaid({ ok: false, text: e instanceof Error ? e.message : "That didn’t save." }); }
    });
  };
  return (
    <div className="ho-can" id="part-hand">
      <div className="ho-can-row">
        <div className="ho-can-main">
          <span className="ho-can-h">
            <span className="ho-can-ic" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="5" r="2.5" /><circle cx="5" cy="19" r="2.5" /><circle cx="19" cy="19" r="2.5" /><path d="M12 7.5v4M12 11.5 5 16.5M12 11.5l7 5" /></svg></span>
            <span className="ho-can-t"><b>Hand out work</b><span>Give tasks to {reachWords(v.company)}</span></span>
            <span role="radiogroup" aria-label="Hand out work level" className="ho-seg pick">
              {(["off", "ask", "allow"] as const).map((u) => (
                <button key={u} type="button" role="radio" aria-checked={use === u} disabled={busy || !set} title={set ? undefined : "Only the owner sets this."}
                  onClick={() => use !== u && pick(u)}>{WORDS[u]}</button>
              ))}
            </span>
          </span>
          <span className="ho-can-x">{handExplain(name, use)}</span>
          <span className="ho-can-to">Can hand to
            {v.reach.length ? v.reach.map((r, i) => <span key={r.name} className={`ho-pill ${TINTS[i % TINTS.length]}`}>{r.name}</span>) : <span>nobody yet: no agent holds a seat under it</span>}
            <span>· from the org chart, checked at every hand-off</span>
          </span>
          {confirm && (
            <div className="ho-confirm" role="alert">
              <b>Let {name} hand out work without asking you?</b>
              <span>This {confirm}</span>
              <span className="ho-confirm-b">
                <button type="button" className="ho-btn" disabled={busy} onClick={() => setConfirm(null)}>Keep {WORDS[use]}</button>
                <button type="button" className="ho-btn dark" disabled={busy} onClick={() => pick("allow", true)}>Allow</button>
              </span>
            </div>
          )}
          {said && <span className={said.ok ? "dp-saved" : "dp-note dp-bad"}>{said.text}</span>}
        </div>
        <div className="ho-can-side">
          <div className="ho-lim">
            <b className="ho-side-h">Each ask stops at</b>
            <span className="ho-lim-g">
              <span><b>{usd(v.budgetUsd)}</b><small>budget · <Link href="/settings/limits#asks">up to {usd(HANDOFF_CAPS.maxBudgetUsd).replace(".00", "")}</Link></small></span>
              <span><b>{HANDOFF_CAPS.minutes} min</b><small>then it answers</small></span>
              <span><b>{HANDOFF_CAPS.depth} levels</b><small>{HANDOFF_CAPS.perRun} tasks a run</small></span>
            </span>
          </div>
          <div className="ho-recent">
            <b className="ho-side-h">Recent asks</b>
            {v.recent.length ? v.recent.map((a) => <Link key={a.id} href="/ask" className="ho-recent-r"><span>{a.question}</span><span>{a.who} · {usd(a.costUsd)}</span></Link>) : <span className="dp-note">No asks handed out yet.</span>}
          </div>
        </div>
      </div>
    </div>
  );
}
