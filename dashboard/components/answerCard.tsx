"use client";
// An Answer card's body and buttons (docs/inbox.md, inbox slice 2), ported from the approved mockup's desktop Inbox: why
// the agent asks, its options as a radio group with the default marked, the note on what an answer does, then Discuss
// and Send answer (dark once an option is picked). Sending is the server action alone; the Inbox redraws from
// revalidatePath, never a refresh from the client.
import Link from "next/link";
import { useState, useTransition } from "react";

interface Result { ok: boolean; text: string }

export function AnswerCard({ why, options, dflt, who, discuss, chat, send }: {
  why: string | null; options: string[]; dflt: number; who: string;
  discuss: { name: string; href: string }; chat: React.ReactNode;
  /** Null for a member who can't answer (a viewer). */
  send: ((choice: number) => Promise<Result>) | null;
}) {
  const [picked, setPicked] = useState<number | null>(null);
  const [said, setSaid] = useState<Result | null>(null);
  const [busy, start] = useTransition();
  const go = () => {
    if (picked == null || !send || busy) return;
    start(async () => {
      try { setSaid(await send(picked)); } catch (e) { setSaid({ ok: false, text: e instanceof Error ? e.message : "That didn’t send." }); }
    });
  };
  return (
    <>
      <div className="ibx-dbody">
        {why && <p className="ibx-body">{why}</p>}
        <div role="radiogroup" aria-label="Your answer" className="ibx-opts">
          {options.map((o, i) => (
            <button key={o} type="button" role="radio" aria-checked={picked === i} disabled={!send || busy || !!said?.ok} onClick={() => setPicked(i)}>
              <span>{o}</span>{i === dflt && <small>Default if you don’t answer</small>}
            </button>
          ))}
        </div>
      </div>
      <span className="ibx-note">
        <span>Your answer goes to {who}’s desk and starts one follow-up run. Anything {who} then wants to send still comes back as a card.</span>
        {said && <span className={said.ok ? "dp-saved" : "dp-bad"} role="status">{said.text}</span>}
      </span>
      <span className="ibx-sp" />
      <div className="ibx-foot">
        <Link href={discuss.href} className="ibx-btn soft">{chat}Discuss with {discuss.name}</Link>
        <span className="ibx-sp" />
        {send && <button type="button" className="ibx-btn dark" disabled={picked == null || busy || !!said?.ok} aria-disabled={picked == null} onClick={go}>{busy ? "Sending…" : "Send answer"}</button>}
      </div>
    </>
  );
}
