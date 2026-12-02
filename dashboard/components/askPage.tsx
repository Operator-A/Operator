"use client";
// An Ask page (docs/department-pages.md, "Pages instead of drawers" slice 3), as in the approved mockup: the chat with
// a head (or the chief of staff) fills the page, its name over the top of the room, and beside it "What <name> can
// see": the goal, each agent's latest result and what waits on you. On a phone the two are tabs under the header.
// The chat itself is the department's chat room (headChat.tsx), drawn on the server and passed in.
import Link from "next/link";
import { useState } from "react";
import { initialsOf } from "@/dashboard/dept-feed";

const BACK = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>;

export function AskPage({ who, sub, short, back, hue, chat, sees }: {
  /** The head's (or chief of staff's) name, or the department's when it has no head. */
  who: string;
  /** Under the name on a wide screen: its title and what it answers from. */
  sub: string;
  /** Under the name on a phone. */
  short: string;
  back: { label: string; href: string };
  hue: string;
  chat: React.ReactNode;
  sees: React.ReactNode;
}) {
  const [view, setView] = useState<"chat" | "sees">("chat");
  return (
    <div className={`dp askp${view === "sees" ? " v-sees" : ""}`} style={{ "--hue": hue } as React.CSSProperties}>
      <div className="askp-grid">
        <section className="askp-chat" aria-label={`Chat with ${who}`}>
          <header className="askp-h">
            <div className="askp-id">
              <Link href={back.href} className="askp-back" aria-label={`Back to ${back.label}`}>{BACK}</Link>
              <div className="askp-av" aria-hidden="true">{initialsOf(who)}</div>
              <div className="askp-nm"><h1>{who}</h1><span className="w">{sub}</span><span className="p">{short}</span></div>
            </div>
            <div role="tablist" aria-label={`Ask ${who}`} className="askp-tabs">
              <button type="button" role="tab" aria-selected={view === "chat"} onClick={() => setView("chat")}>Chat</button>
              <button type="button" role="tab" aria-selected={view === "sees"} onClick={() => setView("sees")}>What {who} sees</button>
            </div>
          </header>
          {chat}
        </section>
        <aside className="askp-sees" aria-labelledby="askp-sees-h">
          <h2 id="askp-sees-h">What {who} can see</h2>
          {sees}
        </aside>
      </div>
    </div>
  );
}
