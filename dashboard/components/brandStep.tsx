"use client";
// Setup's Brand book step (docs/setup.md, brand book onboarding slice 1, decided 2026-12-03; moved before Pick your tasks
// with its why first, decided 2026-12-06; "In Claude" once the member's AI is connected, slice 2), ported from the approved mockup's "Brand book: why, then how": why it matters
// and how long it takes (worked out in code), what it covers, two ways to build it, Start and Skip for now (on to tasks). Do it here is free while setup is open and, with no Claude yet, waits on the Claude
// choice (slice 2). The pick stays in the browser; Start and Skip each call one server action that returns where to go
// (never a second render from the browser, docs/speed.md).
import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { ActionResult } from "@/dashboard/actions";
import type { BrandWay } from "@/core/brand-onboarding-rules";
import { Toast } from "./client";

type Go = ActionResult & { href?: string };

export function BrandStep({ name, seat, minutes, firstTitle, owner, claude, start, skip, ai = null, prompt = "" }: {
  name: string; seat: string | null; minutes: number; firstTitle: string | null; owner: boolean;
  /** The Claude choice (slice 2), when the business has no Claude yet: Do it here waits on it. */
  claude: ReactNode;
  start: (way: BrandWay) => Promise<Go>; skip: () => Promise<Go>;
  /** The member's own AI once it is connected to OPERATOR (tools-first onboarding slice 2), and the one prompt it gets. */
  ai?: string | null; prompt?: string;
}) {
  // with their AI connected, the second way is that AI saving drafts through draft_brand, no copy and paste back
  const [way, setWay] = useState<BrandWay | "ai">(ai ? "ai" : "here");
  const [copied, setCopied] = useState(false);
  const [t, setT] = useState<ActionResult | null>(null);
  const [shown, setShown] = useState(false);
  // where the browser can't copy, the prompt is shown to select by hand, and Next opens the same way
  const copy = () => {
    if (!navigator.clipboard) { setShown(true); setCopied(true); return; }
    navigator.clipboard.writeText(prompt).then(() => setCopied(true)).catch(() => { setShown(true); setCopied(true); });
  };
  const [busy, run] = useTransition();
  const router = useRouter();
  const go = (act: () => Promise<Go>) => run(async () => {
    let r: Go;
    try { r = await act(); } catch (e) { r = { ok: false, text: e instanceof Error ? e.message : "Something went wrong." }; }
    if (!r.ok) { setT(r); return; }
    if (r.href?.startsWith("/") && !r.href.startsWith("//")) router.push(r.href);
  });
  return (
    <section className="bs wg-enter">
      <div className="bs-head">
        <div className="wg-eyebrow">Your handbook · about {minutes} minutes</div>
        <h1 className="ob-h1">Help OPERATOR understand {name}.</h1>
        <p className="ob-lede">Your handbook gives OPERATOR a real understanding of your business, and gives every agent more context before it writes. Do it before you pick tasks, so your agents’ very first drafts know what you sell and sound like you.</p>
      </div>
      <div className="bs-covers">
        <div><b>About us</b><span>What you sell, where, and who works here</span></div>
        <div><b>Who you are</b><span>Why you exist, who you serve, your story in a line</span></div>
        <div><b>How you sound</b><span>Your voice and what you talk about</span></div>
      </div>
      <div className="bs-ways">
        <button type="button" className={`bs-way${way === "here" ? " on" : ""}`} aria-pressed={way === "here"} onClick={() => setWay("here")} disabled={busy}>
          <span className="bs-way-h"><b>Do it here</b><span className="ob-chip">Free during setup</span></span>
          <span className="bs-way-p">{seat ?? "Your chief of staff"} interviews you on OPERATOR, one question at a time, asks for a real example when an answer is vague, and drafts each section for you to keep.</span>
        </button>
        {ai ? (
          <button type="button" className={`bs-way${way === "ai" ? " on" : ""}`} aria-pressed={way === "ai"} onClick={() => setWay("ai")} disabled={busy}>
            <span className="bs-way-h"><b>In {ai}</b><span className="ob-chip"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg> Connected</span></span>
            <span className="bs-way-p">Paste one short prompt into {ai}. It interviews you and saves each section here as a draft. You tap Keep. No copying answers back.</span>
          </button>
        ) : (
          <button type="button" className={`bs-way${way === "own" ? " on" : ""}`} aria-pressed={way === "own"} onClick={() => setWay("own")} disabled={busy}>
            <span className="bs-way-h"><b>Use your own AI</b><span className="ob-chip soon">ChatGPT, Claude or any chat</span></span>
            <span className="bs-way-p">For each section you copy a prompt into your AI. It interviews you, then you bring its answer back here to keep.</span>
          </button>
        )}
      </div>
      {way === "here" && claude && <div className="bs-claude"><b>First, how your agents think.</b> {seat ?? "Your chief of staff"} needs Claude to interview you.{claude}</div>}
      <div className="bs-go">
        {way === "ai" && shown && <pre className="bs-prompt">{prompt}</pre>}
        {way === "ai" && copied && <span className="ob-sub bs-copied">{shown ? "Copy this" : "Copied. Paste it"} into a new chat in {ai}. Each section it saves waits on the Handbook page for you to keep.</span>}
        {!owner ? <span className="ob-sub">An owner of this business keeps each section. You can still start it from the Handbook page.</span>
          : way === "ai" ? (copied
            ? <button type="button" className="ob-btn wide" disabled={busy} onClick={() => go(skip)}>{busy ? "Saving…" : "Next: pick your tasks"}</button>
            : <button type="button" className="ob-btn wide" onClick={copy}>Copy the prompt for {ai}</button>)
          : <button type="button" className="ob-btn wide" disabled={busy || (way === "here" && !!claude)} onClick={() => go(() => start(way))}>{busy ? "Opening…" : firstTitle ? `Start with ${firstTitle}` : "Open your handbook"}</button>}
        {!(way === "ai" && copied) && <button type="button" className="ob-link" disabled={busy} onClick={() => go(skip)}>Skip for now and pick your tasks</button>}
      </div>
      <Toast t={t} onDone={() => setT(null)} />
    </section>
  );
}
