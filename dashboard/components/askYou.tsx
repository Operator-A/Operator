"use client";
// The Can do row "Ask you questions" (docs/inbox.md, inbox slice 2), drawn like the Hand out work row beside it: Off or
// Allow, starting at Allow, live at once and owner only; turning it back on asks a confirm first. Beside it: the caps
// and its latest questions, each opening the Inbox.
import Link from "next/link";
import { useState, useTransition } from "react";
import type { AskYouView } from "@/dashboard/agentPage";
import { QUESTION_CAPS } from "@/core/question-rules";
import { INBOX_HREF } from "@/dashboard/inbox-rules";

type Use = "off" | "allow";
interface Result { ok: boolean; text: string }
const STATE: Record<string, string> = { open: "Waiting for you", answered: "Answered", expired: "Took its default", withdrawn: "Withdrawn" };

export function AskYou({ v, name, set }: { v: AskYouView; name: string; set: ((use: Use, confirmed: boolean) => Promise<Result>) | null }) {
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
    <div className="ho-can" id="part-ask">
      <div className="ho-can-row">
        <div className="ho-can-main">
          <span className="ho-can-h">
            <span className="ho-can-ic" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 0 1 4.8 1c0 1.7-2.3 2-2.3 3.5" /><path d="M12 17h.01" /></svg></span>
            <span className="ho-can-t"><b>Ask you questions</b><span>A short question with options, in your Inbox</span></span>
            <span role="radiogroup" aria-label="Ask you questions level" className="ho-seg pick">
              {(["off", "allow"] as const).map((u) => (
                <button key={u} type="button" role="radio" aria-checked={use === u} disabled={busy || !set} title={set ? undefined : "Only the owner sets this."}
                  onClick={() => use !== u && pick(u)}>{u === "off" ? "Off" : "Allow"}</button>
              ))}
            </span>
          </span>
          <span className="ho-can-x">{use === "off"
            ? `${name} doesn’t ask you anything. It goes with its own judgment, and anything it wants to send still comes to you as a card.`
            : `${name} may ask you when it needs your call. Your answer goes to its desk and starts one more run of it. It never asks you to approve a send: those stay cards.`}</span>
          {confirm && (
            <div className="ho-confirm" role="alert">
              <b>Let {name} ask you questions again?</b>
              <span>This {confirm}</span>
              <span className="ho-confirm-b">
                <button type="button" className="ho-btn" disabled={busy} onClick={() => setConfirm(null)}>Keep Off</button>
                <button type="button" className="ho-btn dark" disabled={busy} onClick={() => pick("allow", true)}>Allow</button>
              </span>
            </div>
          )}
          {said && <span className={said.ok ? "dp-saved" : "dp-note dp-bad"}>{said.text}</span>}
        </div>
        <div className="ho-can-side">
          <div className="ho-lim">
            <b className="ho-side-h">Questions stop at</b>
            <span className="ho-lim-g">
              <span><b>{QUESTION_CAPS.openPerAgent} open</b><small>at once · {v.open} now</small></span>
              <span><b>{QUESTION_CAPS.perDay} a day</b><small>for the business</small></span>
              <span><b>{QUESTION_CAPS.maxHours} h</b><small>then its default</small></span>
            </span>
          </div>
          <div className="ho-recent">
            <b className="ho-side-h">Recent questions</b>
            {v.recent.length ? v.recent.map((q) => <Link key={q.id} href={q.state === "open" ? `${INBOX_HREF}?open=qu_${q.id}` : INBOX_HREF} className="ho-recent-r"><span>{q.question}</span><span>{STATE[q.state] ?? q.state}{q.answer ? `: ${q.answer}` : ""}</span></Link>) : <span className="dp-note">No questions yet.</span>}
          </div>
        </div>
      </div>
    </div>
  );
}
